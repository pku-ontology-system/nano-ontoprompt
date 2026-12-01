/* 演示搭建的模块库（PRD 8.1.1 总表）。34 个模块分在四个文件里：
   - modules/views.tsx：本体总览原有的 9 个（本体信息栏、类型图、实例星图、数据结构、关系矩阵、时间视图、详情面板、结构变化提示、变化流）
   - modules/overview-structure.tsx：概览、结构分组的新增模块，以及页面标题、文字说明
   - modules/instance-time.tsx：实例、时间与变化分组的新增模块
   - modules/quality-flow.tsx：质量与来源、上下游分组 */
import { GROUPS, type ModuleDef } from './types';
import { MODULES as A } from './modules/views';
import { MODULES as B } from './modules/overview-structure';
import { MODULES as C } from './modules/instance-time';
import { MODULES as D } from './modules/quality-flow';

/** 模块库的顺序：按分组，组内按 PRD 8.1.1 总表的顺序 */
const ORDER = ['bar', 'stats', 'share', 'gen', 'type', 'struct', 'matrix', 'detail', 'tree', 'attrs', 'typecard', 'rels', 'chord', 'doc', 'star', 'insttable', 'instcard', 'nbr',
  'time', 'feed', 'banner', 'daily', 'cal', 'ts', 'versions', 'methods', 'pending', 'health', 'lineage', 'mapping', 'upstream', 'downstream', 'title', 'text'];
export const MODULE_LIST: ModuleDef[] = [...A, ...B, ...C, ...D].sort((x, y) => GROUPS.indexOf(x.g) - GROUPS.indexOf(y.g) || ORDER.indexOf(x.k) - ORDER.indexOf(y.k));
export const MOD: Record<string, ModuleDef> = Object.fromEntries(MODULE_LIST.map(m => [m.k, m]));
