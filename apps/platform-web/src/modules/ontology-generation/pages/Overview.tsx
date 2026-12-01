/* 本体总览（PRD 4.3）：信息栏 + 结构变化提示 + 五个视图页签 + 右侧详情面板。
   当前视图记在网址参数 view 里，刷新后保留；当前选中只在本页有效。页面打开期间本体持续更新。 */
import { useState } from 'react';
import { Search } from 'lucide-react';
import { useApp } from '../../../context';
import { sample, typeDef } from '../api';
import { useLive, useOg } from '../store';
import { ontoHref, ontoIdOf, resourceIdOf } from '../resources';
import { useSession } from '../session';
import { PageHead } from '../PageHead';
import { Button } from '../../../ui';
import { Star } from '../../../pages';
import { OntoBar } from '../views/OntoBar';
import { DriftBanner } from '../views/DriftBanner';
import { DetailPanel, type GoView } from '../views/DetailPanel';
import { TypeGraph } from '../views/TypeGraph';
import { InstanceStar } from '../views/InstanceStar';
import { StructView } from '../views/StructView';
import { MatrixView } from '../views/MatrixView';
import { TimeView } from '../views/TimeView';
import type { Pick } from '../views/shared';
import '../views/views.css';

const VIEWS = [['type', '类型图'], ['star', '实例星图'], ['struct', '数据结构'], ['matrix', '关系矩阵'], ['time', '时间视图']] as const;
type View = typeof VIEWS[number][0];
const isView = (v: string | null): v is View => VIEWS.some(x => x[0] === v);

export default function Overview() {
  const app = useApp();
  const { onto } = useOg();
  const o = onto(ontoIdOf(app.params.get('resource')) || undefined);
  const res = app.state.resources.find(r => r.id === resourceIdOf(o.id));
  useLive(o.id);
  const param = app.params.get('view');
  const view: View = isView(param) ? param : 'type';
  const [pick, setPick] = useSession<Pick>('pick:' + o.id, null);
  const [q, setQ] = useState('');

  const setView = (v: View) => app.query({ view: v });
  const goView = (v: GoView, p: Pick) => { setView(v); setPick(p); };
  const search = () => {
    const s = q.trim(); if (!s) return; const u = s.toUpperCase();
    const k = o.types.find(t => typeDef(o, t).name === s) || o.types.find(t => typeDef(o, t).name.includes(s) || t.toUpperCase() === u);
    if (k) { setPick({ k }); return; }
    const n = sample(o).nodes.find(x => x.id.toUpperCase() === u || x.label.toUpperCase() === u);
    if (n) { if (view !== 'star') setView('star'); setPick({ inst: n.id, k: n.t }); return; }
    app.toast('没找到 ' + s);
  };

  const props = { onto: o, pick, onPick: setPick };
  return (
    <div className="og-page og-v-page">
      <PageHead icon="Network" title="本体总览" desc={`${res?.name || o.name} · v${o.ver}${res ? ' · ' + res.project : ''}`}>
        {res && <Star id={res.id} name={res.name} />}
        <Button onClick={() => app.go(app.source(ontoHref(o.id, '数据源')))}>查看数据源</Button>
      </PageHead>
      <section className="og-card"><OntoBar onto={o} onSwitch={id => app.query({ resource: resourceIdOf(id) })} /></section>
      <DriftBanner onto={o} onApplied={() => { if (view !== 'struct') setPick({ k: 'mt' }); }} />
      <div className="og-v-vtabs">
        <div className="og-v-tabs" role="tablist" aria-label="视图">
          {VIEWS.map(([k, n]) => <button key={k} type="button" role="tab" aria-selected={view === k} className={view === k ? 'on' : ''} onClick={() => { setView(k); setPick(null); }}>{n}</button>)}
        </div>
        <label className="og-v-search"><Search size={15} aria-hidden="true" /><span className="sr">搜索实体</span>
          <input value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') search(); }} placeholder="搜索类型或实例，如 设备、EQ003" /></label>
      </div>
      <div className="og-v-obody">
        <section className={'og-card og-v-vcard v-' + view} aria-label={VIEWS.find(x => x[0] === view)![1]}>
          {view === 'type' && <TypeGraph {...props} />}
          {view === 'star' && <InstanceStar {...props} />}
          {view === 'struct' && <StructView {...props} />}
          {view === 'matrix' && <MatrixView {...props} />}
          {view === 'time' && <TimeView onto={o} pick={pick} target="pick" />}
        </section>
        <aside className="og-card og-v-dpanel" aria-label="详情">
          <DetailPanel {...props} view={view} onGoView={goView} />
        </aside>
      </div>
    </div>
  );
}
