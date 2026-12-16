/* 保存、分支、提案、审阅、合并。
   保存：列出未保存的改动，分「全部 / 警告 / 错误」，有错误不能保存；会丢数据的改动要勾选确认。
   提案：准备 → 审阅 → 合并。每项改动单独批准或驳回；AI 起草的类型要先核对主键、标题、名称；主干同时改过的资源要选保留哪边。 */
import { useMemo, useState } from 'react';
import { Button, Modal } from '../../../ui';
import { Icon } from './icons';
import { Pill } from '../bits';
import { useOm, ops } from './ops';
import { aiClosure, check, diff, KIND_CN, propName, ME, now, type Branch, type Change, type OType, type Snap } from './model';
import { useApp } from '../../../context';
import type { Go } from './Manager';
import { appsOf, bump, countByKind, curSemver, downstream, impactGraph, semverOf } from '../sem/innov';

/** 底部保存条：有未保存的编辑时出现 */
export function SaveBar({ go }: { go: Go }) {
  const app = useApp(); const { m, b, edit } = useOm(); const [open, setOpen] = useState(false);
  if (b && b.state !== 'open') return null;
  const base = b ? b.snap : m.main; const work = b ? b.work : m.work; if (!work) return null;
  const cs = diff(base, work); if (!cs.length) return null;
  const ai = b ? [] : [...aiClosure(cs, m.ai || [])]; const own = b ? [] : (m.ai || []);
  const save = () => { let r: ReturnType<typeof ops.save> = false; edit(x => { r = ops.save(x); }); setOpen(false);
    const res = r as ReturnType<typeof ops.save>;
    if (res && res.ai) { app.toast(`${res.manual ? res.manual + ' 处手动改动已保存到主干；' : ''}${res.ai} 处 AI 生成的改动转成了提案，审阅通过才生效`); if (res.branch) go('p:' + res.branch); }
    else if (res) app.toast(b ? '已保存到分支' : '已保存到主干'); };
  return <div className="og-om-savebar" role="region" aria-label="未保存的改动">
    <Icon name="CircleDot" size={15} /><span><b>{cs.length}</b> 处未保存的改动（{b ? '分支「' + b.name + '」' : '主干'}）{ai.length > 0 && <>，其中 {ai.length} 处是 AI 生成的或用到了它，保存时转成提案</>}</span><span className="grow" />
    <Button onClick={() => edit(x => ops.discard(x))}>放弃</Button><Button primary onClick={() => setOpen(true)}>保存</Button>
    {open && <SaveDialog base={base} work={work} cs={cs} ai={ai} own={own} onMain={!b} onSave={save} onClose={() => setOpen(false)} />}
  </div>;
}

function ChangeRow({ c, snap, ai, dep, ev, children }: { c: Change; snap: Snap; ai?: boolean; dep?: boolean; ev?: string[]; children?: React.ReactNode }) {
  const r = check(snap, c);
  return <li className="og-om-chg">
    <div className="og-om-chg-h"><Pill kind={c.op === '新建' ? 'ok' : c.op === '删除' ? 'bad' : 'info'}>{c.op}</Pill><span className="sub">{KIND_CN[c.kind]}</span><b>{c.name}</b>{(c.after as OType | undefined)?.origin === 'AI 起草' && <Pill kind="warn">AI 起草</Pill>}{ai && <Pill kind="warn">{dep ? '用到 AI 新建的资源 · 一起转成提案' : 'AI 生成 · 保存后转成提案'}</Pill>}<span className="grow" />{children}</div>
    {c.detail.length > 0 && <ul className="og-om-det">{c.detail.map((d, i) => <li key={i}>{d}</li>)}</ul>}
    {ev && ev.length > 0 && <div className="og-om-ev" aria-label="AI 证据"><b><Icon name="ListChecks" size={13} />AI 证据</b><ul>{ev.map((x, i) => <li key={i} className={/需要人看|已有类型/.test(x) ? 'warn' : ''}>{x}</li>)}</ul></div>}
    {r.err.map((e, i) => <div key={'e' + i} className="og-om-msg err"><Icon name="CircleX" size={13} />{e}</div>)}
    {r.warn.map((w, i) => <div key={'w' + i} className="og-om-msg warn"><Icon name="TriangleAlert" size={13} />{w}</div>)}
  </li>;
}

function SaveDialog({ base, work, cs, ai, own, onMain, onSave, onClose }: { base: Snap; work: Snap; cs: Change[]; ai: string[]; own: string[]; onMain: boolean; onSave: () => void; onClose: () => void }) {
  const [tab, setTab] = useState<'all' | 'warn' | 'err'>('all'); const [ack, setAck] = useState(false);
  const res = cs.map(c => ({ c, r: check(c.op === '删除' ? base : work, c) }));
  const nErr = res.filter(x => x.r.err.length).length; const nWarn = res.filter(x => x.r.warn.length).length;
  const lossy = res.some(x => x.r.warn.some(w => /丢失|删除/.test(w)));
  const shown = res.filter(x => tab === 'all' || (tab === 'err' ? x.r.err.length : x.r.warn.length));
  // 自动定版本号，并在影响图上算波及面（创新 I-1）
  const { o, ws, sem } = useOm();
  const ver = useMemo(() => { const r = semverOf(base, work); const down = sem ? downstream(impactGraph(base, sem, appsOf(ws.apps, o.id)), r.starts) : []; return { ...r, next: r.level ? bump(sem ? curSemver(sem) : '1.0.0', r.level) : '', down }; }, [base, work, sem, ws.apps, o.id]);
  return <Modal title="保存前检查" onClose={onClose} wide>
    <div className="og-om-ttabs" role="tablist" aria-label="改动">{([['all', `全部改动（${cs.length}）`], ['warn', `警告（${nWarn}）`], ['err', `错误（${nErr}）`]] as const).map(([k, n]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{n}</button>)}</div>
    {ver.level && <div className={'og-om-semver' + (ver.level === '主版本' ? ' major' : '')} aria-label="版本与波及面"><b>保存后版本 {ver.next}</b><Pill kind={ver.level === '主版本' ? 'bad' : ver.level === '次版本' ? 'info' : 'gray'}>{ver.level}</Pill><span className="sub">{ver.reasons.slice(0, 3).join('；')}</span>
      {ver.down.length > 0 && <div className="og-om-hit">波及：{countByKind(ver.down).map(([k, n]) => `${n} 个${k}`).join('、')}<span className="sub">（{ver.down.filter(d => d.kind === '部件' || d.kind === '指标' || d.kind === 'AI 工具').slice(0, 4).map(d => d.name).join('、')}{ver.down.length > 4 ? ' 等' : ''}）</span></div>}</div>}
    <ul className="og-om-chgs">{shown.map(({ c }) => <ChangeRow key={c.key} c={c} snap={c.op === '删除' ? base : work} ai={ai.includes(c.key)} dep={!own.includes(c.key)} />)}</ul>
    {nErr > 0 && <p className="og-om-msg err"><Icon name="CircleX" size={14} />有 {nErr} 处错误，改好后才能保存。</p>}
    {nErr === 0 && lossy && <label className="og-om-check og-om-ack"><input type="checkbox" checked={ack} onChange={e => setAck(e.target.checked)} />我知道这些改动会删掉已有的数据或用户编辑</label>}
    <div className="actions"><Button onClick={onClose}>返回继续改</Button><span className="grow" /><Button primary disabled={nErr > 0 || (lossy && !ack)} onClick={onSave}>{onMain ? '保存' : '保存到分支'}</Button></div>
  </Modal>;
}

export function BranchDialog({ onClose, onDone }: { onClose: () => void; onDone: (name: string) => void }) {
  const [name, setName] = useState('');
  return <Modal title="新建分支" onClose={onClose}>
    <p className="sub">主干受保护。在分支上改本体，改完发提案，审阅通过后再合并进主干；合并前主干不受影响。</p>
    <div className="og-om-form"><label>分支名称<input autoFocus value={name} placeholder="如 补充维保记录属性" onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && name.trim()) onDone(name); }} /></label></div>
    <div className="actions"><Button onClick={onClose}>取消</Button><Button primary disabled={!name.trim()} onClick={() => onDone(name)}>新建并切换</Button></div>
  </Modal>;
}

/** AI 起草的类型：审阅时由人核对主键、标题、名称 */
export function AiCheck({ b, t }: { b: Branch; t: OType }) {
  const { edit } = useOm(); const [name, setName] = useState(t.name); const [pk, setPk] = useState(t.pk); const [title, setTitle] = useState(t.title);
  return <div className="og-om-aicheck">
    <div className="og-om-aicheck-h"><Icon name="Sparkles" size={14} /><b>核对 AI 起草的结果</b><span className="sub">核对后才能批准。AI 的猜测：主键「{propName(t, t.pk)}」，标题「{propName(t, t.title)}」</span></div>
    <div className="og-om-row">
      <label>名称<input value={name} onChange={e => setName(e.target.value)} /></label>
      <label>主键<select value={pk} onChange={e => setPk(e.target.value)}>{t.props.map(p => <option key={p.id} value={p.id}>{p.name}{p.col ? ' · ' + p.col : ''}</option>)}</select></label>
      <label>标题<select value={title} onChange={e => setTitle(e.target.value)}>{t.props.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <Button primary disabled={!name.trim()} onClick={() => edit(x => { const bb = x.branches.find(y => y.id === b.id); if (!bb) return;
        [bb.snap, bb.work].forEach(s => { const tt = s.types.find(y => y.id === t.id); if (tt) Object.assign(tt, { name: name.trim(), plural: name.trim(), pk, title, checked: true }); });
        bb.prop?.notes.push({ who: ME, at: now(), text: `核对「${name.trim()}」：主键「${propName(t, pk)}」，标题「${propName(t, title)}」`, key: 'types:' + t.id }); })}>核对无误</Button>
    </div>
  </div>;
}
