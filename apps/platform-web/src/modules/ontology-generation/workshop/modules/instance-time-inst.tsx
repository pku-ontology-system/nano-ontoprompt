/* 实例分组：实例表格（8.4.1）、实例详情卡（8.4.2）、邻居网络（8.4.3）。 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type cytoscape from 'cytoscape';
import { ArrowLeft, ChevronDown, ChevronRight } from 'lucide-react';
import { fmt, neighbors, sample, sampleKey, typeAttrs, typeCount, typeDef, typeName, type Onto } from '../../api';
import { FACTS, RISK_FROM, type Fact, type InstNode } from '../../data';
import { Cyto, FONT } from '../../charts';
import { Dot, KV, Pill, Quiet } from '../../bits';
import type { ModCtx, WidgetCfg } from '../types';
import { byId, defaultInst, defaultType, degreeMap, instName, instTitle, lineOf, nodeMap, pickedInst, useShownInst } from './instance-time-util';

const fill = (ctx: ModCtx) => ctx.height === 'auto' ? undefined : { height: '100%' };
const enter = (fn: () => void) => (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } };

// ================= 实例表格 =================
type Col = 'name' | 'line' | 'd' | 'deg';
const COLS: [Col, string][] = [['name', ''], ['line', '产线'], ['d', '日期'], ['deg', '关联数']];

export function InstTable({ w, ctx }: { w: WidgetCfg; ctx: ModCtx }) {
  const o = ctx.onto;
  const cfg = typeof w.type === 'string' ? w.type : undefined;
  const missing = cfg && !o.types.includes(cfg) ? cfg : null;
  const k = cfg && !missing ? cfg : defaultType(o);
  if (!k) return <Quiet title="这个本体还没有数据">先在数据源页生成本体。</Quiet>;
  // 换类型时重置排序、页码
  return <TableBody key={k} k={k} w={w} ctx={ctx} missing={missing} />;
}

function TableBody({ k, w, ctx, missing }: { k: string; w: WidgetCfg; ctx: ModCtx; missing: string | null }) {
  const o = ctx.onto;
  const size = [20, 50, 100].includes(Number(w.size)) ? Number(w.size) : 50;
  // 高风险只有设备才有；别的类型的「状态」是另一套取值
  const riskOnly = w.risk === 'on' && sample(o).nodes.some(n => n.t === k && n.risk);
  const [sort, setSort] = useState<{ col: Col; desc: boolean } | null>(null);
  const [page, setPage] = useState(0);
  const typesKey = sampleKey(o);
  const rows = useMemo(() => {
    const deg = degreeMap(o);
    const list = sample(o).nodes.filter(n => n.t === k && (!riskOnly || n.risk));
    const val = (n: InstNode, c: Col): string | number => c === 'name' ? instName(n) : c === 'line' ? lineOf(n) : c === 'd' ? n.d : deg.get(n.id) || 0;
    const cmp = (a: string | number, b: string | number) => typeof a === 'number' && typeof b === 'number' ? a - b : byId(String(a), String(b));
    // 默认按编号升序；点列头切换升序、降序，第三次恢复默认
    return list.sort((a, b) => (sort ? cmp(val(a, sort.col), val(b, sort.col)) * (sort.desc ? -1 : 1) : 0) || byId(a.id, b.id));
    // 样本只随类型组合变化
  }, [typesKey, k, riskOnly, sort]);
  const deg = degreeMap(o);
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const cur = Math.min(page, pages - 1);

  // 其他模块选中实例：该实例在本表时翻到它所在的页，只改高亮，不重建表格
  const pickedId = ctx.pick?.inst ?? null;
  const [seen, setSeen] = useState(pickedId);
  if (pickedId !== seen) {
    setSeen(pickedId);
    const i = pickedId ? rows.findIndex(n => n.id === pickedId) : -1;
    if (i >= 0 && Math.floor(i / size) !== cur) setPage(Math.floor(i / size));
  }
  const scRef = useRef<HTMLDivElement>(null); const selRef = useRef<HTMLTableRowElement>(null);
  // 选中行不在可视区时，只滚动表格自身，滚到刚好可见
  useEffect(() => {
    const c = scRef.current; const r = selRef.current; if (!c || !r) return;
    const head = c.querySelector('thead')?.getBoundingClientRect().height ?? 0;
    const top = r.getBoundingClientRect().top - c.getBoundingClientRect().top + c.scrollTop;
    if (top - head < c.scrollTop) c.scrollTop = top - head;
    else if (top + r.offsetHeight > c.scrollTop + c.clientHeight) c.scrollTop = top + r.offsetHeight - c.clientHeight;
  }, [pickedId, cur]);

  const name = typeName(o, k);
  const totalN = typeCount(o, k);
  if (!rows.length) return <div className="og-it-tbl" style={fill(ctx)}>
    {missing && <p className="og-it-miss">类型「{typeName(o, missing)}」已不在本体里，改为显示「{name}」。</p>}
    <Quiet title={riskOnly ? '没有高风险的' + name : '这个类型没有实例'}>{riskOnly ? '关掉「只看高风险」可以看全部实例。' : `本体里共有 ${fmt(totalN)} 个${name}，样本里没有。`}</Quiet>
  </div>;
  const shown = rows.slice(cur * size, cur * size + size);
  const onHead = (c: Col) => { setPage(0); setSort(s => !s || s.col !== c ? { col: c, desc: c === 'deg' } : s.desc === (c === 'deg') ? { col: c, desc: !s.desc } : null); };
  return <div className="og-it-tbl" style={fill(ctx)}>
    {missing && <p className="og-it-miss">类型「{typeName(o, missing)}」已不在本体里，改为显示「{name}」。</p>}
    <div className="og-it-scroll" ref={scRef}>
      <table className="og-tbl">
        <thead><tr>{COLS.map(([c, label]) => {
          const on = sort?.col === c;
          return <th key={c} className={c === 'deg' ? 'r' : ''} aria-sort={on ? (sort.desc ? 'descending' : 'ascending') : 'none'} title={c === 'deg' ? '样本中的一跳关系数（入边、出边都算）' : undefined}>
            <button type="button" className="og-it-sort" onClick={() => onHead(c)}>{c === 'name' ? name : label}{on ? (sort.desc ? ' ↓' : ' ↑') : ''}</button>
          </th>;
        })}</tr></thead>
        <tbody>{shown.map(n => {
          const on = pickedId === n.id; const select = () => ctx.setPick({ inst: n.id, k: n.t });
          return <tr key={n.id} ref={on ? selRef : undefined} className={'clickable' + (on ? ' on' : '')} tabIndex={0} aria-selected={on} onClick={select} onKeyDown={enter(select)}>
            <td><b>{instName(n)}</b>{n.t !== 'line' && instTitle(n) && <span className="og-it-alt">{instTitle(n)}</span>}{n.risk && <> <Pill kind="bad">高风险</Pill></>}</td>
            <td>{lineOf(n)}</td><td className="num">{n.d}</td><td className="r num">{deg.get(n.id) || 0}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>
    <div className="og-it-foot">
      <span>{riskOnly ? `高风险 ${rows.length} 个` : rows.length === totalN ? `共 ${fmt(totalN)} 个` : `样本 ${fmt(rows.length)} 个 · 本体共 ${fmt(totalN)} 个`}</span>
      {pages > 1 && <span className="og-it-pager">
        <button type="button" className="btn sm ghost" disabled={cur === 0} onClick={() => setPage(cur - 1)}>上一页</button>
        <span className="num">第 {cur + 1} / {pages} 页</span>
        <button type="button" className="btn sm ghost" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>下一页</button>
      </span>}
    </div>
  </div>;
}

// ================= 实例详情卡 =================
/** 状态的事实记录（双时间）。演示数据只有 EQ003 有 */
const FACTS_OF: Record<string, Fact[]> = { EQ003: FACTS };
/** 当前状态的最新一条事实（记录时间未关闭） */
const lastFact = (id: string) => (FACTS_OF[id] || []).filter(f => !f.r1).sort((a, b) => b.n - a.n)[0];

/** 主要属性：样本值属于哪个实例就只给那个实例显示；其他实例显示能从实例本身得出的属性 */
function mainAttrs(o: Onto, n: InstNode): [string, string][] {
  const attrs = typeAttrs(o, n.t); const status = n.risk ? '高风险' : '正常';
  if (attrs[0] && attrs[0][3] === n.id) return attrs.slice(1, 5).map(a => [a[0], n.t === 'eq' && a[0] === '状态' ? status : a[3]]);
  const out: [string, string][] = [];
  if (instTitle(n) && n.t !== 'line') out.push(['名称', instTitle(n)]);
  if (n.par) out.push(['所属设备', n.par]);
  if (n.t === 'eq' && attrs.some(a => a[0] === '状态')) out.push(['状态', status]);
  return out;
}

export function InstCard({ w, ctx }: { w: WidgetCfg; ctx: ModCtx }) {
  const o = ctx.onto; const follow = (w.follow ?? 'pick') !== 'fixed';
  const { id, node: n } = useShownInst(ctx, w, follow);
  const [open, setOpen] = useState<string | null>(null);
  const nbs = useMemo(() => n ? neighbors(o, n.id) : [],
    // 样本只随类型组合变化
    [n, sampleKey(o)]);
  if (!sample(o).nodes.length) return <Quiet title="没有实例">这个本体还没有实例数据。</Quiet>;
  if (!n) return <div className="og-it-card"><Quiet title={`实例 ${id} 已不在本体里`}>在配置里改选一个实例。</Quiet></div>;
  if (!o.types.includes(n.t)) return <div className="og-it-card"><Quiet title="该实例的类型已不在本体里" /></div>;

  // 按对端类型分组，顺序按类型在本体中的顺序；超过 8 种时其余合并
  const groups = o.types.map(t => ({ t, ids: nbs.filter(x => x.node.t === t).map(x => x.node.id).sort(byId) })).filter(g => g.ids.length);
  const top = groups.length > 8 ? groups.slice().sort((a, b) => b.ids.length - a.ids.length).slice(0, 8) : groups;
  const rest = groups.filter(g => !top.includes(g));
  const fact = lastFact(n.id);
  const late = fact && fact.r0 > fact.v0 ? fact : null;
  const riskTip = fact ? `有效时间 ${fact.v0} · 记录时间 ${fact.r0}` : RISK_FROM[n.id] ? `有效时间 ${RISK_FROM[n.id]}` : undefined;
  const title = n.t === 'line' ? n.label : instTitle(n) || n.id;
  const attrs = mainAttrs(o, n);
  return <div className="og-it-card" style={fill(ctx)}>
    <div className="og-it-head">
      <i style={{ background: typeDef(o, n.t).color }} aria-hidden="true" />
      <div className="grow"><b>{title}</b><small>{[typeName(o, n.t), n.id, n.line > 0 && n.t !== 'line' ? 'L' + n.line : '', '出现于 ' + n.d].filter(Boolean).join(' · ')}</small></div>
      {n.risk && <span title={riskTip}><Pill kind="bad">高风险</Pill></span>}
    </div>
    {attrs.length > 0 && <><h4>主要属性</h4><KV rows={attrs} /></>}
    <h4>关联对象 {fmt(nbs.length)}</h4>
    {top.length ? <ul className="og-it-rels">{top.map(g => {
      const isOpen = open === g.t; const toggle = () => setOpen(isOpen ? null : g.t);
      return <li key={g.t}>
        <button type="button" aria-expanded={isOpen} onClick={toggle}>
          {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}<Dot c={typeDef(o, g.t).color} />{typeName(o, g.t)} <b className="num">{fmt(g.ids.length)}</b>
        </button>
        {isOpen && <p className="og-it-ids">{g.ids.slice(0, 8).join('、')}{g.ids.length > 8 ? ` 等 ${g.ids.length} 个` : ''}</p>}
      </li>;
    })}{rest.length > 0 && <li className="og-it-other">其他 {rest.length} 种 <b className="num">{fmt(rest.reduce((a, g) => a + g.ids.length, 0))}</b></li>}</ul>
      : <p className="sub og-it-none">没有关联</p>}
    {late && <div className="og-note og-it-late">{(late.note.split('：')[1] || late.note)}，{late.r0} 按 {late.v0} 生效改为「{late.st}」（迟到数据，双时间记录）。</div>}
  </div>;
}

// ================= 邻居网络 =================
const NBR_STYLE: cytoscape.StylesheetJson = [
  { selector: 'node', style: { 'background-color': 'data(color)', label: 'data(label)', 'font-size': 10, 'font-family': FONT, width: 14, height: 14, color: '#3D4B58', 'text-valign': 'bottom', 'text-margin-y': 3 } },
  { selector: 'node[c = 1]', style: { width: 28, height: 28, 'font-size': 13, 'font-weight': 'bold', 'border-width': 3, 'border-color': '#17212B' } },
  { selector: 'node[agg = 1]', style: { shape: 'round-rectangle', width: 'label', height: 16, padding: '3px', 'text-valign': 'center', 'text-margin-y': 0, 'background-opacity': .16, 'border-width': 1, 'border-color': 'data(color)', 'border-style': 'dashed', color: '#172238' } },
  { selector: 'node:active', style: { 'overlay-opacity': .08 } },
  { selector: 'edge', style: { width: 1, 'line-color': '#C3CCD5', 'curve-style': 'straight' } },
  { selector: 'edge.hover', style: { width: 2, 'line-color': '#2f6cf6' } },
];
const NBR_LAYOUT = { name: 'concentric', concentric: (n: cytoscape.NodeSingular) => n.data('c') ? 2 : 1, levelWidth: () => 1, padding: 20, minNodeSpacing: 18, animate: false } as cytoscape.LayoutOptions;
/** 每种关系最多画 8 个邻居，整张图最多 40 个节点 */
const PER_REL = 8; const MAX_NODES = 40;

interface NbrState { center: string | null; hist: string[]; seen: string | null; onto: string }

export function Neighbors({ w, ctx }: { w: WidgetCfg; ctx: ModCtx }) {
  const o = ctx.onto; const m = nodeMap(o);
  const cfg = w.inst ?? defaultInst(o);
  const picked = pickedInst(ctx)?.id ?? null;
  const [st, setSt] = useState<NbrState>({ center: picked, hist: [], seen: picked, onto: o.id });
  const center = st.center && m.has(st.center) ? st.center : cfg;
  // 选中别的实例时以它为中心，并记下上一个中心（最多 10 步）；选中类型、关系或清空时保持不变
  if (st.onto !== o.id) setSt({ center: picked, hist: [], seen: picked, onto: o.id });
  else if (picked !== st.seen) setSt(picked && picked !== center ? { center: picked, hist: [...st.hist, center].slice(-10), seen: picked, onto: o.id } : { ...st, seen: picked });
  const [more, setMore] = useState<{ center: string; n: Record<string, number> }>({ center: '', n: {} });
  const extra = more.center === center ? more.n : {};
  const [hover, setHover] = useState<{ text: string; x: number; y: number } | null>(null);
  const node = m.get(center);
  const typesKey = sampleKey(o);
  const extraKey = JSON.stringify(extra);

  const { elements, count, hidden } = useMemo(() => {
    if (!node) return { elements: [], count: 0, hidden: 0 };
    const color = (t: string) => typeDef(o, t).color;
    const label = (x: InstNode) => x.t === 'point' && x.par === center ? x.id.split('.')[1] : instName(x);
    const nbs = neighbors(o, center);
    // 按「关系 + 对端类型」分组，组按类型在本体中的顺序，组内按编号
    const groups = new Map<string, typeof nbs>();
    nbs.forEach(x => { const g = x.rel + '|' + x.node.t + '|' + (x.out ? 1 : 0); groups.set(g, [...(groups.get(g) || []), x]); });
    const keys = [...groups.keys()].sort((a, b) => o.types.indexOf(a.split('|')[1]) - o.types.indexOf(b.split('|')[1]) || a.localeCompare(b));
    const els: cytoscape.ElementDefinition[] = [{ data: { id: center, label: instName(node), color: color(node.t), c: 1, tip: typeName(o, node.t) + ' · ' + node.id } }];
    let budget = MAX_NODES - 1; let hidden = 0; const seen = new Set<string>();
    for (const g of keys) {
      const items = groups.get(g)!.slice().sort((a, b) => byId(a.node.id, b.node.id));
      const fresh = items.filter(x => !seen.has(x.node.id));
      const want = Math.min(fresh.length, PER_REL * (1 + (extra[g] || 0)));
      const take = Math.min(want, budget - (fresh.length > want ? 1 : 0)); budget -= Math.max(take, 0);
      fresh.slice(0, Math.max(take, 0)).forEach(x => { seen.add(x.node.id); els.push({ data: { id: x.node.id, label: label(x.node), color: color(x.node.t), t: x.node.t, tip: typeName(o, x.node.t) + ' · ' + x.node.id } }); });
      items.forEach((x, i) => { if (seen.has(x.node.id)) els.push({ data: { id: 'e:' + g + ':' + i, source: x.out ? center : x.node.id, target: x.out ? x.node.id : center, tip: (x.out ? node.id : x.node.id) + ' ' + x.rel + ' ' + (x.out ? x.node.id : node.id) } }); });
      const rest = fresh.length - Math.max(take, 0);
      if (rest > 0 && budget > 0) {
        const t = g.split('|')[1]; budget--;
        els.push({ data: { id: 'agg:' + g, label: typeName(o, t) + ' +' + rest, color: color(t), agg: 1, g, tip: '点击再展开 ' + Math.min(rest, PER_REL) + ' 个' } });
        els.push({ data: { id: 'e:agg:' + g, source: center, target: 'agg:' + g, tip: g.split('|')[0] + ' · 还有 ' + rest + ' 个' } });
      } else hidden += rest;
    }
    return { elements: els, count: nbs.length, hidden };
    // 样本只随类型组合变化
  }, [typesKey, center, extraKey, node]);

  // 事件处理读最新的状态
  const act = useRef({ center, ctx, m, setMore, extra });
  act.current = { center, ctx, m, setMore, extra };
  const onReady = (cy: cytoscape.Core) => {
    cy.on('tap', 'node', e => {
      const id: string = e.target.id(); const a = act.current;
      if (id === a.center) return;
      setHover(null);
      if (e.target.data('agg')) { const g: string = e.target.data('g'); a.setMore({ center: a.center, n: { ...a.extra, [g]: (a.extra[g] || 0) + 1 } }); return; }
      const x = a.m.get(id); if (x) a.ctx.setPick({ inst: x.id, k: x.t });
    });
    cy.on('mouseover', 'node', e => { const p = e.target.renderedPosition(); setHover({ text: e.target.data('tip'), x: p.x, y: p.y }); });
    cy.on('mouseover', 'edge', e => { e.target.addClass('hover'); const p = e.target.renderedMidpoint(); setHover({ text: e.target.data('tip'), x: p.x, y: p.y }); });
    cy.on('mouseout', 'node, edge', e => { e.target.removeClass('hover'); setHover(null); });
    cy.on('pan zoom', () => setHover(null));
  };
  const back = () => {
    const prev = st.hist[st.hist.length - 1]; if (!prev) return; const x = m.get(prev);
    setSt({ center: prev, hist: st.hist.slice(0, -1), seen: prev, onto: o.id }); setHover(null);
    if (x) ctx.setPick({ inst: x.id, k: x.t });
  };

  if (!sample(o).nodes.length) return <Quiet title="没有实例">这个本体还没有实例数据。</Quiet>;
  if (!node) return <Quiet title={`实例 ${center} 已不在本体里`}>在其他模块里选一个实例。</Quiet>;
  return <div className="og-it-nbr" style={ctx.height === 'auto' ? { height: 300 } : fill(ctx)}>
    <Cyto elements={elements} styles={NBR_STYLE} layout={NBR_LAYOUT} onReady={onReady} label={`${node.id} 的一跳邻居网络，共 ${count} 个邻居`} />
    <button type="button" className="btn sm og-it-back" disabled={!st.hist.length} onClick={back} title={st.hist.length ? '回到 ' + st.hist[st.hist.length - 1] : '没有上一个中心'}><ArrowLeft size={13} />返回</button>
    <span className="og-it-cap">{node.id} · 一跳邻居 {count} 个{hidden > 0 ? `，${hidden} 个未画出` : ''}</span>
    {!count && <p className="og-it-empty">这个实例没有关联</p>}
    {hover && <div className="og-it-tip" style={{ left: hover.x, top: hover.y }}>{hover.text}</div>}
  </div>;
}
