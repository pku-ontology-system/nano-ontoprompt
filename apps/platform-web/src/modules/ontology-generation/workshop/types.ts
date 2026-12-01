/* 演示搭建：模块与演示页配置的约定。PRD 8.1.2（模块的构成与登记）、8.1.3（选中联动）。 */
import type { ComponentType } from 'react';
import type { ExtraSource, Onto } from '../api';

/** 高度：自适应 / 矮 220 / 中 380 / 高 540 */
export type Height = 'xs' | 's' | 'm' | 'l';
export const HEIGHT_PX: Record<Height, number | 'auto'> = { xs: 'auto', s: 220, m: 380, l: 540 };
export const HEIGHT_CN: Record<Height, string> = { xs: '自适应', s: '矮', m: '中', l: '高' };
export type Group = '概览' | '结构' | '实例' | '时间与变化' | '质量与来源' | '上下游' | '布局与说明';
export const GROUPS: Group[] = ['概览', '结构', '实例', '时间与变化', '质量与来源', '上下游', '布局与说明'];

/** 选中对象（PRD 8.1.3），三种之一：{ k } 类型、{ rel } 关系（关系键 起点>终点:名称）、{ inst, k } 实例。
    选中实例时必须同时带类型键 k，跟随类型的模块才能认出实例所属类型。实例星图找路径时发出 { path }（实例编号序列）。null 表示清空选中 */
export type Pick = null | { k?: string; rel?: string; inst?: string; path?: string[] };

/** 演示页上的一个模块：放在网格的第 r 行第 c 列（从 0 起），占 rs 行、cs 列。其余字段是该模块自己的配置项 */
export interface WidgetCfg { id: string; kind: string; r: number; c: number; rs: number; cs: number; text?: string; sub?: string; type?: string; inst?: string; follow?: 'fixed' | 'pick'; [key: string]: unknown }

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
  Component: ComponentType<{ w: WidgetCfg; ctx: ModCtx }>;
}

/** 一个企业的演示页：一屏的网格，最多 3 行 × 3 列，每格放一个模块，模块可以跨格 */
export interface WsApp {
  lv: 4; tpl: string; ver: number; saved: string;
  /** 演示页绑定的本体（PRD 8.1.4 的 ontology_id） */
  ontology_id: string;
  /** 页头的标题和一句说明 */
  title: string; sub: string;
  rows: number; cols: number;
  widgets: WidgetCfg[];
}
export interface WsState { ent: string; apps: Record<string, WsApp> }
