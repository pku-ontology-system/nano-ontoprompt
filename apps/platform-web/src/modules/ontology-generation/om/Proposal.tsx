/* 分支与提案（照 Foundry Ontology Manager 的 Proposals）：
   提案列表：我发起的 / 分配给我 / 审阅中 / 已合并 / 已关闭，可搜索、排序。
   提案页：左栏换成提案自己的导航（概览、预览状态、审阅改动、变更日志）；概览有三步状态、任务和审阅人两张卡片、本分支上的改动；
   审阅改动逐项看字段前后对比，逐项批准或驳回；变更日志按时间列出分支上发生的事。
   底部分支栏：当前分支、改动数、查看提案，随时切换分支。分支落后主干时可以「从主干更新」。 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button } from '../../../ui';
import { useApp } from '../../../context';
import { Icon } from './icons';
import { Pill } from '../bits';
import { useOm, ops } from './ops';
import { check, conflicts, diff, KIND_CN, ME, now, propName, REVIEWERS, type Branch, type Change, type Kind, type OAction, type OProp, type OType, type Snap } from './model';
import { AiCheck } from './Review';
import type { Go } from './Manager';

// ---------- 状态 ----------
export const PSTATE: Record<Branch['state'], [string, 'live' | 'warn' | 'ok' | 'gray']> = { open: ['编辑中', 'live'], review: ['审阅中', 'warn'], merged: ['已合并', 'ok'], closed: ['已关闭', 'gray'] };
/** 列表上的状态：审阅中的提案再细分「已批准 / 需要处理」 */
export function propStatus(b: Branch): [string, 'live' | 'warn' | 'ok' | 'gray' | 'bad'] {
  if (b.state !== 'review') return PSTATE[b.state];
  const cs = diff(b.base, b.snap); const v = b.prop?.verdict || {};
  if (cs.some(c => v[c.key] === 'no')) return ['有驳回', 'bad'];
  return cs.length && cs.every(c => v[c.key] === 'ok') ? ['已批准', 'ok'] : ['需要处理', 'warn'];
}
const OP_TAG: Record<Change['op'], [string, 'ok' | 'info' | 'bad']> = { 新建: ['新建', 'ok'], 修改: ['已修改', 'info'], 删除: ['已删除', 'bad'] };
const KIND_ICON: Record<Kind, string> = { types: 'Box', links: 'ArrowLeftRight', actions: 'Zap', groups: 'LayoutGrid', ifaces: 'Waypoints', vtypes: 'Brackets', shared: 'Globe' };
const goRes = (c: Change) => c.kind === 'types' ? 't:' + c.id : c.kind === 'links' ? 'l:' + c.id : c.kind === 'actions' ? 'a:' + c.id : c.kind;
const Avatar = ({ who }: { who: string }) => <span className="og-pr-av" title={who}>{who === 'AI 起草' ? <Icon name="Sparkles" size={12} /> : who.slice(-1)}</span>;

// ---------- 字段前后对比 ----------
const FIELD: Record<string, string> = { name: '名称', plural: '复数名', api: 'API 名', desc: '描述', aliases: '别名', group: '分组', icon: '图标', color: '颜色', status: '状态', vis: '可见性', ds: '数据集', pk: '主键', title: '标题', edits: '允许用户编辑',
  aName: '正向名称', bName: '反向名称', card: '基数', kind: '实现方式', fk: '外键属性', join: '连接表', via: '中间对象', method: '识别方式', conf: '置信度', who: '谁能执行', params: '参数', rules: '规则', base: '基础类型', rule: '规则', types: '包含的类型', impl: '实现的类型',
  col: '对应列', unit: '单位', vt: '值类型', shared: '共享属性', sample: '样例', dec: '小数位', a: '起点类型', b: '终点类型', checked: '已核对', origin: '来源' };
const SKIP = new Set(['id', 'props', 'origin']);
type Row = { k: string; a: string; b: string; tag?: '新增' | '已删除' | '已修改' };
function show(k: string, v: unknown, s: Snap, t?: OType): string {
  if (v == null || v === '') return '空';
  if ((k === 'pk' || k === 'title') && t) return propName(t, String(v));
  if (k === 'group') return s.groups.find(g => g.id === v)?.name || String(v);
  if (k === 'a' || k === 'b' || k === 'via') return s.types.find(x => x.id === v)?.name || String(v);
  if (k === 'params') return (v as OAction['params']).map(p => `${p.name}（${p.base}）`).join('、') || '空';
  if (k === 'rules') return (v as OAction['rules']).map(r => r.op + (s.types.find(x => x.id === r.type)?.name || r.type)).join('、') || '空';
  if (k === 'types' || k === 'impl') return (v as string[]).map(id => s.types.find(x => x.id === id)?.name || id).join('、') || '空';
  if (Array.isArray(v)) return v.map(x => typeof x === 'object' ? JSON.stringify(x) : String(x)).join('、') || '空';
  if (typeof v === 'boolean') return v ? '是' : '否';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}
function rowsOf(a: Record<string, unknown> | undefined, b: Record<string, unknown> | undefined, s: Snap, t?: OType): Row[] {
  const keys = [...new Set([...Object.keys(a || {}), ...Object.keys(b || {})])].filter(k => !SKIP.has(k));
  return keys.filter(k => JSON.stringify(a?.[k] ?? null) !== JSON.stringify(b?.[k] ?? null)).map(k => ({ k: FIELD[k] || k, a: a ? show(k, a[k], s, t) : '', b: b ? show(k, b[k], s, t) : '' }));
}
/** 一项改动的字段对比，分「基本信息」和「属性」两节 */
export function fieldDiff(c: Change, s: Snap): { sec: string; rows: Row[] }[] {
  const A = c.before as unknown as Record<string, unknown> | undefined, B = c.after as unknown as Record<string, unknown> | undefined;
  if (c.op === '删除') return [{ sec: '基本信息', rows: [{ k: '整个资源', a: c.name, b: '', tag: '已删除' }] }];
  const t = c.kind === 'types' ? (B || A) as unknown as OType : undefined;
  const out = [{ sec: '基本信息', rows: rowsOf(A, B, s, t) }];
  if (c.kind === 'types') {
    const pa = (A?.props as OProp[] | undefined) || [], pb = (B?.props as OProp[] | undefined) || []; const rows: Row[] = [];
    pb.filter(p => !pa.some(q => q.id === p.id)).forEach(p => rows.push({ k: p.name, a: '', b: `${p.base}${p.col ? ' · ' + p.col : ''}`, tag: '新增' }));
    pa.filter(p => !pb.some(q => q.id === p.id)).forEach(p => rows.push({ k: p.name, a: `${p.base}${p.col ? ' · ' + p.col : ''}`, b: '', tag: '已删除' }));
    pb.forEach(p => { const q = pa.find(x => x.id === p.id); if (!q) return; rowsOf(q as unknown as Record<string, unknown>, p as unknown as Record<string, unknown>, s).forEach(r => rows.push({ k: `${p.name} · ${r.k}`, a: r.a, b: r.b, tag: '已修改' })); });
    if (rows.length) out.push({ sec: '属性', rows });
  }
  return out.filter(x => x.rows.length);
}
function DiffView({ c, s }: { c: Change; s: Snap }) {
  const secs = fieldDiff(c, s);
  if (!secs.length) return <p className="og-pr-none">没有看得见的字段变化。</p>;
  return <div className="og-pr-diff">{secs.map(x => <div key={x.sec}><div className="og-pr-dsec"><span>{x.sec}</span><em>{x.rows.length} 处</em></div>
    {x.rows.map((r, i) => <div key={i} className="og-pr-drow"><span className="k">{r.k}</span>
      {r.tag === '新增' ? <><Pill kind="ok">新增</Pill><ins>{r.b}</ins></> : r.tag === '已删除' ? <><Pill kind="bad">已删除</Pill>{r.a !== c.name && <del>{r.a}</del>}</> :
        <><del>{r.a}</del><Icon name="ArrowRight" size={12} /><ins>{r.b}</ins></>}</div>)}</div>)}</div>;
}

// ---------- 提案列表 ----------
const TABS: [string, string, (b: Branch) => boolean][] = [
  ['mine', '我发起的', b => b.by === ME || (b.prop?.by === ME)],
  ['assigned', '分配给我', b => b.state === 'review' && !!b.prop?.reviewers.includes(ME)],
  ['review', '审阅中', b => b.state === 'review'],
  ['merged', '已合并', b => b.state === 'merged'],
  ['closed', '已关闭', b => b.state === 'closed'],
];
export function ProposalList({ go }: { go: Go }) {
  const app = useApp(); const { m } = useOm();
  const tab = app.params.get('pt') || 'review'; const [q, setQ] = useState(''); const [sort, setSort] = useState<'new' | 'old'>('new');
  const f = TABS.find(x => x[0] === tab) || TABS[2]; const k = q.trim().toLowerCase();
  const rows = m.branches.filter(f[2]).filter(b => !k || (b.prop?.title || b.name).toLowerCase().includes(k) || b.name.toLowerCase().includes(k));
  const list = sort === 'new' ? rows : [...rows].reverse();
  const open = m.branches.filter(b => b.state === 'open');
  return <div className="og-om-list og-pr-list">
    <div className="og-pr-tabs" role="tablist" aria-label="提案分类">{TABS.map(([id, n, fn]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => app.query({ pt: id })}>{n}<em>{m.branches.filter(fn).length}</em></button>)}</div>
    <section className="og-pr-card">
      <div className="og-pr-card-h"><h3>提案</h3><span className="grow" />
        <label className="og-om-filter"><Icon name="Search" size={14} /><input aria-label="搜索提案" placeholder="搜索提案…" value={q} onChange={e => setQ(e.target.value)} /></label>
        <select aria-label="排序" value={sort} onChange={e => setSort(e.target.value as 'new' | 'old')}><option value="new">排序：最近创建</option><option value="old">排序：最早创建</option></select></div>
      {list.length ? <ul className="og-pr-rows">{list.map(b => { const st = propStatus(b); const n = diff(b.base, b.snap).length;
        return <li key={b.id}><button type="button" onClick={() => go('p:' + b.id)}><Icon name="GitPullRequest" size={15} />
          <span className="grow"><b>{b.prop ? '提案：' + b.prop.title : '分支：' + b.name}</b><small>分支「{b.name}」· {b.prop?.by || b.by} 创建于 {b.prop?.at || b.at} · {n} 项改动{b.ai ? ' · AI 起草' : ''}</small></span>
          <Pill kind={st[1]}>{st[0]}</Pill></button></li>; })}</ul>
        : <div className="og-pr-empty"><Icon name="GitPullRequest" size={30} /><b>这里还没有提案</b><span>{tab === 'assigned' ? '别人请你审阅的提案会出现在这里。' : '新建分支、改完保存后，在分支上发起提案。'}</span></div>}
    </section>
    {open.length > 0 && tab !== 'merged' && tab !== 'closed' && <section className="og-pr-card"><div className="og-pr-card-h"><h3>编辑中的分支</h3><em className="num">{open.length}</em><span className="sub">还没发起提案</span></div>
      <ul className="og-pr-rows">{open.map(b => <li key={b.id}><button type="button" onClick={() => go('p:' + b.id)}><Icon name="GitBranch" size={15} /><span className="grow"><b>{b.name}</b><small>{b.by} 创建于 {b.at} · 已保存 {diff(b.base, b.snap).length} 项改动</small></span><Pill kind="live">编辑中</Pill></button></li>)}</ul></section>}
  </div>;
}

// ---------- 提案页左栏 ----------
export const PVIEWS: [string, string, string][] = [['overview', '概览', 'LayoutGrid'], ['preview', '预览状态', 'ScanSearch'], ['review', '审阅改动', 'PenLine'], ['log', '变更日志', 'History']];
export function ProposalNav({ id, go }: { id: string; go: Go }) {
  const app = useApp(); const { m, edit } = useOm(); const b = m.branches.find(x => x.id === id); const pv = app.params.get('pv') || 'overview';
  if (!b) return null; const st = propStatus(b); const n = diff(b.base, b.snap).length;
  return <>
    <button type="button" className="og-pr-back" onClick={() => go('proposals')}><Icon name="ArrowLeft" size={14} /><span>全部提案</span></button>
    <div className="og-pr-navh"><div className="grow"><b>{b.prop ? '提案：' + b.prop.title : '分支：' + b.name}</b><small>{n} 项改动 <Pill kind={st[1]}>{st[0]}</Pill></small></div>
      {(b.state === 'open' || b.state === 'review') && <button type="button" className="og-pr-trash" aria-label="关闭分支" title="关闭这个分支和提案" onClick={() => { if (window.confirm(`关闭分支「${b.name}」？分支上的改动不会进主干。`)) { edit(x => { const bb = x.branches.find(y => y.id === id); if (bb) ops.close(x, bb); }); go('proposals'); } }}><Icon name="Trash2" size={15} /></button>}</div>
    {PVIEWS.map(([k, name, i]) => <button key={k} type="button" className={pv === k ? 'on' : ''} onClick={() => go('p:' + id, { pv: k })}><Icon name={i} size={15} /><span>{name}</span>{k === 'review' && b.state === 'review' && <i className="num">{diff(b.base, b.snap).filter(c => b.prop?.verdict[c.key] !== 'ok').length || ''}</i>}</button>)}
    <div className="grow" />
    <div className="og-pr-help"><Icon name="CircleAlert" size={14} /><span>不知道下一步做什么？在分支上改好、保存，发起提案；审阅人逐项批准后合并进主干。</span></div>
  </>;
}

// ---------- 提案页 ----------
export function ProposalView({ id, go }: { id: string; go: Go }) {
  const app = useApp(); const { m } = useOm(); const b = m.branches.find(x => x.id === id); const pv = app.params.get('pv') || 'overview';
  if (!b) return <div className="og-om-list"><h2>没有这个提案</h2><Button onClick={() => go('proposals')}>回到提案</Button></div>;
  return <div className="og-pr-wrap"><div className="og-pr">{pv === 'review' ? <ReviewView b={b} go={go} /> : pv === 'preview' ? <PreviewView b={b} go={go} /> : pv === 'log' ? <LogView b={b} /> : <Overview b={b} go={go} />}</div><CommentRail b={b} /></div>;
}

/** 右侧评论栏（照 Foundry 提案页右边的 Comments）：收起时是一条竖排的「评论」，展开后看全部评论、写评论，可以针对某一项改动 */
export const COMMENT_EVT = 'og-pr-comment';
function CommentRail({ b }: { b: Branch }) {
  const upd = useUpd(b.id); const [open, setOpen] = useState(false); const [note, setNote] = useState(''); const [key, setKey] = useState('');
  const cs = diff(b.base, b.snap);
  useEffect(() => { const f = (e: Event) => { setKey((e as CustomEvent<string>).detail || ''); setOpen(true); }; window.addEventListener(COMMENT_EVT, f); return () => window.removeEventListener(COMMENT_EVT, f); }, []);
  const notes = (b.prop?.notes || []).filter(n => !/^(批准|驳回)：/.test(n.text));
  if (!open) return <button type="button" className="og-pr-rail" aria-label="打开评论" onClick={() => setOpen(true)}><Icon name="ClipboardList" size={14} /><span>评论</span>{notes.length > 0 && <em>{notes.length}</em>}</button>;
  return <aside className="og-pr-comments" aria-label="评论">
    <div className="og-pr-comments-h"><b>评论</b><em className="num">{notes.length}</em><span className="grow" /><button type="button" className="og-pr-ib" aria-label="收起评论" onClick={() => setOpen(false)}><Icon name="CircleX" size={15} /></button></div>
    <ul>{notes.map((n, i) => <li key={i}><div className="og-pr-cmh"><Avatar who={n.who} /><b>{n.who}</b><span className="sub">{n.at}</span></div>{n.key && <div className="og-pr-cmk">关于：{cs.find(c => c.key === n.key)?.name || n.key}</div>}<p>{n.text}</p></li>)}
      {!notes.length && <li className="og-pr-none">还没有评论。</li>}</ul>
    {b.prop ? <div className="og-pr-cmform"><select aria-label="评论针对" value={key} onChange={e => setKey(e.target.value)}><option value="">整个提案</option>{cs.map(c => <option key={c.key} value={c.key}>{c.name}</option>)}</select>
      <textarea aria-label="评论内容" rows={3} value={note} placeholder="写评论…" onChange={e => setNote(e.target.value)} />
      <Button primary disabled={!note.trim()} onClick={() => { upd(bb => { bb.prop!.notes.push({ who: ME, at: now(), text: note.trim(), ...(key ? { key } : {}) }); }); setNote(''); }}>发表评论</Button></div>
      : <p className="sub og-pr-cmform">发起提案后可以评论。</p>}
  </aside>;
}

function useUpd(id: string) { const { edit } = useOm(); return (fn: (b: Branch, m: Parameters<Parameters<typeof edit>[0]>[0]) => void) => edit(x => { const bb = x.branches.find(y => y.id === id); if (bb) fn(bb, x); }); }

function Header({ b, go }: { b: Branch; go: Go }) {
  const app = useApp(); const { m } = useOm(); const upd = useUpd(b.id);
  const cs = diff(b.base, b.snap); const v = b.prop?.verdict || {}; const nOk = cs.filter(c => v[c.key] === 'ok').length;
  const blk = b.state === 'review' ? ops.blockers(m, b) : []; const behind = (b.state === 'open' || b.state === 'review') ? diff(b.base, m.main).length : 0;
  const steps: [string, string, boolean][] = [['已准备', b.prop ? `${b.prop.at} 发起` : '还没发起提案', !!b.prop || b.state === 'merged'], ['已审阅', `${nOk} / ${cs.length} 项已批准`, b.state === 'merged' || (cs.length > 0 && nOk === cs.length)], ['合并提案', b.state === 'merged' ? '已进主干' : blk.length ? blk[0] : b.state === 'review' ? '可以合并' : '审阅通过后', b.state === 'merged']];
  const cur = steps.findIndex(x => !x[2]);
  return <section className="og-pr-head">
    <div className="grow">
      <h2>{b.prop ? '提案：' : '分支：'}{b.prop?.title || b.name} <span className="og-pr-brn"><Icon name="GitBranch" size={14} />{b.name}</span></h2>
      <p className={b.prop?.desc ? '' : 'sub'}>{b.prop?.desc || '还没有说明'}</p>
      {b.prop?.ai && <div className="og-om-ainote"><p className="og-om-order"><Icon name="ArrowRight" size={13} />AI 起草顺序（按外键）：{b.prop.ai.order.join(' → ')}</p>
        {b.prop.ai.issues.map(x => <p key={x} className="og-om-msg warn"><Icon name="TriangleAlert" size={13} />校验：{x}</p>)}</div>}
      <div className="og-pr-meta"><Avatar who={b.prop?.by || b.by} /><span>{b.prop?.by || b.by} 创建于 {b.prop?.at || b.at}</span><span className="sub">· 基于主干（开分支时的版本）{behind > 0 && <b className="og-pr-behind"> · 主干之后又有 {behind} 处改动</b>}</span></div>
      <div className="og-pr-acts">
        {b.state === 'review' && <Button primary disabled={blk.length > 0} onClick={() => { let ok = false; upd((bb, x) => { ok = !!ops.merge(x, bb); }); if (ok) { app.toast('已合并进主干'); go('home'); } }}><Icon name="GitPullRequest" size={14} />合并进主干</Button>}
        {b.state === 'review' && <Button onClick={() => upd((bb, x) => ops.reopen(x, bb))}>退回修改</Button>}
        {b.state === 'open' && <Button onClick={() => { upd((_, x) => { x.cur = b.id; }); go('types'); }}><Icon name="Pencil" size={14} />在这个分支上编辑</Button>}
        {behind > 0 && b.state === 'open' && <Button onClick={() => { const r: { v: true | string[] } = { v: [] }; upd((bb, x) => { r.v = ops.rebase(x, bb); }); app.toast(r.v === true ? '已从主干更新：分支现在基于最新的主干' : '有冲突，先在「审阅改动」里选保留哪边，或先发提案'); }}><Icon name="ArrowRight" size={14} />从主干更新</Button>}
        <Button onClick={() => { navigator.clipboard?.writeText(location.href).catch(() => undefined); app.toast('已复制提案链接'); }}><Icon name="Share2" size={14} />复制链接</Button>
      </div>
    </div>
    <ol className="og-pr-steps" aria-label="提案进度">{steps.map(([n, sub, done], i) => <li key={n} className={done ? 'done' : i === cur ? 'on' : ''}><span className="no">{i + 1}</span><span className="grow"><b>{n}</b><small>{sub}</small></span>{done && <Icon name="CircleCheck" size={16} />}</li>)}</ol>
  </section>;
}

function Overview({ b, go }: { b: Branch; go: Go }) {
  const { edit } = useOm(); const upd = useUpd(b.id); const [open, setOpen] = useState<string | null>(null); const [pick, setPick] = useState(false);
  const cs = diff(b.base, b.snap); const v = b.prop?.verdict || {}; const unsaved = diff(b.snap, b.work).length;
  const todo = cs.filter(c => v[c.key] === 'no' || check(b.snap, c).err.length > 0);
  const reviewers = b.prop?.reviewers || []; const suggest = REVIEWERS.filter(r => !reviewers.includes(r)).slice(0, 1);
  const approvedBy = (r: string) => (b.prop?.notes || []).some(n => n.who === r && n.text.startsWith('批准'));
  const authors = [...new Set([b.prop?.by || b.by])];
  return <>
    <Header b={b} go={go} />
    {b.state === 'open' && <Propose b={b} unsaved={unsaved} n={cs.length} />}
    <div className="og-pr-two">
      <section className="og-pr-card"><div className="og-pr-card-h"><h3>任务 <span className="sub">{todo.length} / {cs.length}</span></h3><span className="sub">需要处理的改动</span></div>
        {todo.length ? <ul className="og-pr-rows">{todo.map(c => <li key={c.key}><button type="button" onClick={() => go('p:' + b.id, { pv: 'review' })}><Icon name={KIND_ICON[c.kind]} size={15} /><span className="grow"><b>{c.name}</b><small>{v[c.key] === 'no' ? '被驳回，需要在分支上改' : '没通过检查'}</small></span><Pill kind="bad">{v[c.key] === 'no' ? '已驳回' : '有错误'}</Pill></button></li>)}</ul>
          : <div className="og-pr-empty sm"><Icon name="ScanSearch" size={28} /><b>没有要处理的</b><span>被驳回或没通过检查的改动会出现在这里</span></div>}
        <div className="og-pr-foot"><button type="button" className="og-om-link" onClick={() => go('p:' + b.id, { pv: 'review' })}>全部改动</button></div></section>
      <section className="og-pr-card"><div className="og-pr-card-h"><h3>审阅人 <span className="sub">（{reviewers.length}）</span></h3><span className="sub">审阅这个提案的人</span></div>
        {b.state === 'review' && suggest.length > 0 && <div className="og-pr-suggest"><span>{suggest.length} 位推荐的审阅人：{suggest.join('、')}</span><button type="button" className="og-om-link" onClick={() => upd(bb => { bb.prop!.reviewers.push(...suggest); })}>添加</button></div>}
        {reviewers.length ? <ul className="og-pr-rows">{reviewers.map(r => <li key={r}><div className="og-pr-rv"><Avatar who={r} /><span className="grow">{r}</span><Pill kind={approvedBy(r) ? 'ok' : 'gray'}>{approvedBy(r) ? '已审阅' : '待审阅'}</Pill></div></li>)}</ul>
          : <div className="og-pr-empty sm"><Icon name="User" size={28} /><b>还没有审阅人</b><span>{b.state === 'open' ? '发起提案时选审阅人' : '指派要审阅这个提案的人'}</span></div>}
        {b.state === 'review' && <div className="og-pr-foot">{pick ? <span className="og-pr-pick">{REVIEWERS.filter(r => !reviewers.includes(r)).map(r => <button key={r} type="button" className="og-om-gchip" onClick={() => { upd(bb => { bb.prop!.reviewers.push(r); bb.prop!.notes.push({ who: ME, at: now(), text: '指派审阅人：' + r }); }); setPick(false); }}>{r}</button>)}<button type="button" className="og-om-link" onClick={() => setPick(false)}>取消</button></span>
          : <button type="button" className="og-om-link" onClick={() => setPick(true)}><Icon name="Plus" size={13} />指派审阅人</button>}</div>}
      </section>
    </div>
    <section className="og-pr-card"><div className="og-pr-card-h"><h3>本分支上的本体改动</h3><em className="num">{cs.length}</em></div>
      {authors.map(a => <div key={a} className="og-pr-author"><div className="og-pr-author-h"><Avatar who={a} /><b>{a}</b><span className="grow" /><span className="sub">{b.at}</span></div>
        <ul className="og-pr-chlist">{cs.map(c => <li key={c.key}>
          <div className="og-pr-ch"><Icon name={KIND_ICON[c.kind]} size={15} /><span className="grow"><b>{c.name}</b><small>{KIND_CN[c.kind]}</small></span>
            {b.prop && v[c.key] && <Pill kind={v[c.key] === 'ok' ? 'ok' : 'bad'}>{v[c.key] === 'ok' ? '已批准' : '已驳回'}</Pill>}<Pill kind={OP_TAG[c.op][1]}>{OP_TAG[c.op][0]}</Pill>
            {c.op !== '删除' && <button type="button" className="og-pr-ib" aria-label={'打开 ' + c.name} title="打开这个资源" onClick={() => { edit(x => { x.cur = b.id; }); go(goRes(c)); }}><Icon name="ExternalLink" size={14} /></button>}
            {b.state === 'open' && <button type="button" className="og-pr-ib" aria-label={'撤销改动 ' + c.name} title="从分支上撤销这项改动" onClick={() => upd((bb, x) => ops.revert(x, bb, c.key))}><Icon name="Trash2" size={14} /></button>}
            <button type="button" className={'og-pr-ib' + (open === c.key ? ' on' : '')} aria-label={'展开 ' + c.name} aria-expanded={open === c.key} onClick={() => setOpen(open === c.key ? null : c.key)}><Icon name="ChevronDown" size={14} /></button></div>
          {open === c.key && <DiffView c={c} s={c.op === '删除' ? b.base : b.snap} />}</li>)}
          {!cs.length && <li className="og-pr-none">分支上还没有保存的改动。</li>}</ul></div>)}
    </section>
  </>;
}

function Propose({ b, unsaved, n }: { b: Branch; unsaved: number; n: number }) {
  const { edit } = useOm(); const [title, setTitle] = useState(''); const [desc, setDesc] = useState(''); const [rv, setRv] = useState<string[]>([REVIEWERS[0]]);
  return <section className="og-pr-card og-pr-propose"><div className="og-pr-card-h"><h3>发起提案</h3><span className="sub">请别人审阅这个分支上的改动，通过后合并进主干</span></div>
    {unsaved > 0 && <p className="og-om-msg warn"><Icon name="TriangleAlert" size={13} />还有 {unsaved} 处未保存的编辑，不会进入提案。先在底部保存。</p>}
    {!n ? <p className="sub">分支上还没有保存的改动。点「在这个分支上编辑」去改。</p> : <div className="og-om-form og-om-narrow">
      <label>标题<input value={title} placeholder={b.name} onChange={e => setTitle(e.target.value)} /></label>
      <label>说明<textarea rows={2} value={desc} placeholder="改了什么、为什么改" onChange={e => setDesc(e.target.value)} /></label>
      <div>审阅人<div className="og-om-chips">{REVIEWERS.map(r => <label key={r} className="og-om-check"><input type="checkbox" checked={rv.includes(r)} onChange={e => setRv(e.target.checked ? [...rv, r] : rv.filter(x => x !== r))} />{r}</label>)}</div></div>
      <div><Button primary disabled={!rv.length} onClick={() => edit(x => { x.cur = b.id; ops.propose(x, title || b.name, desc, rv); })}>发起提案</Button></div></div>}
  </section>;
}

/** 任务标题里的一句话摘要：第一处字段变化的「旧 → 新」，其余算个数 */
function Summary({ c, s }: { c: Change; s: Snap }) {
  const rows = fieldDiff(c, s).flatMap(x => x.rows); const r = rows[0];
  if (!r || c.op !== '修改') return null;
  return <span className="og-pr-sum"><span className="k">{r.k}</span>{r.tag === '新增' ? <ins>{r.b}</ins> : r.tag === '已删除' ? <del>{r.a}</del> : <><del>{r.a}</del><ins>{r.b}</ins></>}{rows.length > 1 && <em>等 {rows.length} 处</em>}</span>;
}
/** 邀请审阅人（照 Foundry 的 Invite reviewers） */
function InviteMenu({ b }: { b: Branch }) {
  const upd = useUpd(b.id); const [open, setOpen] = useState(false); const rest = REVIEWERS.filter(r => !b.prop?.reviewers.includes(r));
  return <span className="og-om-menu"><Button onClick={() => setOpen(!open)}><Icon name="Plus" size={14} />邀请审阅人<Icon name="ChevronDown" size={13} /></Button>
    {open && <div className="og-om-pop right" role="menu">{rest.length ? rest.map(r => <button key={r} type="button" role="menuitem" onClick={() => { upd(bb => { bb.prop!.reviewers.push(r); bb.prop!.notes.push({ who: ME, at: now(), text: '指派审阅人：' + r }); }); setOpen(false); }}><Avatar who={r} /><span>{r}</span></button>) : <div className="og-om-none">审阅人都已邀请</div>}</div>}</span>;
}

function ReviewView({ b, go }: { b: Branch; go: Go }) {
  const { m } = useOm(); const upd = useUpd(b.id); const [fold, setFold] = useState<Record<string, boolean>>({});
  const cs = diff(b.base, b.snap); const v = b.prop?.verdict || {}; const cf = b.state === 'review' ? conflicts(m, b) : [];
  const ok = (c: Change) => { const t = c.kind === 'types' ? c.after as OType | undefined : undefined; return !(t && t.origin === 'AI 起草' && !t.checked) && !check(b.snap, c).err.length; };
  const set = (keys: string[], to: 'ok' | 'no') => upd(bb => { keys.forEach(k => { bb.prop!.verdict[k] = to; bb.prop!.notes.push({ who: ME, at: now(), text: (to === 'ok' ? '批准：' : '驳回：') + (cs.find(c => c.key === k)?.name || k), key: k }); }); });
  const live = b.state === 'review';
  return <>
    <section className="og-pr-card"><div className="og-pr-card-h"><h3>审阅改动</h3><span className="sub">{live ? '逐项看前后对比，再批准或驳回' : b.state === 'open' ? '发起提案后才能审阅' : '这个提案已经结束'}</span><span className="grow" />
      {live && <><InviteMenu b={b} />
        <button type="button" className="og-pr-reject" onClick={() => set(cs.filter(c => v[c.key] !== 'no').map(c => c.key), 'no')}><Icon name="CircleX" size={14} />驳回全部</button>
        <button type="button" className="og-pr-approve" onClick={() => set(cs.filter(c => v[c.key] !== 'ok' && ok(c)).map(c => c.key), 'ok')}><Icon name="Check" size={14} />批准全部</button></>}</div>
      <p className="og-pr-hint">{live ? '可以由你审阅的改动' : '改动'}（{cs.length}）{live && <span className="sub"> · 已批准 {cs.filter(c => v[c.key] === 'ok').length}，已驳回 {cs.filter(c => v[c.key] === 'no').length}</span>}</p>
      <ul className="og-pr-tasks">{cs.map(c => { const t = c.kind === 'types' ? c.after as OType | undefined : undefined; const r = check(c.op === '删除' ? b.base : b.snap, c); const folded = fold[c.key];
        return <li key={c.key} className={'og-pr-task ' + (v[c.key] || '')}>
          <div className="og-pr-task-h">{v[c.key] ? <Pill kind={v[c.key] === 'ok' ? 'ok' : 'bad'}>{v[c.key] === 'ok' ? '已批准' : '已驳回'}</Pill> : <Pill kind="gray">待审阅</Pill>}
            <Icon name={KIND_ICON[c.kind]} size={15} /><b>{c.name}</b><Pill kind={OP_TAG[c.op][1]}>{OP_TAG[c.op][0]}</Pill><span className="sub">{KIND_CN[c.kind]}</span><Summary c={c} s={c.op === '删除' ? b.base : b.snap} /><span className="grow" />
            {live && <span className="og-pr-your">你的审阅：<Button disabled={!ok(c) || v[c.key] === 'ok'} onClick={() => set([c.key], 'ok')}>批准</Button><Button disabled={v[c.key] === 'no'} onClick={() => set([c.key], 'no')}>驳回</Button></span>}
            <button type="button" className="og-pr-cm" title="评论这一项" aria-label={'评论 ' + c.name} onClick={() => window.dispatchEvent(new CustomEvent(COMMENT_EVT, { detail: c.key }))}><Icon name="ClipboardList" size={13} />{(b.prop?.notes || []).filter(n => n.key === c.key && !/^(批准|驳回)：/.test(n.text)).length}</button>
            <button type="button" className={'og-pr-ib' + (folded ? '' : ' on')} aria-label={'收起 ' + c.name} onClick={() => setFold({ ...fold, [c.key]: !folded })}><Icon name="ChevronDown" size={14} /></button></div>
          {!folded && <DiffView c={c} s={c.op === '删除' ? b.base : b.snap} />}
          {r.err.map((e, i) => <div key={i} className="og-om-msg err"><Icon name="CircleX" size={13} />{e}</div>)}
          {r.warn.map((w, i) => <div key={i} className="og-om-msg warn"><Icon name="TriangleAlert" size={13} />{w}</div>)}
          {b.prop?.ai?.ev[c.key] && <div className="og-om-ev" aria-label="AI 证据"><b><Icon name="ListChecks" size={13} />AI 证据</b><ul>{b.prop.ai.ev[c.key].map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
          {live && t && t.origin === 'AI 起草' && !t.checked && <AiCheck b={b} t={t} />}
        </li>; })}</ul>
    </section>
    {cf.length > 0 && <section className="og-pr-card"><div className="og-pr-card-h"><h3>冲突</h3><em className="num">{cf.length}</em><span className="sub">开分支之后主干也改了这些资源，逐个选保留哪边</span></div>
      <ul className="og-pr-rows">{cf.map(k => <li key={k}><div className="og-pr-rv"><b className="grow">{cs.find(c => c.key === k)?.name || k}</b>
        {(['main', 'branch'] as const).map(w => <label key={w} className="og-om-check"><input type="radio" name={'cf' + k} checked={b.prop?.resolve[k] === w} onChange={() => upd(bb => { bb.prop!.resolve[k] = w; })} />{w === 'main' ? '保留主干的' : '用分支的'}</label>)}</div></li>)}</ul></section>}
    {live && <MergeBar b={b} go={go} />}
  </>;
}

function MergeBar({ b, go }: { b: Branch; go: Go }) {
  const app = useApp(); const { m } = useOm(); const upd = useUpd(b.id); const blk = ops.blockers(m, b);
  return <div className="og-om-mergebar">
    {blk.length ? <ul>{blk.map(x => <li key={x}><Icon name="CircleAlert" size={13} />{x}</li>)}</ul> : <span><Icon name="CircleCheck" size={14} />全部批准，可以合并。</span>}
    <span className="grow" />
    <Button onClick={() => upd((bb, x) => ops.reopen(x, bb))}>退回修改</Button>
    <Button primary disabled={blk.length > 0} onClick={() => { let ok = false; upd((bb, x) => { ok = !!ops.merge(x, bb); }); if (ok) { app.toast('已合并进主干'); go('home'); } }}>合并进主干</Button>
  </div>;
}

function PreviewView({ b, go }: { b: Branch; go: Go }) {
  const { o } = useOm(); const cs = diff(b.base, b.snap);
  const rows = cs.map(c => { const r = check(c.op === '删除' ? b.base : b.snap, c); const t = c.kind === 'types' ? (c.after || c.before) as OType : undefined;
    const idx = c.kind !== 'types' ? '不需要' : c.op === '删除' ? '合并时删除' : t?.ds ? '已就绪' : '没有数据集'; return { c, r, idx }; });
  return <>
    <Header b={b} go={go} />
    <section className="og-pr-card"><div className="og-pr-card-h"><h3>预览状态</h3><span className="sub">分支上的改动在旁边建好预览，主干照常服务；合并前先确认预览都就绪、检查都通过</span></div>
      <table className="og-om-table"><thead><tr><th>改动</th><th>预览索引</th><th>保存前检查</th><th /></tr></thead>
        <tbody>{rows.map(({ c, r, idx }) => <tr key={c.key} className="static"><td><Icon name={KIND_ICON[c.kind]} size={14} /> <b>{c.name}</b> <span className="sub">{KIND_CN[c.kind]} · {OP_TAG[c.op][0]}</span></td>
          <td><Pill kind={idx === '已就绪' ? 'ok' : idx === '没有数据集' ? 'warn' : 'gray'}>{idx}</Pill></td>
          <td>{r.err.length ? <Pill kind="bad">{r.err.length} 个错误</Pill> : r.warn.length ? <Pill kind="warn">{r.warn.length} 个警告</Pill> : <Pill kind="ok">通过</Pill>}</td>
          <td>{c.op !== '删除' && <button type="button" className="og-om-link" onClick={() => go(goRes(c))}>打开</button>}</td></tr>)}
          {!rows.length && <tr className="static"><td colSpan={4} className="sub">分支上还没有改动。</td></tr>}</tbody></table>
      <p className="sub">本体：{o.name}。预览只在这个分支里可见，合并后才进入本体总览和演示页。</p></section>
  </>;
}

function LogView({ b }: { b: Branch }) {
  const { m } = useOm(); const upd = useUpd(b.id); const [note, setNote] = useState('');
  const items = useMemo(() => [...m.hist.filter(h => h.branch === b.name).map(h => ({ at: h.at, who: h.who, text: h.text, kind: 'hist' as const })),
    ...(b.prop?.notes || []).map(n => ({ at: n.at, who: n.who, text: n.text, kind: (n.text.startsWith('批准') ? 'ok' : n.text.startsWith('驳回') ? 'no' : 'note') as 'ok' | 'no' | 'note' }))]
    .sort((x, y) => y.at.localeCompare(x.at)), [m.hist, b]);
  const icon = (k: string) => k === 'ok' ? 'CircleCheck' : k === 'no' ? 'CircleX' : k === 'note' ? 'ClipboardList' : 'GitBranch';
  return <section className="og-pr-card"><div className="og-pr-card-h"><h3>变更日志</h3><em className="num">{items.length}</em><span className="sub">这个分支上发生的事：保存、发起、审阅、评论、合并</span></div>
    <ol className="og-pr-log">{items.map((x, i) => <li key={i} className={x.kind}><span className="dot"><Icon name={icon(x.kind)} size={13} /></span><Avatar who={x.who} /><span className="grow"><b>{x.who}</b> {x.text}</span><span className="sub">{x.at}</span></li>)}</ol>
    {(b.state === 'review' || b.state === 'open') && <div className="og-om-row"><input aria-label="写评论" value={note} placeholder="写评论" onChange={e => setNote(e.target.value)} />
      <Button disabled={!note.trim() || !b.prop} onClick={() => { upd(bb => { bb.prop!.notes.push({ who: ME, at: now(), text: note.trim() }); }); setNote(''); }}>评论</Button></div>}
  </section>;
}

// ---------- 底部分支栏 ----------
export function BranchBar({ go, onNewBranch, menu }: { go: Go; onNewBranch: () => void; menu: ReactNode }) {
  const { m, b } = useOm();
  const saved = b ? diff(b.base, b.snap).length : 0; const unsaved = b ? diff(b.snap, b.work).length : m.work ? diff(m.main, m.work).length : 0;
  const behind = b && b.state === 'open' ? diff(b.base, m.main).length : 0;
  return <div className="og-pr-bar" role="region" aria-label="分支栏">
    <span className="og-pr-bar-l"><Icon name={b ? 'GitBranch' : 'ShieldCheck'} size={14} />{b ? <>分支 <b>{b.name}</b>{b.state === 'review' && ' · 审阅中，不能编辑'}{behind > 0 && ` · 落后主干 ${behind} 处`}</> : <>主干 <b>Main · v{m.ver || 1}</b> · 手动改动检查后直接保存，AI 生成的改动转成提案</>}</span>
    <span className="grow" />
    {menu}
    <span className="og-pr-bar-n" title={`已保存 ${saved} 处，未保存 ${unsaved} 处`}><Icon name="Package" size={14} />{saved + unsaved}</span>
    {b?.state === 'review' && <button type="button" className={'og-pr-bar-merge' + (ops.blockers(m, b).length ? '' : ' ready')} title={ops.blockers(m, b).length ? '还不能合并：' + ops.blockers(m, b)[0] : '可以合并'} aria-label="合并状态" onClick={() => go('p:' + b.id, { pv: 'review' })}><Icon name="GitPullRequest" size={14} /></button>}
    {b ? <button type="button" className="og-pr-bar-btn" onClick={() => go('p:' + b.id)}>{b.prop ? '查看提案' : '发起提案'}<Icon name="ExternalLink" size={13} /></button>
      : <button type="button" className="og-pr-bar-btn" onClick={onNewBranch}><Icon name="Plus" size={13} />新建分支</button>}
  </div>;
}

