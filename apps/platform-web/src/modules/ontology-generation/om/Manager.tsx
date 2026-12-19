/* 本体管理页（对照 Foundry Ontology Manager）。
   顶栏：A 搜索、B 分支、C 新建；左栏：D 发现 / 提案 / 历史，E 资源列表，F 健康问题 / 清理；主区：G 卡片区或各资源页。
   当前子页记在网址参数 om 里：home、proposals、history、types、props、shared、links、actions、groups、ifaces、vtypes、health、
   t:<类型>、l:<链接>、a:<动作>、p:<分支>。 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useApp } from '../../../context';
import { Button } from '../../../ui';
import { Icon } from './icons';
import { PageHead } from '../PageHead';
import { Pill } from '../bits';
import { fmt } from '../api';
import { useOm, ops } from './ops';
import { count, dependents, diff, KIND_CN, tName, type Kind, type OType, type Snap } from './model';
import { TypePage } from './TypePage';
import { LinkPage, ActionPage, SimplePage } from './ResPages';
import { SaveBar, BranchDialog } from './Review';
import { BranchBar, ProposalList, ProposalNav, ProposalView } from './Proposal';
import { OssieExport } from './OssieExport';
import { NewDialog, type NewKind } from './Wizards';
import { appsOf, designLint, usedTypes } from '../sem/innov';
import './om.css';

export type Go = (om: string, extra?: Record<string, string>) => void;
const NAV: [string, string, string][] = [['home', '发现', 'Compass'], ['proposals', '提案', 'GitPullRequest'], ['history', '历史', 'History']];
const RES: [Kind | 'props', string, string][] = [['types', '对象类型', 'Box'], ['props', '属性', 'List'], ['shared', '共享属性', 'Globe'], ['links', '链接类型', 'ArrowLeftRight'], ['actions', '动作类型', 'Zap'], ['groups', '分组', 'LayoutGrid'], ['ifaces', '接口', 'Waypoints'], ['vtypes', '值类型', 'Brackets']];

/** 健康问题和可以清理的资源 */
export function health(s: Snap, used?: Set<string>) {
  const issues: { level: 'bad' | 'warn'; text: string; to: string }[] = [];
  s.types.forEach(t => {
    if (t.origin === 'AI 起草' && !t.checked) issues.push({ level: 'bad', text: `「${t.name}」是 AI 起草的，主键、标题、名称还没人核对`, to: 't:' + t.id });
    if (t.title === t.pk) issues.push({ level: 'warn', text: `「${t.name}」用主键当标题，页面上只会显示编号`, to: 't:' + t.id });
    const un = t.props.filter(p => !p.col && p.base === '时间序列'); if (un.length) issues.push({ level: 'warn', text: `「${t.name}」有 ${un.length} 个时间序列属性没有对应数据列`, to: 't:' + t.id });
  });
  s.links.filter(l => l.status === '试验' && l.method === '推断').forEach(l => issues.push({ level: 'warn', text: `推断关系「${tName(s, l.a)} ${l.aName} ${tName(s, l.b)}」还在试验状态，置信度 ${l.conf ?? '—'}`, to: 'l:' + l.id }));
  const clean: { text: string; to: string }[] = [];
  s.shared.filter(x => !s.types.some(t => t.props.some(p => p.shared === x.id))).forEach(x => clean.push({ text: `共享属性「${x.name}」没有属性在用`, to: 'shared' }));
  s.vtypes.filter(x => !s.types.some(t => t.props.some(p => p.vt === x.id))).forEach(x => clean.push({ text: `值类型「${x.name}」没有属性在用`, to: 'vtypes' }));
  s.groups.filter(g => !g.types.length).forEach(g => clean.push({ text: `分组「${g.name}」是空的`, to: 'groups' }));
  // 设计规范检查（创新 I-6）：把 Foundry 文档里的反模式变成自动规则
  const lint = designLint(s, used); issues.push(...lint.issues); clean.push(...lint.clean);
  return { issues, clean };
}

export default function Manager() {
  const app = useApp();
  const { o, m, b, s, edit, ws, sem } = useOm();
  const page = app.params.get('om') || 'home';
  const go: Go = (om, extra = {}) => app.query({ om, ...extra });
  const [newKind, setNewKind] = useState<NewKind | null>(null);
  const [askBranch, setAskBranch] = useState<null | (() => void)>(null);
  const wsPages = useMemo(() => Object.values(ws.apps).filter(a => a.ontology_id === o.id).map(a => a.title), [ws.apps, o.id]);
  const used = useMemo(() => usedTypes(sem, appsOf(ws.apps, o.id)), [sem, ws.apps, o.id]);
  const h = health(s, used);

  // 记住最近看过的对象类型
  useEffect(() => { if (page.startsWith('t:')) { const id = page.slice(2); if (m.recent[0] !== id && s.types.some(t => t.id === id)) edit(x => { x.recent = [id, ...x.recent.filter(r => r !== id)].slice(0, 6); }); } }, [page]);

  /** 照 Foundry 默认：主干上可以直接改、检查后保存；分支是可选的。只有提案审阅中的分支不能改 */
  const needBranch = (then: () => void) => { if (b && b.state === 'review') { app.toast('这个分支的提案正在审阅，不能编辑。可以切回主干，或在提案里退回修改。'); return; } then(); };
  const startNew = (k: NewKind) => { if (k === 'ai') { setNewKind('ai'); return; } needBranch(() => setNewKind(k)); };

  const counts: Record<string, number> = { types: s.types.length, props: s.types.reduce((a, t) => a + t.props.length, 0), shared: s.shared.length, links: s.links.length, actions: s.actions.length, groups: s.groups.length, ifaces: s.ifaces.length, vtypes: s.vtypes.length };
  let body: ReactNode;
  if (page.startsWith('t:')) body = <TypePage id={page.slice(2)} go={go} wsPages={wsPages} onNew={startNew} needBranch={needBranch} />;
  else if (page.startsWith('l:')) body = <LinkPage id={page.slice(2)} go={go} needBranch={needBranch} />;
  else if (page.startsWith('a:')) body = <ActionPage id={page.slice(2)} go={go} needBranch={needBranch} />;
  else if (page.startsWith('p:')) body = <ProposalView id={page.slice(2)} go={go} />;
  else if (page === 'proposals') body = <ProposalList go={go} />;
  else if (page === 'history') body = <History />;
  else if (page === 'health') body = <Health h={h} go={go} />;
  else if (['types', 'props', 'shared', 'links', 'actions', 'groups', 'ifaces', 'vtypes'].includes(page)) body = <ResList kind={page as Kind | 'props'} go={go} onNew={startNew} needBranch={needBranch} />;
  else body = <Discover go={go} wsPages={wsPages} />;

  return <div className="og-page og-om-page">
    <PageHead icon="Box" title="本体管理" desc={`${o.name} · 建对象类型、属性、链接、动作；手动改动直接保存，AI 生成的改动审阅后合并`} />
    <section className="og-card og-om">
      <div className="og-om-top">
        <div className="og-om-onto"><Icon name="Boxes" size={16} /><b>{o.name}</b></div>
        <TopSearch s={s} go={go} />
        <OssieExport />
        <BranchMenu go={go} onNewBranch={() => setAskBranch(() => () => undefined)} />
        <NewMenu onPick={startNew} />
      </div>
      <div className="og-om-body">
        {page.startsWith('p:') ? <nav className="og-om-nav og-pr-nav" aria-label="提案导航"><ProposalNav id={page.slice(2)} go={go} /></nav> : <nav className="og-om-nav" aria-label="本体管理导航">
          {NAV.map(([k, n, i]) => <button key={k} type="button" className={page === k || (k === 'proposals' && page.startsWith('p:')) ? 'on' : ''} onClick={() => go(k)}><Icon name={i} size={15} /><span>{n}</span>{k === 'proposals' && m.branches.some(x => x.state === 'review') && <em className="og-om-badge">{m.branches.filter(x => x.state === 'review').length}</em>}</button>)}
          <div className="og-om-navh">资源</div>
          {RES.map(([k, n, i]) => <button key={k} type="button" className={page === k || (k === 'types' && page.startsWith('t:')) || (k === 'links' && page.startsWith('l:')) || (k === 'actions' && page.startsWith('a:')) ? 'on' : ''} onClick={() => go(k)}><Icon name={i} size={15} /><span>{n}</span><i className="num">{counts[k]}</i></button>)}
          <div className="og-om-navsep" />
          <button type="button" className={page === 'health' ? 'on' : ''} onClick={() => go('health')}><Icon name="Activity" size={15} /><span>健康问题</span>{h.issues.length > 0 && <i className="num og-om-warn">{h.issues.length}</i>}</button>
          <button type="button" className={page === 'health' ? '' : ''} onClick={() => go('health', { sec: 'clean' })}><Icon name="Sparkles" size={15} /><span>清理</span>{h.clean.length > 0 && <i className="num">{h.clean.length}</i>}</button>
        </nav>}
        <div className="og-om-main">
          <BranchBanner go={go} page0={page} onBranch={() => setAskBranch(() => () => undefined)} />
          {body}
        </div>
      </div>
      <SaveBar go={go} />
      <BranchBar go={go} onNewBranch={() => setAskBranch(() => () => undefined)} menu={<BranchMenu go={go} up onNewBranch={() => setAskBranch(() => () => undefined)} />} />
    </section>
    {askBranch && <BranchDialog onClose={() => setAskBranch(null)} onDone={name => { edit(x => { ops.branch(x, name); }); const then = askBranch; setAskBranch(null); setTimeout(then, 0); }} />}
    {newKind && <NewDialog kind={newKind} onClose={() => setNewKind(null)} go={go} />}
  </div>;
}

/** B 分支提示条 */
function BranchBanner({ go, onBranch, page0 }: { go: Go; onBranch: () => void; page0: string }) {
  const { m, b } = useOm();
  if (!b || page0.startsWith('p:')) return null; void onBranch;
  const saved = diff(b.base, b.snap).length;
  if (b.state === 'review') return <div className="og-om-banner review"><Icon name="GitPullRequest" size={15} /><span>分支「{b.name}」的提案正在审阅，审阅期间不能编辑。</span><Button onClick={() => go('p:' + b.id)}>去审阅</Button></div>;
  const behind = diff(b.base, m.main).length;
  return <div className="og-om-banner"><Icon name="GitBranch" size={15} /><span>你在分支<b>「{b.name}」</b>上{b.ai ? '（AI 起草）' : ''}，已保存 {saved} 处改动。主干在合并前不受影响。{behind > 0 && <b> 主干在你开分支后又有 {behind} 处改动，可以在提案页「从主干更新」。</b>}</span>
    <Button onClick={() => go('p:' + b.id)} disabled={!saved}>发提案</Button></div>;
}

/** A 搜索：按名称、API 名、别名找资源 */
function TopSearch({ s, go }: { s: Snap; go: Go }) {
  const [q, setQ] = useState(''); const [open, setOpen] = useState(false);
  const k = q.trim().toLowerCase();
  const hits = !k ? [] : [
    ...s.types.filter(t => [t.name, t.api, ...t.aliases].some(x => x.toLowerCase().includes(k))).map(t => ({ to: 't:' + t.id, kind: '对象类型', name: t.name, icon: t.icon })),
    ...s.types.flatMap(t => t.props.filter(p => p.name.toLowerCase().includes(k) || p.api.toLowerCase().includes(k)).map(p => ({ to: 't:' + t.id, kind: '属性 · ' + t.name, name: p.name, icon: 'List' }))),
    ...s.links.filter(l => (l.aName + l.bName).toLowerCase().includes(k)).map(l => ({ to: 'l:' + l.id, kind: '链接类型', name: `${tName(s, l.a)} ${l.aName} ${tName(s, l.b)}`, icon: 'ArrowLeftRight' })),
    ...s.actions.filter(a => (a.name + a.api).toLowerCase().includes(k)).map(a => ({ to: 'a:' + a.id, kind: '动作类型', name: a.name, icon: 'Zap' })),
  ].slice(0, 10);
  return <div className="og-om-search" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
    <Icon name="Search" size={15} /><input aria-label="搜索本体资源" placeholder="按名称、API 名、别名搜索…" value={q} onFocus={() => setOpen(true)} onChange={e => { setQ(e.target.value); setOpen(true); }}
      onKeyDown={e => { if (e.key === 'Enter' && hits[0]) { go(hits[0].to); setOpen(false); setQ(''); } }} />
    {open && k && <div className="og-om-pop" role="listbox">{hits.length ? hits.map((x, i) => <button key={i} type="button" role="option" aria-selected={false} onClick={() => { go(x.to); setOpen(false); setQ(''); }}><Icon name={x.icon} size={14} /><span>{x.name}</span><em>{x.kind}</em></button>) : <div className="og-om-none">没有匹配的资源</div>}</div>}
  </div>;
}

function useOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!open) return; const f = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); }; document.addEventListener('mousedown', f); return () => document.removeEventListener('mousedown', f); }, [open, close]);
  return ref;
}

/** B 分支切换 */
function BranchMenu({ go, onNewBranch, up }: { go: Go; onNewBranch: () => void; up?: boolean }) {
  const { m, b, edit } = useOm(); const [open, setOpen] = useState(false); const ref = useOutside(open, () => setOpen(false));
  const live = m.branches.filter(x => x.state === 'open' || x.state === 'review');
  return <div className="og-om-menu" ref={ref}>
    <button type="button" className="og-om-tbtn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="GitBranch" size={15} />{b ? b.name : 'Main · v' + (m.ver || 1)}<Icon name="ChevronDown" size={14} /></button>
    {open && <div className={'og-om-pop right' + (up ? ' up' : '')} role="menu">
      <button type="button" role="menuitem" onClick={() => { edit(x => { x.cur = 'main'; }); setOpen(false); }}><Icon name="ShieldCheck" size={14} /><span>Main（主干）· v{m.ver || 1}</span>{!b && <Icon name="Check" size={14} />}</button>
      {live.map(x => <button key={x.id} type="button" role="menuitem" onClick={() => { edit(y => { y.cur = x.id; }); setOpen(false); }}><Icon name="GitBranch" size={14} /><span>{x.name}</span><em>{x.state === 'review' ? '审阅中' : x.ai ? 'AI 起草' : ''}</em>{b?.id === x.id && <Icon name="Check" size={14} />}</button>)}
      <div className="og-om-popsep" />
      <button type="button" role="menuitem" onClick={() => { setOpen(false); onNewBranch(); }}><Icon name="Plus" size={14} /><span>新建分支</span></button>
      <button type="button" role="menuitem" onClick={() => { setOpen(false); go('proposals'); }}><Icon name="GitPullRequest" size={14} /><span>全部提案</span></button>
    </div>}
  </div>;
}

/** C 新建菜单 */
export const NEW_ITEMS: [NewKind, string, string, string][] = [
  ['types', '对象类型', 'Box', '从数据集建一类业务对象'], ['links', '链接类型', 'ArrowLeftRight', '两个对象类型之间的关系'], ['actions', '动作类型', 'Zap', '用户能对对象做的操作'],
  ['shared', '共享属性', 'Globe', '多个类型共用的属性定义'], ['groups', '分组', 'LayoutGrid', '按业务给类型分组'], ['ifaces', '接口', 'Waypoints', '几类对象共同的样子'], ['vtypes', '值类型', 'Brackets', '取值规则：枚举、正则、范围'],
];
function NewMenu({ onPick }: { onPick: (k: NewKind) => void }) {
  const [open, setOpen] = useState(false); const ref = useOutside(open, () => setOpen(false));
  return <div className="og-om-menu" ref={ref}>
    <button type="button" className="og-om-tbtn primary" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="Plus" size={15} />新建<Icon name="ChevronDown" size={14} /></button>
    {open && <div className="og-om-pop right wide" role="menu">
      {NEW_ITEMS.map(([k, n, i, d]) => <button key={k} type="button" role="menuitem" onClick={() => { setOpen(false); onPick(k); }}><Icon name={i} size={15} /><span><b>{n}</b><small>{d}</small></span></button>)}
      <div className="og-om-popsep" />
      <button type="button" role="menuitem" onClick={() => { setOpen(false); onPick('ai'); }}><Icon name="Sparkles" size={15} /><span><b>用 AI 起草</b><small>选表，大模型起草对象类型和关系；人审阅后才合并</small></span></button>
    </div>}
  </div>;
}

/** 类型卡片 */
function TypeCard({ t, go, deps, star }: { t: OType; go: Go; deps: number; star?: boolean }) {
  const { o, s } = useOm(); const g = s.groups.find(x => x.id === t.group);
  return <button type="button" className="og-om-tcard" onClick={() => go('t:' + t.id)}>
    <div className="og-om-tc-h"><span className="og-om-ticon" style={{ background: t.color }}><Icon name={t.icon} size={17} /></span><div><b>{t.name}</b><small>{fmt(count(o, t.id))} 个对象</small></div>{star && <Icon name="Star" size={15} />}</div>
    <div className="og-om-tc-m">{deps} 个依赖{t.vis === '突出' ? ' · 突出' : ''}{t.origin === 'AI 起草' ? ' · AI 起草' : ''}</div>
    <div className="og-om-tc-g">{g && <span className="og-om-gchip"><i style={{ background: g.color }} />{g.name} <em>{g.types.length}</em></span>}</div>
    <p>{t.desc || '还没有描述'}</p>
  </button>;
}

/** D 发现页 + G 卡片区 */
function Discover({ go, wsPages }: { go: Go; wsPages: string[] }) {
  const { m, s } = useOm();
  const pick = (ids: string[]) => ids.map(id => s.types.find(t => t.id === id)).filter(Boolean) as OType[];
  const recent = pick(m.recent); const fav = pick(m.fav);
  const deps = (id: string) => dependents(s, id, wsPages).length;
  const nProp = s.types.reduce((a, t) => a + t.props.length, 0);
  const SEM: [string, string, string, string][] = [
    ['对象名称', '对象类型的名称、复数名、描述、别名', s.types.length + ' 个对象类型', 'types'], ['对象的特征', '属性：名称、类型、对应哪一列', nProp + ' 个属性', 'props'],
    ['数字怎么显示', '单位、小数位、千分位（在属性里设）', s.types.reduce((a, t) => a + t.props.filter(p => p.unit || p.dec != null).length, 0) + ' 个属性设了格式', 'props'], ['取值有什么规矩', '值类型：枚举、正则、范围', s.vtypes.length + ' 个值类型', 'vtypes'],
    ['同一个概念同一口径', '共享属性：多个类型共用一个定义', s.shared.length + ' 个共享属性', 'shared'], ['和谁有关系', '链接类型：两头是谁，两个方向各叫什么', s.links.length + ' 个链接类型', 'links'],
    ['能对它做什么', '动作类型：输入什么，改哪些对象', s.actions.length + ' 个动作类型', 'actions'], ['几类东西的共同样子', '接口：规定必须有哪些属性', s.ifaces.length + ' 个接口', 'ifaces']];
  return <div className="og-om-disc">
    <Sec title="用业务的话描述数据：名称、特征、格式、规则、关系、操作" n={8} onAll={() => go('types')}><div className="og-om-sem">{SEM.map(([a, b, c, to], i) => <button key={a} type="button" onClick={() => go(to)}><b><i>{i + 1}</i>{a}</b><small>{b}</small><em>{c}</em></button>)}</div></Sec>
    <Sec title="最近看过的对象类型" n={recent.length} onAll={() => go('types')}>{recent.length ? <div className="og-om-cards">{recent.map(t => <TypeCard key={t.id} t={t} go={go} deps={deps(t.id)} />)}</div> : <p className="sub">还没有看过对象类型。</p>}</Sec>
    <Sec title="收藏的对象类型" n={fav.length} onAll={() => go('types')}>{fav.length ? <div className="og-om-cards">{fav.map(t => <TypeCard key={t.id} t={t} go={go} deps={deps(t.id)} star />)}</div> : <p className="sub">在对象类型页点星标收藏。</p>}</Sec>
    <Sec title="分组" n={s.groups.length} onAll={() => go('groups')}><div className="og-om-cards">{s.groups.map(g => <div key={g.id} className="og-om-gcard"><div className="og-om-gcard-h"><i style={{ background: g.color }} /><b>{g.name}</b><em>{g.types.length} 个类型</em></div>
      <div className="og-om-gmini">{g.types.map(id => { const t = s.types.find(x => x.id === id); return t && <button key={id} type="button" onClick={() => go('t:' + id)} style={{ borderColor: t.color }}><Icon name={t.icon} size={12} />{t.name}</button>; })}</div></div>)}</div></Sec>
  </div>;
}
function Sec({ title, n, onAll, children }: { title: string; n: number; onAll: () => void; children: ReactNode }) {
  return <section className="og-om-sec"><div className="og-om-sec-h"><h3>{title}</h3><em className="num">{n}</em><span className="grow" /><button type="button" className="og-om-link" onClick={onAll}>查看全部 →</button></div>{children}</section>;
}

/** E 资源列表 */
function ResList({ kind, go, onNew, needBranch }: { kind: Kind | 'props'; go: Go; onNew: (k: NewKind) => void; needBranch: (f: () => void) => void }) {
  const { o, s } = useOm(); const [q, setQ] = useState(''); const k = q.trim().toLowerCase();
  const title = kind === 'props' ? '属性' : KIND_CN[kind];
  const head = (cols: string[]) => <thead><tr>{cols.map(c => <th key={c}>{c}</th>)}</tr></thead>;
  const match = (...xs: string[]) => !k || xs.some(x => x.toLowerCase().includes(k));
  let table: ReactNode;
  if (kind === 'types') table = <table className="og-om-table">{head(['名称', '分组', '对象数', '属性', '状态', '来源'])}<tbody>{s.types.filter(t => match(t.name, t.api)).map(t => <tr key={t.id} onClick={() => go('t:' + t.id)} tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') go('t:' + t.id); }}>
    <td><span className="og-om-ticon sm" style={{ background: t.color }}><Icon name={t.icon} size={13} /></span><b>{t.name}</b> <code>{t.api}</code></td><td>{s.groups.find(g => g.id === t.group)?.name || '—'}</td><td className="num">{fmt(count(o, t.id))}</td><td className="num">{t.props.length}</td><td><StatusPill v={t.status} /></td><td>{t.origin === 'AI 起草' ? <Pill kind={t.checked ? 'info' : 'warn'}>AI 起草{t.checked ? '' : ' · 待核对'}</Pill> : t.origin}</td></tr>)}</tbody></table>;
  else if (kind === 'props') table = <table className="og-om-table">{head(['属性', '所属类型', '基础类型', '对应列', '状态', '标记'])}<tbody>{s.types.flatMap(t => t.props.filter(p => match(p.name, p.api, t.name)).map(p => <tr key={t.id + p.id} onClick={() => go('t:' + t.id, { ot: 'props', prop: p.id })}>
    <td><b>{p.name}</b> <code>{p.api}</code></td><td>{t.name}</td><td>{p.base}</td><td>{p.col ? <code>{p.col}</code> : <span className="sub">用户或动作填写</span>}</td><td><StatusPill v={p.status} /></td><td>{t.pk === p.id && <Pill kind="info">主键</Pill>}{t.title === p.id && <Pill kind="ok">标题</Pill>}{p.shared && <Pill>共享</Pill>}</td></tr>))}</tbody></table>;
  else if (kind === 'links') table = <table className="og-om-table">{head(['关系', '反方向', '实现方式', '基数', '状态', '识别方式'])}<tbody>{s.links.filter(l => match(l.aName, l.bName, tName(s, l.a), tName(s, l.b))).map(l => <tr key={l.id} onClick={() => go('l:' + l.id)}>
    <td><b>{tName(s, l.a)}</b> → {l.aName} → <b>{tName(s, l.b)}</b></td><td>{tName(s, l.b)} → {l.bName}</td><td>{l.kind}</td><td>{l.card}</td><td><StatusPill v={l.status} /></td><td>{l.method}{l.conf != null && <span className="sub"> · 置信度 {l.conf}</span>}</td></tr>)}</tbody></table>;
  else if (kind === 'actions') table = <table className="og-om-table">{head(['名称', '规则', '参数', '谁能执行', '状态'])}<tbody>{s.actions.filter(a => match(a.name, a.api)).map(a => <tr key={a.id} onClick={() => go('a:' + a.id)}>
    <td><b>{a.name}</b> <code>{a.api}</code></td><td>{a.rules.map(r => r.op + tName(s, r.type)).join('、')}</td><td>{a.params.map(p => p.name).join('、')}</td><td>{a.who}</td><td><StatusPill v={a.status} /></td></tr>)}</tbody></table>;
  else table = <SimplePage kind={kind} filter={k} needBranch={needBranch} />;
  return <div className="og-om-list">
    <div className="og-om-list-h"><h2>{title}</h2><em className="num">{kind === 'props' ? s.types.reduce((a, t) => a + t.props.length, 0) : (s[kind] as unknown[]).length}</em><span className="grow" />
      <label className="og-om-filter"><Icon name="Filter" size={14} /><input aria-label={'筛选' + title} placeholder="筛选" value={q} onChange={e => setQ(e.target.value)} /></label>
      {kind !== 'props' && <Button primary onClick={() => onNew(kind)}>新建{title}</Button>}</div>
    {table}
  </div>;
}
export const StatusPill = ({ v }: { v: string }) => <Pill kind={v === '启用' ? 'ok' : v === '试验' ? 'warn' : 'gray'}>{v}</Pill>;

function History() {
  const { m } = useOm();
  return <div className="og-om-list"><div className="og-om-list-h"><h2>历史</h2><em className="num">{m.hist.length}</em></div>
    <table className="og-om-table"><thead><tr><th>时间</th><th>谁</th><th>分支</th><th>做了什么</th></tr></thead><tbody>{m.hist.map((x, i) => <tr key={i} className="static"><td className="num">{x.at}</td><td>{x.who}</td><td>{x.branch === 'main' ? 'Main' : x.branch}</td><td>{x.text}</td></tr>)}</tbody></table></div>;
}

function Health({ h, go }: { h: ReturnType<typeof health>; go: Go }) {
  return <div className="og-om-list">
    <div className="og-om-list-h"><h2>健康问题</h2><em className="num">{h.issues.length}</em></div>
    {h.issues.length ? <ul className="og-om-issues">{h.issues.map((x, i) => <li key={i}><Pill kind={x.level}>{x.level === 'bad' ? '要处理' : '建议'}</Pill><span>{x.text}</span><button type="button" className="og-om-link" onClick={() => go(x.to)}>去看 →</button></li>)}</ul> : <p className="sub">没有发现问题。</p>}
    <div className="og-om-list-h" id="clean"><h2>清理</h2><em className="num">{h.clean.length}</em></div>
    {h.clean.length ? <ul className="og-om-issues">{h.clean.map((x, i) => <li key={i}><Pill>可清理</Pill><span>{x.text}</span><button type="button" className="og-om-link" onClick={() => go(x.to)}>去看 →</button></li>)}</ul> : <p className="sub">没有没人用的资源。</p>}
  </div>;
}
