/* 本体信息栏（PRD 8.2.4）：本体下拉、类型标签、来源、四个数字、更新状态。
   切换本体由调用方决定作用范围：本体总览改 state.cur，演示页只改这一页绑定的本体。 */
import { useRef } from 'react';
import { ChevronDown } from 'lucide-react';
import { allSources, fmt, summary, type Onto } from '../api';
import { useOg } from '../store';
import './views.css';

/** 悬停时显示的完整时间。updated 当天只有时分，更早的带月日 */
const fullTime = (t: string) => (/^\d\d:\d\d$/.test(t) ? '2026-11-17 ' + t : '2026-' + t) + '（东八区）';

export function OntoBar({ onto, onSwitch }: { onto: Onto; onSwitch: (id: string) => void }) {
  const { state } = useOg();
  const s = summary(onto);
  const srcs = allSources(state.extra).filter(x => onto.src.includes(x.id));
  // 有新的变化时闪一下：按变化流最新一条判断（同一分钟内的多次更新也能闪），换本体不闪
  const mark = onto.feed.length + '|' + onto.feed[0]?.join() + '|' + Object.values(onto.delta).reduce((a, b) => a + b, 0);
  const first = useRef({ id: onto.id, mark }); if (first.current.id !== onto.id) first.current = { id: onto.id, mark };
  const kinds: [string, string][] = [];
  if (onto.modes.includes('basic')) kinds.push(['basic', '普通']);
  if (onto.modes.includes('ts')) kinds.push(['ts', '时序']);
  if (onto.dynamic) kinds.push(['dyn', '动态']);
  return (
    <div className="og-v-bar">
      <div className="og-v-bar-l">
        <label className="og-v-osel" title={onto.name}>
          <span className="sr">选择本体</span>
          <select value={onto.id} onChange={e => onSwitch(e.target.value)}>
            {state.ontos.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
          <ChevronDown size={16} aria-hidden="true" />
        </label>
        <span className="og-v-badges">{kinds.map(([k, n]) => <span key={k} className={'og-v-badge ' + k}>{n}</span>)}</span>
        <span className="og-v-src">来自 {srcs.length ? srcs.map((x, i) => <span key={x.id}>{i > 0 && '、'}<b>{x.name}</b></span>) : '—'}</span>
      </div>
      <div className="og-v-stats">
        <div><b className="num">{s.types}</b><small>实体类型</small></div>
        <div><b className="num">{s.rels}</b><small>关系</small></div>
        <div><b className="num">{fmt(s.instances)}</b><small>实例</small></div>
        <div><b className="num">v{s.ver}</b><small>版本</small></div>
      </div>
      <div className="og-v-live">
        {onto.dynamic
          ? <>
              <span key={mark} className={'og-pill live' + (mark !== first.current.mark ? ' og-v-flash' : '')}><i />持续更新中</span>
              <small title={fullTime(onto.updated)}>最近更新 <b className="num">{onto.updated}</b></small>
            </>
          : <span className="og-pill gray">未开启持续更新</span>}
      </div>
    </div>
  );
}
