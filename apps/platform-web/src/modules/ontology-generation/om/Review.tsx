/* 保存、分支、提案、审阅、合并。
   保存：列出未保存的改动，分「全部 / 警告 / 错误」，有错误不能保存；会丢数据的改动要勾选确认。
   提案：准备 → 审阅 → 合并。每项改动单独批准或驳回；AI 起草的类型要先核对主键、标题、名称；主干同时改过的资源要选保留哪边。 */
import { useMemo, useState } from 'react';
import { Button, Modal } from '../../../ui';
import { Icon } from './icons';
import { Pill } from '../bits';
import { useOm, ops } from './ops';
import { aiClosure, check, conflicts, diff, KIND_CN, propName, REVIEWERS, ME, now, type Branch, type Change, type OType, type Snap } from './model';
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

const STATE_CN: Record<Branch['state'], [string, 'live' | 'warn' | 'ok' | 'gray']> = { open: ['编辑中', 'live'], review: ['审阅中', 'warn'], merged: ['已合并', 'ok'], closed: ['已关闭', 'gray'] };
export function Proposals({ go }: { go: Go }) {
  const { m } = useOm();
  return <div className="og-om-list"><div className="og-om-list-h"><h2>提案</h2><em className="num">{m.branches.length}</em></div>
    {m.branches.length ? <table className="og-om-table"><thead><tr><th>提案 / 分支</th><th>状态</th><th>改动</th><th>审阅人</th><th>发起</th></tr></thead><tbody>{m.branches.map(b => <tr key={b.id} onClick={() => go('p:' + b.id)}>
      <td><b>{b.prop?.title || b.name}</b><div className="sub">分支「{b.name}」{b.ai ? ' · AI 起草' : ''}</div></td><td><Pill kind={STATE_CN[b.state][1]}>{STATE_CN[b.state][0]}</Pill></td><td className="num">{diff(b.base, b.snap).length}</td><td>{b.prop?.reviewers.join('、') || '—'}</td><td>{b.by} · {b.at}</td></tr>)}</tbody></table>
      : <p className="sub">还没有提案。新建分支、改完保存后，在这里发提案。</p>}</div>;
}

export function ProposalPage({ id, go }: { id: string; go: Go }) {
  const { m, edit } = useOm(); const b = m.branches.find(x => x.id === id);
  const [title, setTitle] = useState(''); const [desc, setDesc] = useState(''); const [rv, setRv] = useState<string[]>(['卢悦阳']); const [note, setNote] = useState('');
  if (!b) return <div className="og-om-list"><h2>没有这个提案</h2><Button onClick={() => go('proposals')}>回到提案</Button></div>;
  const cs = diff(b.base, b.snap); const unsaved = diff(b.snap, b.work).length;
  const v = b.prop?.verdict || {}; const nOk = cs.filter(c => v[c.key] === 'ok').length;
  const cf = b.state === 'review' ? conflicts(m, b) : []; const blk = b.state === 'review' ? ops.blockers(m, b) : [];
  const stage = b.state === 'open' ? 0 : b.state === 'review' ? 1 : 2;
  const upd = (fn: (bb: Branch) => void) => edit(x => { const bb = x.branches.find(y => y.id === id); if (bb) fn(bb); });
  return <div className="og-om-prop">
    <div className="og-om-th"><span className="og-om-ticon lg" style={{ background: '#2F6CF6' }}><Icon name="GitPullRequest" size={22} /></span>
      <div className="grow"><h2>{b.prop?.title || '分支「' + b.name + '」'}</h2><div className="sub">分支「{b.name}」· {b.by} · {b.at}{b.ai ? ' · AI 起草' : ''} · <Pill kind={STATE_CN[b.state][1]}>{STATE_CN[b.state][0]}</Pill></div></div>
      <ol className="og-om-pstep">{['准备', `审阅（${nOk}/${cs.length} 已批准）`, '合并'].map((x, i) => <li key={i} className={i < stage || b.state === 'merged' ? 'done' : i === stage ? 'on' : ''}><span>{i < stage || b.state === 'merged' ? <Icon name="Check" size={12} /> : i + 1}</span>{x}</li>)}</ol>
    </div>
    {b.prop?.desc && <p className="og-om-pdesc">{b.prop.desc}</p>}
    {b.prop?.ai && <div className="og-om-ainote"><p className="og-om-order"><Icon name="ArrowRight" size={13} />起草顺序（按外键）：{b.prop.ai.order.join(' → ')}</p>
      {b.prop.ai.issues.map(x => <p key={x} className="og-om-msg warn"><Icon name="TriangleAlert" size={13} />校验：{x}</p>)}</div>}

    {b.state === 'open' && <section className="og-om-blk"><div className="og-om-blk-h"><h3>发起提案</h3></div>
      {unsaved > 0 && <p className="og-om-msg warn"><Icon name="TriangleAlert" size={13} />还有 {unsaved} 处未保存的编辑，不会进入提案。先在底部保存。</p>}
      {!cs.length ? <p className="sub">分支上还没有保存的改动。</p> : <div className="og-om-form og-om-narrow">
        <label>标题<input value={title} placeholder={b.name} onChange={e => setTitle(e.target.value)} /></label>
        <label>说明<textarea rows={2} value={desc} placeholder="改了什么、为什么改" onChange={e => setDesc(e.target.value)} /></label>
        <div>审阅人<div className="og-om-chips">{REVIEWERS.map(r => <label key={r} className="og-om-check"><input type="checkbox" checked={rv.includes(r)} onChange={e => setRv(e.target.checked ? [...rv, r] : rv.filter(x => x !== r))} />{r}</label>)}</div></div>
        <div><Button primary disabled={!rv.length} onClick={() => edit(x => { x.cur = id; ops.propose(x, title || b.name, desc, rv); })}>发起提案</Button></div></div>}
    </section>}

    <section className="og-om-blk"><div className="og-om-blk-h"><h3>改动</h3><em className="num">{cs.length}</em><span className="grow" />{b.state === 'review' && <span className="sub">逐项批准或驳回</span>}</div>
      <ul className="og-om-chgs">{cs.map(c => { const t = c.kind === 'types' ? c.after as OType | undefined : undefined; const needCheck = !!t && t.origin === 'AI 起草' && !t.checked;
        return <ChangeRow key={c.key} c={c} snap={c.op === '删除' ? b.base : b.snap} ev={b.prop?.ai?.ev[c.key]}>{b.state === 'review' && <span className="og-om-verdict">
          {v[c.key] === 'ok' && <Pill kind="ok">已批准</Pill>}{v[c.key] === 'no' && <Pill kind="bad">已驳回</Pill>}
          <Button disabled={needCheck || v[c.key] === 'ok' || check(b.snap, c).err.length > 0} onClick={() => upd(bb => { bb.prop!.verdict[c.key] = 'ok'; bb.prop!.notes.push({ who: ME, at: now(), text: '批准：' + c.name, key: c.key }); })}>批准</Button>
          <Button disabled={v[c.key] === 'no'} onClick={() => upd(bb => { bb.prop!.verdict[c.key] = 'no'; bb.prop!.notes.push({ who: ME, at: now(), text: '驳回：' + c.name, key: c.key }); })}>驳回</Button></span>}
          {b.state === 'review' && needCheck && t && <AiCheck b={b} t={t} />}
        </ChangeRow>; })}</ul></section>

    {cf.length > 0 && <section className="og-om-blk"><div className="og-om-blk-h"><h3>冲突</h3><em className="num">{cf.length}</em></div>
      <p className="sub">开分支之后，主干上也改了这些资源。逐个选保留哪边。</p>
      <ul className="og-om-chgs">{cf.map(k => <li key={k} className="og-om-chg"><div className="og-om-chg-h"><b>{cs.find(c => c.key === k)?.name || k}</b><span className="grow" />
        {(['main', 'branch'] as const).map(w => <label key={w} className="og-om-check"><input type="radio" name={'cf' + k} checked={b.prop?.resolve[k] === w} onChange={() => upd(bb => { bb.prop!.resolve[k] = w; })} />{w === 'main' ? '保留主干的' : '用分支的'}</label>)}</div></li>)}</ul></section>}

    {b.prop && <section className="og-om-blk"><div className="og-om-blk-h"><h3>审阅记录</h3><span className="sub">审阅人：{b.prop.reviewers.join('、')}</span></div>
      <ul className="og-om-notes">{b.prop.notes.map((n, i) => <li key={i}><b>{n.who}</b><span className="sub">{n.at}</span>{n.text}</li>)}{!b.prop.notes.length && <li className="sub">还没有审阅意见。</li>}</ul>
      {b.state === 'review' && <div className="og-om-row"><input aria-label="写评论" value={note} placeholder="写评论" onChange={e => setNote(e.target.value)} /><Button disabled={!note.trim()} onClick={() => { upd(bb => { bb.prop!.notes.push({ who: ME, at: now(), text: note.trim() }); }); setNote(''); }}>评论</Button></div>}
    </section>}

    {b.state === 'review' && <div className="og-om-mergebar">
      {blk.length ? <ul>{blk.map(x => <li key={x}><Icon name="CircleAlert" size={13} />{x}</li>)}</ul> : <span><Icon name="CircleCheck" size={14} />全部批准，可以合并。</span>}
      <span className="grow" />
      <Button onClick={() => edit(x => { const bb = x.branches.find(y => y.id === id); if (bb) ops.reopen(x, bb); })}>退回修改</Button>
      <Button onClick={() => { edit(x => { const bb = x.branches.find(y => y.id === id); if (bb) ops.close(x, bb); }); go('proposals'); }}>关闭提案</Button>
      <Button primary disabled={blk.length > 0} onClick={() => { edit(x => { const bb = x.branches.find(y => y.id === id); if (bb) ops.merge(x, bb); }); go('home'); }}>合并进主干</Button>
    </div>}
    {b.state === 'merged' && <p className="og-om-msg ok"><Icon name="CircleCheck" size={14} />已合并进主干。</p>}
  </div>;
}

/** AI 起草的类型：审阅时由人核对主键、标题、名称 */
function AiCheck({ b, t }: { b: Branch; t: OType }) {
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
