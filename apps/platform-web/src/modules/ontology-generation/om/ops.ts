/* 本体管理的读写：useOm() 取当前本体的管理状态，edit() 修改并保存。
   修改规则：在主干上，手动改动检查后直接进主干，AI 生成的改动（以及用到它们的改动）转成提案；
   在分支上，编辑写在分支的 work 里，保存后进入 snap，发提案、审阅后合并。主干每变一次，都写回本体，本体总览跟着变。 */
import { useCallback, useMemo } from 'react';
import { useOg } from '../store';
import { semOf } from '../sem/use';
import { aiClosure, apply, type Change, branchOf, clone, conflicts, diff, check, fresh, merge, now, syncOnto, viewSnap, ME, type Branch, type OmOnto, type Snap } from './model';

export function useOm() {
  const { state, mutate, onto } = useOg();
  const o = onto();
  const stored = state.om?.[o.id];
  const m = useMemo(() => stored || fresh(o), [stored, o]);
  const edit = useCallback((fn: (m: OmOnto) => void) => mutate(d => {
    d.om ||= {}; const onto = d.ontos.find(x => x.id === o.id)!; const target = d.om[o.id] ||= fresh(onto);
    const ver = target.ver || 1; if (onto) semOf(d, onto); fn(target);
    // 主干变了（保存到主干、合并提案）：写回本体
    if ((target.ver || 1) !== ver && onto) { semOf(d, onto); } // 语义层：补映射，破坏性改动生成迁移单
    if ((target.ver || 1) !== ver && onto) syncOnto(onto, target.main, target.hist.find(h => /^(保存|合并)/.test(h.text))?.text.replace(/，?主干升到 v\d+/, '') || '主干有改动');
  }), [mutate, o.id]);
  const b = branchOf(m);
  return { o, m, b, s: viewSnap(m), edit, ws: state.ws, sem: state.sem?.[o.id] };
}

export const ops = {
  /** 开一个分支并切过去 */
  branch(m: OmOnto, name: string, ai = false): Branch {
    const id = 'b' + m.seq++;
    const b: Branch = { id, name: name.trim() || '分支 ' + id, by: ai ? 'AI 起草' : ME, at: now(), base: clone(m.main), snap: clone(m.main), work: clone(m.main), state: 'open', ai };
    m.branches.unshift(b); m.cur = id;
    m.hist.unshift({ at: now(), who: b.by, text: `新建分支「${b.name}」`, branch: b.name });
    return b;
  },
  /** 编辑（还没保存）：在分支上写进分支，在主干上写进主干的草稿。ai 是这次改动由 AI 生成的资源键，主干上保存时会转成提案 */
  work(m: OmOnto, fn: (s: Snap) => void, ai: string[] = []) {
    const b = branchOf(m); if (b) { if (b.state !== 'open') return false; fn(b.work); return true; }
    m.work ||= clone(m.main); fn(m.work); if (ai.length) m.ai = [...new Set([...(m.ai || []), ...ai])]; return true;
  },
  /** 保存：有错误时不保存。在主干上：手动的改动直接进主干（版本加 1），AI 生成的改动转成一个提案，审阅通过才进主干 */
  save(m: OmOnto): false | { manual: number; ai: number; branch?: string } {
    const b = branchOf(m);
    if (!b) {
      if (!m.work) return false; const cs = diff(m.main, m.work); if (cs.some(c => check(m.work!, c).err.length)) return false;
      const ai = aiClosure(cs, m.ai || []); const mine = cs.filter(c => !ai.has(c.key)); const theirs = cs.filter(c => ai.has(c.key));
      if (mine.length) { m.main = apply(m.main, mine); m.ver = (m.ver || 1) + 1; m.hist.unshift({ at: now(), who: ME, text: `保存 ${mine.length} 处改动到主干，主干升到 v${m.ver}：${mine.slice(0, 3).map(c => c.op + '「' + c.name + '」').join('、')}${mine.length > 3 ? ' 等' : ''}`, branch: 'main' }); }
      m.work = undefined; m.ai = [];
      if (!theirs.length) return { manual: mine.length, ai: 0 };
      const nb = ops.branch(m, 'AI 建议 · ' + now().slice(6), true); nb.snap = apply(nb.base, theirs); nb.work = clone(nb.snap);
      ops.propose(m, 'AI 建议：' + theirs.map(c => c.name).join('、'), 'AI 生成的改动，从主干的保存里转出来，审阅通过后才进主干。', ['卢悦阳', ME]);
      m.cur = 'main'; return { manual: mine.length, ai: theirs.length, branch: nb.id };
    }
    const cs = diff(b.snap, b.work); if (cs.some(c => check(b.work, c).err.length)) return false;
    b.snap = clone(b.work);
    m.hist.unshift({ at: now(), who: ME, text: `保存 ${cs.length} 处改动：${cs.slice(0, 3).map(c => c.op + '「' + c.name + '」').join('、')}${cs.length > 3 ? ' 等' : ''}`, branch: b.name });
    return { manual: cs.length, ai: 0 };
  },
  discard(m: OmOnto) { const b = branchOf(m); if (b) b.work = clone(b.snap); else { m.work = undefined; m.ai = []; } },
  propose(m: OmOnto, title: string, desc: string, reviewers: string[]) {
    const b = branchOf(m); if (!b) return;
    b.prop = { title: title.trim() || b.name, desc, by: b.ai ? 'AI 起草' : ME, at: now(), reviewers, verdict: {}, notes: [], resolve: {} }; b.state = 'review';
    m.hist.unshift({ at: now(), who: ME, text: `发起提案「${b.prop.title}」，审阅人：${reviewers.join('、')}`, branch: b.name });
  },
  /** 审阅不通过的改动可以在分支上继续改：回到编辑状态，已有的审阅结果清空 */
  reopen(m: OmOnto, b: Branch) { b.state = 'open'; if (b.prop) b.prop.verdict = {}; m.cur = b.id; },
  /** 合并前提：每项改动都批准、没有错误、冲突都选了保留哪边 */
  blockers(m: OmOnto, b: Branch) {
    const cs = diff(b.base, b.snap); const out: string[] = [];
    if (!cs.length) out.push('分支上没有改动');
    if (diff(b.snap, b.work).length) out.push('还有没保存的编辑');
    const v = b.prop?.verdict || {};
    const todo = cs.filter(c => v[c.key] !== 'ok'); if (todo.length) out.push(`还有 ${todo.length} 项没有批准`);
    if (cs.some(c => check(b.snap, c).err.length)) out.push('有改动没通过检查');
    const cf = conflicts(m, b).filter(k => !b.prop?.resolve[k]); if (cf.length) out.push(`有 ${cf.length} 处冲突没选保留哪边`);
    return out;
  },
  merge(m: OmOnto, b: Branch) {
    if (ops.blockers(m, b).length) return false;
    const n = diff(b.base, b.snap).length;
    m.main = merge(m, b); b.state = 'merged'; m.cur = 'main'; m.ver = (m.ver || 1) + 1;
    m.hist.unshift({ at: now(), who: ME, text: `合并提案「${b.prop?.title || b.name}」：${n} 处改动进入主干，主干升到 v${m.ver}`, branch: b.name });
    return true;
  },
  /** 从主干更新（照 git rebase）：分支上的改动重新套到最新的主干上；和主干改了同一资源时不更新，返回冲突 */
  rebase(m: OmOnto, b: Branch): true | string[] {
    const cf = conflicts(m, b); if (cf.length) return cf;
    const mine = diff(b.base, b.snap); const pending = diff(b.snap, b.work);
    b.base = clone(m.main); b.snap = apply(b.base, mine); b.work = apply(b.snap, pending);
    m.hist.unshift({ at: now(), who: ME, text: `从主干 v${m.ver || 1} 更新分支「${b.name}」，${mine.length} 处改动重新套上`, branch: b.name });
    return true;
  },
  /** 从分支上撤销一项已保存的改动 */
  revert(m: OmOnto, b: Branch, key: string) {
    const c = diff(b.base, b.snap).find(x => x.key === key); if (!c || b.state !== 'open') return;
    const inv: Change = { ...c, op: c.op === '新建' ? '删除' : c.op === '删除' ? '新建' : '修改', before: c.after, after: c.before };
    b.snap = apply(b.snap, [inv]); b.work = apply(b.work, [inv]);
    m.hist.unshift({ at: now(), who: ME, text: `撤销分支上的改动：${c.op}「${c.name}」`, branch: b.name });
  },
  close(m: OmOnto, b: Branch) { b.state = 'closed'; if (m.cur === b.id) m.cur = 'main'; m.hist.unshift({ at: now(), who: ME, text: `关闭分支「${b.name}」`, branch: b.name }); },
};
