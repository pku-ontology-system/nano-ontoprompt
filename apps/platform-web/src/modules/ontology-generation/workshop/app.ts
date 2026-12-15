/* 演示应用的数据：模板、旧格式迁移、变量取值、显示条件、版本比较。都是纯函数，不碰界面，也不引用模块库（模块库里的部件要用这里的函数）。 */
import type { Onto } from '../api';
import type { OAction, OType, Snap } from '../om/model';
import { objById, objects, type Obj } from '../sem/model';
import type { SemState } from '../sem/types';
import { PICK_VAR, type AppBody, type Filter, type ShowCond, type WidgetCfg, type WsApp, type WsAppV4, type WsEvent, type WsPage, type WsVar } from './types';

export const LV = 5;
let seq = 1; export const nid = (p = 'w') => p + Date.now().toString(36) + (seq++);

// ---------- 模板 ----------
type Seed = { kind: string; r: number; c: number; rs?: number; cs?: number; cfg?: Partial<WidgetCfg> };
const S = (kind: string, r: number, c: number, rs = 1, cs = 1, cfg?: Partial<WidgetCfg>): Seed => ({ kind, r, c, rs, cs, cfg });
export interface TplPage { id: string; name: string; rows: number; cols: number; ws: Seed[] }
/** 模板。配置里的属性、动作可以写名称，套用时按本体主干换成编号（见 bindNames） */
export interface Tpl { name: string; desc: string; title: string; sub: string; pages: TplPage[]; vars?: WsVar[] }
const one = (rows: number, cols: number, ws: Seed[]): TplPage[] => [{ id: 'pg1', name: '首页', rows, cols, ws }];
const act = (action: string, v = 'v_eq'): WsEvent => ({ kind: 'action', action, v });

export const TPL: Record<string, Tpl> = {
  review: { name: '本体审阅', desc: '看生成结果对不对：类型、关系、待确认的推断、健康检查', title: '本体审阅', sub: '核对生成的类型、关系和字段来源；推断出来的关系逐条确认',
    pages: one(3, 3, [S('type', 0, 0, 2, 2), S('detail', 0, 2, 2, 1), S('pending', 2, 0), S('health', 2, 1), S('attrs', 2, 2)]) },
  dynamic: { name: '动态本体监控', desc: '看数据变化有没有及时进到本体，结构变化是否已处理', title: '动态本体监控', sub: '数据中台每次更新后，本体是否跟着变；结构变化是否已处理',
    pages: one(3, 3, [S('daily', 0, 0, 1, 2), S('feed', 0, 2, 2, 1), S('ts', 1, 0, 1, 2), S('versions', 2, 0), S('upstream', 2, 1), S('banner', 2, 2)]) },
  show: { name: '演示展示', desc: '给企业领导看的大屏，以图为主', title: '工厂设备本体一览', sub: '由数据中台「工厂主题库」自动生成，持续更新',
    pages: one(3, 3, [S('star', 0, 0, 2, 2), S('stats', 0, 2), S('detail', 1, 2), S('share', 2, 0), S('chord', 2, 1), S('daily', 2, 2)]) },
  quality: { name: '质量与来源核对', desc: '每个类型从哪来、怎么识别的、还有哪些要人工处理', title: '质量与来源核对', sub: '给数据中台和业务部门一起核对：来源、映射、识别方式',
    pages: one(2, 3, [S('health', 0, 0), S('lineage', 0, 1, 1, 2), S('methods', 1, 0), S('mapping', 1, 1), S('pending', 1, 2)]) },
  handoff: { name: '上下游对接', desc: '本体从哪来（中台）、给谁用（下游接口），附本体说明书', title: '上下游对接', sub: '上游：数据中台资产；下游：查询、订阅、导出接口',
    pages: one(2, 3, [S('upstream', 0, 0), S('downstream', 0, 1, 1, 2), S('lineage', 1, 0, 1, 2), S('doc', 1, 2)]) },
  ops: { name: '设备运维应用', desc: '两页的业务应用：筛选设备、看属性、改状态、派工单；工单页看指标和列表', title: '设备运维', sub: '选一台设备，改状态或派工单；改动记在语义层的编辑记录里，不改源表',
    vars: [
      { id: 'v_eqs', name: '设备', type: 'set', t: 'eq', filters: [] },
      { id: 'v_eq', name: '选中设备', type: 'obj', t: 'eq', value: '' },
      { id: 'v_wos', name: '工单', type: 'set', t: 'wo', filters: [] },
      { id: 'v_doing', name: '处理中工单', type: 'set', t: 'wo', filters: [{ prop: '状态', val: '处理中' }] },
      { id: 'v_wait', name: '待派工单', type: 'set', t: 'wo', filters: [{ prop: '状态', val: '待派' }] },
      { id: 'v_neq', name: '筛选后设备数', type: 'num', agg: { v: 'v_eqs', fn: 'count' } },
    ],
    pages: [
      { id: 'pg1', name: '设备列表', rows: 3, cols: 3, ws: [
        S('wmetric', 0, 0, 1, 1, { title: '设备数', inVar: 'v_eqs', agg: 'count' }),
        S('wfilter', 1, 0, 2, 1, { title: '按属性筛选', outVar: 'v_eqs' }),
        S('wtable', 0, 1, 3, 1, { title: '设备', inVar: 'v_eqs', outVar: 'v_eq', cols: ['设备编号', '型号', '状态', '投产日期'] }),
        S('wprops', 0, 2, 2, 1, { title: '设备属性', inVar: 'v_eq' }),
        S('wbuttons', 2, 2, 1, 1, { title: '操作', buttons: [
          { id: 'b1', label: '修改设备状态', primary: true, evs: [act('修改设备状态')] },
          { id: 'b2', label: '派发工单', evs: [act('派发工单'), { kind: 'page', page: 'pg2' }] },
          { id: 'b3', label: '设备详情', evs: [{ kind: 'drawer', v: 'v_eq' }] },
          { id: 'b4', label: '看工单', evs: [{ kind: 'page', page: 'pg2' }] }] }),
      ] },
      { id: 'pg2', name: '工单', rows: 3, cols: 3, ws: [
        S('wmetric', 0, 0, 1, 1, { title: '工单总数', inVar: 'v_wos', agg: 'count' }),
        S('wmetric', 0, 1, 1, 1, { title: '处理中', inVar: 'v_doing', agg: 'count' }),
        S('wmetric', 0, 2, 1, 1, { title: '待派', inVar: 'v_wait', agg: 'count', warn: '30' }),
        S('wtable', 1, 0, 2, 3, { title: '工单列表', inVar: 'v_wos', cols: ['工单号', '类型', '状态', '创建时间'] }),
      ] },
    ] },
  blank: { name: '空白演示', desc: '从零开始挑模块，默认 3 × 3', title: '新演示', sub: '', pages: one(3, 3, []) },
};
export const ENT_TPL: Record<string, string> = { hd: 'review', bf: 'dynamic', lab: 'show' };

/** 按名称或编号找属性、动作 */
export const propOf = (t: OType | undefined, x: string) => t?.props.find(p => p.id === x) || t?.props.find(p => p.name === x);
const actionOf = (s: Snap, x: string) => s.actions.find(a => a.id === x) || s.actions.find(a => a.name === x);
/** 模板里写的属性名、动作名换成本体主干里的编号；找不到的原样留着，配置面板会提示 */
function bindNames(b: AppBody, s: Snap) {
  const tOf = (id?: string) => s.types.find(t => t.id === id);
  const pid = (t: OType | undefined, x: string) => propOf(t, x)?.id || x;
  b.vars.forEach(v => { v.filters?.forEach(f => { f.prop = pid(tOf(v.t), f.prop); }); });
  b.pages.forEach(p => p.widgets.forEach(w => {
    const t = tOf(w.type || b.vars.find(v => v.id === w.inVar)?.t);
    if (Array.isArray(w.cols)) w.cols = (w.cols as string[]).map(x => pid(t, x));
    if (typeof w.prop === 'string') w.prop = pid(t, w.prop);
    (w.buttons as { evs: WsEvent[] }[] | undefined)?.forEach(btn => btn.evs.forEach(e => { if (e.kind === 'action') e.action = actionOf(s, e.action)?.id || e.action; }));
  }));
}
/** 按模板建应用的内容。kinds：模块库里有的模块（模板里有、模块库里没有的跳过） */
export function bodyFromTpl(k: string, s: Snap, kinds: Set<string>): AppBody {
  const t = TPL[k];
  const b: AppBody = { tpl: k, title: t.title, sub: t.sub, vars: structuredClone(t.vars || []),
    pages: t.pages.map(p => ({ id: p.id, name: p.name, rows: p.rows, cols: p.cols,
      widgets: p.ws.filter(x => kinds.has(x.kind)).map(x => ({ ...structuredClone(x.cfg || {}), id: nid(), kind: x.kind, r: x.r, c: x.c, rs: x.rs || 1, cs: x.cs || 1 })) })) };
  bindNames(b, s); return b;
}
export const newApp = (k: string, ontology_id: string, s: Snap, kinds: Set<string>): WsApp => ({ lv: LV, ver: 1, saved: '—', ontology_id, versions: [], ...bodyFromTpl(k, s, kinds) });
export const bodyOf = (a: AppBody): AppBody => structuredClone({ tpl: a.tpl, title: a.title, sub: a.sub, pages: a.pages, vars: a.vars });
export const sameBody = (a: AppBody, b: AppBody) => JSON.stringify(bodyOf(a)) === JSON.stringify(bodyOf(b));

// ---------- 旧格式迁移 ----------
/** lv 4 的一页网格转成 lv 5 的第一个页面，模块、标题、版本号原样保留；没有变量，也没有保存过的版本 */
export function migrate(a: WsAppV4): WsApp {
  const { rows, cols, widgets, ...rest } = a;
  return { ...rest, lv: LV, pages: [{ id: 'pg1', name: '首页', rows, cols, widgets }], vars: [], versions: [] };
}

// ---------- 网格占用 ----------
export type Rect = { r: number; c: number; rs: number; cs: number };
export type Slot = { r: number; c: number };
const cellsOf = (x: Rect) => { const out: string[] = []; for (let i = x.r; i < x.r + x.rs; i++) for (let j = x.c; j < x.c + x.cs; j++) out.push(i + ',' + j); return out; };
/** 矩形在网格内，且不和别的模块（except 除外）重叠 */
export function fits(a: WsPage, x: Rect, except?: string) {
  if (x.r < 0 || x.c < 0 || x.r + x.rs > a.rows || x.c + x.cs > a.cols) return false;
  const used = new Set(a.widgets.filter(w => w.id !== except).flatMap(cellsOf));
  return cellsOf(x).every(k => !used.has(k));
}
export const emptySlots = (a: WsPage) => { const used = new Set(a.widgets.flatMap(cellsOf)); const out: Slot[] = []; for (let r = 0; r < a.rows; r++) for (let c = 0; c < a.cols; c++) if (!used.has(r + ',' + c)) out.push({ r, c }); return out; };

// ---------- 变量取值 ----------
export const PICK_DEF: WsVar = { id: PICK_VAR, name: '当前选中', type: 'obj' };
/** 对象集变量里的对象：类型的全部对象（已盖上编辑），按筛选过滤 */
export function setObjs(o: Onto, s: Snap, sem: SemState, v: WsVar | undefined): Obj[] {
  if (!v || v.type !== 'set' || !v.t) return [];
  return objects(o, s, sem, v.t).filter(x => (v.filters || []).every(f => x.v[f.prop] === f.val));
}
/** 对一组对象做聚合：计数，或数字属性的求和、平均（取值里的数字部分） */
export function aggregate(xs: Obj[], fn: string, prop?: string): number {
  if (fn !== 'sum' && fn !== 'avg') return xs.length;
  const ns = xs.map(x => parseFloat(x.v[prop || ''] ?? '')).filter(n => !isNaN(n));
  const sum = ns.reduce((a, b) => a + b, 0);
  return fn === 'sum' ? +sum.toFixed(2) : ns.length ? +(sum / ns.length).toFixed(2) : 0;
}
type Get = (id: string | undefined) => WsVar | undefined;
/** 变量的标量值：对象集是对象数，数字变量有聚合时算出来，其余是 value。显示条件和「设置变量」都按它比较 */
export function scalar(o: Onto, s: Snap, sem: SemState, v: WsVar | undefined, get: Get): string {
  if (!v) return '';
  if (v.type === 'set') return String(setObjs(o, s, sem, v).length);
  if (v.type === 'num' && v.agg) return String(aggregate(setObjs(o, s, sem, get(v.agg.v)), v.agg.fn, v.agg.prop));
  return v.value || '';
}
export const filterText = (t: OType | undefined, fs: Filter[] | undefined) => (fs || []).map(f => (propOf(t, f.prop)?.name || f.prop) + ' = ' + f.val).join('，');
/** 变量面板里显示的当前值 */
export function liveText(o: Onto, s: Snap, sem: SemState, v: WsVar, get: Get): string {
  const t = s.types.find(x => x.id === v.t);
  if (v.type === 'set') { const fs = filterText(t, v.filters); return `${t?.name || '未选类型'} ${setObjs(o, s, sem, v).length} 个${fs ? '（' + fs + '）' : ''}`; }
  if (v.type === 'obj') { const x = v.value ? objById(o, s, sem, v.value) : undefined; if (x) return `${s.types.find(y => y.id === x.t)?.name || x.t} · ${x.label}`;
    // 「当前选中」可能选的是一个类型
    const ty = s.types.find(y => y.id === v.value); return ty ? '类型 · ' + ty.name : v.value || '（空）'; }
  return scalar(o, s, sem, v, get) || '（空）';
}
/** 显示条件是否满足。变量已删除时按满足处理，免得模块莫名消失 */
export function showOk(c: ShowCond | undefined, o: Onto, s: Snap, sem: SemState, get: Get): boolean {
  if (!c || c.mode === 'always' || !c.v) return true;
  const v = get(c.v); if (!v) return true;
  const x = scalar(o, s, sem, v, get);
  if (c.mode === 'has') return v.type === 'set' ? +x > 0 : x !== '';
  return x === (c.val || '');
}
export const condText = (c: ShowCond | undefined, vars: WsVar[]) => {
  if (!c || c.mode === 'always' || !c.v) return '';
  const n = vars.find(v => v.id === c.v)?.name || '已删除的变量';
  return c.mode === 'has' ? `「${n}」有值时显示` : `「${n}」= ${c.val || '（空）'} 时显示`;
};

/** 对象类型上可以执行的动作：规则作用于这个类型，或者有一个参数就是这个类型（例如派发工单的「设备」） */
export const actionsFor = (s: Snap, t: OType | undefined): OAction[] => !t ? [] : s.actions.filter(a => a.status !== '弃用' && (a.rules.some(r => r.type === t.id) || a.params.some(p => p.name === t.name)));

// ---------- 版本比较 ----------
/** 两版之间的改动：页面、模块（新增、删除、移动、改配置）、变量、标题。name 给出模块显示的名字 */
export function diffBodies(a: AppBody | undefined, b: AppBody, name: (w: WidgetCfg) => string): string[] {
  if (!a) return ['第一个版本'];
  const out: string[] = [];
  if (a.title !== b.title) out.push(`标题改为「${b.title}」`);
  const pa = new Map(a.pages.map(p => [p.id, p]));
  b.pages.forEach(p => { const q = pa.get(p.id); if (!q) out.push(`新增页面「${p.name}」`); else if (q.name !== p.name) out.push(`页面「${q.name}」改名为「${p.name}」`); else if (q.rows !== p.rows || q.cols !== p.cols) out.push(`页面「${p.name}」网格改为 ${p.rows} × ${p.cols}`); });
  a.pages.forEach(p => { if (!b.pages.some(q => q.id === p.id)) out.push(`删除页面「${p.name}」`); });
  const wa = new Map(a.pages.flatMap(p => p.widgets.map(w => [w.id, { w, p: p.name }] as const)));
  const wb = new Map(b.pages.flatMap(p => p.widgets.map(w => [w.id, { w, p: p.name }] as const)));
  const pos = (w: WidgetCfg) => [w.r, w.c, w.rs, w.cs].join();
  const cfg = (w: WidgetCfg) => { const { r, c, rs, cs, ...x } = w; void r; void c; void rs; void cs; return JSON.stringify(x); };
  wb.forEach(({ w, p }, id) => { const x = wa.get(id);
    if (!x) out.push(`新增模块「${name(w)}」（${p}）`);
    else { if (pos(x.w) !== pos(w) || x.p !== p) out.push(`移动模块「${name(w)}」`); if (cfg(x.w) !== cfg(w)) out.push(`修改模块「${name(w)}」的配置`); } });
  wa.forEach(({ w, p }, id) => { if (!wb.has(id)) out.push(`删除模块「${name(w)}」（${p}）`); });
  const va = new Map(a.vars.map(v => [v.id, v]));
  b.vars.forEach(v => { const x = va.get(v.id); if (!x) out.push(`新增变量「${v.name}」`); else if (JSON.stringify(x) !== JSON.stringify(v)) out.push(`修改变量「${v.name}」`); });
  a.vars.forEach(v => { if (!b.vars.some(x => x.id === v.id)) out.push(`删除变量「${v.name}」`); });
  return out.length ? out : ['没有改动'];
}
