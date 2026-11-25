/* 质量与来源、上下游两组模块共用的小工具。 */
import type { ReactNode } from 'react';
import { typeName, type Onto } from '../../api';
import type { Rel } from '../../data';
import type { ModCtx, Opt, WidgetCfg } from '../types';

/** 读配置项：未设置时取默认值，保证下拉框显示的和模块行为一致 */
export const optVal = (w: WidgetCfg, o: Onto, opt: Opt): string => {
  const v = w[opt.key];
  return typeof v === 'string' && opt.choices({ onto: o }).some(c => c[0] === v) ? v : opt.def({ onto: o });
};

/** 关系的中文写法：起点 关系名 终点 */
export const relLabel = (o: Onto, r: Rel) => `${typeName(o, r[0])} ${r[2]} ${typeName(o, r[1])}`;

/** 列出对象：超过 max 个时只列前 max 个，后面写「等 N 个」 */
export const listNames = (names: string[], max = 5) => names.length > max ? names.slice(0, max).join('、') + ` 等 ${names.length} 个` : names.join('、');

/** 千分位 */
export const thousands = (n: number) => n.toLocaleString('en-US');

/** 模块根容器：固定高度时占满并在内部滚动，自适应时按内容撑开 */
export function Box({ ctx, className = '', scroll = true, children }: { ctx: ModCtx; className?: string; scroll?: boolean; children: ReactNode }) {
  const fixed = ctx.height !== 'auto';
  return <div className={'qf-box ' + (fixed ? 'fixed ' : 'auto ') + (fixed && scroll ? 'scroll ' : '') + className}>{children}</div>;
}

/** 转义提示框里的文字（echarts 的提示框按 HTML 显示） */
export const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] || c);
