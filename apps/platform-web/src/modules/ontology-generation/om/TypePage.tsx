/* 对象类型页：概览（1 基本信息、2 属性、3 动作、4 链接、5 被谁用、6 数据、7 用量）、属性编辑器、数据源。
   页签记在网址参数 ot 里（ov、props、ds），属性编辑器里选中的属性记在 prop 里。 */
import { useState } from 'react';
import { useApp } from '../../../context';
import { Button, Modal } from '../../../ui';
import { Icon } from './icons';
import { Pill } from '../bits';
import { fmt } from '../api';
import { useOm, ops } from './ops';
import { aiProps, allTables, BASES, camel, COLORS, count, dependents, findTable, ICONS, propName, showNum, tName, usage, type Base, type OProp, type OType, type Snap, type Status, type Vis } from './model';
import type { Go } from './Manager';
import { StatusPill } from './Manager';
import type { NewKind } from './Wizards';
import { Objects } from './ObjectPage';

type Props = { id: string; go: Go; wsPages: string[]; onNew: (k: NewKind) => void; needBranch: (f: () => void) => void };

/** 在当前分支上改这个类型 */
function useTypeEdit(id: string) {
  const { b, edit } = useOm();
  const can = !b || b.state === 'open';
  /** ai：这次改动是 AI 生成的，在主干上保存时会转成提案 */
  const change = (fn: (t: OType, s: Snap) => void, ai = false) => edit(x => { ops.work(x, s => { const t = s.types.find(y => y.id === id); if (t) fn(t, s); }, ai ? ['types:' + id] : []); });
  return { can, change };
}

export function TypePage({ id, go, wsPages, onNew, needBranch }: Props) {
  const app = useApp(); const { o, m, s, edit } = useOm();
  const t = s.types.find(x => x.id === id);
  const tab = app.params.get('ot') || 'ov';
  const [editInfo, setEditInfo] = useState(false);
  if (!t) return <div className="og-om-list"><h2>没有这个对象类型</h2><p className="sub">它可能在别的分支上，或已经删除。</p><Button onClick={() => go('types')}>回到对象类型</Button></div>;
  const g = s.groups.find(x => x.id === t.group); const fav = m.fav.includes(id);
  return <div className="og-om-type">
    {t.origin === 'AI 起草' && !t.checked && <div className="og-om-ai"><Icon name="Sparkles" size={15} /><span>这个类型是 AI 起草的。主键、标题、名称要在提案审阅里由人核对，核对后才能批准合并。</span></div>}
    <div className="og-om-th">
      <span className="og-om-ticon lg" style={{ background: t.color }}><Icon name={t.icon} size={22} /></span>
      <div className="grow"><h2>{t.name} <button type="button" className={'og-om-star' + (fav ? ' on' : '')} aria-label={fav ? '取消收藏' : '收藏'} aria-pressed={fav} onClick={() => edit(x => { x.fav = fav ? x.fav.filter(f => f !== id) : [...x.fav, id]; })}><Icon name="Star" size={16} /></button></h2>
        <div className="sub">对象类型 · {fmt(count(o, id))} 个对象{g && <> · <span className="og-om-gchip"><i style={{ background: g.color }} />{g.name}</span></>}</div></div>
      <Button onClick={() => needBranch(() => setEditInfo(true))}>编辑基本信息</Button>
      <Button onClick={() => needBranch(() => { edit(x => { ops.work(x, w => { w.types = w.types.filter(y => y.id !== id); w.groups.forEach(g => { g.types = g.types.filter(y => y !== id); }); }); }); go('types'); })}>删除</Button>
      <Button onClick={() => app.query({ tab: '本体总览', view: 'type', om: '' })}>在本体总览中打开</Button>
    </div>
    <div className="og-om-ttabs" role="tablist" aria-label="对象类型">
      {[['ov', '概览'], ['props', '属性'], ['objs', '对象'], ['ds', '数据源']].map(([k, n]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => go('t:' + id, { ot: k })}>{n}</button>)}
    </div>
    {tab === 'props' ? <PropEditor t={t} needBranch={needBranch} /> : tab === 'objs' ? <Objects t={t} /> : tab === 'ds' ? <DataSource t={t} /> : <TypeOverview t={t} go={go} wsPages={wsPages} onNew={onNew} />}
    {editInfo && <InfoDialog t={t} onClose={() => setEditInfo(false)} />}
  </div>;
}

const N = ({ n }: { n: number }) => <span className="og-om-n" aria-hidden="true">{n}</span>;

function TypeOverview({ t, go, wsPages, onNew }: { t: OType } & Omit<Props, "id" | "needBranch">) {
  const { o, s } = useOm(); const deps = dependents(s, t.id, wsPages);
  const acts = s.actions.filter(a => a.rules.some(r => r.type === t.id));
  const links = s.links.filter(l => l.a === t.id || l.b === t.id);
  const kinds = [...new Set(deps.map(d => d.kind))]; const [dk, setDk] = useState(kinds[0]);
  const tb = findTable(t.ds); const u = usage(t.id); const max = Math.max(1, ...u);
  return <div className="og-om-ov">
    <section className="og-om-blk b1"><N n={1} /><div className="og-om-blk-h"><h3>基本信息</h3></div>
      <div className="og-om-info">
        <dl>{([['复数名', t.plural], ['描述', t.desc || '—'], ['别名', t.aliases.join('、') || '—'], ['负责人', '设备部数据组'], ['API 名', <code key="a">{t.api}</code>]] as [string, React.ReactNode][]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <dl>{([['状态', <StatusPill key="s" v={t.status} />], ['可见性', t.vis], ['索引', <Pill key="i" kind={t.ds ? 'ok' : 'gray'}>{t.ds ? '已建索引' : '没有数据集'}</Pill>], ['用户编辑', t.edits ? '允许' : '不允许'], ['ID', <code key="d">{t.id}</code>]] as [string, React.ReactNode][]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      </div></section>
    <section className="og-om-blk b2"><N n={2} /><div className="og-om-blk-h"><h3>属性</h3><em className="num">{t.props.length}</em><span className="grow" /><button type="button" className="og-om-link" onClick={() => go('t:' + t.id, { ot: 'props' })}>编辑属性 →</button></div>
      <ul className="og-om-plist">{[...t.props].sort((a, b) => +(b.id === t.title || b.id === t.pk) - +(a.id === t.title || a.id === t.pk)).map(p => <li key={p.id}><BaseIcon b={p.base} />{p.name}{p.id === t.title && <Pill kind="ok">标题</Pill>}{p.id === t.pk && <Pill kind="info">主键</Pill>}</li>)}</ul></section>
    <section className="og-om-blk b3"><N n={3} /><div className="og-om-blk-h"><h3>动作类型</h3><em className="num">{acts.length}</em><span className="grow" /><button type="button" className="og-om-link" onClick={() => onNew('actions')}>新建</button></div>
      {acts.length ? <ul className="og-om-plist">{acts.map(a => <li key={a.id}><button type="button" className="og-om-link" onClick={() => go('a:' + a.id)}><Icon name="Zap" size={13} />{a.name}</button><span className="sub">{a.rules.map(r => r.op + tName(s, r.type)).join('、')}</span></li>)}</ul> : <p className="sub">还没有动作。动作规定用户能对这类对象做什么。</p>}</section>
    <section className="og-om-blk b4"><N n={4} /><div className="og-om-blk-h"><h3>链接类型</h3><em className="num">{links.length}</em><span className="grow" /><button type="button" className="og-om-link" onClick={() => onNew('links')}>新建链接类型</button></div>
      <LinkMini t={t} s={s} go={go} /></section>
    <section className="og-om-blk b5"><N n={5} /><div className="og-om-blk-h"><h3>被谁用</h3><em className="num">{deps.length}</em></div>
      <div className="og-om-deps"><div>{kinds.map(k => <button key={k} type="button" className={dk === k ? 'on' : ''} onClick={() => setDk(k)}>{k}<i className="num">{deps.filter(d => d.kind === k).length}</i></button>)}</div>
        <ul>{deps.filter(d => d.kind === dk).map((d, i) => <li key={i}>{d.name}</li>)}</ul></div>
      <p className="sub og-om-tip">改这个类型之前先看这里：上面列出的都会受影响。</p></section>
    <section className="og-om-blk b6"><N n={6} /><div className="og-om-blk-h"><h3>数据</h3><span className="grow" /><button type="button" className="og-om-link" onClick={() => go('t:' + t.id, { ot: 'ds' })}>数据源 →</button></div>
      {tb ? <ul className="og-om-dlist"><li><Icon name="Table2" size={14} /><code>{tb.name}</code><span>{tb.cn}</span><span className="grow" /><span className="sub">{fmt(tb.rows)} 行 · 已同步 {o.updated}</span></li></ul> : <p className="sub">没有数据集：属性由用户或动作填写。</p>}</section>
    <section className="og-om-blk b7"><N n={7} /><div className="og-om-blk-h"><h3>用量</h3><span className="sub">最近 12 个月被查询次数</span></div>
      <svg className="og-om-usage" viewBox="0 0 240 90" role="img" aria-label="用量柱状图">{u.map((v, i) => <rect key={i} x={6 + i * 19.5} y={80 - v / max * 70} width="12" height={v / max * 70} rx="2" />)}<line x1="0" y1="80.5" x2="240" y2="80.5" /></svg></section>

  </div>;
}

/** 4 链接小图：只画一跳 */
function LinkMini({ t, s, go }: { t: OType; s: Snap; go: Go }) {
  const ls = s.links.filter(l => l.a === t.id || l.b === t.id);
  if (!ls.length) return <p className="sub">还没有链接类型。</p>;
  const W = 440, H = 200, cx = W / 2, cy = H / 2;
  const nb = ls.map((l, i) => { const other = l.a === t.id ? l.b : l.a; const ang = (i / ls.length) * Math.PI * 2 - Math.PI / 2; return { l, other, x: cx + Math.cos(ang) * 165, y: cy + Math.sin(ang) * 72 }; });
  return <svg className="og-om-mini" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="链接关系图">
    {nb.map(n => <g key={n.l.id}><line x1={cx} y1={cy} x2={n.x} y2={n.y} className={n.l.status === '试验' ? 'dash' : ''} /><text x={(cx + n.x) / 2} y={(cy + n.y) / 2 - 3} className="lbl">{n.l.a === t.id ? n.l.aName : n.l.bName}</text></g>)}
    <g className="center"><rect x={cx - 48} y={cy - 14} width="96" height="28" rx="6" style={{ stroke: t.color }} /><text x={cx} y={cy + 4}>{t.name}</text></g>
    {nb.map(n => { const o = s.types.find(x => x.id === n.other); return <g key={'n' + n.l.id} className="nb" onClick={() => go('t:' + n.other)} role="link" tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') go('t:' + n.other); }}><rect x={n.x - 42} y={n.y - 12} width="84" height="24" rx="6" style={{ stroke: o?.color }} /><text x={n.x} y={n.y + 4}>{o?.name || n.other}</text></g>; })}
  </svg>;
}

const BASE_ICON: Record<string, string> = { '文本': 'Quote', '整数': 'Hash', '小数': 'Hash', '布尔': 'ToggleLeft', '日期': 'Calendar', '日期时间': 'CalendarClock', '枚举': 'ListChecks', '时间序列': 'LineChart', '时长': 'Timer' };
export const BaseIcon = ({ b }: { b: string }) => <span className="og-om-bicon" title={b}><Icon name={BASE_ICON[b] || 'Quote'} size={12} /></span>;

/** 属性编辑器：上面属性表，右侧配置，下面数据预览 */
function PropEditor({ t, needBranch }: { t: OType; needBranch: (f: () => void) => void }) {
  const app = useApp(); const { s } = useOm(); const { can, change } = useTypeEdit(t.id);
  const sel = t.props.find(p => p.id === app.params.get('prop')) || t.props[0];
  const pick = (id: string) => app.query({ prop: id });
  const tb = findTable(t.ds); const mapped = tb ? tb.cols.filter(c => t.props.some(p => p.col === c[0])).length : 0;
  const setP = (fn: (p: OProp, t: OType) => void) => change(tt => { const p = tt.props.find(x => x.id === sel?.id); if (p) fn(p, tt); });
  const addProp = (col?: string, base: Base = '文本', name = '新属性') => change(tt => { let n = tt.props.length + 1; while (tt.props.some(p => p.id === 'p' + n)) n++; const id = 'p' + n;
    tt.props.push({ id, name, api: col ? camel(col) : 'newProperty' + n, base, col: col || null, status: '试验', vis: '普通', desc: '', unit: '', vt: null, shared: null, method: '手动', sample: '' }); });
  const automap = () => change(tt => { if (!tb) return; tb.cols.filter(c => !tt.props.some(p => p.col === c[0])).forEach(c => { let n = tt.props.length + 1; while (tt.props.some(p => p.id === 'p' + n)) n++;
    tt.props.push({ id: 'p' + n, name: c[2].replace(/（.*$/, '') || c[0], api: camel(c[0]), base: /int/.test(c[1]) ? '整数' : /float|double|numeric/.test(c[1]) ? '小数' : /timestamp/.test(c[1]) ? '日期时间' : /date/.test(c[1]) ? '日期' : '文本', col: c[0], status: '试验', vis: '普通', desc: '', unit: '', vt: null, shared: null, method: '手动', sample: c[3] }); }); });
  return <div className="og-om-pe">
    <div className="og-om-pe-main">
      <div className="og-om-pe-bar"><b>属性</b><em className="num">{t.props.length}</em>{tb && <span className="sub">{mapped} / {tb.cols.length} 列已映射</span>}<span className="grow" />
        <Button onClick={() => needBranch(() => addProp())} disabled={!can && false}>新建属性</Button>{tb && <Button onClick={() => needBranch(automap)} disabled={mapped === tb.cols.length}>全部自动映射</Button>}<Button onClick={() => needBranch(() => change(tt => { tt.props = aiProps(tt, tb); }, true))}><Icon name="Sparkles" size={14} />AI 补全名称、单位、格式</Button></div>
      <p className="sub og-om-tip">「全部自动映射」按规则把没映射的列变成属性；「AI 补全」让大模型补中文名、描述、单位和数字格式，补过的属性标为「大模型补全」，可以再改。</p>
      <table className="og-om-table og-om-ptable"><thead><tr><th>属性</th><th>状态</th><th>可见性</th><th>基础类型</th><th>对应列</th></tr></thead>
        <tbody>{t.props.map(p => <tr key={p.id} className={sel?.id === p.id ? 'sel' : ''} onClick={() => pick(p.id)} tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') pick(p.id); }}>
          <td><BaseIcon b={p.base} />{p.name}{t.pk === p.id && <Pill kind="info">主键</Pill>}{t.title === p.id && <Pill kind="ok">标题</Pill>}</td><td><StatusPill v={p.status} /></td><td>{p.vis}</td><td>{p.base}</td><td>{p.col ? <code>{p.col}</code> : <span className="sub">用户或动作填写</span>}</td></tr>)}</tbody></table>
      {tb && <div className="og-om-prev"><div className="og-om-pe-bar"><Icon name="Table2" size={14} /><code>{tb.name}</code><span className="sub">数据预览（样本）</span></div>
        <div className="og-om-prev-scroll"><table><thead><tr>{tb.cols.map(c => { const p = t.props.find(x => x.col === c[0]); return <th key={c[0]}><code>{c[0]}</code><small>{c[1]}</small>{p ? <span className={'og-om-map' + (p.id === sel?.id ? ' on' : '')}>{p.name}{t.pk === p.id ? ' · 主键' : ''}</span> : <span className="og-om-map none">未映射</span>}</th>; })}</tr></thead>
          <tbody><tr>{tb.cols.map(c => <td key={c[0]}>{c[3]}</td>)}</tr></tbody></table></div></div>}
    </div>
    {sel && <aside className="og-om-pe-side" aria-label="属性配置">
      <div className="og-om-pe-bar"><BaseIcon b={sel.base} /><b>{sel.name}</b><span className="grow" /><Button onClick={() => needBranch(() => change(tt => { if (tt.pk === sel.id) return; tt.props = tt.props.filter(p => p.id !== sel.id); if (tt.title === sel.id) tt.title = tt.pk; }))} disabled={t.pk === sel.id}>删除</Button></div>
      {!can && <p className="sub og-om-tip">提案审阅中，不能修改。</p>}
      <fieldset disabled={!can} className="og-om-form">
        <label>名称<input value={sel.name} onChange={e => setP(p => { p.name = e.target.value; })} /></label>
        <label>API 名<input value={sel.api} onChange={e => setP(p => { p.api = e.target.value.replace(/[^A-Za-z0-9_]/g, ''); })} /></label>
        <label>描述<textarea rows={2} value={sel.desc} onChange={e => setP(p => { p.desc = e.target.value; })} /></label>
        <label>基础类型<select value={sel.base} onChange={e => setP(p => { p.base = e.target.value as Base; })}>{BASES.map(x => <option key={x}>{x}</option>)}</select></label>
        <label>对应列<select value={sel.col || ''} onChange={e => setP(p => { p.col = e.target.value || null; })}><option value="">（无，由用户或动作填写）</option>{tb?.cols.map(c => <option key={c[0]} value={c[0]}>{c[0]} · {c[2]}</option>)}</select></label>
        <label>值类型<select value={sel.vt || ''} onChange={e => setP(p => { p.vt = e.target.value || null; })}><option value="">（无）</option>{s.vtypes.map(v => <option key={v.id} value={v.id}>{v.name} · {v.rule}</option>)}</select></label>
        <label>共享属性<select value={sel.shared || ''} onChange={e => setP(p => { p.shared = e.target.value || null; })}><option value="">（不使用）</option>{s.shared.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
        <div className="og-om-numfmt"><b>数字怎么显示</b>
          <div className="og-om-two"><label>单位<input value={sel.unit} placeholder="如 °R、kWh" onChange={e => setP(p => { p.unit = e.target.value; })} /></label>
            <label>小数位<select value={sel.dec ?? ''} onChange={e => setP(p => { p.dec = e.target.value === '' ? null : +e.target.value; })}><option value="">（原样）</option>{[0, 1, 2, 3, 4].map(n => <option key={n} value={n}>{n}</option>)}</select></label></div>
          <label className="og-om-check"><input type="checkbox" checked={sel.grp ?? true} onChange={e => setP(p => { p.grp = e.target.checked; })} />千分位分隔</label>
          <span className="sub">预览：{sel.sample ? showNum(sel, sel.sample) : '—'}</span></div>
        <div className="og-om-two"><label>状态<select value={sel.status} onChange={e => setP(p => { p.status = e.target.value as Status; })}>{['试验', '启用', '弃用'].map(x => <option key={x}>{x}</option>)}</select></label>
          <label>可见性<select value={sel.vis} onChange={e => setP(p => { p.vis = e.target.value as Vis; })}>{['突出', '普通', '隐藏'].map(x => <option key={x}>{x}</option>)}</select></label></div>
        <label className="og-om-check"><input type="checkbox" checked={t.pk === sel.id} onChange={() => setP((p, tt) => { tt.pk = p.id; })} />设为主键<small>能唯一认出一个对象的列</small></label>
        <label className="og-om-check"><input type="checkbox" checked={t.title === sel.id} onChange={() => setP((p, tt) => { tt.title = p.id; })} />设为标题<small>页面上显示对象用的名字</small></label>
      </fieldset>
      <p className="sub">识别方式：{sel.method}{sel.sample && <> · 样本 {sel.sample}</>}</p>
    </aside>}
  </div>;
}

/** 数据源：背后的表、列，更换数据表 */
function DataSource({ t }: { t: OType }) {
  const { can, change } = useTypeEdit(t.id); const tb = findTable(t.ds); const all = allTables();
  return <div className="og-om-dsp">
    <div className="og-om-pe-bar"><b>数据源</b><span className="grow" /><label className="og-om-inline">更换数据表<select disabled={!can} value={t.ds || ''} onChange={e => change(tt => { tt.ds = e.target.value || null; })}><option value="">（没有数据集）</option>{all.map(x => <option key={x.t.name} value={x.t.name}>{x.src} / {x.t.name} · {x.t.cn}</option>)}</select></label></div>
    {tb ? <table className="og-om-table"><thead><tr><th>列</th><th>类型</th><th>说明</th><th>样本</th><th>对应属性</th></tr></thead><tbody>{tb.cols.map(c => { const p = t.props.find(x => x.col === c[0]); return <tr key={c[0]} className="static"><td><code>{c[0]}</code>{c[4] === 'pk' && <Pill kind="info">表主键</Pill>}</td><td>{c[1]}</td><td>{c[2]}</td><td>{c[3]}</td><td>{p ? p.name : <span className="sub">未映射</span>}</td></tr>; })}</tbody></table>
      : <p className="sub">这个类型没有数据集，所有属性由用户或动作填写。选一张表后，可以在「属性」里一键映射。</p>}
    <p className="sub">主键对应的列：{propName(t, t.pk)}。主键要稳定，不要用行号或随机数，否则每次同步主键都会变，用户编辑和链接会对不上。</p>
  </div>;
}

/** 编辑基本信息 */
function InfoDialog({ t, onClose }: { t: OType; onClose: () => void }) {
  const { s } = useOm(); const { change } = useTypeEdit(t.id); const [d, setD] = useState({ ...t, alias: t.aliases.join('、') });
  return <Modal title={'编辑「' + t.name + '」的基本信息'} onClose={onClose}>
    <div className="og-om-form">
      <div className="og-om-two"><label>名称<input value={d.name} onChange={e => setD({ ...d, name: e.target.value })} /></label><label>复数名<input value={d.plural} onChange={e => setD({ ...d, plural: e.target.value })} /></label></div>
      <label>描述<textarea rows={2} value={d.desc} onChange={e => setD({ ...d, desc: e.target.value })} /></label>
      <div className="og-om-two"><label>别名（用顿号分开）<input value={d.alias} onChange={e => setD({ ...d, alias: e.target.value })} /></label><label>API 名<input value={d.api} onChange={e => setD({ ...d, api: e.target.value.replace(/[^A-Za-z0-9_]/g, '') })} /></label></div>
      <div className="og-om-two"><label>分组<select value={d.group || ''} onChange={e => setD({ ...d, group: e.target.value || null })}><option value="">（不分组）</option>{s.groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
        <label>状态<select value={d.status} onChange={e => setD({ ...d, status: e.target.value as Status })}>{['试验', '启用', '弃用'].map(x => <option key={x}>{x}</option>)}</select></label></div>
      <div className="og-om-two"><label>可见性<select value={d.vis} onChange={e => setD({ ...d, vis: e.target.value as Vis })}>{['突出', '普通', '隐藏'].map(x => <option key={x}>{x}</option>)}</select></label>
        <label className="og-om-check"><input type="checkbox" checked={d.edits} onChange={e => setD({ ...d, edits: e.target.checked })} />允许用户编辑对象</label></div>
      <div>图标<div className="og-om-icons">{ICONS.map(i => <button key={i} type="button" aria-label={i} aria-pressed={d.icon === i} className={d.icon === i ? 'on' : ''} onClick={() => setD({ ...d, icon: i })}><Icon name={i} size={15} /></button>)}</div></div>
      <div>颜色<div className="og-om-icons">{COLORS.map(c => <button key={c} type="button" aria-label={'颜色 ' + c} aria-pressed={d.color === c} className={d.color === c ? 'on' : ''} style={{ background: c }} onClick={() => setD({ ...d, color: c })} />)}</div></div>
    </div>
    <div className="actions"><Button onClick={onClose}>取消</Button><Button primary disabled={!d.name.trim()} onClick={() => { change((tt, ss) => { const old = tt.group; Object.assign(tt, { name: d.name.trim(), plural: d.plural, desc: d.desc, aliases: d.alias.split(/[、,，]/).map(x => x.trim()).filter(Boolean), api: d.api, group: d.group, status: d.status, vis: d.vis, edits: d.edits, icon: d.icon, color: d.color });
      if (old !== d.group) ss.groups.forEach(g => { g.types = g.types.filter(x => x !== tt.id); if (g.id === d.group) g.types.push(tt.id); }); }); onClose(); }}>完成</Button></div>
  </Modal>;
}
