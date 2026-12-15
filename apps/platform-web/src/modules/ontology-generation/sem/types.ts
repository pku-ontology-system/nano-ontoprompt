/* 语义层的数据结构。语义层夹在数据中台的表和本体之间：
   映射（表和列 → 对象类型和属性）→ 对象存储（按映射建出对象，记同步任务）→ 编辑记录（用户和动作的修改另存，读的时候合并）→ 本体。
   改动的顺序照 Foundry：数据的修改先写进编辑记录，不改源表；源表结构变了，先在映射上做迁移（试运行 → 影子 → 切换），再更新本体。
   还没有接后台：状态存在 OgState.sem 里，按本体编号。 */

/** 映射状态：候选（AI 或规则给的，待人确认）、已确认、已驳回 */
export type MapState = '候选' | '已确认' | '已驳回';

/** 属性归谁：源表（从中台的列取值）、本体（中台没有，值只来自编辑，存在本体自己的表）、派生（读的时候算，不存不索引） */
export type Own = '源表' | '本体' | '派生';
/** 一个属性怎么取值。源表：expr 是列名或表达式（如 CASE、CONCAT），只能用这张表的列；派生：expr 是「计数 链接名」这类规则 */
export interface PropMap { prop: string; expr: string; state: MapState; how: string; conf: number | null; own: Own; name?: string }

/** 冲突策略（照 Foundry）：编辑优先 = 用户编辑一直盖在源数据上；时间新的优先 = 按时间戳列，源数据比编辑新就以源数据为准 */
export type Policy0 = '编辑优先' | '时间新的优先';
/** 一个对象类型的映射：一张主表、主键列、可选的过滤条件；mode 物化（建索引）或虚拟（查询时直接下推到中台）；derived 是派生属性 */
export interface TypeMap { t: string; table: string; pk: string; where: string; mode: '物化' | '虚拟'; props: PropMap[]; policy: Policy0; tsCol: string; derived: PropMap[] }

/** 一个链接类型怎么连：外键列相等，或经过一张连接表 */
export interface LinkMap { link: string; a: string; b: string; name: string; on: string; via: string; coverage: number | null; state: MapState }

/** 同步任务：从中台的表读出数据，按映射建出对象，写进对象存储。同步分四步（照 Foundry 的 Funnel）：算变更 → 与编辑合并 → 建索引 → 上线（索引就绪才可查）。变更超过 80% 改为全量 */
export const STAGES = ['算变更', '合并编辑', '建索引', '上线'] as const;
export interface SyncJob { id: string; t: string; at: string; kind: '全量' | '增量'; rows: number; changed: number; ms: number; state: '成功' | '失败' | '进行中'; note: string; stage?: number; ver?: number }

/** 一条编辑：用户或动作对一个对象属性的修改。不改源表，读对象时盖在源数据上面 */
export interface Edit {
  id: string; at: string; who: string; action: string; t: string; obj: string; prop: string; from: string; to: string;
  /** 生效：读的时候盖在源数据上；被覆盖：数据源后来改了同一属性，按类型的冲突策略以数据源为准；已撤回 */
  state: '生效' | '被覆盖' | '已撤回';
  src: '动作' | '表格直接改';
}

/** 结构迁移：源表结构变了，或本体改了类型、主键、删了有编辑的属性。破坏性改动要先选怎么处理已有的编辑（照 Foundry 的 schema migration）：丢弃编辑、迁移编辑、类型转换、回填、不处理（新增列） */
export type MigWay = '不需要' | '丢弃编辑' | '迁移编辑' | '类型转换' | '回填';
export interface MigStep { op: '新增列' | '删除列' | '改类型' | '改名' | '换来源表' | '改主键'; target: string; detail: string; impact: string; ok: boolean; breaking: boolean; way: MigWay; edits: number }
/** 迁移的过程：试运行（只检查）→ 影子执行（新版本在旁边建，旧版本照常服务）→ 校验 → 切换；切换后可以撤回 */
export interface Migration { id: string; at: string; table: string; title: string; steps: MigStep[]; state: '待试运行' | '已试运行' | '影子执行中' | '已切换' | '已撤回'; log: string[]; from: 'source' | 'ontology' }

/** 业务词典：业务说法 → 本体里的东西。AI 问答和语义查询都靠它把人的说法对到对象和属性 */
export interface Term { id: string; term: string; aliases: string[]; def: string; to: string; unit: string }
/** 指标：在一类对象上的聚合，带可以分组的维度 */
export interface Metric { id: string; name: string; t: string; agg: '计数' | '求和' | '平均' | '最大' | '最小'; prop: string; where: string; dims: string[]; unit: string; desc: string }

/** 权限：按角色，对类型或属性允许 / 拒绝；拒绝优先。条件只能是「属性 = 值」，不能写 SQL */
export interface Policy { id: string; role: string; scope: 'type' | 'prop'; t: string; prop: string; effect: '允许' | '拒绝'; cond: string; note: string }

import type { Snap } from '../om/model';
export interface SemState {
  maps: TypeMap[]; links: LinkMap[]; jobs: SyncJob[]; edits: Edit[]; migs: Migration[];
  terms: Term[]; metrics: Metric[]; policies: Policy[];
  /** 上次从本体管理主干同步映射的本体版本 */
  ver: number; seq: number;
  /** 上次看到的本体主干，用来比出破坏性改动 */
  last?: Snap;
}
