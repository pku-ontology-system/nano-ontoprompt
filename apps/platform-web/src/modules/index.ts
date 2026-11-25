/* 已接入平台的专业模块。工具页按这里的登记，在局部导航里加上模块自己的页签，并在页签里挂载模块工作区（按需加载）。
   见 docs/platform/MODULE_INTEGRATION.md。 */
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

export interface ToolModule {
  /** 局部导航里追加的页签：名称与图标（图标名取自 ui.tsx） */
  tabs: { name: string; icon: string }[];
  /** 「打开工作区」进入的页签 */
  workspaceTab: string;
  Workspace: LazyExoticComponent<ComponentType<{ tab: string }>>;
}
export const toolModules: Record<string, ToolModule> = {
  t10: { tabs: [{ name: '数据源', icon: 'Database' }, { name: '本体总览', icon: 'Network' }, { name: '演示搭建', icon: 'PanelsTopLeft' }], workspaceTab: '本体总览', Workspace: lazy(() => import('./ontology-generation')) },
};
