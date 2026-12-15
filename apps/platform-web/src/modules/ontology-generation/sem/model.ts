/* 语义层的计算：从本体建映射、按映射建对象、合并编辑、执行动作、生成 SQL、权限投影、结构迁移。都是纯函数，状态由 store 保存。 */
import { allSources, sample, type Onto } from '../api';
import type { Table } from '../data';
import { fresh, type OAction, type OLink, type OProp, type OType, type Snap } from '../om/model';
import type { OgState } from '../store';
import type { Edit, LinkMap, Metric, MigStep, Migration, Policy, PropMap, SemState, SyncJob, Term, TypeMap } from './types';

export const SEM_ME = '张捷';
const pad = (n: number) => String(n).padStart(2, '0');
export const stamp = () => { const d = new Date(); return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
/** 稳定的伪随机：同一个对象同一个属性每次取到同一个值 */
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967295; };

// ---------- 本体（本体管理的主干） ----------
/** 语义层以本体管理的主干为准；还没打开过本体管理时，按生成结果建一份 */
export const mainOf = (st: OgState, o: Onto): Snap => st.om?.[o.id]?.main || fresh(o).main;
export const allTables = (): Table[] => allSources([]).flatMap(s => s.tables);
export const tableByName = (n: string) => allTables().find(t => t.name === n);
export const sourceOf = (n: string) => allSources([]).find(s => s.tables.some(t => t.name === n));

// ---------- 映射 ----------
function propMap(t: OType, p: OProp, tb: Table | undefined): PropMap {
  // 属性没记列名时（如「状态」来自码表和状态表），按列注释和属性名找一列，作为候选让人确认
  const byNote = !p.col || !tb?.cols.some(c => c[0] === p.col) ? tb?.cols.find(c => c[2].replace(/（.*$/, '') === p.name)?.[0] : undefined;
  if (byNote && p.id !== t.pk) return { prop: p.id, expr: byNote, state: '候选', own: '源表', how: '列注释和属性名一致', conf: 0.9 };
  const col = p.col && tb?.cols.some(c => c[0] === p.col) ? p.col : '';
  const ai = /大模型|AI|推断/.test(p.method) || t.origin === 'AI 起草';
  return { prop: p.id, expr: col, state: !col ? (p.base === '时间序列' ? '候选' : '已确认') : ai ? '候选' : '已确认', own: col || p.base === '时间序列' ? '源表' : '本体',
    how: col ? (p.method === '声明主键' ? '声明主键' : ai ? '列注释 → 大模型补全' : '列名一致') : p.base === '时间序列' ? '时序表按设备分组' : '中台没有这一列：值只来自编辑，存在本体自己的表', conf: col ? (ai ? 0.86 : 1) : null };
}
export function typeMap(t: OType): TypeMap | null {
  if (!t.ds) return null; const tb = tableByName(t.ds);
  const pk = t.props.find(p => p.id === t.pk)?.col || tb?.cols.find(c => c[4] === 'pk')?.[0] || '';
  const ts = tb?.cols.find(c => /timestamp/.test(c[1]))?.[0] || '';
  return { t: t.id, table: t.ds, pk, where: '', mode: tb && tb.rows > 1e6 ? '虚拟' : '物化', props: t.props.map(p => propMap(t, p, tb)), policy: '编辑优先', tsCol: ts, derived: [] };
}
export function linkMap(s: Snap, l: OLink): LinkMap {
  const A = s.types.find(t => t.id === l.a), B = s.types.find(t => t.id === l.b);
  const fk = A?.props.find(p => p.id === l.fk)?.col; const bpk = B?.props.find(p => p.id === B.pk)?.col;
  const fkGuess = fk || (A?.ds && tableByName(A.ds)?.cols.find(c => c[4]?.startsWith('fk:') && c[4].slice(3) === B?.ds)?.[0]) || (bpk && A?.ds && tableByName(A.ds)?.cols.some(c => c[0] === bpk) ? bpk : '');
  const on = l.kind === '连接表' ? `${l.join || '?'}.${A?.api || 'a'}_id = a.${A?.props.find(p => p.id === A.pk)?.col || 'id'}` : fkGuess && bpk ? `a.${fkGuess} = b.${bpk}` : /equip_code/.test(l.desc) ? `replace(a.equip_code, '-', '') = b.equip_id` : '';
  const cov = l.conf != null ? l.conf : on ? 1 : null;
  return { link: l.id, a: l.a, b: l.b, name: l.aName, on, via: l.kind === '连接表' ? l.join || '' : '', coverage: cov, state: l.method === '推断' || l.status === '试验' ? '候选' : on ? '已确认' : '候选' };
}

const SEED_TERMS: Omit<Term, 'id'>[] = [
  { term: '压缩机', aliases: ['空压机', '压气机'], def: '设备的一种，按设备名称识别', to: 'eq', unit: '' },
  { term: '停机', aliases: ['趴窝', '停了'], def: '设备状态 = 停机', to: 'eq.状态', unit: '' },
  { term: '高温', aliases: ['超温', '温度高'], def: '低压涡轮出口温度（T50）连续 3 个窗口超过阈值', to: 'event', unit: '°R' },
  { term: '派工', aliases: ['派单', '开单'], def: '针对一台设备新建检修工单', to: 'action:派发工单', unit: '' },
  { term: '老师傅', aliases: [], def: '机修班组里工龄 10 年以上的人员（示例，需业务确认）', to: 'staff', unit: '' },
];
const SEED_METRICS: Omit<Metric, 'id'>[] = [
  { name: '在修工单数', t: 'wo', agg: '计数', prop: '', where: '状态 = 处理中', dims: ['类型'], unit: '个', desc: '还没完成的工单' },
  { name: '高风险设备数', t: 'eq', agg: '计数', prop: '', where: '状态 = 高风险', dims: [], unit: '台', desc: '状态为高风险的设备' },
  { name: '工单数（按状态）', t: 'wo', agg: '计数', prop: '', where: '', dims: ['状态'], unit: '个', desc: '' },
  { name: '维保次数', t: 'mt', agg: '计数', prop: '', where: '', dims: ['维保类型'], unit: '次', desc: '' },
];
const SEED_POLICIES: Omit<Policy, 'id'>[] = [
  { role: '外包人员', scope: 'prop', t: 'staff', prop: '姓名', effect: '拒绝', cond: '', note: '个人信息，外包看不到' },
  { role: '外包人员', scope: 'type', t: 'wo', prop: '', effect: '允许', cond: '类型 = 保养', note: '只能看保养工单' },
  { role: '车间主任', scope: 'type', t: 'eq', prop: '', effect: '允许', cond: '', note: '' },
];

/** 初次建立语义层：映射从本体主干来，词典、指标、权限给几条示例，结构迁移从数据源的结构变化来 */
export function initSem(o: Onto, s: Snap): SemState {
  let seq = 1; const id = (p: string) => p + seq++;
  const maps = s.types.map(typeMap).filter((x): x is TypeMap => !!x);
  // 两个派生属性示例：设备上数关联的工单、维保记录（读的时候算，不存）
  const eqm = maps.find(m => m.t === 'eq');
  if (eqm) { if (s.types.some(t => t.id === 'wo')) eqm.derived.push({ prop: 'd:wo', name: '工单数', expr: '计数 工单.针对', state: '已确认', how: '读的时候数关联的工单', conf: null, own: '派生' });
    if (s.types.some(t => t.id === 'mt')) eqm.derived.push({ prop: 'd:mt', name: '维保次数', expr: '计数 维保记录.针对', state: '已确认', how: '读的时候数关联的维保记录', conf: null, own: '派生' }); }
  const jobs: SyncJob[] = maps.map(m => { const tb = tableByName(m.table); return { id: id('j'), t: m.t, at: '11-17 02:0' + (seq % 10), kind: '增量', rows: tb?.rows || 0, changed: m.t === 'wo' ? 3 : m.t === 'mt' ? 2 : 0, ms: m.mode === '虚拟' ? 0 : 400 + Math.round(hash(m.t) * 2600), state: '成功', note: m.mode === '虚拟' ? '虚拟映射：不建索引，查询时下推到中台' : '' }; });
  const migs: Migration[] = o.drift === 'open' ? [driftMigration(id('m'))] : [];
  return { maps, links: s.links.map(l => linkMap(s, l)), jobs, edits: [], migs,
    terms: SEED_TERMS.filter(t => !/^\w+/.test(t.to) || s.types.some(x => t.to.startsWith(x.id)) || t.to.startsWith('action')).map(t => ({ ...t, id: id('g') })),
    metrics: SEED_METRICS.filter(m => s.types.some(t => t.id === m.t)).map(m => ({ ...m, id: id('k') })),
    policies: SEED_POLICIES.filter(p => s.types.some(t => t.id === p.t)).map(p => ({ ...p, id: id('r') })), ver: o.ver, seq };
}
export function driftMigration(id: string): Migration {
  return { id, at: '11-17 02:05', table: 'dwd_maintenance', title: 'dwd_maintenance 新增列 remark', state: '待试运行', from: 'source', log: ['11-17 02:05 中台回调：dwd_maintenance 结构变化（新增列 remark varchar）'],
    steps: [{ op: '新增列', target: 'dwd_maintenance.remark', detail: '映射到「维保记录」的新属性「备注」（文本）', impact: '3,412 个维保记录对象需要补这一列的值；不影响已有属性和编辑', ok: true, breaking: false, way: '不需要', edits: 0 }] };
}

/** 本体主干变了以后，补上新类型、新属性、新关系的映射；人改过的映射保留。返回是否有变化 */
export function syncMaps(sem: SemState, s: Snap, ver: number): boolean {
  const before = JSON.stringify([sem.maps, sem.links]);
  s.types.forEach(t => {
    const m = sem.maps.find(x => x.t === t.id); const fresh = typeMap(t);
    if (!fresh) return; if (!m) { sem.maps.push(fresh); return; }
    fresh.props.forEach(p => { if (!m.props.some(q => q.prop === p.prop)) m.props.push(p); });
    m.props = m.props.filter(p => t.props.some(q => q.id === p.prop));
  });
  sem.maps = sem.maps.filter(m => s.types.some(t => t.id === m.t));
  s.links.forEach(l => { if (!sem.links.some(x => x.link === l.id)) sem.links.push(linkMap(s, l)); });
  sem.links = sem.links.filter(x => s.links.some(l => l.id === x.link));
  sem.ver = ver;
  return JSON.stringify([sem.maps, sem.links]) !== before;
}

// ---------- 对象存储：按映射建对象，盖上编辑 ----------
export interface Obj { id: string; t: string; label: string; v: Record<string, string>; edited: Record<string, Edit> }
const cache = new WeakMap<object, Map<string, Obj[]>>();
/** 源数据里的值：样本对象 + 属性的样例，按对象编号稳定地取值（演示数据） */
function baseValue(o: Onto, t: OType, p: OProp, n: { id: string; label: string; d: string; risk?: boolean; par?: string; line: number }, parents: Map<string, string[]>): string {
  if (p.id === t.pk) return n.id;
  if (p.id === t.title) return n.label;
  const smp = p.sample || ''; const h = hash(n.id + p.id);
  if (p.base === '枚举') { const opts = smp.split(/\s*\/\s*/).filter(Boolean); if (t.id === 'eq' && /状态/.test(p.name)) return n.risk ? '高风险' : opts[h < .8 ? 0 : 1] || '正常'; return opts[Math.floor(h * opts.length)] || smp; }
  // 样例是完整日期（如投产日期 2019-06-01）时，按对象错开年月；否则用对象的业务日期
  if (p.base === '日期' && /^\d{4}-\d{2}-\d{2}$/.test(smp)) return `${+smp.slice(0, 4) - Math.floor(h * 6) + 2}-${pad(1 + Math.floor(hash(n.id + 'm') * 12))}-${pad(1 + Math.floor(hash(n.id + 'd') * 27))}`;
  if (p.base === '日期' || p.base === '日期时间') return '2026-' + n.d + (p.base === '日期时间' ? ` ${pad(6 + Math.floor(h * 12))}:${h < .5 ? '00' : '30'}` : '');
  const num = parseFloat(smp.replace(/[^\d.-]/g, '')); if (!isNaN(num) && /^[\d.\s-]+[^\d]*$/.test(smp)) return String(+(num * (0.8 + h * 0.4)).toFixed(num % 1 ? 1 : 0)) + smp.replace(/^[\d.\s-]+/, '');
  const ref = parents.get(n.id); const m = p.col && /(_id|line|equip|owner|assignee)$/.test(p.col) ? ref?.find(x => p.col!.startsWith('line') ? /^L\d/.test(x) : p.col === 'equip_id' ? /^EQ/.test(x) : /^U-/.test(x)) : undefined;
  if (m) return m;
  if (p.base === '时间序列') return '（时序）' + smp;
  return smp.includes('*') || /脱敏/.test(smp) ? smp : smp ? (/\d/.test(smp) && !/^[A-Z]/.test(smp) ? smp : smp) : '';
}
export function baseObjects(o: Onto, s: Snap): Obj[] {
  const smp = sample(o); let byKey = cache.get(smp); if (!byKey) { byKey = new Map(); cache.set(smp, byKey); }
  const key = JSON.stringify(s.types.map(t => [t.id, t.pk, t.title, t.props.map(p => [p.id, p.base, p.sample, p.col])]));
  const hit = byKey.get(key); if (hit) return hit;
  const parents = new Map<string, string[]>(); smp.edges.forEach(e => { parents.set(e[0], [...(parents.get(e[0]) || []), e[1]]); });
  const out: Obj[] = [];
  smp.nodes.forEach(n => { const t = s.types.find(x => x.id === n.t); if (!t) return;
    const v: Record<string, string> = {}; t.props.forEach(p => { v[p.id] = baseValue(o, t, p, n, parents); });
    out.push({ id: n.id, t: n.t, label: n.label, v, edited: {} }); });
  byKey.set(key, out); return out;
}
/** 派生属性的值：「计数 类型名.链接名」= 有多少个该类型的对象通过这条链接连到它 */
function derivedValues(o: Onto, s: Snap, sem: SemState | undefined, objs: Obj[]): Obj[] {
  const ds = (sem?.maps || []).filter(m => m.derived.length); if (!ds.length) return objs;
  const smp = sample(o); const count = new Map<string, number>();
  smp.edges.forEach(e => { const from = smp.nodes.find(n => n.id === e[0]); if (from) { const k = e[1] + '|' + from.t + '|' + e[2]; count.set(k, (count.get(k) || 0) + 1); } });
  return objs.map(x => { const m = ds.find(d => d.t === x.t); if (!m) return x; const v = { ...x.v };
    m.derived.forEach(d => { const [, ref] = d.expr.split(/\s+/); const [tn, rel] = (ref || '').split('.'); const tid = s.types.find(t => t.name === tn)?.id || ''; v[d.prop] = String(count.get(x.id + '|' + tid + '|' + rel) || 0); });
    return { ...x, v }; });
}
/** 读对象：源数据 + 生效的编辑（编辑按时间先后，后面的盖前面的）+ 派生属性 */
export function objects(o: Onto, s: Snap, sem: SemState | undefined, t?: string): Obj[] {
  return derivedValues(o, s, sem, merged(o, s, sem, t));
}
function merged(o: Onto, s: Snap, sem: SemState | undefined, t?: string): Obj[] {
  const base = baseObjects(o, s).filter(x => !t || x.t === t);
  const eds = (sem?.edits || []).filter(e => e.state === '生效' && (!t || e.t === t)); if (!eds.length) return base;
  const by = new Map<string, Edit[]>(); eds.forEach(e => by.set(e.obj, [...(by.get(e.obj) || []), e]));
  return base.map(x => { const es = by.get(x.id); if (!es) return x; const v = { ...x.v }; const edited: Record<string, Edit> = {};
    es.slice().reverse().forEach(e => { v[e.prop] = e.to; edited[e.prop] = e; }); return { ...x, v, edited }; });
}
export const objById = (o: Onto, s: Snap, sem: SemState | undefined, id: string) => objects(o, s, sem).find(x => x.id === id);

// ---------- 动作：写编辑，不改源表 ----------
/** 动作参数对到属性：参数名去掉「新的」「新」后和属性名相同，或包含属性名 */
export const paramProp = (t: OType, param: string) => { const n = param.replace(/^新的?/, ''); return t.props.find(p => p.name === n) || t.props.find(p => n.includes(p.name) || p.name.includes(n)); };
/** 执行动作：修改规则对每个能对上属性的参数写一条编辑；新建、删除在演示里只记一条日志式编辑 */
export function runAction(sem: SemState, s: Snap, o: Onto, a: OAction, objId: string, values: Record<string, string>, who = SEM_ME): Edit[] {
  const out: Edit[] = []; const at = stamp();
  a.rules.forEach(r => { const t = s.types.find(x => x.id === r.type); if (!t) return;
    const obj = objById(o, s, sem, objId);
    if (r.op === '修改' && obj && obj.t === t.id) a.params.forEach(pa => { const p = paramProp(t, pa.name); const to = values[pa.name];
      if (!p || p.id === t.pk || to == null || to === '' || to === obj.v[p.id]) return;
      out.push({ id: 'e' + sem.seq++, at, who, action: a.name, t: t.id, obj: obj.id, prop: p.id, from: obj.v[p.id] || '', to, state: '生效', src: '动作' }); });
    if (r.op !== '修改') out.push({ id: 'e' + sem.seq++, at, who, action: a.name, t: t.id, obj: values[a.params[0]?.name] || '（新对象）', prop: '—', from: '', to: r.op + '：' + Object.entries(values).map(([k, v]) => k + '=' + v).join('，'), state: '生效', src: '动作' });
  });
  sem.edits.unshift(...out); return out;
}
/** 直接改一个属性（表格里改单元格） */
export function editProp(sem: SemState, o: Onto, s: Snap, objId: string, propId: string, to: string, who = SEM_ME): Edit | null {
  const obj = objById(o, s, sem, objId); if (!obj || obj.v[propId] === to) return null;
  const e: Edit = { id: 'e' + sem.seq++, at: stamp(), who, action: '直接修改', t: obj.t, obj: obj.id, prop: propId, from: obj.v[propId] || '', to, state: '生效', src: '表格直接改' };
  sem.edits.unshift(e); return e;
}
/** 数据源来了新数据，改到了用户编辑过的属性：按类型的冲突策略处理 */
export function sourceUpdate(sem: SemState, objId: string, propId: string): Edit[] {
  const hit = sem.edits.filter(e => e.obj === objId && e.prop === propId && e.state === '生效');
  const m = sem.maps.find(x => hit[0] && x.t === hit[0].t);
  if (m?.policy === '时间新的优先') hit.forEach(e => { e.state = '被覆盖'; });
  return hit;
}

// ---------- 语义查询 → SQL ----------
export interface Cond { prop: string; op: '=' | '≠' | '包含' | '>' | '<'; val: string }
export interface Query { t: string; where: Cond[]; around: string; cols: string[]; limit: number }
const q = (s: string) => "'" + s.replace(/'/g, "''") + "'";
/** 生成下推到数据中台的 SQL：主表按映射取列，沿链接 join，过滤条件按属性映射成列表达式 */
export function toSql(s: Snap, sem: SemState, qy: Query): { sql: string; problems: string[] } {
  const t = s.types.find(x => x.id === qy.t); const m = sem.maps.find(x => x.t === qy.t); const problems: string[] = [];
  if (!t || !m) return { sql: '', problems: ['这个类型还没有映射到表'] };
  const col = (pid: string, alias = 'a', mm = m, tt = t) => { const pm = mm.props.find(p => p.prop === pid); const name = tt.props.find(p => p.id === pid)?.name || pid;
    if (!pm?.expr) { problems.push(`「${name}」没有映射到列，只能从编辑记录里取`); return `NULL /* ${name} */`; }
    return /^[a-z_][a-z0-9_]*$/i.test(pm.expr) ? `${alias}.${pm.expr}` : pm.expr.replace(/\b([a-z_][a-z0-9_]*)\b(?![.(])/gi, (w) => tableByName(mm.table)?.cols.some(c => c[0] === w) ? alias + '.' + w : w); };
  const sel = (qy.cols.length ? qy.cols : [t.pk, t.title]).map(pid => `${col(pid)} AS "${t.props.find(p => p.id === pid)?.name || pid}"`);
  let from = `${m.table} a`;
  if (qy.around) { const lm = sem.links.find(x => x.link === qy.around); const other = lm && (lm.a === t.id ? lm.b : lm.a); const om = sem.maps.find(x => x.t === other); const ot = s.types.find(x => x.id === other);
    if (lm && om && ot) { const on = lm.a === t.id ? lm.on : lm.on.replace(/\ba\./g, '§.').replace(/\bb\./g, 'a.').replace(/§\./g, 'b.');
      from += `\n  JOIN ${om.table} b ON ${on || '/* 没有连接条件 */ 1 = 1'}`; sel.push(`b.${om.pk} AS "${ot.name}"`); if (!lm.on) problems.push('这条链接还没有确认连接条件'); if (lm.state === '候选') problems.push(`链接「${lm.name}」还是候选，结果可能不准`); } }
  const w = [m.where, ...qy.where.map(c => { const e = col(c.prop); return c.op === '包含' ? `${e} LIKE ${q('%' + c.val + '%')}` : `${e} ${c.op === '≠' ? '<>' : c.op} ${/^-?\d+(\.\d+)?$/.test(c.val) ? c.val : q(c.val)}`; })].filter(Boolean);
  return { sql: `SELECT ${sel.join(',\n       ')}\nFROM ${from}${w.length ? '\nWHERE ' + w.join('\n  AND ') : ''}\nLIMIT ${qy.limit};`, problems: [...new Set(problems)] };
}
/** 在对象存储（样本）上执行同一个查询，得到结果行；和 SQL 一起展示 */
export function runQuery(o: Onto, s: Snap, sem: SemState, qy: Query, role = ''): { rows: Obj[]; total: number; masked: string[]; hidden: number } {
  const t = s.types.find(x => x.id === qy.t); if (!t) return { rows: [], total: 0, masked: [], hidden: 0 };
  let rows = objects(o, s, sem, qy.t).filter(x => qy.where.every(c => { const v = x.v[c.prop] ?? ''; const n = parseFloat(v), m = parseFloat(c.val);
    return c.op === '=' ? v === c.val : c.op === '≠' ? v !== c.val : c.op === '包含' ? v.includes(c.val) : c.op === '>' ? n > m : n < m; }));
  const pr = project(s, sem, role, qy.t); const before = rows.length; rows = rows.filter(pr.rowOk);
  return { rows: rows.slice(0, qy.limit).map(r => ({ ...r, v: Object.fromEntries(Object.entries(r.v).map(([k, v]) => [k, pr.masked.includes(k) ? '***' : v])) })), total: rows.length, masked: pr.masked, hidden: before - rows.length };
}

// ---------- 权限投影：拒绝优先，属性拒绝时值打码，类型有条件时只留满足条件的对象 ----------
export function project(s: Snap, sem: SemState, role: string, t: string) {
  const ps = sem.policies.filter(p => p.role === role && p.t === t); const type = s.types.find(x => x.id === t);
  const denyType = ps.some(p => p.scope === 'type' && p.effect === '拒绝' && !p.cond);
  const conds = ps.filter(p => p.scope === 'type' && p.effect === '允许' && p.cond).map(p => { const [k, v] = p.cond.split(/\s*=\s*/); return { pid: type?.props.find(x => x.name === k)?.id || '', v }; });
  const masked = ps.filter(p => p.scope === 'prop' && p.effect === '拒绝').map(p => type?.props.find(x => x.name === p.prop)?.id || '').filter(Boolean);
  return { masked, denyType: !!role && denyType, rowOk: (r: Obj) => !role ? true : denyType ? false : conds.every(c => r.v[c.pid] === c.v) };
}
export const ROLES = ['', '车间主任', '外包人员', '数据中台'];

// ---------- 结构迁移 ----------
/** 试运行：逐步检查能不能执行，写影响；不改任何东西 */
export function dryRun(m: Migration, s: Snap): Migration { const t = s.types.find(x => x.ds === m.table);
  m.steps = m.steps.map(st => ({ ...st, ok: !st.breaking || (st.way !== '不需要' && !(st.way === '类型转换' && st.op !== '改类型')) }));
  m.state = '已试运行'; m.log.push(`${stamp()} 试运行：${m.steps.filter(x => x.ok).length}/${m.steps.length} 步可以执行${t ? `，影响「${t.name}」` : ''}；没有改任何数据`); return m; }
/** 本体主干的改动里，哪些是破坏性的（照 Foundry）：改主键、改属性类型、删掉有编辑的属性、换数据源。返回要建的迁移步骤 */
export function breakingSteps(prev: Snap, next: Snap, sem: SemState): MigStep[] {
  const out: MigStep[] = [];
  next.types.forEach(t => { const a = prev.types.find(x => x.id === t.id); if (!a) return;
    const n = (pid: string) => sem.edits.filter(e => e.obj && e.t === t.id && e.prop === pid && e.state === '生效').length;
    if (a.pk !== t.pk) out.push({ op: '改主键', target: t.name, detail: `主键从「${a.props.find(p => p.id === a.pk)?.name}」改成「${t.props.find(p => p.id === t.pk)?.name}」`, impact: `已有的 ${sem.edits.filter(e => e.t === t.id).length} 条编辑按旧主键记，会对不上`, ok: false, breaking: true, way: '不需要', edits: sem.edits.filter(e => e.t === t.id).length });
    if (a.ds !== t.ds) out.push({ op: '换来源表', target: t.name, detail: `数据源从 ${a.ds || '无'} 换成 ${t.ds || '无'}`, impact: '对象要按新表重建；编辑按主键迁移', ok: false, breaking: true, way: '不需要', edits: sem.edits.filter(e => e.t === t.id).length });
    a.props.forEach(p => { const q = t.props.find(x => x.id === p.id);
      if (!q && n(p.id)) out.push({ op: '删除列', target: `${t.name}.${p.name}`, detail: `删掉属性「${p.name}」`, impact: `这个属性上有 ${n(p.id)} 条编辑`, ok: false, breaking: true, way: '不需要', edits: n(p.id) });
      if (q && q.base !== p.base) out.push({ op: '改类型', target: `${t.name}.${p.name}`, detail: `类型 ${p.base} → ${q.base}`, impact: n(p.id) ? `有 ${n(p.id)} 条编辑要转成新类型` : '已有的值要转成新类型', ok: false, breaking: true, way: '不需要', edits: n(p.id) }); }); });
  return out;
}

// ---------- 映射导出：给数据中台的配置 ----------
export function mappingYaml(s: Snap, sem: SemState): string {
  const lines: string[] = ['# 语义层映射：数据中台的表 → 本体', 'version: ' + sem.ver, 'objectTypes:'];
  sem.maps.forEach(m => { const t = s.types.find(x => x.id === m.t); if (!t) return;
    lines.push(`  - apiName: ${t.api}`, `    displayName: ${t.name}`, `    source: ${m.table}`, `    primaryKey: ${m.pk}`, `    mode: ${m.mode === '物化' ? 'indexed' : 'virtual'}`, `    conflict: ${m.policy === '编辑优先' ? 'edits-win' : 'source-wins'}`);
    if (m.where) lines.push(`    where: "${m.where}"`);
    lines.push('    properties:'); m.props.forEach(p => { const pp = t.props.find(x => x.id === p.prop); if (pp) lines.push(`      ${pp.api}: { expr: "${p.expr || ''}", type: ${pp.base}, status: ${p.state} }`); }); });
  lines.push('linkTypes:'); sem.links.forEach(l => { const a = s.types.find(x => x.id === l.a), b = s.types.find(x => x.id === l.b); lines.push(`  - { name: ${l.name}, from: ${a?.api}, to: ${b?.api}, on: "${l.on}", status: ${l.state} }`); });
  return lines.join('\n');
}
