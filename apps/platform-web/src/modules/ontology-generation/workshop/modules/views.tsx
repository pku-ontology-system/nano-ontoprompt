/* 演示搭建：本体总览原有的 9 个模块（PRD 8.1.1 总表中「原有」的模块）。
   组件直接复用 views/ 下的视图，把 ctx.pick / ctx.setPick 接到视图的 pick / onPick 上。
   「chart: true」的模块按 PRD 只能选矮、中、高三档，不能选自适应。 */
import type { CSSProperties, ReactNode } from 'react';
import type { Onto } from '../../api';
import type { ModCtx, ModuleDef, Opt, WidgetCfg } from '../types';
import { OntoBar } from '../../views/OntoBar';
import { DriftBanner } from '../../views/DriftBanner';
import { ChangeFeed, type FeedFilter } from '../../views/ChangeFeed';
import { DetailPanel } from '../../views/DetailPanel';
import { TypeGraph } from '../../views/TypeGraph';
import { InstanceStar, type StarColor } from '../../views/InstanceStar';
import { StructView } from '../../views/StructView';
import { MatrixView } from '../../views/MatrixView';
import { TimeView, type TimeCards, type TimeRange, type TimeTarget } from '../../views/TimeView';
import '../../views/views.css';

/** 读配置：没有设置或取值不在可选值里时用默认值 */
function val<T extends string>(w: WidgetCfg, o: Opt, onto: Onto): T {
  const v = w[o.key]; const ok = o.choices({ onto }).map(c => c[0]);
  return (typeof v === 'string' && ok.includes(v) ? v : o.def({ onto })) as T;
}
/** 内容区：固定高度时占满并在内部处理滚动 */
function Box({ ctx, cls = '', children }: { ctx: ModCtx; cls?: string; children: ReactNode }) {
  const style: CSSProperties | undefined = ctx.height === 'auto' ? undefined : { height: '100%' };
  return <div className={'og-v-mod ' + cls} style={style}>{children}</div>;
}

const STAR_COLOR: Opt = { key: 'color', label: '默认着色', choices: () => [['type', '类型'], ['line', '产线分组'], ['heat', '热度']], def: () => 'type' };
const STAR_TIME: Opt = { key: 'timeline', label: '时间回放', choices: () => [['show', '显示'], ['hide', '隐藏']], def: ({ onto }) => onto.dynamic ? 'show' : 'hide' };
const TIME_TARGET: Opt = { key: 'target', label: '回看对象', choices: () => [['fixed', '固定 EQ003'], ['pick', '跟随选中的设备']], def: () => 'fixed' };
const TIME_CARDS: Opt = { key: 'cards', label: '显示卡片', choices: () => [['all', '三张都显示'], ['bt', '只看回看'], ['bt-ts', '只看回看和测点']], def: () => 'all' };
const TIME_RANGE: Opt = { key: 'range', label: '时间范围', choices: () => [['all', '首次生成起'], ['30', '近 30 天'], ['7', '近 7 天']], def: () => 'all' };
const FEED_CAT: Opt = { key: 'cat', label: '显示类别', choices: () => [['all', '全部'], ['data', '只看数据变化'], ['schema', '只看结构变化与审核']], def: () => 'all' };

export const MODULES: ModuleDef[] = [
  { k: 'bar', g: '概览', name: '本体信息栏', desc: '本体名称、类型标签、来源、四个数字和更新状态；可切换本体', ref: '本体总览页顶栏', foundry: '对象下拉 + 对象集标题 + 数据新鲜度 + 自动刷新',
    h: 'xs', bare: true, fromV2: true,
    Component: ({ ctx }) => <Box ctx={ctx} cls="bar"><OntoBar onto={ctx.onto} onSwitch={id => { ctx.setPick(null); ctx.setOntology(id); }} /></Box> },
  { k: 'type', g: '结构', name: '类型图', desc: '实体类型和关系的图，圆的大小按实例数，推断关系为紫色虚线', ref: 'microsoft/Ontology-Playground（Cytoscape.js）', foundry: '本体管理器链接类型图；Vertex 图部件',
    h: 'l', chart: true, follows: 'type', fromV2: true,
    Component: ({ ctx }) => <Box ctx={ctx}><TypeGraph onto={ctx.onto} pick={ctx.pick} onPick={ctx.setPick} /></Box> },
  { k: 'struct', g: '结构', name: '数据结构', desc: '每个类型一张卡片：属性、数据类型、来源字段、识别方式；卡片之间按关系连线', ref: 'ER 图、UML 类图', foundry: '标准对象视图属性区；Loop 布局',
    h: 'm', chart: true, follows: 'type', fromV2: true,
    Component: ({ ctx }) => <Box ctx={ctx}><StructView onto={ctx.onto} pick={ctx.pick} onPick={ctx.setPick} /></Box> },
  { k: 'matrix', g: '结构', name: '关系矩阵', desc: '类型 × 类型的关系热力格，以及各类型实例数', ref: '邻接矩阵热力图', foundry: '透视表（Pivot Table）；对象浏览器网格图',
    h: 'm', chart: true, fromV2: true,
    Component: ({ ctx }) => <Box ctx={ctx}><MatrixView onto={ctx.onto} pick={ctx.pick} onPick={ctx.setPick} /></Box> },
  { k: 'detail', g: '结构', name: '详情面板', desc: '按当前选中显示本体概况、类型、关系、实例或路径的详情', ref: '本体总览 · 右侧详情面板', foundry: '对象视图（Object View）面板模式；抽屉（Drawer）',
    h: 'l', chart: true, follows: 'any', fromV2: true,
    Component: ({ ctx }) => <Box ctx={ctx} cls="detail"><DetailPanel onto={ctx.onto} pick={ctx.pick} onPick={ctx.setPick} /></Box> },
  { k: 'star', g: '实例', name: '实例星图', desc: '实例样本的关系网：着色、看邻居、找路径、查找、时间回放', ref: 'Semantica 实例浏览（Explorer）；本体总览视图二', foundry: 'Vertex（系统图）；Workshop 中的 Vertex 图部件',
    h: 'l', chart: true, follows: 'any', fromV2: true, opts: [STAR_COLOR, STAR_TIME],
    Component: ({ w, ctx }) => { const c = val<StarColor>(w, STAR_COLOR, ctx.onto);
      return <Box ctx={ctx}><InstanceStar key={c} onto={ctx.onto} pick={ctx.pick} onPick={ctx.setPick} defaultColor={c} showTime={val(w, STAR_TIME, ctx.onto) === 'show'} /></Box>; } },
  { k: 'time', g: '时间与变化', name: '时间视图', desc: '每天的变化量、双时间回看、测点走势', ref: '本体总览视图五；双时间参考 Graphiti', foundry: 'Vertex / 地图的时间线；时间序列分析部件',
    h: 'l', chart: true, follows: 'inst', fromV2: true, opts: [TIME_TARGET, TIME_CARDS, TIME_RANGE],
    Component: ({ w, ctx }) => <Box ctx={ctx}><TimeView onto={ctx.onto} pick={ctx.pick} target={val<TimeTarget>(w, TIME_TARGET, ctx.onto)} cards={val<TimeCards>(w, TIME_CARDS, ctx.onto)} range={val<TimeRange>(w, TIME_RANGE, ctx.onto)} /></Box> },
  { k: 'banner', g: '时间与变化', name: '结构变化提示', desc: '数据源表结构变化时，提示更新本体或忽略', ref: '本体总览 · 结构变化提示', foundry: '模式变更迁移（Schema migrations）；健康检查的 Schema 检查',
    h: 'xs', bare: true, fromV2: true,
    Component: ({ ctx }) => <Box ctx={ctx}><DriftBanner onto={ctx.onto} quiet /></Box> },
  { k: 'feed', g: '时间与变化', name: '变化流', desc: '动态本体最近的数据变化、结构变化和审核，最新在上', ref: '本体总览 · 最近变化', foundry: '时间线（Timeline）部件；编辑历史（Edit History）部件',
    h: 'm', chart: true, fromV2: true, opts: [FEED_CAT],
    Component: ({ w, ctx }) => <Box ctx={ctx} cls="feed"><ChangeFeed onto={ctx.onto} limit={20} filter={val<FeedFilter>(w, FEED_CAT, ctx.onto)} onPick={ctx.setPick} /></Box> },
];
