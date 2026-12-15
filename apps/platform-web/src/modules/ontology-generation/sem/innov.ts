/* 语义层的创新点（见《语义层创新方案》）：都是纯函数，状态由 store 保存。
   I-1 列级影响图 + 自动版本号；I-2 活的置信度；I-3 迁移影子对比；I-4 编辑回流；I-5 扇出体检；I-6 设计规范检查；I-7 双时间（as-of）。
   I-8 统一编译器在 compile.ts，I-9 中文问数在 ask.ts，I-10 写回在 model.ts（runAction 要用）。 */
import { sample, type Onto } from '../api';
import { diff, usage, type OType, type Snap } from '../om/model';
import type { WidgetCfg, WsApp, WsAppV4, WsEvent } from '../workshop/types';
import { baseObjects, byTime, derivedValues, hash, objects, overlay, paramProp, stamp, tableByName, ttOf, vtOf, type Obj } from './model';
import type { Alert, Edit, LinkMap, Metric, SemState, VerRec } from './types';

const tName = (s: Snap, id: string) => s.types.find(t => t.id === id)?.name || id;
const pct = (v: number | null | undefined) => v == null ? '—' : Math.round(v * 100) + '%';
/** 表达式里用到的列：纯列名就是它自己；表达式里挑出表里有的列名 */
export function colsOf(expr: string, table: string): string[] {
  if (!expr) return []; if (/^[a-z_][a-z0-9_]*$/i.test(expr)) return [expr];
  const tb = tableByName(table); return [...new Set((expr.match(/[a-z_][a-z0-9_]*/gi) || []).filter(w => tb?.cols.some(c => c[0] === w)))];
}

// ================= I-1 列级影响图 =================
export type IKind = '列' | '属性' | '链接' | '派生' | '指标' | '动作' | '变量' | '部件' | '词条' | '权限' | 'AI 工具';
export const IKINDS: IKind[] = ['列', '属性', '链接', '派生', '指标', '动作', '变量', '部件', '词条', '权限', 'AI 工具'];
export interface INode { id: string; kind: IKind; name: string; sub: string }
export interface IGraph { nodes: Map<string, INode>; out: Map<string, Set<string>> }
/** 演示页（lv 4 / lv 5）按本体过滤 */
export const appsOf = (apps: Record<string, WsApp | WsAppV4>, ontoId: string): [string, WsApp | WsAppV4][] => Object.entries(apps).filter(([, a]) => a.ontology_id === ontoId);
/** 建图：中台的列 → 属性 / 链接 → 派生属性、指标、动作 → 演示页的变量和部件、词条、权限、AI 工具 */
export function impactGraph(s: Snap, sem: SemState, apps: [string, WsApp | WsAppV4][] = []): IGraph {
  const g: IGraph = { nodes: new Map(), out: new Map() };
  const add = (id: string, kind: IKind, name: string, sub = '') => { if (!g.nodes.has(id)) g.nodes.set(id, { id, kind, name, sub }); };
  const edge = (a: string, b: string) => { if (!g.nodes.has(a) || !g.nodes.has(b) || a === b) return; if (!g.out.has(a)) g.out.set(a, new Set()); g.out.get(a)!.add(b); };
  const T = (id: string) => s.types.find(t => t.id === id);
  const pnode = (t: OType | undefined, x: string | undefined) => { if (!t || !x) return ''; const p = t.props.find(y => y.id === x) || t.props.find(y => y.name === x); return p ? `p:${t.id}.${p.id}` : ''; };
  const pk = (t: OType | undefined) => t ? `p:${t.id}.${t.pk}` : '';
  // 属性和列
  s.types.forEach(t => { const m = sem.maps.find(x => x.t === t.id);
    t.props.forEach(p => { add(`p:${t.id}.${p.id}`, '属性', `${t.name}.${p.name}`, p.base);
      const pm = m?.props.find(x => x.prop === p.id); colsOf(pm?.expr || '', m?.table || '').forEach(c => { add(`c:${m!.table}.${c}`, '列', `${m!.table}.${c}`, '数据中台'); edge(`c:${m!.table}.${c}`, `p:${t.id}.${p.id}`); }); });
    m?.derived.forEach(d => add(`d:${t.id}.${d.prop}`, '派生', `${t.name}.${d.name}`, d.expr)); });
  // 链接：两端的键属性、连接条件里的列
  s.links.forEach(l => { const A = T(l.a), B = T(l.b); const id = `l:${l.id}`; add(id, '链接', `${A?.name} ${l.aName} ${B?.name}`, l.card);
    if (l.fk) edge(pnode(A, l.fk), id); edge(pk(B), id);
    const lm = sem.links.find(x => x.link === l.id); (lm?.on.match(/\b[ab]\.[a-z_][a-z0-9_]*/gi) || []).forEach(r => { const [side, c] = r.split('.'); const tb = (side === 'a' ? A : B)?.ds; if (tb && g.nodes.has(`c:${tb}.${c}`)) edge(`c:${tb}.${c}`, id); else if (tb) { add(`c:${tb}.${c}`, '列', `${tb}.${c}`, '数据中台'); edge(`c:${tb}.${c}`, id); } }); });
  // 派生属性 ← 链接
  sem.maps.forEach(m => m.derived.forEach(d => { const [, ref] = d.expr.split(/\s+/); const [tn, rel] = (ref || '').split('.'); const w = s.types.find(t => t.name === tn);
    const l = s.links.find(x => x.a === w?.id && x.b === m.t && x.aName === rel); if (l) edge(`l:${l.id}`, `d:${m.t}.${d.prop}`); }));
  // 指标
  sem.metrics.forEach(k => { const t = T(k.t); const id = `k:${k.id}`; add(id, '指标', k.name, `${t?.name} · ${k.agg}`);
    const l = k.via ? s.links.find(x => x.id === k.via) : undefined; const other = l ? T(l.a === k.t ? l.b : l.a) : undefined;
    [pnode(t, k.prop), pnode(t, k.where.split(/\s*=\s*/)[0]), pk(t), ...k.dims.map(d => pnode(other || t, d))].forEach(x => x && edge(x, id));
    if (l) edge(`l:${l.id}`, id); add('ai:k:' + k.id, 'AI 工具', `问数：${k.name}`, '大模型可调用'); edge(id, 'ai:k:' + k.id); });
  // 动作：参数对到的属性
  s.actions.forEach(a => { const id = `a:${a.id}`; add(id, '动作', a.name, a.rules.map(r => r.op + tName(s, r.type)).join('、'));
    a.rules.forEach(r => { const t = T(r.type); if (!t) return; edge(pk(t), id); a.params.forEach(pa => { const p = paramProp(t, pa.name); if (p) edge(`p:${t.id}.${p.id}`, id); }); });
    add('ai:a:' + a.id, 'AI 工具', `执行：${a.name}`, '大模型可调用'); edge(id, 'ai:a:' + a.id); });
  // 词条（AI 问数靠它）
  add('ai:ask', 'AI 工具', '问数助手', '靠业务词典听懂人话');
  sem.terms.forEach(x => { const id = `g:${x.id}`; add(id, '词条', x.term, x.to); const [tid, pn] = x.to.split('.');
    if (x.to.startsWith('action:')) edge(`a:${s.actions.find(a => a.name === x.to.slice(7))?.id}`, id); else edge(pn ? pnode(T(tid), pn) : pk(T(tid)), id); edge(id, 'ai:ask'); });
  // 权限
  sem.policies.forEach(r => { const t = T(r.t); const id = `r:${r.id}`; add(id, '权限', `${r.role}：${t?.name}${r.scope === 'prop' ? '.' + r.prop : ''}`, r.effect + (r.cond ? ' · ' + r.cond : ''));
    edge(r.scope === 'prop' ? pnode(t, r.prop) : r.cond ? pnode(t, r.cond.split(/\s*=\s*/)[0]) : pk(t), id); });
  // 演示页：变量和部件
  apps.forEach(([key, app]) => { const pages = app.lv === 5 ? app.pages : [{ id: 'p1', name: '首页', widgets: app.widgets }]; const vars = app.lv === 5 ? app.vars : [];
    vars.forEach(v => { const id = `v:${key}.${v.id}`; const t = T(v.t || ''); add(id, '变量', `${app.title} · ${v.name}`, '演示页变量');
      if (t) edge(pk(t), id); v.filters?.forEach(f => edge(pnode(t, f.prop), id));
      if (v.agg) { const src = vars.find(x => x.id === v.agg!.v); edge(`v:${key}.${src?.id}`, id); if (v.agg.prop) edge(pnode(T(src?.t || ''), v.agg.prop), id); } });
    pages.forEach(pg => pg.widgets.forEach((w: WidgetCfg) => { const id = `w:${key}.${w.id}`; add(id, '部件', `${app.title} · ${w.title || w.text || w.kind}`, `页面「${pg.name}」`);
      const v = vars.find(x => x.id === w.inVar); const t = T(w.type || v?.t || '');
      if (v) edge(`v:${key}.${v.id}`, id); else if (t) edge(pk(t), id);
      if (typeof w.prop === 'string') edge(pnode(t, w.prop), id); if (Array.isArray(w.cols)) (w.cols as string[]).forEach(c => edge(pnode(t, c), id));
      // 没指定列的部件（属性卡、对象表）会展示整类对象的属性：保守地认为它用到全部属性
      else if (t && typeof w.prop !== 'string') t.props.forEach(p => edge(`p:${t.id}.${p.id}`, id));
      (w.buttons as { evs: WsEvent[] }[] | undefined)?.forEach(b => b.evs.forEach(e => { if (e.kind === 'action') edge(`a:${s.actions.find(a => a.id === e.action || a.name === e.action)?.id}`, id); })); })); });
  return g;
}
/** 从起点往下游走，返回受影响的节点（不含起点），按种类排 */
export function downstream(g: IGraph, starts: string[]): INode[] {
  const seen = new Set(starts); const q = [...starts]; const out: INode[] = [];
  while (q.length) { const x = q.shift()!; g.out.get(x)?.forEach(y => { if (seen.has(y)) return; seen.add(y); q.push(y); const n = g.nodes.get(y); if (n) out.push(n); }); }
  return out.sort((a, b) => IKINDS.indexOf(a.kind) - IKINDS.indexOf(b.kind));
}
/** 上游：这个节点依赖哪些东西 */
export function upstream(g: IGraph, id: string): INode[] {
  const inv = new Map<string, string[]>(); g.out.forEach((bs, a) => bs.forEach(b => inv.set(b, [...(inv.get(b) || []), a])));
  const seen = new Set([id]); const q = [id]; const out: INode[] = [];
  while (q.length) { const x = q.shift()!; (inv.get(x) || []).forEach(y => { if (seen.has(y)) return; seen.add(y); q.push(y); const n = g.nodes.get(y); if (n) out.push(n); }); }
  return out.sort((a, b) => IKINDS.indexOf(a.kind) - IKINDS.indexOf(b.kind));
}
export const countByKind = (ns: INode[]) => IKINDS.map(k => [k, ns.filter(n => n.kind === k).length] as [IKind, number]).filter(x => x[1]);

/** 自动定版本号（照 OpenMetadata：只加不减是次版本；删、改类型、改主键、换来源是主版本；改名和说明是修订）。starts 是改到的节点，拿去算波及面 */
export type Level = '主版本' | '次版本' | '修订';
export function semverOf(prev: Snap, next: Snap): { level: Level | null; reasons: string[]; starts: string[] } {
  const rs: [Level, string][] = []; const starts: string[] = [];
  diff(prev, next).forEach(c => {
    if (c.kind === 'types') { const a = c.before as OType | undefined, b = c.after as OType | undefined;
      if (c.op === '新建') { rs.push(['次版本', `新增类型「${c.name}」`]); return; }
      if (c.op === '删除' && a) { rs.push(['主版本', `删除类型「${c.name}」`]); a.props.forEach(p => starts.push(`p:${a.id}.${p.id}`)); return; }
      if (!a || !b) return;
      if (a.pk !== b.pk) { rs.push(['主版本', `「${b.name}」改了主键`]); starts.push(`p:${b.id}.${a.pk}`); }
      if (a.ds !== b.ds) { rs.push(['主版本', `「${b.name}」换了来源表`]); b.props.forEach(p => starts.push(`p:${b.id}.${p.id}`)); }
      a.props.forEach(p => { const q = b.props.find(x => x.id === p.id); const id = `p:${b.id}.${p.id}`;
        if (!q) { rs.push(['主版本', `删除属性「${b.name}.${p.name}」`]); starts.push(id); }
        else if (q.base !== p.base) { rs.push(['主版本', `「${b.name}.${p.name}」类型 ${p.base} → ${q.base}`]); starts.push(id); }
        else if (q.name !== p.name || q.api !== p.api) { rs.push(['修订', `「${b.name}」属性改名 ${p.name} → ${q.name}`]); starts.push(id); }
        else if (JSON.stringify(p) !== JSON.stringify(q)) rs.push(['修订', `「${b.name}.${q.name}」改了说明或显示`]); });
      b.props.filter(p => !a.props.some(q => q.id === p.id)).forEach(p => rs.push(['次版本', `「${b.name}」新增属性「${p.name}」`]));
      if (a.name !== b.name) rs.push(['修订', `类型改名 ${a.name} → ${b.name}`]);
      return; }
    const id = c.kind === 'links' ? 'l:' + c.id : c.kind === 'actions' ? 'a:' + c.id : '';
    if (c.op === '新建') rs.push(['次版本', `新增${c.kind === 'links' ? '链接' : c.kind === 'actions' ? '动作' : '资源'}「${c.name}」`]);
    else if (c.op === '删除') { rs.push([c.kind === 'groups' ? '修订' : '主版本', `删除「${c.name}」`]); if (id) starts.push(id); }
    else { const a = c.before as unknown as Record<string, unknown>, b = c.after as unknown as Record<string, unknown>;
      const hard = c.kind === 'links' ? ['a', 'b', 'card', 'fk', 'kind'].some(k => a[k] !== b[k]) : c.kind === 'actions' ? JSON.stringify(a.params) !== JSON.stringify(b.params) || JSON.stringify(a.rules) !== JSON.stringify(b.rules) : false;
      rs.push([hard ? '主版本' : '修订', `${hard ? '改了' : '改了说明：'}「${c.name}」${hard ? (c.kind === 'links' ? '的两端或基数' : '的参数或规则') : ''}`]); if (id) starts.push(id); } });
  const level = rs.some(r => r[0] === '主版本') ? '主版本' : rs.some(r => r[0] === '次版本') ? '次版本' : rs.length ? '修订' : null;
  return { level, reasons: rs.sort((x, y) => ['主版本', '次版本', '修订'].indexOf(x[0]) - ['主版本', '次版本', '修订'].indexOf(y[0])).map(r => r[1]), starts: [...new Set(starts)] };
}
export function bump(v: string, level: Level): string { const [a, b, c] = v.split('.').map(Number); return level === '主版本' ? `${a + 1}.0.0` : level === '次版本' ? `${a}.${b + 1}.0` : `${a}.${b}.${c + 1}`; }
export const curSemver = (sem: SemState) => sem.vers?.[0]?.semver || '1.0.0';
/** 本体主干升版本时记一条：版本号按改动自动定 */
export function recordVersion(sem: SemState, prev: Snap, next: Snap, ver: number): VerRec | null {
  const r = semverOf(prev, next); if (!r.level) return null;
  const rec: VerRec = { ver, semver: bump(curSemver(sem), r.level), level: r.level, at: stamp(), reasons: r.reasons };
  (sem.vers ||= []).unshift(rec); sem.vers.splice(20); return rec;
}

// ================= I-2 活的置信度 =================
/** 契约：链接的包含率不能低于下限（默认 90%） */
export const minOf = (l: LinkMap) => l.min ?? 0.9;
export const linkName = (s: Snap, l: LinkMap) => `${tName(s, l.a)} ${l.name} ${tName(s, l.b)}`;
/** 同步时重算链接的包含率。低于契约：已确认的自动降回候选并告警；恢复了再自动确认。ts 为空表示全部 */
export function recheck(sem: SemState, s: Snap, ts?: string[]): Alert[] {
  const out: Alert[] = []; const at = stamp();
  sem.links.filter(l => !ts || ts.includes(l.a) || ts.includes(l.b)).forEach(l => {
    if (l.coverage == null) return; l.b0 ??= l.coverage;
    const v = Math.max(0, Math.min(1, +(l.b0 - (sem.drift?.[l.link] || 0) + (hash(l.link + sem.seq) - 0.5) * 0.006).toFixed(3)));
    const before = l.coverage; l.coverage = Math.min(v, 1); (l.hist ||= []).push({ at, v: l.coverage }); l.hist.splice(0, Math.max(0, l.hist.length - 12));
    if (l.state === '已确认' && l.coverage < minOf(l)) { l.state = '候选'; l.auto = true;
      out.push({ id: 'al' + sem.seq++, at, level: 'bad', text: `链接「${linkName(s, l)}」包含率 ${pct(before)} → ${pct(l.coverage)}，低于契约 ${pct(minOf(l))}：已自动降回候选，用到它的查询会标「可能不准」`, to: 'maps' }); }
    else if (l.auto && l.state === '候选' && l.coverage >= minOf(l)) { l.state = '已确认'; l.auto = false;
      out.push({ id: 'al' + sem.seq++, at, level: 'ok', text: `链接「${linkName(s, l)}」包含率回到 ${pct(l.coverage)}，自动恢复为已确认`, to: 'maps' }); } });
  (sem.alerts ||= []).unshift(...out); sem.alerts.splice(30); return out;
}

// ================= I-5 扇出体检 + 指标计算 =================
/** 指标沿链接分组时会不会把数字放大：从「一」的一侧连到「多」的一侧再求和、计数、求平均，每个对象会重复出现 */
export function fanRisk(s: Snap, linkId: string, t: string, agg: Metric['agg']): { risk: boolean; why: string } {
  const l = s.links.find(x => x.id === linkId); if (!l) return { risk: false, why: '' };
  const A = tName(s, l.a), B = tName(s, l.b);
  if (agg === '最大' || agg === '最小') return { risk: false, why: '最大、最小不受重复影响' };
  if (l.card === '一对一') return { risk: false, why: '一对一，不会重复' };
  if (l.card === '多对多') return { risk: true, why: `${A} 和 ${B} 是多对多，两边都会重复` };
  if (t === l.b) return { risk: true, why: `一个${B}对应多个${A}，连过去后每个${B}会按${A}的个数重复出现` };
  return { risk: false, why: `每个${A}只对应一个${B}，不会重复` };
}
const pidOf = (t: OType | undefined, n: string) => t?.props.find(p => p.name === n)?.id || t?.props.find(p => p.id === n)?.id || '';
function aggOf(xs: Obj[], m: Metric, pid: string): number {
  const nums = xs.map(r => parseFloat(r.v[pid])).filter(n => !isNaN(n));
  return m.agg === '计数' ? xs.length : !nums.length ? 0 : m.agg === '求和' ? nums.reduce((a, b) => a + b, 0) : m.agg === '平均' ? nums.reduce((a, b) => a + b, 0) / nums.length : m.agg === '最大' ? Math.max(...nums) : Math.min(...nums);
}
export interface MetricVal { total: number; groups: [string, number][]; naive?: { total: number; groups: [string, number][] }; risk?: { risk: boolean; why: string } }
/** 算指标：沿链接分组时同时算「直接连接」（会放大）和「按主键去重」两种结果 */
export function evalMetric(o: Onto, s: Snap, sem: SemState, m: Metric, rows?: Obj[]): MetricVal {
  const t = s.types.find(x => x.id === m.t); const all = rows || objects(o, s, sem, m.t);
  const [wk, wv] = m.where.split(/\s*=\s*/); const rs = m.where ? all.filter(r => r.v[pidOf(t, wk)] === wv) : all; const vp = pidOf(t, m.prop);
  const top = (g: Map<string, Obj[]>) => [...g].map(([k, xs]) => [k, aggOf(xs, m, vp)] as [string, number]).sort((a, b) => b[1] - a[1]).slice(0, 6);
  if (!m.via) { const dim = m.dims[0]; const g = new Map<string, Obj[]>(); if (dim) rs.forEach(r => { const k = r.v[pidOf(t, dim)] || '（空）'; g.set(k, [...(g.get(k) || []), r]); });
    return { total: aggOf(rs, m, vp), groups: top(g) }; }
  const l = s.links.find(x => x.id === m.via); if (!l) return { total: aggOf(rs, m, vp), groups: [] };
  const otherId = l.a === m.t ? l.b : l.a; const other = s.types.find(x => x.id === otherId); const op = pidOf(other, m.dims[0] || '');
  const os = new Map(objects(o, s, sem, otherId).map(x => [x.id, x])); const mine = new Map(rs.map(x => [x.id, x]));
  const pairs: [Obj, Obj][] = []; sample(o).edges.forEach(e => { if (e[2] !== l.aName) return; const [ta, tb] = l.a === m.t ? [e[0], e[1]] : [e[1], e[0]]; const x = mine.get(ta), y = os.get(tb); if (x && y) pairs.push([x, y]); });
  const naive = new Map<string, Obj[]>(), dedup = new Map<string, Map<string, Obj>>();
  pairs.forEach(([x, y]) => { const k = (op && y.v[op]) || '（空）'; naive.set(k, [...(naive.get(k) || []), x]); if (!dedup.has(k)) dedup.set(k, new Map()); dedup.get(k)!.set(x.id, x); });
  const dg = new Map([...dedup].map(([k, mm]) => [k, [...mm.values()]]));
  const joined = new Map(pairs.map(([x]) => [x.id, x]));
  return { total: aggOf([...joined.values()], m, vp), groups: top(dg), naive: { total: aggOf(pairs.map(p => p[0]), m, vp), groups: top(naive) }, risk: fanRisk(s, l.id, m.t, m.agg) };
}
/** 每个指标 × 它的类型上的每条链接：按这条链接分组会不会放大 */
export function fanoutAll(s: Snap, sem: SemState): { m: Metric; l: string; name: string; risk: boolean; why: string; used: boolean }[] {
  return sem.metrics.flatMap(m => s.links.filter(l => l.a === m.t || l.b === m.t).map(l => { const r = fanRisk(s, l.id, m.t, m.agg);
    return { m, l: l.id, name: `${tName(s, l.a)} ${l.aName} ${tName(s, l.b)}`, ...r, risk: r.risk && !(m.via === l.id && m.dedup), used: m.via === l.id }; }));
}

// ================= I-3 迁移影子对比 =================
/** 影子期：同一批典型查询（每类对象数、每个指标、词典里「属性 = 值」的词条）在新旧两个版本上各跑一遍 */
export function shadowCompare(o: Onto, prev: Snap, next: Snap, sem: SemState, dropped: string[] = []): [string, string, string][] {
  const semB: SemState = { ...sem, edits: sem.edits.filter(e => !dropped.includes(`${e.t}.${e.prop}`)) };
  const out: [string, string, string][] = []; const n = (v: number) => String(Math.round(v * 10) / 10);
  next.types.filter(t => prev.types.some(x => x.id === t.id)).forEach(t => out.push([`「${t.name}」对象数`, n(objects(o, prev, sem, t.id).length), n(objects(o, next, semB, t.id).length)]));
  sem.metrics.forEach(m => { if (!prev.types.some(t => t.id === m.t) || !next.types.some(t => t.id === m.t)) return;
    out.push([`指标「${m.name}」`, n(evalMetric(o, prev, sem, m).total), n(evalMetric(o, next, semB, m).total)]); });
  sem.terms.forEach(x => { const mm = x.def.match(/(\S+?)\s*=\s*(\S+)/); const [tid, pn] = x.to.split('.'); if (!mm || !pn) return;
    const cnt = (s: Snap, se: SemState) => { const t = s.types.find(y => y.id === tid); const p = t?.props.find(y => y.name === pn); return p ? objects(o, s, se, tid).filter(r => r.v[p.id] === mm[2]).length : 0; };
    out.push([`词条「${x.term}」（${pn} = ${mm[2]}）`, n(cnt(prev, sem)), n(cnt(next, semB))]); });
  return out;
}

// ================= I-4 编辑回流 =================
export interface Feedback { key: string; kind: '数据质量问题' | '映射修正建议'; t: string; prop: string; title: string; detail: string; objs: string[]; from: string; to: string; col: string; table: string }
/** 人反复做的同一种修正：同一属性、同一个源值被改成同一个新值 ≥ 2 次 → 映射修正建议；同一属性被修正的对象 ≥ 3 个 → 数据质量问题 */
export function editFeedback(sem: SemState, s: Snap): Feedback[] {
  const eds = sem.edits.filter(e => (e.state === '生效' || e.state === '被覆盖') && e.prop !== '—' && e.src !== '中台同步' && !e.action.startsWith('撤回'));
  const out: Feedback[] = []; const groups = new Map<string, Edit[]>(); eds.forEach(e => { const k = e.t + '|' + e.prop; groups.set(k, [...(groups.get(k) || []), e]); });
  groups.forEach((es, k) => { const [t, prop] = k.split('|'); const ty = s.types.find(x => x.id === t); const m = sem.maps.find(x => x.t === t); const pm = m?.props.find(x => x.prop === prop);
    const pn = ty?.props.find(p => p.id === prop)?.name || prop; const col = pm?.expr || ''; const table = m?.table || '';
    const pairs = new Map<string, Edit[]>(); es.forEach(e => { const kk = e.from + '→' + e.to; pairs.set(kk, [...(pairs.get(kk) || []), e]); });
    let paired = false;
    pairs.forEach((ps, kk) => { const objs = [...new Set(ps.map(e => e.obj))]; if (objs.length < 2) return; paired = true; const [from, to] = kk.split('→');
      out.push({ key: `${k}|${kk}`, kind: '映射修正建议', t, prop, from, to, col, table, objs, title: `「${ty?.name}.${pn}」的源值「${from || '空'}」被人改成「${to}」${objs.length} 次`,
        detail: /^[a-z_][a-z0-9_]*$/i.test(col) ? `建议在映射里加值转换：CASE WHEN ${col} = '${from}' THEN '${to}' ELSE ${col} END；或请中台核对 ${table}.${col}` : `请中台核对 ${table} 的这一列` }); });
    const objs = [...new Set(es.map(e => e.obj))];
    if (!paired && objs.length >= 3) out.push({ key: k, kind: '数据质量问题', t, prop, from: '', to: '', col, table, objs, title: `「${ty?.name}.${pn}」有 ${objs.length} 个对象被人工修正`, detail: `${table}${col ? '.' + col : ''} 的值和现场不一致，请中台核对：${objs.slice(0, 6).join('、')}${objs.length > 6 ? ' 等' : ''}` }); });
  return out;
}

// ================= I-6 设计规范检查 =================
const ETL = /^(etl|tmp|temp|bak|stg|ods|dwd)_|_(tmp|bak|etl|old|copy)$|临时|备份/i;
const VERFLAG = /^(is_?current|is_?latest|is_?valid|version|ver|row_?version|是否最新|是否当前|是否有效|版本号?)$/i;
const SPLIT = /^(一|二|三|四|甲|乙|丙|[A-Z]|MES|ERP|SCADA|EAM)(车间|系统|厂|部)?|(（.*）|\(.*\))$/;
/** 把 Foundry 文档里的反模式变成自动规则。返回健康问题（建议）和可以清理的资源 */
export function designLint(s: Snap, used?: Set<string>): { issues: { level: 'warn'; text: string; to: string }[]; clean: { text: string; to: string }[] } {
  const issues: { level: 'warn'; text: string; to: string }[] = []; const clean: { text: string; to: string }[] = [];
  s.types.forEach(t => { const to = 't:' + t.id;
    const n = s.actions.filter(a => a.rules.some(r => r.type === t.id)).length; if (n > 10) issues.push({ level: 'warn', text: `设计规范：「${t.name}」挂了 ${n} 个动作（建议不超过 10 个，合并相近的动作）`, to });
    t.props.filter(p => ETL.test(p.name) || ETL.test(p.api) || ETL.test(p.col || '')).forEach(p => issues.push({ level: 'warn', text: `设计规范：「${t.name}.${p.name}」像 ETL 中间字段，业务用户看不懂，通常不该进本体`, to }));
    t.props.filter(p => VERFLAG.test(p.name) || VERFLAG.test(p.api) || VERFLAG.test(p.col || '')).forEach(p => issues.push({ level: 'warn', text: `设计规范：「${t.name}.${p.name}」用一列标版本或当前行；同一对象应只有一份，历史交给编辑记录和双时间`, to }));
    if (used && !used.has(t.id) && usage(t.id).slice(-1)[0] === 0) clean.push({ text: `「${t.name}」最近 30 天没人读写（没有演示页、指标、词条、编辑用到，上月查询 0 次）`, to }); });
  const norm = (n: string) => n.replace(SPLIT, '').trim();
  // 名字去掉系统、车间、部门前缀后相同（如「一车间设备」「二车间设备」）；同名的两个类型另有检查，这里不算
  const by = new Map<string, OType[]>(); s.types.forEach(t => { const k = norm(t.name); if (k) by.set(k, [...(by.get(k) || []), t]); });
  by.forEach((ts, k) => { if (new Set(ts.map(t => t.name)).size > 1 && ts.some(t => t.name !== k)) issues.push({ level: 'warn', text: `设计规范：「${ts.map(t => t.name).join('」「')}」像是同一类东西按系统或部门拆开了，建议合成一个「${k}」，用属性区分`, to: 't:' + ts[0].id }); });
  for (let i = 0; i < s.types.length; i++) for (let j = i + 1; j < s.types.length; j++) { const a = s.types[i], b = s.types[j]; if (!a.ds || !b.ds || a.ds === b.ds) continue;
    const ca = new Set(tableByName(a.ds)?.cols.map(c => c[0]) || []), cb = tableByName(b.ds)?.cols.map(c => c[0]) || []; if (ca.size < 3 || cb.length < 3) continue;
    const share = cb.filter(c => ca.has(c)).length / Math.max(ca.size, cb.length); if (share >= 0.8) issues.push({ level: 'warn', text: `设计规范：「${a.name}」和「${b.name}」的来源表有 ${Math.round(share * 100)}% 的列相同，可能是同一类对象`, to: 't:' + a.id }); }
  return { issues, clean };
}
/** 哪些类型被用到了：演示页、指标、词条、编辑、权限 */
export function usedTypes(sem: SemState | undefined, apps: [string, WsApp | WsAppV4][]): Set<string> {
  const u = new Set<string>();
  sem?.metrics.forEach(m => u.add(m.t)); sem?.terms.forEach(x => u.add(x.to.split('.')[0])); sem?.edits.forEach(e => u.add(e.t)); sem?.policies.forEach(p => u.add(p.t));
  apps.forEach(([, a]) => { const ws = a.lv === 5 ? a.pages.flatMap(p => p.widgets) : a.widgets; ws.forEach(w => { if (w.type) u.add(w.type); }); if (a.lv === 5) a.vars.forEach(v => { if (v.t) u.add(v.t); }); });
  return u;
}

// ================= I-7 双时间 =================
/** 按两种时间回看：valid = 业务上哪一天（取生效时间 ≤ 这天的最新值）；known = 当时系统里已经记下的（记录时间 ≤ 这天）。不给 known 就是「现在知道的」 */
export function asOf(o: Onto, s: Snap, sem: SemState, valid: string, known?: string, t?: string): Obj[] {
  const k = known ? (known.length === 10 ? known + ' 23:59' : known) : '9999';
  const retracted = new Map<string, string>(); sem.edits.filter(e => e.action.startsWith('撤回 ')).forEach(e => retracted.set(e.action.slice(3), ttOf(e)));
  const eds = sem.edits.filter(e => e.prop !== '—' && !e.action.startsWith('撤回') && (!t || e.t === t) && ttOf(e) <= k && vtOf(e) <= valid
    && (e.state === '生效' || (e.state === '已撤回' && (retracted.get(e.id) || '0') > k) || (e.state === '被覆盖' && !!known)));
  return derivedValues(o, s, sem, overlay(baseObjects(o, s).filter(x => !t || x.t === t), byTime(eds)));
}
/** 一个对象的时间线：所有编辑和中台带来的变化，按业务时间排；旧值标「失效」，不删除 */
export const timeline = (sem: SemState, obj: string) => byTime(sem.edits.filter(e => e.obj === obj && e.prop !== '—' && !e.action.startsWith('撤回')));
/** 示例：一台设备状态的三次变化（照方案 3.3 的图）。11-05 才到的 11-02 读数是迟到数据 */
export function seedTimeline(sem: SemState, s: Snap): string | null {
  const t = s.types.find(x => x.id === 'eq'); const p = t?.props.find(x => x.name === '状态'); if (!t || !p) return null;
  const y = new Date().getFullYear(); const mk = (vt: string, tt: string, from: string, to: string, src: Edit['src'], who: string, action: string, note: string): Edit =>
    ({ id: 'e' + sem.seq++, at: tt.slice(5), tt: `${y}-${tt}`, vt: `${y}-${vt}`, who, action, t: 'eq', obj: 'EQ003', prop: p.id, from, to, state: '生效', src, note });
  const es = [mk('10-20', '11-01 02:00', '', '正常', '中台同步', '数据中台', 'eq_theme_daily', '日常同步'),
    mk('11-02', '11-05 02:00', '正常', '高风险', '中台同步', '数据中台', 'eq_theme_daily', '迟到的 T50 数据：11-05 才到，生效时间是 11-02'),
    mk('11-09', '11-09 14:20', '高风险', '停机', '动作', '机修二班', '修改设备状态', '现场停机检修')];
  es[0].sup = es[1].id; es[1].sup = es[2].id;
  sem.edits.filter(e => e.obj === 'EQ003' && e.prop === p.id && e.state === '生效' && !e.sup).forEach(e => { if (vtOf(e) < es[2].vt!) e.sup = es[0].id; });
  sem.edits.push(...es.reverse()); return p.id;
}
