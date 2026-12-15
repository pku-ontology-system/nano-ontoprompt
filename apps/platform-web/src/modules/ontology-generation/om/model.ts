/* 本体管理（对照 Palantir Foundry 的 Ontology Manager）：数据结构、从生成结果建立初始本体、比较改动、保存前检查、合并。
   流程照 Foundry：手动改动在主干上检查后直接保存；要别人审阅的大改动可以开分支、发提案、逐项审阅后合并。
   AI 生成的改动一律走提案：在主干上保存时自动转成提案；AI 起草的类型还要人核对主键、标题和名称后才能批准。
   还没有接后台：状态存在本模块的浏览器存储里（store.tsx 的 om 字段）。 */
import { allSources, clock, confidence, ontoRels, relKey, typeAttrs, typeCount, typeDef, type Onto } from '../api';
import { RELS, TYPES, TYPE_GROUP, type Attr, type Rel, type Table, type TypeDef } from '../data';
import { analyze, entropy, featText, fkCandidates, globalConsistency, voteText, VOCAB, withVocab, type FkCand, type Vocab } from '../ai/pipeline';

export type Base = '文本' | '整数' | '小数' | '布尔' | '日期' | '日期时间' | '枚举' | '时间序列' | '时长';
export const BASES: Base[] = ['文本', '整数', '小数', '布尔', '日期', '日期时间', '枚举', '时间序列', '时长'];
export type Status = '试验' | '启用' | '弃用';
export type Vis = '突出' | '普通' | '隐藏';

/** 属性。col 是对应的数据列，null 表示由用户或动作填写。dec、grp 是数字怎么显示：小数位、千分位 */
export interface OProp { id: string; name: string; api: string; base: Base; col: string | null; status: Status; vis: Vis; desc: string; unit: string; vt: string | null; shared: string | null; method: string; sample: string; dec?: number | null; grp?: boolean }
/** 对象类型。ds 是背后的数据表（表名），null 表示没有数据集 */
export interface OType {
  id: string; name: string; plural: string; api: string; desc: string; aliases: string[]; group: string | null; icon: string; color: string;
  status: Status; vis: Vis; ds: string | null; pk: string; title: string; props: OProp[]; edits: boolean;
  /** 来源：手动、AI 起草、本体生成 */
  origin: string;
  /** AI 起草的类型：人核对过主键、标题和名称 */
  checked?: boolean;
}
export type LinkKind = '外键' | '连接表' | '中间对象';
export type Card = '多对一' | '一对一' | '多对多';
/** 链接类型。a → b；外键时 fk 是 a 上指向 b 主键的属性；连接表时 join 是表名；中间对象时 via 是中间的对象类型 */
export interface OLink { id: string; kind: LinkKind; a: string; b: string; aName: string; bName: string; card: Card; fk: string | null; join: string | null; via: string | null; status: Status; method: string; conf: number | null; desc: string }
export type RuleOp = '修改' | '新建' | '删除';
export interface OAction { id: string; name: string; api: string; desc: string; rules: { op: RuleOp; type: string }[]; params: { name: string; base: Base }[]; who: string; status: Status }
export interface OGroup { id: string; name: string; color: string; types: string[] }
export interface OIface { id: string; name: string; desc: string; props: { name: string; base: Base; req: boolean }[]; impl: string[] }
export interface OVType { id: string; name: string; base: Base; rule: string; desc: string }
export interface OShared { id: string; name: string; base: Base; desc: string }
export interface Snap { types: OType[]; links: OLink[]; actions: OAction[]; groups: OGroup[]; ifaces: OIface[]; vtypes: OVType[]; shared: OShared[] }
export type Kind = keyof Snap;
export type Res = Snap[Kind][number];
export const KIND_CN: Record<Kind, string> = { types: '对象类型', links: '链接类型', actions: '动作类型', groups: '分组', ifaces: '接口', vtypes: '值类型', shared: '共享属性' };
export const KINDS: Kind[] = ['types', 'links', 'actions', 'shared', 'groups', 'ifaces', 'vtypes'];

export interface Note { who: string; at: string; text: string; key?: string }
/** AI 起草的说明：起草顺序、每项改动的证据（按改动的 key）、校验发现的问题 */
export interface AiNote { order: string[]; ev: Record<string, string[]>; issues: string[] }
export interface Proposal { title: string; desc: string; by: string; at: string; reviewers: string[]; verdict: Record<string, 'ok' | 'no'>; notes: Note[]; resolve: Record<string, 'main' | 'branch'>; ai?: AiNote }
/** 分支：base 是开分支时的主干，snap 是已保存的内容，work 是还没保存的编辑 */
export interface Branch { id: string; name: string; by: string; at: string; base: Snap; snap: Snap; work: Snap; state: 'open' | 'review' | 'merged' | 'closed'; ai?: boolean; prop?: Proposal }
export interface Hist { at: string; who: string; text: string; branch: string }
/** ver：主干版本，每次保存到主干或合并提案加 1，大家用的就是这个版本。
    work：在主干上还没保存的编辑；ai：其中由 AI 生成的改动（保存时转成提案，审阅通过才进主干） */
export interface OmOnto { main: Snap; branches: Branch[]; cur: string; hist: Hist[]; recent: string[]; fav: string[]; seq: number; ver?: number; work?: Snap; ai?: string[] }

export const ME = '张捷';
export const REVIEWERS = ['卢悦阳', '徐老师', '李佳鑫', '许惠琳'];
export const ICONS = ['Box', 'Factory', 'Cpu', 'Gauge', 'ClipboardList', 'Wrench', 'User', 'Flame', 'ScanSearch', 'Zap', 'Receipt', 'Building2', 'Truck', 'Package'];
export const COLORS = ['#2F6CF6', '#1F8FB3', '#22A88E', '#7B61FF', '#E89A2E', '#E2685A', '#D9443A', '#8796AA', '#C9A227', '#A777E3'];
export const clone = <T,>(x: T): T => structuredClone(x);
export const emptySnap = (): Snap => ({ types: [], links: [], actions: [], groups: [], ifaces: [], vtypes: [], shared: [] });

// ---------- 从生成结果建立初始本体 ----------
const TYPE_API: Record<string, string> = { line: 'ProductionLine', eq: 'Equipment', point: 'SensorPoint', wo: 'WorkOrder', mt: 'MaintenanceRecord', staff: 'Staff', event: 'HighTempEvent', ins: 'Inspection', meter: 'Meter', tariff: 'Tariff' };
const TYPE_ICON: Record<string, string> = { line: 'Factory', eq: 'Cpu', point: 'Gauge', wo: 'ClipboardList', mt: 'Wrench', staff: 'User', event: 'Flame', ins: 'ScanSearch', meter: 'Zap', tariff: 'Receipt' };
const TYPE_DESC: Record<string, string> = { line: '一条装配或加工产线', eq: '车间里的一台设备', point: '设备上的一个传感器测点', wo: '针对设备的检修、保养或点检任务', mt: '一次实际执行的维保', staff: '车间人员', event: '按温度规则识别出的高温事件', ins: '一次设备巡检', meter: '一块电表', tariff: '一档电价' };
/** 关系反方向的名称 */
const REVERSE: Record<string, string> = { '属于': '包含', '安装于': '测点', '针对': '相关记录', '负责人': '负责的维保', '指派给': '被指派的工单', '发生于': '高温事件', '检查': '巡检记录', '计量': '电表' };
const BASE_OF: Record<string, Base> = { '文本': '文本', '日期': '日期', '日期时间': '日期时间', '数值': '小数', '枚举': '枚举', '枚举（带有效期）': '枚举', '时间序列': '时间序列', '时长': '时长' };
export const camel = (s: string) => s.replace(/[^A-Za-z0-9_ ]/g, '').trim().replace(/[_ ]+(\w)/g, (_, c: string) => c.toUpperCase()).replace(/^\w/, c => c.toLowerCase());
const isCol = (f: string) => /^[a-z][a-z0-9_]*$/.test(f);

/** 类型背后的数据表：本体数据源里第一张对应这个类型的普通表 */
export function tableOf(o: Onto, k: string): Table | undefined {
  const ts = allSources([]).filter(s => o.src.includes(s.id)).flatMap(s => s.tables).filter(t => t.to.includes(k));
  return ts.find(t => t.kind === 'basic') || ts[0];
}
/** 所有数据源里的表，新建对象类型时选 */
export const allTables = (): { src: string; t: Table }[] => allSources([]).flatMap(s => s.tables.map(t => ({ src: s.name, t })));
export const findTable = (name: string | null) => name ? allTables().find(x => x.t.name === name)?.t : undefined;

export function propFromAttr(a: Attr, i: number): OProp {
  const col = isCol(a[2]) ? a[2] : null;
  return { id: 'p' + i, name: a[0], api: col ? camel(col) : 'prop' + (i + 1), base: BASE_OF[a[1]] || '文本', col, status: '启用', vis: i === 0 ? '突出' : '普通', desc: '', unit: '', vt: null, shared: null, method: a[4], sample: a[3] };
}

export function seed(o: Onto): Snap {
  const s = emptySnap();
  s.types = o.types.map(k => {
    const d = typeDef(o, k); const props = typeAttrs(o, k).map(propFromAttr);
    const pk = props.find(p => p.method === '声明主键') || props[0];
    const title = props.find(p => /名称$|^姓名$/.test(p.name)) || pk;
    const t = tableOf(o, k);
    return { id: k, name: d.name, plural: d.name, api: TYPE_API[k] || 'Type' + k, desc: TYPE_DESC[k] || '', aliases: [], group: null, icon: TYPE_ICON[k] || 'Box', color: d.color,
      status: '启用' as Status, vis: '普通' as Vis, ds: t?.name || null, pk: pk?.id || '', title: title?.id || '', props, edits: k === 'eq' || k === 'wo', origin: '本体生成' };
  });
  s.links = ontoRels(o).map((r, i) => {
    const a = s.types.find(t => t.id === r[0]); const fkCol = (r[5].match(/^\w+\.(\w+)/) || r[5].match(/；?(\w+) 与/) || [])[1];
    const fk = a?.props.find(p => p.col && fkCol && p.col === fkCol)?.id || null;
    return { id: 'l' + (i + 1), kind: '外键' as LinkKind, a: r[0], b: r[1], aName: r[2], bName: REVERSE[r[2]] || r[2] + '（反向）', card: '多对一' as Card, fk, join: null, via: null,
      status: (r[3] === '推断' ? '试验' : '启用') as Status, method: r[3], conf: confidence(r), desc: r[5] };
  });
  const has = (k: string) => o.types.includes(k);
  if (has('eq')) s.actions.push({ id: 'a1', name: '修改设备状态', api: 'updateEquipmentStatus', desc: '把设备改为正常、关注、高风险或停机', rules: [{ op: '修改', type: 'eq' }], params: [{ name: '设备', base: '文本' }, { name: '新状态', base: '枚举' }, { name: '原因', base: '文本' }], who: '设备部', status: '启用' });
  if (has('wo') && has('eq')) s.actions.push({ id: 'a2', name: '派发工单', api: 'dispatchWorkOrder', desc: '针对一台设备新建检修工单', rules: [{ op: '新建', type: 'wo' }], params: [{ name: '设备', base: '文本' }, { name: '类型', base: '枚举' }, { name: '指派给', base: '文本' }], who: '设备部、机修班组', status: '启用' });
  if (has('event')) s.actions.push({ id: 'a3', name: '确认高温事件', api: 'acknowledgeEvent', desc: '值班人员确认事件已处理', rules: [{ op: '修改', type: 'event' }], params: [{ name: '事件', base: '文本' }, { name: '处理说明', base: '文本' }], who: '值班人员', status: '试验' });
  const gs = [...new Set(o.types.map(k => TYPE_GROUP[k]).filter(Boolean))];
  s.groups = gs.map((g, i) => ({ id: 'g' + (i + 1), name: g, color: COLORS[i % COLORS.length], types: o.types.filter(k => TYPE_GROUP[k] === g) }));
  s.types.forEach(t => { t.group = s.groups.find(g => g.types.includes(t.id))?.id || null; });
  s.shared = [{ id: 's1', name: '名称', base: '文本', desc: '对象在页面上显示的名字' }, { id: 's2', name: '所属车间', base: '文本', desc: '对象所在的车间' }];
  s.vtypes = [{ id: 'v1', name: '设备编号', base: '文本', rule: '正则 ^EQ\\d{3}$', desc: 'EQ 加三位数字' }, { id: 'v2', name: '工单状态', base: '枚举', rule: '枚举 待派 / 处理中 / 完成', desc: '' }];
  s.ifaces = [{ id: 'i1', name: '资产', desc: '有编号、名称、所属车间的物理对象', props: [{ name: '编号', base: '文本', req: true }, { name: '名称', base: '文本', req: true }, { name: '所属车间', base: '文本', req: false }], impl: o.types.filter(k => k === 'line' || k === 'eq') }];
  s.types.forEach(t => t.props.forEach(p => { if (p.name === '名称' || p.name === '设备名称') p.shared = 's1'; if (p.col === 'equip_id' && t.id === 'eq') p.vt = 'v1'; if (p.col === 'state' && t.id === 'wo') p.vt = 'v2'; }));
  return s;
}

export function fresh(o: Onto): OmOnto {
  return { main: seed(o), branches: [], cur: 'main', ver: 1, recent: o.types.slice(0, 3), fav: o.types.filter(k => k === 'eq' || k === 'wo'), seq: 1,
    hist: [{ at: o.created, who: '本体生成', text: `首次生成：${o.types.length} 个对象类型`, branch: 'main' }] };
}

// ---------- 查询 ----------
export const branchOf = (m: OmOnto) => m.branches.find(b => b.id === m.cur && (b.state === 'open' || b.state === 'review'));
/** 当前看到的内容：在分支上看未保存的编辑，在主干上看主干 */
export const viewSnap = (m: OmOnto) => branchOf(m)?.work || m.work || m.main;
export const res = (s: Snap, k: Kind, id: string) => (s[k] as Res[]).find(x => x.id === id);
export const typeById = (s: Snap, id: string) => s.types.find(t => t.id === id);
export const tName = (s: Snap, id: string) => typeById(s, id)?.name || id;
export const propName = (t: OType | undefined, id: string) => t?.props.find(p => p.id === id)?.name || '—';
export const resName = (r: Res | undefined) => !r ? '' : 'name' in r ? r.name : (r as OLink).aName;
/** 对象数：生成的类型取本体里的数量，新建的类型在接入数据前是 0 */
export const count = (o: Onto, id: string) => o.types.includes(id) ? typeCount(o, id) : 0;

/** 被谁用：链接、动作、接口、分组，以及演示搭建里用到这个本体的演示页 */
export function dependents(s: Snap, id: string, wsPages: string[]) {
  const out: { kind: string; name: string }[] = [];
  s.links.filter(l => l.a === id || l.b === id || l.via === id).forEach(l => out.push({ kind: '链接类型', name: `${tName(s, l.a)} ${l.aName} ${tName(s, l.b)}` }));
  s.actions.filter(a => a.rules.some(r => r.type === id)).forEach(a => out.push({ kind: '动作类型', name: a.name }));
  s.ifaces.filter(f => f.impl.includes(id)).forEach(f => out.push({ kind: '接口', name: f.name }));
  wsPages.forEach(n => out.push({ kind: '演示页', name: n }));
  out.push({ kind: '本体总览', name: '类型图、关系矩阵、数据结构' });
  return out;
}
/** 用量：最近 12 个月被查询的次数（演示数据，按类型编号算出来，刷新后不变） */
export function usage(id: string) { let h = 7; for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 9973; return Array.from({ length: 12 }, (_, i) => Math.round(((h * (i + 3)) % 97) * (0.4 + i / 14))); }

// ---------- 改动 ----------
export interface Change { key: string; kind: Kind; id: string; op: '新建' | '修改' | '删除'; name: string; before?: Res; after?: Res; detail: string[] }
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function typeDetail(a: OType, b: OType, s: Snap): string[] {
  const d: string[] = []; const t = b;
  if (a.name !== b.name) d.push(`名称：${a.name} → ${b.name}`);
  if (a.pk !== b.pk) d.push(`主键：${propName(a, a.pk)} → ${propName(t, b.pk)}`);
  if (a.title !== b.title) d.push(`标题：${propName(a, a.title)} → ${propName(t, b.title)}`);
  if (a.ds !== b.ds) d.push(`数据表：${a.ds || '无'} → ${b.ds || '无'}`);
  b.props.filter(p => !a.props.some(q => q.id === p.id)).forEach(p => d.push(`新增属性「${p.name}」`));
  a.props.filter(p => !b.props.some(q => q.id === p.id)).forEach(p => d.push(`删除属性「${p.name}」`));
  b.props.forEach(p => { const q = a.props.find(x => x.id === p.id); if (q && !same(p, q)) d.push(`修改属性「${p.name}」`); });
  if (a.group !== b.group) d.push(`分组：${s.groups.find(g => g.id === a.group)?.name || '无'} → ${s.groups.find(g => g.id === b.group)?.name || '无'}`);
  if (!d.length && !same(a, b)) d.push('修改了基本信息');
  return d;
}
export function diff(from: Snap, to: Snap): Change[] {
  const out: Change[] = [];
  for (const k of KINDS) {
    const A = from[k] as Res[]; const B = to[k] as Res[];
    B.forEach(b => { const a = A.find(x => x.id === b.id);
      if (!a) out.push({ key: k + ':' + b.id, kind: k, id: b.id, op: '新建', name: resName(b), after: b, detail: [] });
      else if (!same(a, b)) out.push({ key: k + ':' + b.id, kind: k, id: b.id, op: '修改', name: resName(b), before: a, after: b, detail: k === 'types' ? typeDetail(a as OType, b as OType, to) : ['修改了定义'] }); });
    A.filter(a => !B.some(b => b.id === a.id)).forEach(a => out.push({ key: k + ':' + a.id, kind: k, id: a.id, op: '删除', name: resName(a), before: a, detail: [] }));
  }
  return out;
}

/** 一个资源引用了哪些别的资源 */
function refsOf(c: Change): string[] {
  const r = c.after as Res | undefined; if (!r) return [];
  if (c.kind === 'actions') return (r as OAction).rules.map(x => x.type);
  if (c.kind === 'links') { const l = r as OLink; return [l.a, l.b, ...(l.via ? [l.via] : [])]; }
  if (c.kind === 'groups') return (r as OGroup).types;
  if (c.kind === 'ifaces') return (r as OIface).impl;
  if (c.kind === 'types') { const t = r as OType; return [...(t.group ? [t.group] : []), ...t.props.flatMap(p => [p.shared, p.vt].filter((x): x is string => !!x))]; }
  return [];
}
/** 在主干上保存时，哪些改动要转成提案：AI 生成的，加上用到 AI 新建资源的改动。
   比如向导里用 AI 填的新类型和顺带生成的“新建”动作：动作单独进主干会指向一个还不存在的类型 */
export function aiClosure(cs: Change[], ai: Iterable<string>): Set<string> {
  const out = new Set([...ai].filter(k => cs.some(c => c.key === k)));
  for (let grew = true; grew;) {
    grew = false;
    const born = new Set(cs.filter(c => out.has(c.key) && c.op === '新建').map(c => c.id));
    cs.forEach(c => { if (!out.has(c.key) && refsOf(c).some(id => born.has(id))) { out.add(c.key); grew = true; } });
  }
  return out;
}

/** 保存前检查：错误挡住保存，警告不挡 */
export function check(s: Snap, c: Change): { err: string[]; warn: string[] } {
  const err: string[] = []; const warn: string[] = [];
  if (c.kind === 'types' && c.after) {
    const t = c.after as OType;
    if (!t.name.trim()) err.push('名称不能为空');
    if (!t.props.some(p => p.id === t.pk)) err.push('没有选主键');
    if (!t.props.some(p => p.id === t.title)) err.push('没有选标题');
    if (s.types.some(x => x.id !== t.id && x.api === t.api)) err.push(`API 名 ${t.api} 和别的类型重复`);
    const apis = t.props.map(p => p.api); if (new Set(apis).size !== apis.length) err.push('有两个属性的 API 名重复');
    const b = c.before as OType | undefined;
    if (b && b.pk !== t.pk) warn.push('主键变了：已有的用户编辑是按主键记的，会对不上');
    b?.props.filter(p => !t.props.some(q => q.id === p.id)).forEach(p => warn.push(`删除属性「${p.name}」：已有的值和用户编辑会丢失`));
    if (!t.ds) warn.push('没有数据集：所有属性只能由用户或动作填写');
    const twin = s.types.find(x => x.id !== t.id && x.name === t.name); if (twin) warn.push(`名称和已有的「${twin.name}」一样，页面上分不清`);
    const sameDs = t.ds && s.types.find(x => x.id !== t.id && x.ds === t.ds); if (sameDs && c.op === '新建') warn.push(`数据集 ${t.ds} 已经用于「${sameDs.name}」：两类会是同一批对象，通常应该改「${sameDs.name}」`);
    if (t.props.some(p => p.base === '时间序列' && !p.col)) warn.push('时间序列属性还没有对应的数据列');
  }
  if (c.kind === 'types' && c.op === '删除') {
    const n = s.links.filter(l => l.a === c.id || l.b === c.id).length + s.actions.filter(a => a.rules.some(r => r.type === c.id)).length;
    if (n) err.push(`还有 ${n} 个链接类型或动作类型用到它，先删掉它们`);
    warn.push('这个类型的全部对象和用户编辑会被删除');
  }
  if (c.kind === 'links' && c.after) {
    const l = c.after as OLink;
    if (!typeById(s, l.a) || !typeById(s, l.b)) err.push('两端的对象类型不存在');
    if (!l.aName.trim() || !l.bName.trim()) err.push('两个方向都要有名称');
    if (l.kind === '外键' && !l.fk) err.push('外键：没有选用哪个属性对应另一端的主键');
    if (l.kind === '连接表' && !l.join) err.push('连接表：没有选表');
    if (l.kind === '中间对象' && !(l.via && typeById(s, l.via))) err.push('中间对象：没有选中间的对象类型');
  }
  if (c.kind === 'actions' && c.after) {
    const a = c.after as OAction;
    if (!a.rules.length) err.push('至少要有一条规则');
    a.rules.forEach(r => { if (!typeById(s, r.type)) err.push('规则里的对象类型不存在'); });
  }
  return { err, warn };
}

/** 合并时的冲突：主干在开分支之后也改了同一个资源 */
export function conflicts(m: OmOnto, b: Branch): string[] {
  const mine = diff(b.base, b.snap).map(c => c.key);
  const theirs = new Set(diff(b.base, m.main).map(c => c.key));
  return mine.filter(k => theirs.has(k));
}
/** 把一组改动套到 base 上 */
export function apply(base: Snap, cs: Change[]): Snap {
  const out = clone(base);
  for (const c of cs) {
    const arr = out[c.kind] as Res[]; const i = arr.findIndex(x => x.id === c.id);
    if (c.op === '删除') { if (i >= 0) arr.splice(i, 1); }
    else if (i >= 0) arr[i] = clone(c.after!); else arr.push(clone(c.after!));
  }
  return out;
}
export function merge(m: OmOnto, b: Branch): Snap {
  const cf = new Set(conflicts(m, b));
  return apply(m.main, diff(b.base, b.snap).filter(c => !(cf.has(c.key) && b.prop?.resolve[c.key] === 'main')));
}

/** 新的编号，在主干和所有分支里都不重复 */
export function newId(m: OmOnto, kind: Kind, prefix: string) {
  const used = new Set([m.main, ...(m.work ? [m.work] : []), ...m.branches.flatMap(b => [b.snap, b.work, b.base])].flatMap(s => (s[kind] as Res[]).map(x => x.id)));
  let n = 1; while (used.has(prefix + n)) n++; return prefix + n;
}
export const now = () => { const d = new Date(); return String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') + ' ' + clock(); };

// ---------- AI 优先，人来改 ----------
// 现在没有接大模型：这里用规则模拟“大模型起草”的结果（按列注释取中文名、按列名猜单位和值类型、按同名列推关系）。
// 接上大模型后只换这几个函数，界面和审阅流程不变。所有 AI 结果都先放进分支，人改过、审阅通过才进主干。
const UNIT: [RegExp, string][] = [[/kwh|energy/, 'kWh'], [/price|tariff/, '元/kWh'], [/temp|t50/, '°R'], [/_ts$|_at$|time/, ''], [/rows|count|qty/, '个']];
export function aiProps(t: OType, tb?: Table): OProp[] {
  return t.props.map(p => { const c = tb?.cols.find(x => x[0] === p.col); const q = { ...p };
    if (c && /^[a-z_]+$/.test(q.name)) q.name = c[2].replace(/（.*$/, '') || q.name;
    if (!q.desc && c) q.desc = c[2];
    if (!q.unit && q.col) { const u = UNIT.find(([r]) => r.test(q.col!)); if (u) q.unit = u[1]; }
    if (c?.[4] === 'code' && q.base === '文本') q.base = '枚举';
    if (q.dec == null && (q.base === '小数')) { q.dec = 2; q.grp = true; }
    if (q.dec == null && q.base === '整数') { q.dec = 0; q.grp = true; }
    if (JSON.stringify(q) !== JSON.stringify(p) && q.method !== '声明主键') q.method = '大模型补全';
    return q; });
}
/** 新建对象类型时 AI 一键填：名称、描述、主键、标题、属性 */
/** 表名起 API 名：dwd_equipment → Equipment，mes.inspection → Inspection */
export const apiOfTable = (name: string) => name.replace(/^\w+\./, '').replace(/^(dwd|ods|dim|dws|ads|fact|ts)_/i, '').split(/[_\W]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join('');

/** 本体里已有的叫法：类型名、每个类型里“列 → 属性名”，起草时优先沿用 */
export const vocabOf = (s: Snap): Vocab => withVocab(VOCAB, s.types.map(t => t.name), s.types.flatMap(t => t.props.filter(p => p.col).map(p => ({ type: t.name, field: p.col!, name: p.name }))));
/** AI 填写的依据，放在建议旁边给人看 */
export interface TypeEv { name: string; pk: string; title: string[]; props: string; warn: string[] }
/** 新建对象类型时 AI 一键填：名称、描述、主键、标题、属性。走 ai/pipeline：画像 → 主键 → 标题 → 中文名 */
export function aiType(tb: Table, s?: Snap): { name: string; desc: string; props: OProp[]; pk: string; title: string; ev: TypeEv } {
  const r = analyze(tb, tb.kind, s ? vocabOf(s) : VOCAB); const name = r.name.name;
  const props = tb.cols.map((c, i): OProp => ({ id: 'p' + (i + 1), name: r.cols[i].name.name, api: camel(c[0]), base: r.cols[i].base, col: c[0], status: '试验', vis: i === 0 ? '突出' : '普通', desc: c[2], unit: '', vt: null, shared: null,
    method: c[4] === 'pk' ? '声明主键' : '大模型补全', sample: c[3] }));
  const pid = (col?: string) => props.find(p => p.col === col)?.id;
  const pk = pid(r.pk.cols[0]) || props[0].id; const title = pid(r.title.col) || pk;
  const from = r.cols.reduce<Record<string, number>>((a, c) => ({ ...a, [c.name.from]: (a[c.name.from] || 0) + 1 }), {});
  const warn = [...(r.pk.cols.length > 1 ? [`主键要用 ${r.pk.cols.join(' + ')} 两列，对象类型只能选一列：先填了 ${r.pk.cols[0]}，需要人看`] : []), ...(r.pk.how === '没找到' ? ['没找到主键，需要人选'] : []),
    ...(r.title.votes.yes < 3 ? ['标题的 3 次判断不一致，需要人看'] : []), ...(s?.types.some(t => t.name === name) ? [`已有类型叫「${name}」：可能是同一批对象，考虑改已有类型而不是新建`] : [])];
  return { name, desc: `${name}：${tb.cn}，来自 ${tb.name}，共 ${tb.cols.length} 列（大模型根据表名、列注释和样本起草）`, props: aiProps({ props } as OType, tb), pk, title,
    ev: { name: `${r.name.from}，${r.name.why}`, pk: `${r.pk.cols.join(' + ') || '—'}，${r.pk.why}`, title: r.title.cands.map(c => `${c.col} ${c.score}（${c.why}）`),
      props: Object.entries(from).map(([k, n]) => `${k} ${n}`).join(' · '), warn } };
}
export interface LinkHint { a: string; b: string; fk: string; aName: string; bName: string; conf: number; why: string; ev: FkCand; unsure: boolean }
/** AI 推荐关系：本体里各类型背后的表一起跑外键打分和大模型裁决，去掉已经有的关系。判断不一致的排在前面 */
export function aiLinks(s: Snap): LinkHint[] {
  const ends = s.types.flatMap(t => { const tb = findTable(t.ds); return tb ? [{ t, tb }] : []; });
  // 测点、高温事件都来自读数表：同一张表只算一次；主键用本体里选的那一列
  const tables = [...new Map(ends.map(e => [e.tb.name, e.tb])).values()];
  const typesOf = (n: string) => ends.filter(e => e.tb.name === n).map(e => e.t);
  const pkOf = (tb: Table) => { const t = typesOf(tb.name)[0]; return t?.props.find(p => p.id === t.pk)?.col || null; };
  const out: LinkHint[] = [];
  globalConsistency(fkCandidates(tables, { pkOf, from: () => true })).filter(c => !c.dropped && (c.verdict === '同意' || c.verdict === '不确定')).forEach(c => typesOf(c.from).forEach(A => typesOf(c.to).forEach(B => {
    const p = A.props.find(x => x.col === c.col); if (!p || A.id === B.id || s.links.some(l => l.a === A.id && l.b === B.id && (l.fk === p.id || !l.fk))) return;
    out.push({ a: A.id, b: B.id, fk: p.id, aName: p.name.replace(/(编号|编码|ID|id)$/, '') || '关联', bName: A.name, conf: c.conf, ev: c, unsure: c.verdict === '不确定',
      why: c.declared ? `${A.ds}.${p.col} 声明了外键 → ${B.ds}` : `${A.ds}.${p.col} → ${B.ds}.${c.toCol}` });
  })));
  return out.sort((x, y) => entropy(y.ev.votes) - entropy(x.ev.votes) || x.conf - y.conf);
}
/** 关系的证据写进链接说明：采用以后在链接页、提案里也能看到 */
export const linkDesc = (h: LinkHint) => `${h.why}；${featText(h.ev)}；${voteText(h.ev)}`;
export interface ActHint { name: string; desc: string; rules: { op: RuleOp; type: string }[]; params: { name: string; base: Base }[] }
/** AI 推荐动作：有枚举属性就“修改状态”，再加标准的新建、删除；有指向人员的关系就“指派” */
export function aiActions(s: Snap, id: string): ActHint[] {
  const t = typeById(s, id); if (!t) return []; const out: ActHint[] = [];
  t.props.filter(p => p.base === '枚举').slice(0, 2).forEach(p => out.push({ name: `修改${t.name}${p.name}`, desc: `把${t.name}的「${p.name}」改成新的值，并写明原因`, rules: [{ op: '修改', type: id }], params: [{ name: t.name, base: '文本' }, { name: '新的' + p.name, base: '枚举' }, { name: '原因', base: '文本' }] }));
  s.links.filter(l => l.a === id).forEach(l => { const b = typeById(s, l.b); if (b && /人员|员工|staff/i.test(b.name + b.api)) out.push({ name: `指派${t.name}`, desc: `把${t.name}指派给一个${b.name}`, rules: [{ op: '修改', type: id }], params: [{ name: t.name, base: '文本' }, { name: b.name, base: '文本' }] }); });
  out.push({ name: `新建${t.name}`, desc: `新建一个${t.name}`, rules: [{ op: '新建', type: id }], params: t.props.filter(p => p.id !== t.pk).map(p => ({ name: p.name, base: p.base })) });
  out.push({ name: `删除${t.name}`, desc: `删除一个${t.name}`, rules: [{ op: '删除', type: id }], params: [{ name: t.name, base: '文本' }] });
  return out.filter(h => !s.actions.some(a => a.name === h.name));
}
/** 数字怎么显示：按小数位、千分位、单位排出来 */
export function showNum(p: OProp, v: string) {
  const n = Number(String(v).replace(/[^\d.-]/g, '')); if (!/\d/.test(v) || isNaN(n) || (p.base !== '小数' && p.base !== '整数')) return v + (p.unit ? ' ' + p.unit : '');
  const s = n.toLocaleString('en-US', { minimumFractionDigits: p.dec ?? 0, maximumFractionDigits: p.dec ?? 2, useGrouping: p.grp ?? true });
  return s + (p.unit ? ' ' + p.unit : '');
}

// ---------- 写回本体 ----------
const DTYPE_OF: Partial<Record<Base, string>> = { '整数': '数值', '小数': '数值' };
/** 主干变了以后写回本体：本体总览、演示搭建读的是本体，不是本体管理。
   写回类型（名称、属性）、关系（新建的加进来，删掉的记下来），本体版本加 1，变化流记一条。返回有没有写 */
export function syncOnto(o: Onto, s: Snap, text: string): boolean {
  const before = JSON.stringify([o.types, o.custom, o.customRels, o.dropped || []]);
  o.types = s.types.map(t => t.id);
  s.types.forEach(t => {
    const orig = TYPES[t.id]; const extra = new Set((o.extra[t.id] || []).map(a => a[0]));
    const attrs = t.props.filter(p => !extra.has(p.name)).map((p): Attr => {
      const a = orig?.attrs.find(x => !!p.col && x[2] === p.col) || orig?.attrs.find(x => x[0] === p.name);
      return [p.name, a?.[1] || DTYPE_OF[p.base] || p.base, p.col || a?.[2] || '用户填写', p.sample || a?.[3] || '', a?.[4] || p.method || '手动'];
    });
    const def: TypeDef = { name: t.name, color: t.color || orig?.color || '#8C9BAB', n: orig?.n ?? o.custom[t.id]?.n ?? findTable(t.ds)?.rows ?? 0, attrs };
    if (orig && same(def, orig)) delete o.custom[t.id]; else o.custom[t.id] = def;
  });
  const keep = new Set(s.links.map(l => l.a + '>' + l.b + ':' + l.aName));
  const known = RELS.concat(o.customRels); const knownKeys = new Set(known.map(relKey));
  s.links.forEach(l => { const r: Rel = [l.a, l.b, l.aName, l.method || '手动', 0, l.desc || '本体管理中新建']; if (!knownKeys.has(relKey(r))) o.customRels.push(r); });
  o.dropped = known.filter(r => o.types.includes(r[0]) && o.types.includes(r[1]) && !keep.has(relKey(r))).map(relKey);
  if (JSON.stringify([o.types, o.custom, o.customRels, o.dropped]) === before) return false;
  o.ver++; o.updated = clock();
  o.versions.unshift({ ver: o.ver, at: now(), text: '本体管理：' + text });
  o.feed.unshift([clock(), '本体管理：' + text, 'schema']);
  return true;
}
