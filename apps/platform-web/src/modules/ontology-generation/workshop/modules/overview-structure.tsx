/* 演示搭建模块库：概览、结构分组的新增模块，以及页面标题、文字说明。PRD 8.2、8.3、8.8。
   各模块的实现在 overview-structure-*.tsx，样式在 overview-structure.css。 */
import type { ModuleDef } from '../types';
import { defaultType, followOpt, typeChoices } from './overview-structure-common';
import { Gen, Share, Stats } from './overview-structure-overview';
import { Attrs, Rels, Tree, TypeCard } from './overview-structure-schema';
import { Chord, Doc } from './overview-structure-graph-doc';
import { Text, Title } from './overview-structure-layout';
import './overview-structure.css';

export const MODULES: ModuleDef[] = [
  // ---------- 概览 ----------
  { k: 'stats', g: '概览', name: '本体指标卡', desc: '类型、属性、关系、实例、数据源、版本六个数字', ref: 'Semantica 本体摘要、Grafana Stat、WebProtégé 指标', foundry: 'Metric Card',
    h: 'xs', bare: true, Component: Stats },
  { k: 'share', g: '概览', name: '类型实例占比', desc: '各类型实例数占比的矩形树图，点一块选中该类型', ref: 'Superset 矩形树图、Metabase', foundry: 'Pie Chart（形态不同）',
    h: 'm', chart: true, Component: Share },
  { k: 'gen', g: '概览', name: '生成入口', desc: '跳到数据源，勾选数据后一键生成本体', ref: '—', foundry: 'Button Group',
    h: 'xs', Component: Gen },

  // ---------- 结构 ----------
  { k: 'tree', g: '结构', name: '类型层级树', desc: '按分组 → 类型 → 属性展开的树，点类型选中', ref: 'WebProtégé 类层级、GraphDB 类层级、Superset Tree', foundry: 'Ontology Manager 分组',
    h: 'l', chart: true, Component: Tree },
  { k: 'attrs', g: '结构', name: '属性清单表', desc: '全部属性：所属类型、数据类型、来源字段、识别方式；可跟随选中类型', ref: 'OpenMetadata 字段结构、WebProtégé 属性面板', foundry: 'Ontology Manager 属性编辑器',
    h: 'l', chart: true, follows: 'type', opts: [followOpt('范围', '全部类型', '跟随选中类型')], Component: Attrs },
  { k: 'typecard', g: '结构', name: '类型卡片', desc: '一个类型的实例数、属性、关系、来源表；可放多张，每张看一个类型', ref: 'Semantica 类型面板、DataHub 实体页', foundry: 'Object Set Title + Property List',
    h: 'm', chart: true, multi: true, follows: 'type',
    opts: [{ key: 'type', label: '类型', choices: typeChoices, def: ({ onto }) => defaultType(onto) }, followOpt('选中时', '固定这个类型', '跟随选中类型')], Component: TypeCard },
  { k: 'rels', g: '结构', name: '关系清单', desc: '全部关系：起点、名称、终点、识别方式、实例数、依据', ref: 'GraphDB 类关系图、OpenMetadata 外键', foundry: 'Links 部件 / 链接类型页',
    h: 'm', chart: true, Component: Rels },
  { k: 'chord', g: '结构', name: '关系弦图', desc: '类型围成一圈，连线粗细表示关系实例数', ref: 'Superset 弦图、WebVOWL 力导布局', foundry: '无直接对应（Vertex 线宽）',
    h: 'm', chart: true, Component: Chord },
  { k: 'doc', g: '结构', name: '本体说明书', desc: '按类型自动生成的文字说明：来源、属性、关系，可导出发给企业', ref: 'pyLODE、WIDOCO、LODE 本体文档生成', foundry: 'Notepad 模板',
    h: 'l', chart: true, Component: Doc },

  // ---------- 布局与说明 ----------
  { k: 'title', g: '布局与说明', name: '页面标题', desc: '演示页的大标题和一句说明', ref: '—', foundry: 'Page Header',
    h: 'xs', layout: true, bare: true, Component: Title },
  { k: 'text', g: '布局与说明', name: '文字说明', desc: '写给企业人员的说明：用途、口径、注意事项；可放多段', ref: 'Grafana 文本面板、NocoBase Markdown', foundry: 'Markdown 部件',
    h: 's', chart: true, layout: true, multi: true, Component: Text },
];
