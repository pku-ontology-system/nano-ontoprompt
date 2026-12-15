/* 已接入平台的专业模块。工具页按这里的登记，在局部导航里加上模块自己的页签，并在页签里挂载模块工作区（按需加载）。
   见 docs/platform/MODULE_INTEGRATION.md。 */
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import type { State } from '../model';
import { syncOntoResources } from './ontology-generation/resources';

export interface ToolModule {
  /** 局部导航里追加的页签：名称与图标（图标名取自 ui.tsx） */
  tabs: { name: string; icon: string }[];
  /** 「打开工作区」进入的页签 */
  workspaceTab: string;
  Workspace: LazyExoticComponent<ComponentType<{ tab: string }>>;
  /** 把模块自己的资源并入平台资源列表，平台启动和别的标签页改动时调用；没有变化时原样返回 */
  syncResources?: (s: State) => State;
}
export const toolModules: Record<string, ToolModule> = {
  t10: { tabs: [{ name: '数据源', icon: 'Database' }, { name: '语义层', icon: 'Layers3' }, { name: '本体管理', icon: 'Box' }, { name: '本体总览', icon: 'Network' }, { name: '演示搭建', icon: 'PanelsTopLeft' }], workspaceTab: '本体总览', Workspace: lazy(() => import('./ontology-generation')), syncResources: s => syncOntoResources(s) },
};
export const withModuleResources = (s: State): State => Object.values(toolModules).reduce((a, m) => m.syncResources ? m.syncResources(a) : a, s);
