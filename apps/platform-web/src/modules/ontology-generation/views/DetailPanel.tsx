/* 详情面板（PRD 8.3.10）：按当前选中显示五种内容——本体概况、类型、关系、实例、路径。
   在本体总览页里，「在…中查看」切换视图；在演示页里（没有 onGoView）改为发出选中并提示。 */
import { useState } from 'react';
import { useApp } from '../../../context';
import { RISK_FROM, FACTS } from '../data';
import { allSources, confidence, fmt, instById, isPending, neighbors, ontoRels, relCount, relKey, srcTables, typeAttrs, typeCount, typeDef, type Onto } from '../api';
import { Dot, KV, MethodChip, Pill } from '../bits';
import { useOg } from '../store';
import { ChangeFeed } from './ChangeFeed';
import { lineName, pickKey, pickPath, relByKey, type Pick, type ViewProps } from './shared';
import './views.css';

export type GoView = 'star' | 'struct' | 'time';
const RISK = '#FF5A4E';

export function DetailPanel({ onto, pick, onPick, onGoView, view }: ViewProps & {
  /** 本体总览页：跳到另一个视图看同一对象 */
  onGoView?: (v: GoView, p: Pick) => void;
  /** 本体总览页当前的视图，用来隐藏指向自己的按钮 */
  view?: string;
}) {
  const path = pickPath(pick);
  const rel = relByKey(onto, pick?.rel);
  const inst = pick?.inst ? instById(onto, pick.inst) : undefined;
  let body;
  if (path && path.length) body = <PathDetail onto={onto} ids={path} />;
  else if (rel) body = <RelDetail onto={onto} rkey={relKey(rel)} />;
  else if (pick?.inst && inst) body = <InstDetail onto={onto} id={pick.inst} onPick={onPick} onGoView={onGoView} />;
  else if (pick?.k && onto.types.includes(pick.k) && !pick.inst) body = <TypeDetail onto={onto} k={pick.k} onPick={onPick} onGoView={onGoView} view={view} />;
  else body = <OntoDetail onto={onto} onPick={onPick} />;
  // 选中变化时整块重建，滚动回到顶部
  return <div key={pickKey(pick)} className="og-v-detail og-scroll">{body}</div>;
}

// ---------- 状态一：本体概况 ----------
function OntoDetail({ onto, onPick }: { onto: Onto; onPick: (p: Pick) => void }) {
  const { state } = useOg();
  const srcs = allSources(state.extra).filter(s => onto.src.includes(s.id));
  const kinds = [...onto.modes.map(m => m === 'ts' ? '时序' : '普通'), ...(onto.dynamic ? ['动态'] : [])].join(' + ');
  return <>
    <div className="og-v-dph"><small>本体</small><h3>{onto.name}</h3></div>
    <KV rows={[
      ['类型', kinds],
      ['来源', srcs.length ? srcs.map(s => <div key={s.id}>{s.name}<small className="sub">（{s.access}）</small></div>) : '—'],
      ['生成时间', onto.created],
      ['最近更新', <span className="num">{onto.updated}</span>],
    ]} />
    {onto.dynamic && <>
      <h4 className="og-v-h4">最近变化 <Pill kind="live">实时</Pill></h4>
      <ChangeFeed onto={onto} limit={12} onPick={onPick} />
    </>}
    <p className="og-v-hint">点击图里的类型、关系或实例，可以在这里查看详情。</p>
  </>;
}

// ---------- 状态二：类型 ----------
function TypeDetail({ onto, k, onPick, onGoView, view }: { onto: Onto; k: string; onPick: (p: Pick) => void; onGoView?: (v: GoView, p: Pick) => void; view?: string }) {
  const { state } = useOg(); const app = useApp();
  const [allA, setAllA] = useState(false); const [allR, setAllR] = useState(false);
  const d = typeDef(onto, k); const attrs = typeAttrs(onto, k);
  const rels = ontoRels(onto).filter(r => r[0] === k || r[1] === k);
  const ext = (onto.extra[k] || []).map(a => a[0]);
  const tables = [...new Set(srcTables(onto, k, state.extra).map(x => x.table.name))];
  const go = (v: GoView) => {
    if (onGoView) onGoView(v, { k });
    else { onPick({ k }); app.toast(`已在演示页的其他模块中定位「${d.name}」`); }
  };
  const showA = allA ? attrs : attrs.slice(0, 30); const showR = allR ? rels : rels.slice(0, 20);
  return <>
    <div className="og-v-dph"><small>实体类型</small><h3><Dot c={d.color} />{d.name}</h3>
      <p className="sub"><span className="num">{fmt(typeCount(onto, k))}</span> 个实例 · 来自 {tables.length ? tables.map(t => <code key={t}>{t}</code>) : '—'}</p></div>
    <h4 className="og-v-h4">属性 <small>{attrs.length}</small></h4>
    <table className="og-tbl og-v-attrs">
      <thead><tr><th>属性</th><th>来源字段</th><th>识别方式</th></tr></thead>
      <tbody>{showA.map(a => (
        <tr key={a[0]} className={ext.includes(a[0]) ? 'new' : ''}>
          <td><b>{a[0]}</b>{ext.includes(a[0]) && <span className="og-v-flag">新</span>}<small className="sub" title={a[1] + ' · ' + a[3]}>{a[1]} · {a[3]}</small></td>
          <td><code>{a[2]}</code></td><td><MethodChip m={a[4]} /></td>
        </tr>))}</tbody>
    </table>
    {attrs.length > 30 && !allA && <button type="button" className="btn sm ghost" onClick={() => setAllA(true)}>展开其余 {attrs.length - 30} 个</button>}
    <h4 className="og-v-h4">关系 <small>{rels.length}</small></h4>
    <div className="og-v-rellist">
      {showR.map(r => (
        <button type="button" key={relKey(r)} className="og-v-relit" onClick={() => onPick({ rel: relKey(r) })}>
          <span>{typeDef(onto, r[0]).name}</span><b>{r[2]}</b><span>{typeDef(onto, r[1]).name}</span><MethodChip m={r[3]} />
        </button>))}
      {!rels.length && <p className="sub">没有关系</p>}
    </div>
    {rels.length > 20 && !allR && <button type="button" className="btn sm ghost" onClick={() => setAllR(true)}>展开其余 {rels.length - 20} 条</button>}
    <div className="og-v-dpact">
      {view !== 'star' && <button type="button" className="btn sm" onClick={() => go('star')}>在实例星图中查看</button>}
      {view !== 'struct' && <button type="button" className="btn sm" onClick={() => go('struct')}>在数据结构中查看</button>}
    </div>
  </>;
}

// ---------- 状态三：关系 ----------
function RelDetail({ onto, rkey }: { onto: Onto; rkey: string }) {
  const r = relByKey(onto, rkey)!; const a = typeDef(onto, r[0]), b = typeDef(onto, r[1]);
  const c = confidence(r); const fk = r[3] === '声明外键' ? (r[5].match(/外键完整率\s*(\d+(?:\.\d+)?)%/) || [])[1] : undefined;
  const st = onto.links[rkey];
  const rows: [string, React.ReactNode][] = [['识别方式', <><MethodChip m={r[3]} />{isPending(onto, r) ? <span className="og-v-tag warn">待确认</span> : st === 'confirmed' ? <span className="og-v-tag ok">已确认</span> : st === 'rejected' ? <span className="og-v-tag warn">已驳回，不在本体里</span> : null}</>], ['实例数', <span className="num">{fmt(relCount(onto, r))}</span>]];
  if (c !== null) rows.push(['置信度', <><span className="og-v-conf"><i style={{ width: c * 100 + '%' }} /></span><span className="num">{Math.round(c * 1000) / 10}%</span></>]);
  if (fk) rows.push(['外键完整率', <span className="num">{fk}%</span>]);
  rows.push(['依据', r[5]]);
  return <>
    <div className="og-v-dph"><small>关系</small>
      <h3 className="og-v-reltitle"><span><Dot c={a.color} />{a.name}</span><b>{r[2]}</b><span><Dot c={b.color} />{b.name}</span></h3></div>
    <KV rows={rows} />
    {r[3] === '推断' && <p className="og-note og-v-mt">源表没有声明这条外键，是平台按字段名和值域重合推断出来的，所以单独标出来。</p>}
    {r[3] === '时序识别' && <p className="og-note og-v-mt">从时序数据里识别出来：测点来自读数表的数值列，事件按窗口统计和规则生成。</p>}
  </>;
}

// ---------- 状态四：实例（统一一种版式） ----------
function InstDetail({ onto, id, onPick, onGoView }: { onto: Onto; id: string; onPick: (p: Pick) => void; onGoView?: (v: GoView, p: Pick) => void }) {
  const app = useApp();
  const n = instById(onto, id)!; const td = typeDef(onto, n.t);
  const nb = neighbors(onto, id);
  const groups = new Map<string, string[]>();
  nb.forEach(x => { const g = x.rel + ' · ' + typeDef(onto, x.node.t).name; const l = groups.get(g) || []; l.push(x.node.label); groups.set(g, l); });
  const hi = FACTS.filter(f => f.st === '高风险').sort((p, q) => q.r0 > p.r0 ? 1 : -1)[0];
  const since = n.risk ? (id === 'EQ003' && hi ? `${hi.v0} 起生效，${hi.r0} 记录` : RISK_FROM[id] ? `${RISK_FROM[id]} 起生效` : '') : '';
  const rows: [string, React.ReactNode][] = [['类型', td.name]];
  if (n.line > 0) rows.push(['产线', `L${n.line} · ${lineName(onto, n.line)}`]);
  rows.push(['出现时间', n.d], ['连接数', <><span className="num">{nb.length}</span><small className="sub">（样本中）</small></>]);
  if (n.t === 'eq') rows.push(['状态', <>{n.risk ? <Pill kind="bad">高风险</Pill> : <Pill kind="ok">正常</Pill>}{since && <small className="sub"> {since}</small>}</>]);
  const toTime = () => { if (onGoView) onGoView('time', { inst: id, k: n.t }); else { onPick({ inst: id, k: n.t }); app.toast(`已在演示页的其他模块中定位「${n.label}」`); } };
  return <>
    <div className="og-v-dph"><small>实例 · {td.name}</small><h3><Dot c={n.risk ? RISK : td.color} />{n.label}</h3>{n.label !== n.id && <p className="sub"><code>{n.id}</code></p>}</div>
    <KV rows={rows} />
    <h4 className="og-v-h4">关联 <small>样本中 {nb.length}</small></h4>
    {[...groups].map(([g, l]) => (
      <div key={g} className="og-v-grp"><b>{g} <small>{l.length}</small></b>
        <span>{l.slice(0, 8).map(x => <code key={x}>{x}</code>)}{l.length > 8 && ` 等 ${l.length} 个`}</span></div>))}
    {!groups.size && <p className="sub">样本中没有关联</p>}
    {n.t === 'eq' && <div className="og-v-dpact"><button type="button" className="btn sm" onClick={toTime}>在时间视图中看 {n.label} 的变化</button></div>}
  </>;
}

// ---------- 状态五：路径 ----------
function PathDetail({ onto, ids }: { onto: Onto; ids: string[] }) {
  const ns = ids.map(id => instById(onto, id)).filter(x => !!x);
  return <>
    <div className="og-v-dph"><small>路径</small><h3>{Math.max(0, ns.length - 1)} 步</h3><p className="sub">无向最短路径（A*）</p></div>
    <ol className="og-v-path">{ns.map(n => <li key={n.id}><Dot c={typeDef(onto, n.t).color} /><b>{n.label}</b><span className="sub">{typeDef(onto, n.t).name}</span></li>)}</ol>
  </>;
}
