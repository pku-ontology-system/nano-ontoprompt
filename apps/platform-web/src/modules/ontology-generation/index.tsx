/* 本体生成与管理（工具 t10）的工作区。由平台工具页按局部导航的页签挂载：数据源、本体总览、演示搭建。
   本模块的状态在 OgProvider 里，切换页签时不丢失。 */
import { OgProvider } from './store';
import Sources from './pages/Sources';
import Overview from './pages/Overview';
import Workshop from './workshop/Workshop';
import './og.css';

export const TABS = ['数据源', '本体总览', '演示搭建'] as const;
export default function OntologyWorkspace({ tab }: { tab: string }) {
  return <OgProvider><div className="og">{tab === '数据源' ? <Sources /> : tab === '演示搭建' ? <Workshop /> : <Overview />}</div></OgProvider>;
}
