/* 演示搭建模块库：质量与来源、上下游两组，共 7 个模块（PRD 8.6、8.7）。
   - quality-flow-quality.tsx：识别方式分布、待确认关系、本体健康检查
   - quality-flow-source.tsx：来源血缘、字段映射表
   - quality-flow-updown.tsx：上游 · 中台同步、下游 · 对外接口 */
import type { ModuleDef } from '../types';
import { QUALITY } from './quality-flow-quality';
import { SOURCE } from './quality-flow-source';
import { UPDOWN } from './quality-flow-updown';
import './quality-flow.css';

export const MODULES: ModuleDef[] = [...QUALITY, ...SOURCE, ...UPDOWN];
