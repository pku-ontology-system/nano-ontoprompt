/* 本体管理的读写：useOm() 取当前本体的管理状态，edit() 修改并保存。
   修改规则：主干受保护，只能通过合并提案改；编辑都写在当前分支的 work 里，保存后进入 snap。 */
import { useCallback, useMemo } from 'react';
import { useOg } from '../store';
import { branchOf, clone, conflicts, diff, check, fresh, merge, now, viewSnap, ME, type Branch, type OmOnto, type Snap } from './model';

export function useOm() {
  const { state, mutate, onto } = useOg();
  const o = onto();
  const stored = state.om?.[o.id];
  const m = useMemo(() => stored || fresh(o), [stored, o]);
  const edit = useCallback((fn: (m: OmOnto) => void) => mutate(d => { d.om ||= {}; const target = d.om[o.id] ||= fresh(d.ontos.find(x => x.id === o.id)!); fn(target); }), [mutate, o.id]);
  const b = branchOf(m);
  return { o, m, b, s: viewSnap(m), edit, ws: state.ws };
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
  /** 在当前分支上编辑（还没保存） */
  work(m: OmOnto, fn: (s: Snap) => void) { const b = branchOf(m); if (!b || b.state !== 'open') return false; fn(b.work); return true; },
  /** 保存：有错误时不保存 */
  save(m: OmOnto) {
    const b = branchOf(m); if (!b) return false;
    const cs = diff(b.snap, b.work); if (cs.some(c => check(b.work, c).err.length)) return false;
    b.snap = clone(b.work);
    m.hist.unshift({ at: now(), who: ME, text: `保存 ${cs.length} 处改动：${cs.slice(0, 3).map(c => c.op + '「' + c.name + '」').join('、')}${cs.length > 3 ? ' 等' : ''}`, branch: b.name });
    return true;
  },
  discard(m: OmOnto) { const b = branchOf(m); if (b) b.work = clone(b.snap); },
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
  close(m: OmOnto, b: Branch) { b.state = 'closed'; if (m.cur === b.id) m.cur = 'main'; m.hist.unshift({ at: now(), who: ME, text: `关闭分支「${b.name}」`, branch: b.name }); },
};
