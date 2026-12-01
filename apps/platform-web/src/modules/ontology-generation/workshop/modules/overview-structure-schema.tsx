/* 结构组：类型层级树（8.3.1）、属性清单表（8.3.2）、类型卡片（8.3.3）、关系清单（8.3.4）。 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { fmt, ontoRels, relCount, relKey, typeAttrs, typeCount, typeDef, typeName, type Onto } from '../../api';
import { TYPE_GROUP, type Attr } from '../../data';
import { Dot, MethodChip, Quiet } from '../../bits';
import { EChart, type EOption, type EParams } from '../../charts';
import { useOg } from '../../store';
import type { ModCtx, Pick, WidgetCfg } from '../types';
import { attrEvidence, defaultType, EmptyOnto, esc, tableNames, textWidth, thousands } from './overview-structure-common';

type Props = { w: WidgetCfg; ctx: ModCtx };

// ---------- 类型层级树 ----------
interface TreeNode {
  name: string; children?: TreeNode[]; collapsed?: boolean;
  root?: boolean; gid?: string; k?: string; moreG?: string; moreK?: string;
  symbol?: string; symbolSize?: number; itemStyle?: Record<string, unknown>; label?: Record<string, unknown>; tooltip?: Record<string, unknown>;
}
interface TreeUi { key: string; root: boolean; groups: Record<string, boolean>; types: string[]; allG: string[]; allK: string[] }
const ROW = 16; const MAX_TYPES = 30; const MAX_ATTRS = 40;
const LEFT = { position: 'left', align: 'right', verticalAlign: 'middle' };
const RIGHT = { position: 'right', align: 'left', verticalAlign: 'middle' };

/** 分组：取 TYPE_GROUP，没有的归「其他」；分组顺序按组内第一个类型出现的先后 */
function groupsOf(o: Onto): [string, string[]][] {
  const m = new Map<string, string[]>();
  o.types.forEach(k => { const g = TYPE_GROUP[k] || '其他'; if (!m.has(g)) m.set(g, []); m.get(g)!.push(k); });
  return [...m.entries()];
}

export function Tree({ ctx }: Props) {
  const o = ctx.onto; const verKey = o.id + '@' + o.ver;
  const init = (): TreeUi => ({ key: verKey, root: true, groups: {}, types: [], allG: [], allK: [] });
  const [ui, setUi] = useState<TreeUi>(init);
  // 本体版本变化时回到初始展开状态
  const cur = ui.key === verKey ? ui : init();
  if (ui.key !== verKey) setUi(cur);
  const many = o.types.length > 50;
  const groups = useMemo(() => groupsOf(o), [o]);
  const gOpen = (g: string) => cur.groups[g] ?? !many;

  const rootFull = o.name; const rootName = [...rootFull].length > 12 ? [...rootFull].slice(0, 12).join('') + '…' : rootFull;
  const { option, rows, minW } = useMemo(() => {
    let rows = 0; let typeW = 40; let attrW = 0; let anyOpen = false;
    const children: TreeNode[] = groups.map(([g, ks]) => {
      const open = gOpen(g); const shown = cur.allG.includes(g) || ks.length <= MAX_TYPES ? ks : ks.slice(0, MAX_TYPES);
      const typeNodes: TreeNode[] = shown.map(k => {
        const attrs = typeAttrs(o, k); const tOpen = cur.types.includes(k);
        const list = cur.allK.includes(k) || attrs.length <= MAX_ATTRS ? attrs : attrs.slice(0, MAX_ATTRS);
        const name = `${typeName(o, k)}（${thousands(typeCount(o, k))}）`; typeW = Math.max(typeW, textWidth(name));
        const leaves: TreeNode[] = list.map(a => { const n = a[0] + ' · ' + a[1]; if (tOpen) attrW = Math.max(attrW, textWidth(n)); return { name: n, symbol: 'circle', symbolSize: 6, itemStyle: { color: '#B8C2CC' }, label: RIGHT }; });
        if (list.length < attrs.length) leaves.push({ name: `还有 ${attrs.length - list.length} 个属性`, moreK: k, symbolSize: 6, itemStyle: { color: '#fff', borderColor: '#2f6cf6' }, label: { ...RIGHT, color: '#2f6cf6' } });
        if (open && cur.root) { rows += tOpen ? Math.max(1, leaves.length) : 1; if (tOpen && leaves.length) anyOpen = true; }
        return { name, k, collapsed: !tOpen, symbol: 'circle', itemStyle: { color: typeDef(o, k).color }, label: RIGHT, children: leaves };
      });
      if (shown.length < ks.length) { typeNodes.push({ name: `还有 ${ks.length - shown.length} 个类型`, moreG: g, symbolSize: 7, itemStyle: { color: '#fff', borderColor: '#2f6cf6' }, label: { ...RIGHT, color: '#2f6cf6' } }); if (open && cur.root) rows++; }
      if (!open && cur.root) rows++;
      return { name: g, gid: g, collapsed: !open, symbol: 'emptyCircle', itemStyle: { color: '#fff', borderColor: '#9AA6B2', borderWidth: 1.5 }, label: LEFT, children: typeNodes };
    });
    if (!cur.root) rows = 1;
    const root: TreeNode = { name: rootName, root: true, collapsed: !cur.root, symbol: 'circle', itemStyle: { color: '#5d6f80' }, label: { ...LEFT, fontWeight: 600 }, children,
      tooltip: rootName !== rootFull ? { show: true, formatter: () => esc(rootFull) } : { show: false } };
    // 左边距按根节点文字宽度留出；右边距按最右一列的文字；展开属性时，类型和属性两列之间要放得下类型名
    const left = Math.ceil(textWidth(rootName) + 22); const rightPx = Math.min(260, Math.ceil((anyOpen ? attrW : typeW) + 18));
    // echarts 按层级等距排列，展开时每层间距都要放得下类型名
    const body = anyOpen ? 3 * Math.max(70, Math.ceil(typeW + 30)) : 140;
    const option: EOption = {
      tooltip: { show: true, confine: true },
      series: [{
        type: 'tree', data: [root], orient: 'LR', top: 12, bottom: 12, left, right: rightPx,
        symbolSize: 9, expandAndCollapse: true, roam: false, animationDurationUpdate: 300, tooltip: { show: false },
        label: { fontSize: 12, color: '#3d5266' }, lineStyle: { color: '#C3CCD5', width: 1, curveness: .5 },
      }],
    };
    // 模块太窄时横向滚动，根节点文字不被裁掉
    return { option, rows, minW: left + rightPx + body };
  }, [o, groups, cur, many, rootName, rootFull]);

  if (!o.types.length) return <div className="og-os-tree-empty"><b>{o.name}</b><EmptyOnto ctx={ctx} /></div>;
  const onClick = (p: EParams) => {
    const d = p.data as TreeNode | undefined; if (!d) return;
    if (d.root) setUi({ ...cur, root: !cur.root });
    else if (d.gid) setUi({ ...cur, groups: { ...cur.groups, [d.gid]: !gOpen(d.gid) } });
    else if (d.k) { const k = d.k; setUi({ ...cur, types: cur.types.includes(k) ? cur.types.filter(x => x !== k) : [...cur.types, k] }); ctx.setPick({ k }); }
    else if (d.moreG) setUi({ ...cur, allG: [...cur.allG, d.moreG] });
    else if (d.moreK) setUi({ ...cur, allK: [...cur.allK, d.moreK] });
  };
  const need = rows * ROW + 24;
  // 放得下时占满内容区；放不下时按行数加高，内容区纵向滚动
  const h = ctx.height === 'auto' ? Math.max(need, 220) : need > ctx.height ? need : '100%';
  return <div className="og-scroll"><div style={{ height: h, minWidth: minW }}><EChart option={option} onEvents={{ click: onClick }} label="本体类型层级树" /></div></div>;
}

// ---------- 属性清单表 ----------
/** 只认「类型」形态的选中：选中类型时记下；选中关系或实例时保持上一次；清空时回到 null */
function useTypeMemory(pick: Pick): string | null {
  const next = (prev: string | null) => pick == null ? null : (pick.k && !pick.inst && !pick.rel) ? pick.k : prev;
  const [mem, setMem] = useState<{ pick: Pick; k: string | null }>(() => ({ pick, k: next(null) }));
  if (mem.pick !== pick) { const k = next(mem.k); setMem({ pick, k }); return k; }
  return mem.k;
}
const PAGE = 50;

export function Attrs({ w, ctx }: Props) {
  const o = ctx.onto; const follow = (w.follow ?? 'pick') === 'pick';
  const remembered = useTypeMemory(ctx.pick);
  const [q, setQ] = useState(''); const [page, setPage] = useState(0);
  const k = follow && remembered && o.types.includes(remembered) ? remembered : null;
  const rows = useMemo(() => (k ? [k] : o.types).flatMap(t => typeAttrs(o, t).map(a => ({ t, a }))), [o, k]);
  const big = rows.length > 200;
  const filtered = big && q.trim() ? rows.filter(({ a }) => (a[0] + ' ' + a[2]).toLowerCase().includes(q.trim().toLowerCase())) : rows;
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE)); const pg = Math.min(page, pages - 1);
  const shown = big ? filtered.slice(pg * PAGE, pg * PAGE + PAGE) : filtered;
  const empty = !o.types.length || !rows.length;
  return <div className="og-os-tblbox">
    {big && <div className="og-os-tbltools"><input type="search" placeholder="按属性名或来源字段筛选" aria-label="筛选属性" value={q} onChange={e => { setQ(e.target.value); setPage(0); }} />
      <span className="sub">共 {thousands(filtered.length)} 行</span></div>}
    <div className="og-os-tblscroll">
      <table className="og-tbl og-os-tbl og-os-sticky1">
        <thead><tr><th>类型</th><th>属性</th><th>数据类型</th><th>来源字段</th><th>识别方式</th></tr></thead>
        <tbody>
          {empty ? <tr><td colSpan={5} className="og-os-tdq">{!o.types.length || !k ? <EmptyOnto ctx={ctx} /> : <Quiet title="这个类型没有属性" />}</td></tr>
            : shown.map(({ t, a }, i) => <AttrRow key={t + ':' + a[0] + ':' + i} o={o} t={t} a={a} />)}
        </tbody>
      </table>
    </div>
    {big && pages > 1 && <Pager page={pg} pages={pages} onPage={setPage} />}
  </div>;
}
function AttrRow({ o, t, a }: { o: Onto; t: string; a: Attr }) {
  return <tr>
    <td><span className="og-os-nowrap"><Dot c={typeDef(o, t).color} />{typeName(o, t)}</span></td>
    <td className="og-os-nowrap"><b>{a[0]}</b></td><td className="og-os-nowrap">{a[1]}</td>
    <td><code className="og-os-clamp" title={a[2]}>{a[2]}</code></td>
    <td><span title={'识别依据：' + attrEvidence(a)}><MethodChip m={a[4]} /></span></td>
  </tr>;
}
function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  return <div className="og-os-pager">
    <button type="button" className="btn sm" disabled={page <= 0} onClick={() => onPage(page - 1)}>上一页</button>
    <span className="num">第 {page + 1} / {pages} 页</span>
    <button type="button" className="btn sm" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>下一页</button>
  </div>;
}

// ---------- 类型卡片 ----------
const MAX_CHIPS = 30; const MAX_RELS = 10;
/** 决定显示哪个类型（PRD 图 37）。missing 是配置了但已不在本体里的类型 */
function cardType(o: Onto, w: WidgetCfg, pick: Pick): { k: string | null; missing: string | null } {
  const follow = (w.follow ?? 'pick') !== 'fixed';
  if (follow && pick && !pick.rel && pick.k && o.types.includes(pick.k)) return { k: pick.k, missing: null };
  const conf = typeof w.type === 'string' && w.type ? w.type : defaultType(o);
  if (conf && o.types.includes(conf)) return { k: conf, missing: null };
  if (typeof w.type === 'string' && w.type) return { k: null, missing: w.type };
  return { k: defaultType(o) || null, missing: null };
}

export function TypeCard({ w, ctx }: Props) {
  const o = ctx.onto; const { state } = useOg();
  const { k, missing } = cardType(o, w, ctx.pick);
  const [moreAttrs, setMoreAttrs] = useState(false); const [moreRels, setMoreRels] = useState(false);
  // 换了类型就收起
  const [seen, setSeen] = useState(k); if (seen !== k) { setSeen(k); setMoreAttrs(false); setMoreRels(false); }
  if (!o.types.length) return <EmptyOnto ctx={ctx} />;
  if (!k) return <Quiet title={`类型「${typeName(o, missing!)}」已不在本体里`}>
    {ctx.editing ? <select aria-label="改选类型" value="" onChange={e => ctx.setCfg({ type: e.target.value })}>
      <option value="" disabled>改选一个类型</option>{o.types.map(t => <option key={t} value={t}>{typeName(o, t)}</option>)}</select> : '请在编辑状态下改选类型'}
  </Quiet>;
  const d = typeDef(o, k); const attrs = typeAttrs(o, k); const rels = ontoRels(o).filter(r => r[0] === k || r[1] === k);
  const tables = tableNames(o, k, state.extra);
  const chips = moreAttrs ? attrs : attrs.slice(0, MAX_CHIPS); const relRows = moreRels ? rels : rels.slice(0, MAX_RELS);
  return <div className="og-os-tc og-scroll">
    <div className="og-os-tc-h"><i style={{ background: d.color }} />
      <div><b>{d.name}</b><small><span className="num">{thousands(typeCount(o, k))}</span> 个实例 · 来自 {tables.length ? <>{tables.slice(0, 3).map(t => <code key={t}>{t}</code>)}{tables.length > 3 && ` 等 ${tables.length} 张`}</> : '—'}</small></div>
    </div>
    <div className="og-os-tc-sec">属性 {attrs.length}</div>
    {attrs.length > 0 && <div className="og-os-chips">{chips.map((a, i) => <span key={a[0] + i} title={a[2] + ' · ' + a[4]}>{a[0]}</span>)}
      {attrs.length > chips.length && <button type="button" className="og-os-link" onClick={() => setMoreAttrs(true)}>还有 {attrs.length - chips.length} 个</button>}</div>}
    <div className="og-os-tc-sec">关系 {rels.length}</div>
    {rels.length ? <>{relRows.map(r => <div key={relKey(r)} className="og-os-rel">{typeName(o, r[0])} <b>{r[2]}</b> {typeName(o, r[1])} <MethodChip m={r[3]} /></div>)}
      {rels.length > relRows.length && <button type="button" className="og-os-link" onClick={() => setMoreRels(true)}>还有 {rels.length - relRows.length} 条</button>}</>
      : <p className="sub og-os-none">没有关系</p>}
  </div>;
}

// ---------- 关系清单 ----------
export function Rels({ ctx }: Props) {
  const o = ctx.onto; const rels = useMemo(() => ontoRels(o), [o]);
  const pickRel = ctx.pick?.rel ?? null;
  const [from, setFrom] = useState(''); const [page, setPage] = useState(0);
  const big = rels.length > 50;
  const list = useMemo(() => big && from ? rels.filter(r => r[0] === from) : rels, [rels, big, from]);
  const pages = Math.max(1, Math.ceil(list.length / PAGE)); const pg = Math.min(page, pages - 1);
  const shown = big ? list.slice(pg * PAGE, pg * PAGE + PAGE) : list;

  // 实例数变化的单元格闪一下（1.5 秒）
  const counts = useMemo(() => new Map(rels.map(r => [relKey(r), relCount(o, r)])), [o, rels]);
  const prev = useRef(counts); const [flash, setFlash] = useState<string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    const changed = [...counts.entries()].filter(([key, n]) => prev.current.has(key) && prev.current.get(key) !== n).map(([key]) => key);
    prev.current = counts;
    if (!changed.length) return;
    setFlash(changed); clearTimeout(timer.current); timer.current = setTimeout(() => setFlash([]), 1500);
  }, [counts]);
  useEffect(() => () => clearTimeout(timer.current), []);

  // 别处选中关系时，翻到所在页并滚到可见处
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>());
  const listRef = useRef(list); listRef.current = list;
  useEffect(() => {
    if (!pickRel) return;
    const i = listRef.current.findIndex(r => relKey(r) === pickRel);
    if (i >= 0) setPage(Math.floor(i / PAGE));
  }, [pickRel]);
  // 只在选中变化或翻页时滚动，持续更新时不打断用户自己的滚动
  useEffect(() => { if (pickRel) rowRefs.current.get(pickRel)?.scrollIntoView({ block: 'nearest' }); }, [pickRel, pg]);

  return <div className="og-os-tblbox">
    {big && <div className="og-os-tbltools"><select aria-label="起点类型" value={from} onChange={e => { setFrom(e.target.value); setPage(0); }}>
      <option value="">全部起点类型</option>{[...new Set(rels.map(r => r[0]))].map(t => <option key={t} value={t}>{typeName(o, t)}</option>)}</select>
      <span className="sub">共 {thousands(list.length)} 条</span></div>}
    <div className="og-os-tblscroll">
      <table className="og-tbl og-os-tbl og-os-sticky1">
        <thead><tr><th>起点</th><th>关系</th><th>终点</th><th>识别方式</th><th className="r">实例数</th><th>依据</th></tr></thead>
        <tbody>
          {!o.types.length ? <tr><td colSpan={6} className="og-os-tdq"><EmptyOnto ctx={ctx} /></td></tr>
            : !rels.length ? <tr><td colSpan={6} className="og-os-tdq"><Quiet title="这个本体还没有关系">生成时选上带外键或可关联字段的表后会出现</Quiet></td></tr>
              : shown.map(r => { const key = relKey(r);
                return <tr key={key} ref={el => { if (el) rowRefs.current.set(key, el); else rowRefs.current.delete(key); }}
                  className={'clickable' + (pickRel === key ? ' on' : '')} tabIndex={0} aria-selected={pickRel === key}
                  onClick={() => ctx.setPick({ rel: key })} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ctx.setPick({ rel: key }); } }}>
                  <td className="og-os-nowrap">{typeName(o, r[0])}</td><td className="og-os-nowrap"><b>{r[2]}</b></td><td className="og-os-nowrap">{typeName(o, r[1])}</td>
                  <td><MethodChip m={r[3]} /></td>
                  <td className={'r num og-os-nowrap' + (flash.includes(key) ? ' og-os-flash' : '')} title={thousands(relCount(o, r))}>{fmt(relCount(o, r))}</td>
                  <td className="sub og-os-ev">{r[5]}</td>
                </tr>; })}
        </tbody>
      </table>
    </div>
    {big && pages > 1 && <Pager page={pg} pages={pages} onPage={setPage} />}
  </div>;
}
