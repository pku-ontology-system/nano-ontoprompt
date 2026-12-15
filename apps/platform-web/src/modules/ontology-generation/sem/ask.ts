/* 中文问数三件套（创新 I-9）：
   ① 大模型只输出受限的查询 JSON（对象、条件、沿链接、聚合、分组、时点），不写 SQL（照 Cube AI API）；
   ② 值链接：条件里的值先对到真实取值（「趴窝」→ 停机、「三号机」→ EQ003），对不上的去掉（照 SuperSonic）；
   ③ 交给统一编译器试编译，出错时把可用属性告诉模型（照 Wren AI）。
   还没接大模型：第 ① 步用规则模拟，故意保留用户的原话，让第 ② 步来纠正。 */
import type { Onto } from '../api';
import type { OType, Snap } from '../om/model';
import { compile, type Compiled, type SemQ } from './compile';
import { objects, type Cond } from './model';
import type { SemState } from './types';

/** 模型输出的查询 JSON（字段用中文名，便于人看） */
export interface AskJson { 对象: string; 条件: { 属性: string; 比较: Cond['op']; 值: string }[]; 沿链接: string | null; 聚合: string | null; 分组: string[]; 时点: string | null; 系统时间: string | null }
export interface AskResult { json: AskJson; q: SemQ; notes: string[]; dropped: string[]; compiled: Compiled }

const CN: Record<string, number> = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
/** 「三」「十二」「3」→ 数字 */
export function cnNum(x: string): number | null {
  if (/^\d+$/.test(x)) return +x; if (!x || [...x].some(c => !(c in CN))) return null;
  if (x.length === 1) return CN[x]; if (x[0] === '十') return 10 + (CN[x[1]] || 0); if (x[1] === '十') return CN[x[0]] * 10 + (CN[x[2]] || 0); return null;
}
const enumOf = (t: OType, pid: string) => { const p = t.props.find(x => x.id === pid); return p?.base === '枚举' ? (p.sample || '').split(/\s*\/\s*/).filter(Boolean) : []; };

/** 值链接：原话 → 真实取值。依次试：原样、业务词典的别名、编号（「三号机」）、近似；都不行返回 null */
export function valueLink(o: Onto, s: Snap, sem: SemState, t: string, pid: string, raw: string): { val: string; how: string } | null {
  const ty = s.types.find(x => x.id === t); const p = ty?.props.find(x => x.id === pid); if (!ty || !p) return null;
  const opts = enumOf(ty, pid);
  if (opts.includes(raw)) return { val: raw, how: '原样' };
  const term = sem.terms.find(x => x.to === `${t}.${p.name}` && (x.term === raw || x.aliases.includes(raw)));
  const dv = term?.def.match(/=\s*(\S+)/)?.[1]; if (dv) return { val: dv, how: `词典：「${raw}」→「${dv}」` };
  const n = raw.match(/^([一二两三四五六七八九十\d]+)\s*号/); const num = n && cnNum(n[1]);
  if (num != null && (pid === ty.pk || pid === ty.title)) { const hit = objects(o, s, sem, t).find(x => new RegExp(`^${num}\\s*号`).test(x.label));
    if (hit) return { val: pid === ty.pk ? hit.id : hit.label, how: `编号：「${raw}」→「${pid === ty.pk ? hit.id : hit.label}」` }; }
  const near = opts.find(x => x.includes(raw) || raw.includes(x)); if (near) return { val: near, how: `近似：「${raw}」→「${near}」` };
  if (!opts.length && pid !== ty.pk) return { val: raw, how: '原样（不是枚举，不校验）' };
  return null;
}

/** 第 ① 步（模拟大模型）：一句话 → 查询 JSON。值保留原话 */
export function llmJson(text: string, s: Snap, sem: SemState): AskJson | null {
  let t = ''; const conds: AskJson['条件'] = []; const T = (id: string) => s.types.find(y => y.id === id);
  const matched = sem.terms.map(x => ({ x, w: [x.term, ...x.aliases].find(w => w && text.includes(w)) })).filter(m => m.w);
  matched.forEach(({ x, w }) => { const [tid, pn] = x.to.split('.');
    if (!pn && T(x.to)) { t ||= x.to; if (/名称/.test(x.def)) conds.push({ 属性: T(x.to)!.props.find(p => p.id === T(x.to)!.title)!.name, 比较: '包含', 值: x.term }); }
    if (pn && /=/.test(x.def) && T(tid)?.props.some(p => p.name === pn)) { t ||= tid; conds.push({ 属性: pn, 比较: '=', 值: w! }); } });
  const agg = /多少|几台|几个|几条|几次|数量|总数|一共/.test(text) ? '计数' : null;
  // 数的是什么：「多少台设备」「几台高风险设备」→ 量词后面出现的类型
  const after = agg ? text.slice(text.search(/多少|几|数量|总数|一共/)) : '';
  const counted = agg ? s.types.find(ty => after.includes(ty.name) || ty.aliases.some(x => after.includes(x))) : undefined;
  if (counted && !conds.length) t = counted.id;
  s.types.forEach(ty => { if (!t && (text.includes(ty.name) || ty.aliases.some(a => text.includes(a)))) t = ty.id; });
  const num = text.match(/([一二两三四五六七八九十\d]+)\s*号(机|设备|压缩机|线)?/);
  if (!t && num) t = 'eq';
  const ty = T(t); if (!ty) return null;
  ty.props.filter(p => p.base === '枚举').forEach(p => enumOf(ty, p.id).filter(v => text.includes(v) && !conds.some(c => c.属性 === p.name)).forEach(v => conds.push({ 属性: p.name, 比较: '=', 值: v })));
  if (num && !conds.some(c => c.属性 === ty.props.find(p => p.id === ty.pk)?.name)) conds.push({ 属性: ty.props.find(p => p.id === ty.pk)!.name, 比较: '=', 值: num[0] });
  // 分组：「每条产线」「按类型」「每种工单类型」。先找本类型的属性，再找沿链接那一端的类型和属性
  const gi = text.search(/每|按|各/); const gtxt = gi >= 0 ? text.slice(gi + 1, agg ? text.search(/多少|几|数量|总数|一共/) : undefined) : '';
  const links = s.links.filter(l => l.a === t || l.b === t);
  let group: string[] = []; let via: string | null = null;
  if (agg && gtxt) {
    links.forEach(l => { const ot = T(l.a === t ? l.b : l.a); if (via || !ot || !gtxt.includes(ot.name)) return;
      const p = ot.props.find(x => gtxt.replace(ot.name, '').includes(x.name)) || ot.props.find(x => x.id === ot.title); if (p) { via = l.id; group = [`${ot.name}.${p.name}`]; } });
    const own = ty.props.find(p => gtxt.includes(p.name) || (p.name.startsWith('所属') && gtxt.includes(p.name.slice(2))));
    if (own && (!via || own.name.length >= 2 && gtxt.includes(own.name.replace(/^所属/, '')) && !group[0].endsWith(own.name))) { group = [own.name]; via = null; } }
  // 时点：「11月3日当时」「11-03 那天系统里」
  const dm = text.match(/(\d{1,2})\s*[月-]\s*(\d{1,2})\s*[日号]?/); const y = new Date().getFullYear();
  const day = dm ? `${y}-${dm[1].padStart(2, '0')}-${dm[2].padStart(2, '0')}` : null;
  return { 对象: ty.name, 条件: conds, 沿链接: via, 聚合: agg, 分组: group, 时点: day, 系统时间: day && /系统|看到|显示/.test(text) ? day : null };
}

/** 三步走完：JSON → 值链接 → 试编译 */
export function ask(o: Onto, text: string, s: Snap, sem: SemState, role = ''): AskResult | null {
  const json = llmJson(text, s, sem); if (!json) return null;
  const ty = s.types.find(x => x.name === json.对象)!; const notes: string[] = [`对象：${ty.name}`]; const dropped: string[] = []; const where: Cond[] = [];
  json.条件.forEach(c => { const p = ty.props.find(x => x.name === c.属性); if (!p) { dropped.push(`「${c.属性}」不是「${ty.name}」的属性，已去掉`); return; }
    if (c.比较 === '包含') { where.push({ prop: p.id, op: '包含', val: c.值 }); notes.push(`${p.name} 包含「${c.值}」`); return; }
    const v = valueLink(o, s, sem, ty.id, p.id, c.值); if (!v) { dropped.push(`「${c.值}」对不上「${p.name}」的任何取值，已去掉`); return; }
    where.push({ prop: p.id, op: c.比较, val: v.val }); notes.push(v.how === '原样' ? `${p.name} = ${v.val}` : v.how); });
  const l = json.沿链接 ? s.links.find(x => x.id === json.沿链接) : undefined; const ot = l && s.types.find(x => x.id === (l.a === ty.id ? l.b : l.a));
  const group = json.分组.map(g => { if (g.includes('.') && ot) { const p = ot.props.find(x => x.name === g.split('.')[1]); return p ? 'b:' + p.id : ''; } return ty.props.find(x => x.name === g)?.id || ''; }).filter(Boolean);
  if (json.时点) notes.push(`时点：${json.时点}${json.系统时间 ? '（那天系统里看到的）' : '（业务上当时）'}`);
  if (l) notes.push(`沿链接「${l.aName}」按 ${json.分组.join('、')} 分组`);
  const q: SemQ = { t: ty.id, where, around: l?.id || '', cols: json.聚合 ? [] : ty.props.slice(0, 5).map(p => p.id), limit: json.聚合 ? 50 : 20,
    agg: json.聚合 ? { fn: '计数' } : undefined, group, asOf: json.时点 || undefined, known: json.系统时间 || undefined };
  return { json, q, notes, dropped, compiled: compile(s, sem, q, role) };
}
