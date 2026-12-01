/* 实例、时间与变化模块的共用函数：实例查找与显示名、关联数、默认实例、每日变化量的口径。 */
import { useState } from 'react';
import { sample, total, typeName, type Onto } from '../../api';
import { DAILY, FIRST_LOAD, TODAY, type InstEdge, type InstNode } from '../../data';
import type { ModCtx, Opt, WidgetCfg } from '../types';

/** 编号按自然顺序比较：EQ002 在 EQ010 前面 */
export const byId = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

const mapCache = new WeakMap<InstNode[], Map<string, InstNode>>();
/** 样本实例按编号索引（样本按类型组合缓存，所以这里按节点数组缓存） */
export function nodeMap(o: Onto): Map<string, InstNode> {
  const { nodes } = sample(o); let m = mapCache.get(nodes);
  if (!m) { m = new Map(nodes.map(n => [n.id, n])); mapCache.set(nodes, m); }
  return m;
}
const degCache = new WeakMap<InstEdge[], Map<string, number>>();
/** 一跳关系数：入边、出边都算，同一对端两条关系算 2 */
export function degreeMap(o: Onto): Map<string, number> {
  const { edges } = sample(o); let m = degCache.get(edges);
  if (!m) { m = new Map(); for (const [a, b] of edges) { m.set(a, (m.get(a) || 0) + 1); m.set(b, (m.get(b) || 0) + 1); } degCache.set(edges, m); }
  return m;
}

/** 实例显示名：产线用名称，其余用编号（测点是完整编号 EQ003.T50） */
export const instName = (n: InstNode) => n.t === 'line' ? n.label : n.id;
/** 实例的名称（与编号不同时才有），例如 EQ003 → 3 号压缩机 */
export const instTitle = (n: InstNode) => n.label !== n.id ? n.label : '';
export const lineOf = (n: InstNode) => n.line > 0 && n.t !== 'line' ? 'L' + n.line : '—';

/** 默认实例：EQ003；没有时取第一个设备；没有设备时取第一个实例 */
export function defaultInst(o: Onto): string {
  const ns = sample(o).nodes;
  return (ns.find(n => n.id === 'EQ003') || ns.find(n => n.t === 'eq') || ns[0])?.id ?? '';
}
/** 默认类型：设备；本体没有设备时取第一个类型 */
export const defaultType = (o: Onto) => o.types.includes('eq') ? 'eq' : o.types[0] ?? '';

/** 实例下拉框：按类型在本体中的顺序，组内按编号 */
export const instChoices: Opt['choices'] = ({ onto }) => {
  const order = (t: string) => onto.types.indexOf(t);
  return sample(onto).nodes.slice().sort((a, b) => order(a.t) - order(b.t) || byId(a.id, b.id))
    .map(n => [n.id, typeName(onto, n.t) + ' · ' + instName(n) + (instTitle(n) && n.t !== 'line' ? ' ' + instTitle(n) : '')]);
};
export const typeChoices: Opt['choices'] = ({ onto }) => onto.types.map(k => [k, typeName(onto, k)]);

/** 当前选中里的实例（必须在这份本体的样本里） */
export function pickedInst(ctx: ModCtx): InstNode | undefined {
  const id = ctx.pick?.inst; return id ? nodeMap(ctx.onto).get(id) : undefined;
}

/** 跟随选中的实例：选中实例时切过去；选中类型、关系或清空时保留上一次的实例；从没选中过时用配置的实例 */
export function useShownInst(ctx: ModCtx, w: WidgetCfg, follow: boolean): { id: string; node: InstNode | undefined } {
  const picked = follow ? pickedInst(ctx)?.id ?? null : null;
  const [kept, setKept] = useState<string | null>(picked);
  const cfg = w.inst ?? defaultInst(ctx.onto);
  // 改了「未选中时」的配置：丢掉记住的实例，马上显示新配置的
  const [cfgSeen, setCfgSeen] = useState(cfg);
  if (cfg !== cfgSeen) { setCfgSeen(cfg); setKept(null); }
  else if (picked && picked !== kept) setKept(picked);
  const m = nodeMap(ctx.onto);
  const id = follow ? picked ?? (kept && m.has(kept) ? kept : cfg) : cfg;
  return { id, node: m.get(id) };
}

// ---------- 每日变化量 ----------
export type DayState = 'pre' | 'gen' | 'day' | 'today';
export interface DayRow { day: string; added: number; changed: number; sum: number; state: DayState }
/** 本体生成那天（MM-DD） */
export const genDay = (o: Onto) => o.created.slice(0, 5);
/** 实时增量：本体打开以来各类型新增的实例数之和 */
export const liveSum = (o: Onto) => Object.values(o.delta).reduce((a, b) => a + b, 0);

/** 每天的新增、修改。按记录时间归日，日期都是 MM-DD 字符串，直接比较，不经过 Date。
    生成前的日子 state 为 pre（不是 0）；今天加上页面打开以来的实时增量 */
export function dailyRows(o: Onto): DayRow[] {
  const gen = genDay(o); const demo = gen === FIRST_LOAD; const live = liveSum(o);
  return DAILY.map(d => {
    let added = 0; let changed = 0; let state: DayState = 'day';
    if (d.day < gen) return { day: d.day, added: 0, changed: 0, sum: 0, state: 'pre' };
    if (demo) { added = d.added; changed = d.changed; }
    if (d.day === gen) { state = 'gen'; if (!demo) added = total(o) - live; }
    else if (!o.dynamic) { added = 0; changed = 0; }
    if (d.day === TODAY) { added += live; if (state !== 'gen') state = 'today'; }
    return { day: d.day, added, changed, sum: added + changed, state };
  });
}
const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
/** 'MM-DD' 是星期几（演示年份 2026）。用 UTC 计算，结果与浏览器时区无关 */
export const weekday = (day: string) => WEEK[new Date(Date.UTC(2026, +day.slice(0, 2) - 1, +day.slice(3, 5))).getUTCDay()];
export const fmtN = (n: number) => n.toLocaleString('en-US');
