/* 本体视图共用：受控接口、选中工具、图例。
   每个视图都是「onto + pick + onPick」：显示内容由 pick 决定，点选时调用 onPick，不自己保存选中。
   本体总览页和演示搭建的模块用的是同一套组件。 */
import { allRels, relKey, sample, typeDef, type Onto } from '../api';
import type { Rel } from '../data';
import type { Pick } from '../workshop/types';

export type { Pick };
export interface ViewProps { onto: Onto; pick: Pick; onPick: (p: Pick) => void }

/** 路径选中（实例星图「找路径」发出）：只带 path，k、rel、inst 都为空 */
export function pathPick(ids: string[]): Pick { return { path: ids }; }
export function pickPath(p: Pick): string[] | null {
  if (!p || !('path' in p) || !Array.isArray(p.path)) return null;
  return p.path.filter((x): x is string => typeof x === 'string');
}
/** 选中对象的比较键，用于判断选中是否变化 */
export const pickKey = (p: Pick) => !p ? '' : pickPath(p) ? 'path:' + pickPath(p)!.join(',') : p.rel ? 'rel:' + p.rel : p.inst ? 'inst:' + p.inst : p.k ? 'k:' + p.k : '';

/** 按关系键找关系。已驳回的也要能找到：变化流和待确认关系里可以点它 */
export const relByKey = (o: Onto, key: string | undefined): Rel | undefined => key ? allRels(o).find(r => relKey(r) === key) : undefined;
/** 关系的线型：推断、时序识别、其他（声明） */
export type RelCls = 'decl' | 'inf' | 'tsr';
export const relCls = (r: Rel): RelCls => r[3] === '推断' ? 'inf' : r[3] === '时序识别' ? 'tsr' : 'decl';
export const REL_COLOR: Record<RelCls, string> = { decl: '#A8B4C0', inf: '#8C7AE6', tsr: '#22A88E' };
export const REL_TEXT: Record<RelCls, string> = { decl: '#3D4B58', inf: '#5B45C9', tsr: '#137A64' };
export const relLabel = (o: Onto, r: Rel) => `${typeDef(o, r[0]).name} ${r[2]} ${typeDef(o, r[1]).name}`;

/** 产线名称（实例样本里的产线节点） */
export function lineName(o: Onto, line: number) {
  const n = sample(o).nodes.find(x => x.t === 'line' && x.line === line);
  return n ? n.label : 'L' + line;
}
export const FONT_CY = '"Microsoft YaHei","PingFang SC",-apple-system,Arial,sans-serif';

/** 连线图例：声明外键、推断、时序识别 */
export const LineLegend = () => (
  <span className="og-v-legend" aria-label="连线图例"><i className="decl" />声明外键<i className="inf" />推断<i className="tsr" />时序识别</span>
);

/** 拼进 HTML 的悬停提示之前转义。名称来自数据源，不能直接当 HTML 用 */
export const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** 生成文件下载（导出图片用） */
export function download(url: string, name: string) {
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
}
