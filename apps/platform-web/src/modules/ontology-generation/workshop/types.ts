/* 演示搭建：模块与演示页配置的约定。PRD 8.1.2（模块的构成与登记）、8.1.3（选中联动）。
   编辑器照 Foundry Workshop：一个应用有多个页面、一组应用变量；模块之间不直接引用，只通过变量传值。

   变量（WsVar）：对象集（类型 + 筛选）、对象（一个对象编号）、文本、数字。数字变量可以是对象集上的计数、求和、平均（agg）。
   内置变量「当前选中」（编号 PICK_VAR）读写的是全局的 pick，原有 34 个模块的选中联动照旧，新部件也能接上它。
   变量的默认值存在配置里；运行时模块写进来的值（点了表格的一行、筛选列表点了一个值）只在页面打开期间有效。

   事件（WsEvent）：模块或按钮发出，由演示页统一执行，一次可以发多个，按顺序执行：
   - setVar：把变量设成一个值（对象集变量的值是「属性=值」，会加到它的筛选里；值为空时清空）
   - page：切换到某个页面
   - drawer：打开右侧抽屉，显示一个对象变量的属性
   - action：对一个对象变量里的对象执行动作类型。先弹出动作表单，提交后写进语义层的编辑记录（runAction），不改源表
   对象表格的行菜单发 action，行点击写输出变量；按钮组的每个按钮带一串事件。 */
import type { ComponentType } from 'react';
import type { ExtraSource, Onto } from '../api';

/** 高度：自适应 / 矮 220 / 中 380 / 高 540 */
export type Height = 'xs' | 's' | 'm' | 'l';
export const HEIGHT_PX: Record<Height, number | 'auto'> = { xs: 'auto', s: 220, m: 380, l: 540 };
export const HEIGHT_CN: Record<Height, string> = { xs: '自适应', s: '矮', m: '中', l: '高' };
export type Group = '应用部件' | '概览' | '结构' | '实例' | '时间与变化' | '质量与来源' | '上下游' | '布局与说明';
export const GROUPS: Group[] = ['应用部件', '概览', '结构', '实例', '时间与变化', '质量与来源', '上下游', '布局与说明'];

/** 选中对象（PRD 8.1.3），三种之一：{ k } 类型、{ rel } 关系（关系键 起点>终点:名称）、{ inst, k } 实例。
    选中实例时必须同时带类型键 k，跟随类型的模块才能认出实例所属类型。实例星图找路径时发出 { path }（实例编号序列）。null 表示清空选中 */
export type Pick = null | { k?: string; rel?: string; inst?: string; path?: string[] };

/** 演示页上的一个模块：放在网格的第 r 行第 c 列（从 0 起），占 rs 行、cs 列。其余字段是该模块自己的配置项 */
/** 演示页上的一个模块：放在网格的第 r 行第 c 列（从 0 起），占 rs 行、cs 列。其余字段是该模块自己的配置项。
    通用配置：title 改标题；inVar 输入变量；outVar 输出变量；show 显示条件 */
export interface WidgetCfg { id: string; kind: string; r: number; c: number; rs: number; cs: number; text?: string; sub?: string; type?: string; inst?: string; follow?: 'fixed' | 'pick';
  title?: string; inVar?: string; outVar?: string; show?: ShowCond; [key: string]: unknown }

// ---------- 变量、事件、显示条件 ----------
export type VarType = 'set' | 'obj' | 'text' | 'num';
export const VAR_CN: Record<VarType, string> = { set: '对象集', obj: '对象', text: '文本', num: '数字' };
/** 筛选：属性（OProp.id）等于某个值 */
export interface Filter { prop: string; val: string }
/** 数字变量的来源可以是对象集上的聚合（Workshop 的变量转换）：计数，或某个数字属性的求和、平均 */
export interface VarAgg { v: string; fn: 'count' | 'sum' | 'avg'; prop?: string }
/** 应用变量。set：类型 t + 筛选 filters；obj：类型 t + 默认对象 value；text、num：默认值 value，num 也可以是聚合 agg */
export interface WsVar { id: string; name: string; type: VarType; t?: string; filters?: Filter[]; value?: string; agg?: VarAgg }
/** 变量运行时的值：对象、文本、数字用 value，对象集用 filters */
export interface VarVal { value?: string; filters?: Filter[] }
export const PICK_VAR = 'pick';

export type WsEvent =
  | { kind: 'setVar'; v: string; val: string }
  | { kind: 'page'; page: string }
  | { kind: 'drawer'; v: string }
  | { kind: 'action'; action: string; v: string };
export const EVENT_CN: Record<WsEvent['kind'], string> = { action: '执行动作', setVar: '设置变量', page: '切换页面', drawer: '打开抽屉' };
/** 按钮组里的一个按钮：点击时按顺序执行 evs */
export interface WsButton { id: string; label: string; primary?: boolean; evs: WsEvent[] }
/** 显示条件：总是显示 / 变量有值时 / 变量等于某个值时。不满足时查看模式不显示这个模块 */
export interface ShowCond { mode: 'always' | 'has' | 'eq'; v?: string; val?: string }

/** 模块可以读写的变量 */
export interface Vars {
  /** 全部变量，第一个是内置的「当前选中」 */
  list: WsVar[];
  /** 变量的当前值：配置的默认值盖上运行时的值 */
  get: (id: string | undefined) => WsVar | undefined;
  set: (id: string | undefined, v: VarVal) => void;
}

export interface ModCtx {
  /** 这个演示页绑定的本体（演示页配置里的 ontology_id），不是本体总览当前选中的那个 */
  onto: Onto;
  pick: Pick;
  setPick: (p: Pick) => void;
  /** 编辑态还是查看态 */
  editing: boolean;
  /** 模块内容区的高度（像素）。网格布局下总是数字；窄屏时也是固定高度 */
  height: number | 'auto';
  /** 当前企业键：hd / bf / lab */
  ent: string;
  /** 修改本模块的配置（编辑态下才会调用） */
  setCfg: (patch: Partial<WidgetCfg>) => void;
  /** 切换演示页绑定的本体（本体信息栏用），只影响当前企业的演示页 */
  setOntology: (id: string) => void;
  /** 跳到本模块所在工具的另一个页签，例如「数据源」「本体总览」 */
  goTab: (tab: string) => void;
  /** 应用变量 */
  vars: Vars;
  /** 发出事件，按顺序执行；obj 是事件发生时的对象（例如行菜单所在的那一行），动作优先用它 */
  emit: (evs: WsEvent[], obj?: string) => void;
}

export interface Opt {
  key: string; label: string;
  /** extra：连接中台后新增的资产或手动添加的数据源 */
  choices: (ctx: { onto: Onto; extra?: ExtraSource[] }) => [value: string, label: string][];
  /** 未设置时的取值。下拉框显示的必须和模块实际行为一致（差异清单：类型卡片） */
  def: (ctx: { onto: Onto }) => string;
}

export interface ModuleDef {
  k: string; g: Group; name: string; desc: string;
  /** 参考的开源项目 */
  ref: string;
  /** Foundry 最接近的部件或功能 */
  foundry: string;
  /** 可添加多次 */
  multi?: boolean;
  /** 默认高度 */
  h: Height;
  /** 是否允许「自适应」高度：图表类模块不能选（PRD 4.5.5） */
  chart?: boolean;
  /** 跟随选中：跟随什么（显示在模块标题旁） */
  follows?: 'type' | 'inst' | 'any';
  /** 本体总览原有的功能 */
  fromV2?: boolean;
  /** 页面标题、文字说明这类布局模块 */
  layout?: boolean;
  /** 查看态不显示标题栏 */
  bare?: boolean;
  opts?: Opt[];
  /** 应用部件：接受的输入变量类型、写出的输出变量类型（配置面板的「数据设置」按这个列出可选变量） */
  inp?: VarType; out?: VarType;
  /** 应用部件自己的配置区（显示在配置面板的「数据设置」里） */
  Config?: ComponentType<{ w: WidgetCfg; set: (patch: Partial<WidgetCfg>) => void; app: AppBody; ontoId: string }>;
  Component: ComponentType<{ w: WidgetCfg; ctx: ModCtx }>;
}

/** 应用的一个页面：一屏的网格，最多 3 行 × 3 列，每格放一个模块，模块可以跨格 */
export interface WsPage { id: string; name: string; rows: number; cols: number; widgets: WidgetCfg[] }
/** 应用的内容：撤销、版本都存这一份 */
export interface AppBody { tpl: string; title: string; sub: string; pages: WsPage[]; vars: WsVar[] }
/** 一个保存的版本：时间、保存人、说明和当时的内容 */
export interface WsVersion { ver: number; at: string; who: string; note: string; body: AppBody }

/** 一个企业的演示应用（lv 5）。顶层的 pages、vars 等是编辑中的草稿；pub 是已发布的版本，查看模式显示它。
    还没发布过（pub 为空）时，查看模式直接显示草稿。versions 保留最近 10 个，最新在前 */
export interface WsApp extends AppBody {
  lv: 5; ver: number; saved: string;
  /** 演示页绑定的本体（PRD 8.1.4 的 ontology_id） */
  ontology_id: string;
  versions: WsVersion[]; pub?: WsVersion;
}
/** 旧格式（lv 4）：只有一页，rows、cols、widgets 在顶层。打开时转成 lv 5 的一个页面，模块原样保留 */
export interface WsAppV4 { lv: 4; tpl: string; ver: number; saved: string; ontology_id: string; title: string; sub: string; rows: number; cols: number; widgets: WidgetCfg[] }
export interface WsState { ent: string; apps: Record<string, WsApp | WsAppV4> }
