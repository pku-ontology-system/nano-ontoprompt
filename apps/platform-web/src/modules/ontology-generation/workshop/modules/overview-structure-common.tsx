/* 概览、结构、布局分组共用的小工具：空本体提示、尺寸监听、类型下拉、来源表名、属性识别依据。 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { srcTables, typeDef, type ExtraSource, type Onto } from '../../api';
import type { Attr } from '../../data';
import { Quiet } from '../../bits';
import type { ModCtx, Opt } from '../types';

/** 本体为空（PRD 8.1.5）：说明 + 去生成本体 */
export function EmptyOnto({ ctx, title = '这个本体还没有数据' }: { ctx: ModCtx; title?: string }) {
  return <Quiet title={title}><button type="button" className="og-os-link" onClick={() => ctx.goTab('数据源')}>去生成本体</button></Quiet>;
}

/** 监听元素尺寸（只读，不改 DOM） */
export function useSize<T extends HTMLElement>(): [RefObject<T | null>, { w: number; h: number }] {
  const ref = useRef<T>(null); const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const read = () => setSize(s => (s.w === el.clientWidth && s.h === el.clientHeight) ? s : { w: el.clientWidth, h: el.clientHeight });
    read(); const ro = new ResizeObserver(read); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

/** 默认类型：有「设备」用设备，否则第一个类型 */
export const defaultType = (o: Onto) => o.types.includes('eq') ? 'eq' : (o.types[0] ?? '');
export const typeChoices = ({ onto }: { onto: Onto }): [string, string][] => onto.types.map(k => [k, typeDef(onto, k).name]);

/** 「范围 / 选中时」这类二选一配置 */
export const followOpt = (label: string, fixedLabel: string, pickLabel: string): Opt =>
  ({ key: 'follow', label, choices: () => [['fixed', fixedLabel], ['pick', pickLabel]], def: () => 'pick' });

/** 映射到类型的来源表名，按数据源顺序、表顺序，去重 */
export function tableNames(o: Onto, k: string, extra: ExtraSource[]): string[] {
  return [...new Set(srcTables(o, k, extra).map(x => x.table.name))];
}

/** 中文按 12 像素、其他字符按 7 像素估算文字宽度 */
export const textWidth = (s: string, px = 12) => [...s].reduce((a, c) => a + (/[⺀-￿]/.test(c) ? px : px * .6), 0);

/** 属性的识别依据（schema 里的 evidence 字段，这里按识别方式写成一句） */
export function attrEvidence(a: Attr): string {
  const [, , field, sample, m] = a;
  switch (m) {
    case '声明主键': return `源表声明的主键 ${field}`;
    case '声明外键': return `源表声明的外键 ${field}`;
    case '码表': return `字段 ${field} 关联码表，取值：${sample}`;
    case '码表 + 时序识别': return `码表取值，状态变更表给出生效时间：${field}`;
    case '时序识别': return `从时序数据识别：${field}`;
    case '大模型补全': return `字段没有标准名称，由大模型根据 ${field} 补全`;
    case '推断': return `没有声明，按名称和值域推断：${field}`;
    default: return `按字段画像识别：${field}，样本 ${sample}`;
  }
}

/** 占比：保留 1 位小数，小于 0.1% 写「< 0.1%」 */
export const pctText = (n: number, sum: number) => { if (!sum) return '0%'; const p = n / sum * 100; return n > 0 && p < .1 ? '< 0.1%' : p.toFixed(1) + '%'; };

/** echarts 悬停提示是 HTML 字符串，名称要转义 */
export const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** 千分位，不缩写（指标卡以外的模块用） */
export const thousands = (n: number) => n.toLocaleString('en-US');
