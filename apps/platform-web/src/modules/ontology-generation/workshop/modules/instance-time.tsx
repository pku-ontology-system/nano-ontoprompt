/* 演示搭建模块库：「实例」「时间与变化」分组的新增模块（PRD 8.4.1–8.4.3、8.5.1–8.5.4）。
   组件分在 instance-time-inst.tsx 和 instance-time-time.tsx，这里只做登记。 */
import type { ModuleDef } from '../types';
import { defaultInst, defaultType, instChoices, typeChoices } from './instance-time-util';
import { InstCard, InstTable, Neighbors } from './instance-time-inst';
import { Calendar, Daily, defaultPoint, pointChoices, TimeSeries, Versions } from './instance-time-time';
import './instance-time.css';

export const MODULES: ModuleDef[] = [
  {
    k: 'insttable', g: '实例', name: '实例表格', desc: '某个类型的实例列表，点一行选中该实例；可放多张',
    ref: 'NocoBase 表格区块、Superset 表格', foundry: '对象表格（Object Table）', multi: true, h: 'm',
    opts: [
      { key: 'type', label: '类型', choices: typeChoices, def: ({ onto }) => defaultType(onto) },
      { key: 'size', label: '每页', choices: () => [['20', '20 行'], ['50', '50 行'], ['100', '100 行']], def: () => '50' },
      { key: 'risk', label: '只看高风险', choices: () => [['off', '关'], ['on', '开（带状态的类型）']], def: () => 'off' },
    ],
    Component: InstTable,
  },
  {
    k: 'instcard', g: '实例', name: '实例详情卡', desc: '一个实例的名称、类型、所属、主要属性和关联对象；可跟随选中；可放多张',
    ref: 'Metabase 对象详情、Twenty 记录页', foundry: '属性列表（Property List）+ 对象集标题（Object Set Title）', multi: true, follows: 'inst', h: 'm',
    opts: [
      { key: 'follow', label: '选中时', choices: () => [['pick', '跟随选中实例'], ['fixed', '固定']], def: () => 'pick' },
      { key: 'inst', label: '实例', choices: instChoices, def: ({ onto }) => defaultInst(onto) },
    ],
    Component: InstCard,
  },
  {
    k: 'nbr', g: '实例', name: '邻居网络', desc: '选中实例一跳以内的邻居；点邻居继续往外走',
    ref: 'Semantica 邻域面板、Neo4j Browser、AntV G6', foundry: 'Vertex 图部件 + 关联展开（Search Around）', follows: 'inst', h: 'm', chart: true,
    opts: [{ key: 'inst', label: '未选中时', choices: instChoices, def: ({ onto }) => defaultInst(onto) }],
    Component: Neighbors,
  },
  {
    k: 'daily', g: '时间与变化', name: '每日变化量', desc: '本体每天新增、修改的数据量，今天随实时数据增长',
    ref: '本项目动态本体、Grafana 柱状图', foundry: 'XY 图（XY Chart）时间分桶', h: 'm', chart: true,
    opts: [
      { key: 'split', label: '拆分', choices: () => [['split', '新增与修改'], ['sum', '合计']], def: () => 'split' },
      { key: 'scale', label: '纵轴', choices: () => [['linear', '线性刻度'], ['log', '对数刻度']], def: () => 'linear' },
      { key: 'range', label: '时间范围', choices: () => [['all', '全部（10-01 起）'], ['gen', '本体生成以来'], ['d30', '最近 30 天']], def: () => 'all' },
    ],
    Component: Daily,
  },
  {
    k: 'cal', g: '时间与变化', name: '变化日历', desc: '每天一格，颜色越深当天变化越多',
    ref: 'Superset 日历热力图、GitHub 贡献图', foundry: '无直接对应（对象浏览器网格图）', h: 's', chart: true,
    Component: Calendar,
  },
  {
    k: 'ts', g: '时间与变化', name: '测点时序', desc: '测点窗口均值，带阈值线和高温事件',
    ref: 'Grafana 时间序列、ThingsBoard 图表', foundry: '时间序列分析部件（Time Series Analysis）', h: 'm', chart: true, follows: 'inst',
    opts: [
      { key: 'point', label: '测点', choices: pointChoices, def: ({ onto }) => defaultPoint(onto) },
      { key: 'follow', label: '选中时', choices: () => [['fixed', '固定'], ['pick', '跟随选中测点']], def: () => 'fixed' },
      { key: 'range', label: '时间范围', choices: () => [['d30', '最近 30 天'], ['d7', '最近 7 天']], def: () => 'd30' },
      { key: 'events', label: '高温事件', choices: () => [['show', '显示'], ['hide', '隐藏']], def: () => 'show' },
      { key: 'yaxis', label: '纵轴范围', choices: () => [['auto', '自动'], ['fixed', '固定 1,540～1,630']], def: () => 'auto' },
    ],
    Component: TimeSeries,
  },
  {
    k: 'versions', g: '时间与变化', name: '版本记录', desc: '本体每个版本改了什么，点一条看明细',
    ref: 'Semantica 版本页、WebProtégé 修订历史', foundry: '本体管理器历史页（History）', h: 'm',
    Component: Versions,
  },
];
