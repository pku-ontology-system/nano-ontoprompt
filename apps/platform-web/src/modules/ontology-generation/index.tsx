/* 本体生成与管理（工具 t10）的工作区。由平台工具页按局部导航的页签挂载：数据源、本体管理、本体总览、演示搭建。
   本模块的状态在 OgProvider 里，切换页签时不丢失。 */
import { useEffect } from 'react';
import { useApp } from '../../context';
import { Button, Empty } from '../../ui';
import { OgProvider, useOg } from './store';
import { ontoHref, ontoIdOf } from './resources';
import Sources from './pages/Sources';
import Overview from './pages/Overview';
import Workshop from './workshop/Workshop';
import Manager from './om/Manager';
import { SemPage } from './sem/SemPage';
import './og.css';

export const TABS = ['数据源', '语义层', '本体管理', '本体总览', '演示搭建'] as const;
/** 地址里的 resource 决定当前本体；没有带 resource 时用上次看的那个 */
function Page({ tab }: { tab: string }) {
  const app = useApp(); const { state, mutate } = useOg();
  const resource = app.params.get('resource'); const id = ontoIdOf(resource);
  const known = !!id && state.ontos.some(o => o.id === id);
  // 只在地址换了本体时更新，不能跟着 state.cur：在数据源页生成新本体会改 cur，不应被地址改回去
  useEffect(() => { if (known) mutate(d => { d.cur = id; }); }, [known, id, mutate]);
  if (tab === '数据源') return <Sources />;
  if (tab === '演示搭建') return <Workshop />;
  if (tab === '语义层' && (!resource || known)) return <SemPage />;
  if (tab === '本体管理' && (!resource || known)) return <Manager />;
  // 平台里有这个资源，但它不是本模块生成的：照实说明，不拿别的本体顶替
  if (resource && !known) {
    const name = app.state.resources.find(r => r.id === resource)?.name || '这个本体';
    return <div className="og-page"><Empty title={`「${name}」还没有可浏览的内容`}><p>它不是由本模块生成的。可以选数据源生成一个本体，或打开已有的本体。</p>
      <div className="actions"><Button onClick={() => app.query({ tab: '数据源' })}>去数据源</Button>{state.ontos.slice(0, 1).map(o => <Button key={o.id} primary onClick={() => app.go(app.source(ontoHref(o.id)))}>打开「{o.name}」</Button>)}</div></Empty></div>;
  }
  return <Overview />;
}
export default function OntologyWorkspace({ tab }: { tab: string }) {
  return <OgProvider><div className="og"><Page tab={tab} /></div></OgProvider>;
}
