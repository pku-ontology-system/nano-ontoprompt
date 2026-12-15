/* 语义层的数据结构。语义层夹在数据中台的表和本体之间：
   映射（表和列 → 对象类型和属性）→ 对象存储（按映射建出对象，记同步任务）→ 编辑记录（用户和动作的修改另存，读的时候合并）→ 本体。
   改动的顺序照 Foundry：数据的修改先写进编辑记录，不改源表；源表结构变了，先在映射上做迁移（试运行 → 影子 → 切换），再更新本体。
   还没有接后台：状态存在 OgState.sem 里，按本体编号。 */

/** 映射状态：候选（AI 或规则给的，待人确认）、已确认、已驳回 */
export type MapState = '候选' | '已确认' | '已驳回';

/** 一个属性怎么从表里取值。expr 是列名或表达式（如 CASE、CONCAT），只能用这张表的列 */
export interface PropMap { prop: string; expr: string; state: MapState; how: string; conf: number | null }

/** 一个对象类型的映射：一张主表、主键列、可选的过滤条件；mode 物化（建索引）或虚拟（查询时直接下推到中台） */
export interface TypeMap { t: string; table: string; pk: string; where: string; mode: '物化' | '虚拟'; props: PropMap[]; policy: '编辑优先' | '数据源优先' }

/** 一个链接类型怎么连：外键列相等，或经过一张连接表 */
export interface LinkMap { link: string; a: string; b: string; name: string; on: string; via: string; coverage: number | null; state: MapState }

/** 同步任务：从中台的表读出数据，按映射建出对象，写进对象存储 */
export interface SyncJob { id: string; t: string; at: string; kind: '全量' | '增量'; rows: number; changed: number; ms: number; state: '成功' | '失败' | '进行中'; note: string }

/** 一条编辑：用户或动作对一个对象属性的修改。不改源表，读对象时盖在源数据上面 */
export interface Edit {
  id: string; at: string; who: string; action: string; t: string; obj: string; prop: string; from: string; to: string;
  /** 生效：读的时候盖在源数据上；被覆盖：数据源后来改了同一属性，按类型的冲突策略以数据源为准；已撤回 */
  state: '生效' | '被覆盖' | '已撤回';
  src: '动作' | '表格直接改';
}

/** 结构迁移：源表结构变了以后，先在映射上试运行、影子执行、校验，再切换；可以撤回 */
export interface MigStep { op: '新增列' | '删除列' | '改类型' | '改名' | '换来源表'; target: string; detail: string; impact: string; ok: boolean }
export interface Migration { id: string; at: string; table: string; title: string; steps: MigStep[]; state: '待试运行' | '已试运行' | '影子执行中' | '已切换' | '已撤回'; log: string[] }

/** 业务词典：业务说法 → 本体里的东西。AI 问答和语义查询都靠它把人的说法对到对象和属性 */
export interface Term { id: string; term: string; aliases: string[]; def: string; to: string; unit: string }
/** 指标：在一类对象上的聚合，带可以分组的维度 */
export interface Metric { id: string; name: string; t: string; agg: '计数' | '求和' | '平均' | '最大' | '最小'; prop: string; where: string; dims: string[]; unit: string; desc: string }

/** 权限：按角色，对类型或属性允许 / 拒绝；拒绝优先。条件只能是「属性 = 值」，不能写 SQL */
export interface Policy { id: string; role: string; scope: 'type' | 'prop'; t: string; prop: string; effect: '允许' | '拒绝'; cond: string; note: string }

export interface SemState {
  maps: TypeMap[]; links: LinkMap[]; jobs: SyncJob[]; edits: Edit[]; migs: Migration[];
  terms: Term[]; metrics: Metric[]; policies: Policy[];
  /** 上次从本体管理主干同步映射的本体版本 */
  ver: number; seq: number;
}
