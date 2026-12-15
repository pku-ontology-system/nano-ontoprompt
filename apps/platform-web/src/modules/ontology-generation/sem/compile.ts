/* 统一编译器（创新 I-8）：对象查询、指标、派生属性、问数都先变成同一种「语义查询计划」（读对象 → 时点 → 过滤 → 沿链接 → 派生 → 聚合 → 权限 → 投影），
   试编译（查属性、连接条件、扇出、权限）通过后再出中台方言的 SQL。照 dbt MetricFlow 的 DataflowPlan 和 Wren AI 的试编译。 */
import type { Onto } from '../api';
import type { OType, Snap } from '../om/model';
import { asOf, fanRisk } from './innov';
import { objects, project, q, tableByName, type Cond, type Obj, type Query } from './model';
import type { Metric, SemState, TypeMap } from './types';

/** 编译器的输入：语义查询，可带聚合和分组（group 里 b: 开头的是沿链接那一端的属性） */
export interface SemQ extends Query { agg?: { fn: Metric['agg']; prop?: string }; group?: string[]; dedup?: boolean }
export interface PNode { id: string; op: '读对象' | '时点' | '过滤' | '沿链接' | '派生' | '聚合' | '权限' | '投影'; detail: string; in: string[]; warn?: boolean }
export interface Compiled { plan: PNode[]; sql: string; problems: string[]; errors: string[]; avail: string[] }
const FN: Record<Metric['agg'], string> = { 计数: 'COUNT', 求和: 'SUM', 平均: 'AVG', 最大: 'MAX', 最小: 'MIN' };

/** 属性 → 列表达式（alias 是表别名）；没映射到列时记问题 */
function colExpr(pid: string, alias: string, m: TypeMap, t: OType, problems: string[]): string {
  const pm = m.props.find(p => p.prop === pid); const name = t.props.find(p => p.id === pid)?.name || pid;
  if (!pm?.expr) { problems.push(`「${name}」没有映射到列，只能从编辑记录里取`); return `NULL /* ${name} */`; }
  return /^[a-z_][a-z0-9_]*$/i.test(pm.expr) ? `${alias}.${pm.expr}` : pm.expr.replace(/\b([a-z_][a-z0-9_]*)\b(?![.(])/gi, w => tableByName(m.table)?.cols.some(c => c[0] === w) ? alias + '.' + w : w);
}
/** 把链接的连接条件转成「from 这边是 a」的方向 */
const orient = (on: string, flip: boolean) => !flip ? on : on.replace(/\ba\./g, '§.').replace(/\bb\./g, 'a.').replace(/§\./g, 'b.');

export function compile(s: Snap, sem: SemState, qy: SemQ, role = ''): Compiled {
  const plan: PNode[] = []; const problems: string[] = []; const errors: string[] = [];
  const t = s.types.find(x => x.id === qy.t); const m = sem.maps.find(x => x.t === qy.t);
  if (!t || !m) return { plan, sql: '', problems: ['这个类型还没有映射到表'], errors: ['这个类型还没有映射到表'], avail: [] };
  const avail = [...t.props.map(p => p.name), ...m.derived.map(d => d.name || d.prop)];
  const known = (pid: string) => t.props.some(p => p.id === pid) || m.derived.some(d => d.prop === pid);
  const node = (op: PNode['op'], detail: string, warn = false) => { const n: PNode = { id: 'n' + plan.length, op, detail, in: plan.length ? [plan[plan.length - 1].id] : [], warn }; plan.push(n); return n; };
  const nm = (pid: string) => t.props.find(p => p.id === pid)?.name || m.derived.find(d => d.prop === pid)?.name || pid;
  node('读对象', `${t.name} ← ${m.table}（${m.mode}）`);
  if (qy.asOf) node('时点', `业务时间 ${qy.asOf}${qy.known ? ` · 系统时间 ${qy.known}` : ''}：编辑按生效时间回看`);
  [...qy.where.map(c => c.prop), ...qy.cols, ...(qy.group || []).filter(g => !g.startsWith('b:')), ...(qy.agg?.prop ? [qy.agg.prop] : [])].forEach(pid => { if (!known(pid)) errors.push(`「${t.name}」上没有属性「${pid}」`); });
  // 过滤
  const w = [m.where, ...qy.where.filter(c => known(c.prop)).map(c => { const e = colExpr(c.prop, 'a', m, t, problems); return c.op === '包含' ? `${e} LIKE ${q('%' + c.val + '%')}` : `${e} ${c.op === '≠' ? '<>' : c.op} ${/^-?\d+(\.\d+)?$/.test(c.val) ? c.val : q(c.val)}`; })].filter(Boolean);
  if (qy.where.length) node('过滤', qy.where.map(c => `${nm(c.prop)} ${c.op} ${c.val}`).join('，'));
  // 沿链接
  let from = `${m.table} a`; let ot: OType | undefined; let om: TypeMap | undefined;
  if (qy.around) { const lm = sem.links.find(x => x.link === qy.around); const other = lm && (lm.a === t.id ? lm.b : lm.a); om = sem.maps.find(x => x.t === other); ot = s.types.find(x => x.id === other);
    if (!lm || !om || !ot) errors.push('这条链接两端没有都映射到表');
    else { from += `\n  JOIN ${om.table} b ON ${orient(lm.on, lm.a !== t.id) || '/* 没有连接条件 */ 1 = 1'}`;
      if (!lm.on) problems.push('这条链接还没有确认连接条件'); if (lm.state === '候选') problems.push(`链接「${lm.name}」还是候选，结果可能不准`);
      node('沿链接', `${t.name} — ${lm.name} — ${ot.name}${lm.state === '候选' ? '（候选）' : ''}`, lm.state === '候选' || !lm.on);
      if (ot) avail.push(...ot.props.map(p => `${ot!.name}.${p.name}`)); } }
  // 派生属性：编译成相关子查询
  const derivedSql = (pid: string) => { const d = m.derived.find(x => x.prop === pid)!; const [, ref] = d.expr.split(/\s+/); const [tn, rel] = (ref || '').split('.');
    const wt = s.types.find(x => x.name === tn); const l = s.links.find(x => x.a === wt?.id && x.b === t.id && x.aName === rel); const lm = l && sem.links.find(x => x.link === l.id); const wm = wt && sem.maps.find(x => x.t === wt.id);
    if (!lm?.on || !wm) { problems.push(`派生属性「${d.name}」的链接没有连接条件`); return `NULL /* ${d.name} */`; }
    return `(SELECT COUNT(*) FROM ${wm.table} x WHERE ${lm.on.replace(/\ba\./g, '§.').replace(/\bb\./g, 'a.').replace(/§\./g, 'x.')})`; };
  const isD = (pid: string) => m.derived.some(d => d.prop === pid);
  if ([...qy.cols, ...(qy.group || [])].some(isD)) node('派生', [...qy.cols, ...(qy.group || [])].filter(isD).map(nm).join('、') + '：读的时候算');
  // 权限：拒绝优先；条件变成过滤，被拒绝的属性打码
  const pr = role ? project(s, sem, role, t.id) : null;
  if (pr?.denyType) errors.push(`「${role}」看不到「${t.name}」`);
  const pw = pr ? sem.policies.filter(p => p.role === role && p.t === t.id && p.scope === 'type' && p.effect === '允许' && p.cond).map(p => { const [k, v] = p.cond.split(/\s*=\s*/); const pid = t.props.find(x => x.name === k)?.id || ''; return `${colExpr(pid, 'a', m, t, problems)} = ${q(v)} /* 权限：${role} */`; }) : [];
  if (pr && (pr.masked.length || pw.length)) node('权限', `${role}：${[...pw.length ? [`只看 ${pw.length} 个条件内的对象`] : [], ...pr.masked.length ? [`${pr.masked.map(nm).join('、')} 打码`] : []].join('，')}`);
  const where = [...w, ...pw];
  const col = (pid: string) => pr?.masked.includes(pid) ? `'***'` : isD(pid) ? derivedSql(pid) : colExpr(pid, 'a', m, t, problems);
  const used = [...qy.where.map(c => c.prop), ...qy.cols].filter(known);
  if (used.some(pid => m.props.find(p => p.prop === pid)?.state === '候选')) problems.push('用到了候选映射，结果可能不准');
  let sql: string;
  if (qy.agg) {
    // 聚合：分组键可以在链接那一端；从「一」连到「多」会扇出，计数自动按主键去重，求和、平均改成先去重再算
    const gs = (qy.group || []).map(g => g.startsWith('b:') ? { e: ot && om ? colExpr(g.slice(2), 'b', om, ot, problems) : 'NULL', n: ot?.props.find(p => p.id === g.slice(2))?.name || g } : { e: col(g), n: nm(g) });
    const fan = qy.around ? fanRisk(s, qy.around, t.id, qy.agg.fn) : { risk: false, why: '' };
    const val = qy.agg.prop ? col(qy.agg.prop) : '*'; const pkc = colExpr(t.pk, 'a', m, t, problems);
    const dedup = fan.risk && (qy.dedup || qy.agg.fn === '计数');
    if (fan.risk && !dedup) errors.push(`扇出：${fan.why}；${qy.agg.fn}会被放大。勾上「按主键去重」再算`);
    node('聚合', `${qy.agg.fn}${qy.agg.prop ? ' ' + nm(qy.agg.prop) : ''}${gs.length ? ' · 按 ' + gs.map(g => g.n).join('、') : ''}${fan.risk ? (dedup ? ' · 已按主键去重' : ' · 会扇出') : ''}`, fan.risk && !dedup);
    if (fan.risk && dedup) problems.push(`扇出：${fan.why}；已自动按主键去重`);
    const sel = [...gs.map(g => `${g.e} AS "${g.n}"`)]; const gb = gs.length ? `\nGROUP BY ${gs.map(g => g.e).join(', ')}` : '';
    if (dedup && qy.agg.fn !== '计数') sql = `WITH base AS (\n  SELECT DISTINCT ${pkc} AS pk${gs.map((g, i) => `, ${g.e} AS g${i}`).join('')}, ${val} AS v\n  FROM ${from}${where.length ? '\n  WHERE ' + where.join('\n    AND ') : ''}\n)\nSELECT ${[...gs.map((g, i) => `g${i} AS "${g.n}"`), `${FN[qy.agg.fn]}(v) AS "${qy.agg.fn}"`].join(', ')}\nFROM base${gs.length ? '\nGROUP BY ' + gs.map((_, i) => 'g' + i).join(', ') : ''};`;
    else sql = `SELECT ${[...sel, `${FN[qy.agg.fn]}(${dedup ? 'DISTINCT ' + pkc : val}) AS "${qy.agg.fn}"`].join(',\n       ')}\nFROM ${from}${where.length ? '\nWHERE ' + where.join('\n  AND ') : ''}${gb}\nORDER BY ${gs.length + 1} DESC\nLIMIT ${qy.limit};`;
  } else {
    const sel = (qy.cols.length ? qy.cols : [t.pk, t.title]).filter(known).map(pid => `${col(pid)} AS "${nm(pid)}"`);
    if (qy.around && om && ot) sel.push(`b.${om.pk} AS "${ot.name}"`);
    sql = `SELECT ${sel.join(',\n       ')}\nFROM ${from}${where.length ? '\nWHERE ' + where.join('\n  AND ') : ''}\nLIMIT ${qy.limit};`;
  }
  if (qy.asOf) sql = `-- 时点：业务时间 ${qy.asOf}${qy.known ? `，系统时间 ${qy.known}` : ''}；当时的值从编辑时间线取（双时间）\n` + sql;
  node('投影', qy.agg ? '分组和聚合值' : `${(qy.cols.length ? qy.cols : [t.pk, t.title]).length} 列 · 最多 ${qy.limit} 行`);
  return { plan, sql: errors.length && !sql ? '' : sql, problems: [...new Set(problems)], errors: [...new Set(errors)], avail };
}
/** 兼容旧接口：只要 SQL 和问题 */
export const toSql = (s: Snap, sem: SemState, qy: SemQ) => { const c = compile(s, sem, qy); return { sql: c.sql, problems: c.problems }; };

/** 指标编译成语义查询：条件、聚合、分组（沿链接时分组在对方那一端） */
export function metricQ(s: Snap, m: Metric): SemQ {
  const t = s.types.find(x => x.id === m.t); const pid = (ty: OType | undefined, n: string) => ty?.props.find(p => p.name === n)?.id || n;
  const l = m.via ? s.links.find(x => x.id === m.via) : undefined; const other = l ? s.types.find(x => x.id === (l.a === m.t ? l.b : l.a)) : undefined;
  const [wk, wv] = m.where.split(/\s*=\s*/);
  return { t: m.t, where: m.where ? [{ prop: pid(t, wk), op: '=', val: wv || '' }] : [], around: m.via || '', cols: [], limit: 100, agg: { fn: m.agg, prop: m.prop ? pid(t, m.prop) : undefined },
    group: m.dims.map(d => other ? 'b:' + pid(other, d) : pid(t, d)), dedup: m.dedup };
}

/** 在对象存储（样本）上执行同一个查询；带时点时从编辑时间线取当时的值 */
export function runQuery(o: Onto, s: Snap, sem: SemState, qy: SemQ, role = ''): { rows: Obj[]; total: number; masked: string[]; hidden: number } {
  const t = s.types.find(x => x.id === qy.t); if (!t) return { rows: [], total: 0, masked: [], hidden: 0 };
  const src = qy.asOf ? asOf(o, s, sem, qy.asOf, qy.known, qy.t) : objects(o, s, sem, qy.t);
  let rows = src.filter(x => qy.where.every((c: Cond) => { const v = x.v[c.prop] ?? ''; const n = parseFloat(v), mm = parseFloat(c.val);
    return c.op === '=' ? v === c.val : c.op === '≠' ? v !== c.val : c.op === '包含' ? v.includes(c.val) : c.op === '>' ? n > mm : n < mm; }));
  const pr = project(s, sem, role, qy.t); const before = rows.length; rows = rows.filter(pr.rowOk);
  return { rows: rows.slice(0, qy.limit).map(r => ({ ...r, v: Object.fromEntries(Object.entries(r.v).map(([k, v]) => [k, pr.masked.includes(k) ? '***' : v])) })), total: rows.length, masked: pr.masked, hidden: before - rows.length };
}
