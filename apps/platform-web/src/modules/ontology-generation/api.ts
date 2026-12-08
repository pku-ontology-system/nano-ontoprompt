/* 数据访问适配层。
   现在还没有接后台：本体、数据源和演示页配置都存在浏览器里（store.tsx），这里的函数直接从演示数据算出结果。
   每个函数的注释写了它对应 PRD 第 8.1.4 节的哪个接口。接后台时从这里换起；函数要改成异步，模块也要补加载和出错状态。 */
import { CATALOG, REL_CONFIDENCE, RELS, SOURCES, TYPES, instances, type Attr, type InstNode, type Rel, type Source, type TypeDef } from './data';

export type LinkStatus = 'confirmed' | 'rejected';
export type DriftState = 'open' | 'ignored' | 'applied';
/** 一条变化：[时间, 内容, 类别]。类别 data 是数据变化，schema 是结构变化 */
export type FeedItem = [at: string, text: string, kind?: 'data' | 'schema'];
/** 变化流的长度：数据变化只留最近 40 条；结构变化和审核记录不能被它们挤掉，全部保留 */
export const trimFeed = (feed: FeedItem[]) => { let n = 0; return feed.filter(f => f[2] !== 'data' || ++n <= 40); };
export interface VersionRec { ver: number; at: string; text: string }

export interface Onto {
  id: string; name: string; src: string[]; types: string[]; modes: string[]; dynamic: boolean;
  created: string; updated: string; ver: number;
  /** 结构更新后新增的属性，按类型 */
  extra: Record<string, Attr[]>;
  /** 动态本体每种类型新增的实例数 */
  delta: Record<string, number>;
  /** 生成时临时建的类型和关系（把时序表按普通表处理时会出现） */
  custom: Record<string, TypeDef>; customRels: Rel[];
  /** 本体管理里删掉的关系（按关系键），总览不再显示 */
  dropped?: string[];
  /** 数据源结构变化：dwd_maintenance.remark */
  drift: DriftState | null;
  /** 推断关系的确认结果，按关系键。存在本体上，所以各企业看到的一致 */
  links: Record<string, LinkStatus>;
  feed: FeedItem[]; versions: VersionRec[];
}
/** 连接数据中台后新增的资产（cat 指向目录），或手动添加的数据源 */
export type ExtraSource = { id: string; cat: string } | Source;

// ---------- 基础 ----------
export const relKey = (r: Rel) => r[0] + '>' + r[1] + ':' + r[2];
/** 大数字的写法。按四舍五入后的值分档，所以 99.995 万写成 100 万、9999.6 万写成 1.0 亿 */
export const fmt = (n: number) => n >= 99995000 ? (n / 1e8).toFixed(1) + ' 亿' : n >= 1e4 ? (n / 1e4).toFixed(n >= 999500 ? 0 : 1) + ' 万' : Number(n).toLocaleString('en-US');
export const clock = () => { const d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
export const KIND_CN: Record<string, string> = { basic: '普通', ts: '时序', state: '状态变更' };

/** 识别方式 → 颜色类（PRD 8.1.8：声明灰、画像规则蓝、时序识别青绿、大模型补全橙、推断紫） */
export const METHOD_CLS: Record<string, string> = { '声明主键': 'm-decl', '声明外键': 'm-decl', '码表': 'm-decl', '画像规则': 'm-prof', '时序识别': 'm-ts', '码表 + 时序识别': 'm-ts', '大模型补全': 'm-llm', '推断': 'm-inf' };
export const METHOD_COLOR: Record<string, string> = { 'm-decl': '#8E9BA8', 'm-prof': '#3B82C4', 'm-ts': '#22A88E', 'm-llm': '#E08A2E', 'm-inf': '#8C7AE6' };
/** 识别方式归成五类，用于统计 */
export const methodGroup = (m: string) => ({ 'm-decl': '声明', 'm-prof': '画像规则', 'm-ts': '时序识别', 'm-llm': '大模型补全', 'm-inf': '推断' } as Record<string, string>)[METHOD_CLS[m] || 'm-prof'];

// ---------- 数据源（GET /ontologies 的 sources[]，以及上游资产） ----------
export function allSources(extra: ExtraSource[]): Source[] {
  return SOURCES.concat(extra.map(x => {
    if ('cat' in x) {
      const c = CATALOG.find(c => c.name === x.cat)!;
      return { id: x.id, name: c.name, note: '数据中台 · ' + c.path, kind: '数据中台', access: '中台物化完成后回调', updated: '11-17 02:00', live: true,
        meta: { owner: '能源管理组', job: 'energy_theme_daily（每日 02:30）', lineage: '电表采集 → ods → dwd → 主题库', quality: '91 / 100' }, tables: c.tablesDef || [] };
    }
    return x;
  }));
}

// ---------- 结构（GET /ontologies/{id}/schema） ----------
/** 类型定义：本体管理改过的（存在 custom 里）优先，其次是生成时的定义 */
export const typeDef = (o: Onto, k: string): TypeDef => o.custom[k] || TYPES[k] || { name: k, color: '#8C9BAB', n: 0, attrs: [] };
export const typeName = (o: Onto, k: string) => typeDef(o, k).name;
export const typeAttrs = (o: Onto, k: string): Attr[] => typeDef(o, k).attrs.concat(o.extra[k] || []);
/** 全部关系，包括被驳回的（待确认关系模块要列出它们） */
export const allRels = (o: Onto): Rel[] => RELS.concat(o.customRels).filter(r => o.types.includes(r[0]) && o.types.includes(r[1]) && !o.dropped?.includes(relKey(r)));
/** 生效的关系：去掉已驳回的推断关系。类型图、关系清单、指标卡等都用它 */
export const ontoRels = (o: Onto): Rel[] => allRels(o).filter(r => o.links[relKey(r)] !== 'rejected');
export const isPending = (o: Onto, r: Rel) => r[3] === '推断' && !o.links[relKey(r)];
export const confidence = (r: Rel): number | null => REL_CONFIDENCE[relKey(r)] ?? null;
/** 来源表：按类型，取生成这个类型的那些表 */
export const srcTables = (o: Onto, k: string, extra: ExtraSource[]) => allSources(extra).filter(s => o.src.includes(s.id)).flatMap(s => s.tables.filter(t => t.to.includes(k)).map(t => ({ source: s, table: t })));
/** 属性的来源表：先找字段名完全一致的表，找不到再退回类型的第一张表 */
export function attrTable(o: Onto, k: string, a: Attr, extra: ExtraSource[]) {
  const ts = srcTables(o, k, extra); const field = a[2].split(/[ /.]/)[0];
  return ts.find(x => x.table.cols.some(c => c[0] === field)) || ts.find(x => a[2].includes(x.table.name)) || ts[0] || null;
}

// ---------- 摘要（GET /ontologies/{id}/summary） ----------
export const typeCount = (o: Onto, k: string) => (typeDef(o, k).n || 0) + (o.delta[k] || 0);
export const total = (o: Onto) => o.types.reduce((a, k) => a + typeCount(o, k), 0);
/** 关系实例数：多的一侧（起点）新增实例时，关系实例也跟着增加 */
export const relCount = (o: Onto, r: Rel) => r[4] + (o.delta[r[0]] || 0);
export function summary(o: Onto) {
  return { types: o.types.length, attrs: o.types.reduce((a, k) => a + typeAttrs(o, k).length, 0), rels: ontoRels(o).length, instances: total(o), sources: o.src.length, ver: o.ver, updated: o.updated, dynamic: o.dynamic };
}

// ---------- 实例（GET /ontologies/{id}/objects、/objects/{oid}、/links、/graph） ----------
type Sample = ReturnType<typeof instances>;
const sampleCache = new WeakMap<Sample, Map<string, Sample>>();
/** 实例样本。样本只覆盖工厂设备相关的类型；总数以 summary 为准 */
export function sample(o: Onto): Sample {
  const all = instances(o.types); const gone = rejectedKeys(o);
  if (!gone) return all;
  let m = sampleCache.get(all); if (!m) { m = new Map(); sampleCache.set(all, m); }
  let s = m.get(gone);
  if (!s) {
    // 已驳回的推断关系不属于本体，它的边也不画、不计数、不参与找路径
    const t = new Map(all.nodes.map(n => [n.id, n.t])); const out = new Set(gone.split('\n'));
    s = { nodes: all.nodes, edges: all.edges.filter(e => !out.has(t.get(e[0]) + '>' + t.get(e[1]) + ':' + e[2])) }; m.set(gone, s);
  }
  return s;
}
const rejectedKeys = (o: Onto) => Object.keys(o.links).filter(k => o.links[k] === 'rejected').sort().join('\n');
/** 样本变不变只看这个键：类型组合和已驳回的关系。实例数的增减不影响样本 */
export const sampleKey = (o: Onto) => o.types.slice().sort().join(',') + '|' + rejectedKeys(o);
export const instById = (o: Onto, id: string): InstNode | undefined => sample(o).nodes.find(n => n.id === id);
/** 实例显示名：有名称用名称，测点用「设备.通道」 */
export const instLabel = (n: InstNode) => n.label;
export function neighbors(o: Onto, id: string) {
  const { nodes, edges } = sample(o); const byId = new Map(nodes.map(n => [n.id, n]));
  return edges.filter(e => e[0] === id || e[1] === id).map(e => { const other = byId.get(e[0] === id ? e[1] : e[0])!; return { rel: e[2], out: e[0] === id, node: other }; }).filter(x => x.node);
}
/** 实例在样本里的连接数。界面上要注明「样本中」 */
export const sampleDegree = (o: Onto, id: string) => neighbors(o, id).length;

