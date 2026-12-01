/* 质量与来源：来源血缘（PRD 8.6.4）、字段映射表（8.6.5）。 */
import { useMemo, useState } from 'react';
import { allSources, attrTable, srcTables, typeAttrs, typeDef, typeName, type ExtraSource, type Onto } from '../../api';
import { MethodChip, Quiet } from '../../bits';
import { EChart, type EOption, type EParams } from '../../charts';
import { type Attr, type Table } from '../../data';
import { useOg } from '../../store';
import type { ModCtx, ModuleDef, Opt, WidgetCfg } from '../types';
import { Box, esc, optVal, thousands } from './quality-flow-shared';

// ================= 来源血缘 =================
const L_WIDTH: Opt = { key: 'width', label: '连线宽度', def: () => 'log', choices: () => [['log', '按行数对数'], ['equal', '等宽']] };
const L_ASSET: Opt = { key: 'asset', label: '显示的资产', def: () => 'all',
  choices: ({ onto, extra = [] }) => [['all', '全部资产'] as [string, string]].concat(onto.src.map(id => [id, allSources(extra).find(s => s.id === id)?.name || id])) };
const C_ASSET = '#0F6E8C'; const C_TABLE = '#8A96A3';
/** 超过这个规模时，每个资产只显示行数最大的 10 张表 */
const MAX_NODES = 60; const MAX_LINKS = 120; const TOP_TABLES = 10;

interface LNode { id: string; name: string; kind: 'asset' | 'table' | 'type' | 'other'; asset: string; k?: string; itemStyle: { color: string } }
interface LLink { source: string; target: string; value: number; sName: string; tName: string; rows: number; sync: string; lineStyle?: { opacity: number } }

function lineage(o: Onto, extra: ExtraSource[], asset: string, equal: boolean, expanded: string[]) {
  const srcs = allSources(extra).filter(s => o.src.includes(s.id) && (asset === 'all' || s.id === asset));
  const w = (rows: number) => equal ? 1 : Math.log10(rows + 10);
  // 只取映射到本体现有类型的表
  const used = srcs.map(s => ({ s, tables: s.tables.filter(t => t.to.some(k => o.types.includes(k))) })).filter(x => x.tables.length);
  const count = used.reduce((a, x) => a + 1 + x.tables.length, 0) + new Set(used.flatMap(x => x.tables.flatMap(t => t.to.filter(k => o.types.includes(k))))).size;
  const linkCount = used.reduce((a, x) => a + x.tables.reduce((b, t) => b + 1 + t.to.filter(k => o.types.includes(k)).length, 0), 0);
  const big = count > MAX_NODES || linkCount > MAX_LINKS;
  const nodes: LNode[] = []; const links: LLink[] = []; const seen = new Set<string>();
  const add = (n: LNode) => { if (!seen.has(n.id)) { seen.add(n.id); nodes.push(n); } };
  for (const { s, tables } of used) {
    const aid = 'a:' + s.id; add({ id: aid, name: s.name, kind: 'asset', asset: s.id, itemStyle: { color: C_ASSET } });
    let list: Table[] = tables; let rest: Table[] = [];
    if (big && !expanded.includes(s.id) && tables.length > TOP_TABLES) { const sorted = tables.slice().sort((a, b) => b.rows - a.rows); list = sorted.slice(0, TOP_TABLES); rest = sorted.slice(TOP_TABLES); }
    for (const t of list) {
      // 表节点按「资产 + 表名」区分，不同资产下的同名表不合并
      const tid = 't:' + s.id + ':' + t.name;
      add({ id: tid, name: t.name, kind: 'table', asset: s.id, itemStyle: { color: C_TABLE } });
      links.push({ source: aid, target: tid, value: w(t.rows), sName: s.name, tName: t.name, rows: t.rows, sync: s.updated });
      for (const k of t.to.filter(k => o.types.includes(k))) {
        add({ id: 'k:' + k, name: typeName(o, k), kind: 'type', asset: '', k, itemStyle: { color: typeDef(o, k).color } });
        links.push({ source: tid, target: 'k:' + k, value: w(t.rows), sName: t.name, tName: typeName(o, k), rows: t.rows, sync: s.updated });
      }
    }
    if (rest.length) {
      const oid = 'o:' + s.id; const rows = rest.reduce((a, t) => a + t.rows, 0);
      add({ id: oid, name: `其他 ${rest.length} 张表`, kind: 'other', asset: s.id, itemStyle: { color: C_TABLE } });
      links.push({ source: aid, target: oid, value: rest.reduce((a, t) => a + w(t.rows), 0), sName: s.name, tName: `其他 ${rest.length} 张表`, rows, sync: s.updated });
      for (const k of new Set(rest.flatMap(t => t.to.filter(k => o.types.includes(k))))) {
        add({ id: 'k:' + k, name: typeName(o, k), kind: 'type', asset: '', k, itemStyle: { color: typeDef(o, k).color } });
        const ts = rest.filter(t => t.to.includes(k));
        links.push({ source: oid, target: 'k:' + k, value: ts.reduce((a, t) => a + w(t.rows), 0), sName: `其他 ${rest.length} 张表`, tName: typeName(o, k), rows: ts.reduce((a, t) => a + t.rows, 0), sync: s.updated });
      }
    }
  }
  const covered = new Set(nodes.filter(n => n.k).map(n => n.k));
  return { nodes, links, missing: asset === 'all' ? o.types.filter(k => !covered.has(k)).length : 0 };
}

function Lineage({ w, ctx }: { w: WidgetCfg; ctx: ModCtx }) {
  const o = ctx.onto; const { state } = useOg();
  const equal = optVal(w, o, L_WIDTH) === 'equal'; const asset = optVal(w, o, L_ASSET);
  const [focus, setFocus] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string[]>([]);
  // 换了本体或资产：聚焦和展开都不再适用
  const scope = o.id + '|' + asset; const [seen, setSeen] = useState(scope);
  if (seen !== scope) { setSeen(scope); setFocus(null); setExpanded([]); }
  const g = lineage(o, state.extra, asset, equal, expanded);
  // 实例数据变化不影响血缘：只在节点、连线或聚焦变化时重画
  const sig = JSON.stringify([g.nodes.map(n => [n.id, n.name]), g.links.map(l => [l.source, l.target, l.value]), focus]);
  const option = useMemo<EOption>(() => {
    const touches = (l: LLink) => l.source === focus || l.target === focus;
    const links = g.links.map(l => focus ? { ...l, lineStyle: { opacity: touches(l) ? .5 : .08 } } : l);
    return {
      tooltip: { confine: true, formatter: (p: { dataType?: string; name: string; data: LLink & LNode }) => p.dataType === 'edge'
        ? `${esc(p.data.sName)} → ${esc(p.data.tName)} · ${thousands(p.data.rows)} 行 · ${esc(p.data.sync)}` : esc(p.data.name) },
      series: [{ type: 'sankey', data: g.nodes, links, left: 8, right: 96, top: 10, bottom: 10, nodeGap: 8, nodeWidth: 12, draggable: false, layoutIterations: 32,
        label: { fontSize: 11, color: '#3d5266', formatter: (p: { name: string; data: LNode }) => p.data.kind === 'type' && p.name.length > 6 ? p.name.slice(0, 6) + '…' : p.name },
        lineStyle: { color: 'source', opacity: .25, curveness: .5 }, emphasis: { focus: 'adjacency' } }],
    };
  }, [sig]);
  if (!g.links.length) return <Quiet title="没有来源信息">这个本体登记的数据源里，没有映射到本体类型的表。</Quiet>;
  const onClick = (p: EParams) => {
    if (p.dataType !== 'node') return;
    const n = p.data as LNode;
    if (n.kind === 'type' && n.k) ctx.setPick({ k: n.k });
    else if (n.kind === 'other') setExpanded(e => e.concat(n.asset));
    else setFocus(f => f === n.id ? null : n.id);
  };
  return <div className="qf-lineage">
    <div className="grow"><EChart option={option} onEvents={{ click: onClick }} label="来源血缘：资产到表到类型" /></div>
    {(g.missing > 0 || focus) && <p className="qf-foot">{g.missing > 0 && `${g.missing} 个类型没有来源记录。`}{focus && <button type="button" className="qf-link" onClick={() => setFocus(null)}>显示全部连线</button>}</p>}
  </div>;
}

// ================= 字段映射表 =================
interface MapRow { key: string; k: string; a: Attr; table: string | null; col: string | null; derived?: string; note?: string }
const IDENT = /^[A-Za-z_]\w*$/;
const hasCol = (t: Table, c: string) => t.cols.some(x => x[0] === c);

/** 源表里与属性对应的真实字段：同名字段 → 主键列 → 字段说明或字段名与属性名相符 */
function realCol(t: Table, a: Attr): string | null {
  if (IDENT.test(a[2]) && hasCol(t, a[2])) return a[2];
  if (a[4] === '声明主键') { const pk = t.cols.find(c => c[4] === 'pk'); if (pk) return pk[0]; }
  const plain = (s: string) => s.replace(/（.*?）/g, '').trim();
  const hit = t.cols.find(c => { const d = plain(c[2]); const n = c[0]; return (d && (d === a[0] || a[0].includes(d))) || n === a[0] || (!IDENT.test(n) && a[0].includes(n)); });
  return hit ? hit[0] : null;
}

/** 每个属性的映射行。源表按属性取（attrTable）；一个属性有多个来源时分行；派生属性写生成规则 */
function mapRows(o: Onto, k: string, a: Attr, extra: ExtraSource[]): MapRow[] {
  const base = k + '|' + a[0]; const f = a[2];
  const tabs = srcTables(o, k, extra).map(x => x.table);
  const hit = attrTable(o, k, a, extra);
  if (!hit) return [{ key: base, k, a, table: null, col: null, note: '没有来源表' }];
  // 「字段 / 表」：同一字段来自两处，例如 status / dwd_equip_status
  if (f.includes(' / ')) {
    const parts = f.split(' / ').map(s => s.trim());
    const col = parts.find(p => IDENT.test(p) && !tabs.some(t => t.name === p));
    const named = tabs.filter(t => parts.includes(t.name));
    const list = col ? [hit.table, ...named].filter((t, i, arr) => arr.indexOf(t) === i && hasCol(t, col)) : [];
    if (list.length) return list.map((t, i) => ({ key: base + '|' + i, k, a, table: t.name, col: col ?? null }));
    return [{ key: base, k, a, table: hit.table.name, col: null, note: '源表中没有对应字段' }];
  }
  // 「表.字段」
  const dotted = tabs.find(t => f.startsWith(t.name + '.') && hasCol(t, f.slice(t.name.length + 1)));
  if (dotted) return [{ key: base, k, a, table: dotted.name, col: f.slice(dotted.name.length + 1) }];
  // 派生：字段写的是生成方式（列名生成、窗口统计等）
  if (!IDENT.test(f)) return [{ key: base, k, a, table: null, col: null, derived: hit.table.name }];
  const col = realCol(hit.table, a);
  return [{ key: base, k, a, table: hit.table.name, col, note: col ? undefined : '源表中没有对应字段' }];
}

const MAP_LIMIT = 500; const MAP_STEP = 100;

function Mapping({ ctx }: { w: WidgetCfg; ctx: ModCtx }) {
  const o = ctx.onto; const { state } = useOg();
  const [limit, setLimit] = useState(MAP_STEP);
  // 跟随选中的类型；选中实例时取实例所属类型；选中关系或没有选中时显示全部
  const pk = ctx.pick?.k && !ctx.pick.rel && o.types.includes(ctx.pick.k) ? ctx.pick.k : null;
  const ks = pk ? [pk] : o.types;
  const rows = ks.flatMap(k => typeAttrs(o, k).flatMap(a => mapRows(o, k, a, state.extra)));
  const cut = !pk && rows.length > MAP_LIMIT;
  const list = cut ? rows.slice(0, limit) : rows;
  return <Box ctx={ctx} className="qf-map">
    <table className="og-tbl qf-map-tbl">
      <thead><tr><th>源表</th><th>字段</th><th aria-label="映射方向" /><th>类型.属性</th><th>识别方式</th></tr></thead>
      <tbody>{list.map(r => <tr key={r.key}>
        <td className="nw">{r.derived ? <span className="qf-derived" title={'由 ' + r.derived + ' 派生'}>派生 <small>{r.derived}</small></span> : r.table ? <code>{r.table}</code> : <span className="sub">—</span>}</td>
        <td className="nw">{r.derived ? <span className="sub">{r.a[2]}</span> : r.col ? <code>{r.col}</code> : <span className="sub" title={r.note}>—</span>}</td>
        <td className="sub">→</td>
        <td>{typeName(o, r.k)}.<b>{r.a[0]}</b></td>
        <td><MethodChip m={r.a[4]} /></td>
      </tr>)}</tbody>
    </table>
    {!rows.length && <Quiet title="这个本体还没有属性" />}
    {cut && limit < rows.length && <p className="qf-foot"><button type="button" className="qf-link" onClick={() => setLimit(l => l + MAP_STEP)}>加载更多（共 {thousands(rows.length)} 行）</button></p>}
    {pk && <p className="qf-foot">只显示「{typeName(o, pk)}」，在图里点空白处可显示全部</p>}
  </Box>;
}

export const SOURCE: ModuleDef[] = [
  { k: 'lineage', g: '质量与来源', name: '来源血缘', desc: '数据中台资产 → 表 → 本体类型，看每个类型从哪来', ref: 'OpenMetadata 血缘、DataHub 血缘、Semantica 溯源', foundry: 'Data Lineage',
    h: 'm', chart: true, opts: [L_WIDTH, L_ASSET], Component: Lineage },
  { k: 'mapping', g: '质量与来源', name: '字段映射表', desc: '源表字段 → 本体属性，一一对应，便于企业核对', ref: 'OpenMetadata 列级血缘、本项目生成过程', foundry: 'Ontology Manager 属性映射',
    h: 'm', follows: 'type', Component: Mapping },
];
