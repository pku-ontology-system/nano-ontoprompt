/* 对象：一个对象类型下的对象列表和对象页（对照 Foundry 的标准对象页）。
   对象页列出属性和关联对象，关联对象可以一层层点下去，底部记住走过的路径（网址参数 obj、path）。
   对象来自本体的实例样本（api.ts 的 sample），新建、还没接数据的类型没有对象。 */
import { useState } from 'react';
import { useApp } from '../../../context';
import { Icon } from './icons';
import { sample, typeDef } from '../api';
import { useOm } from './ops';
import type { OType } from './model';

export function Objects({ t }: { t: OType }) {
  const app = useApp(); const { o, s } = useOm();
  const smp = sample(o); const [q, setQ] = useState('');
  const obj = app.params.get('obj'); const path = (app.params.get('path') || '').split(',').filter(Boolean);
  const open = (id: string, from?: string) => app.query({ obj: id, path: from ? [...path, from].join(',') : '' });
  const node = obj ? smp.nodes.find(n => n.id === obj) : undefined;
  if (node) {
    const nt = s.types.find(x => x.id === node.t) || t;
    const rel = smp.edges.filter(e => e[0] === node.id || e[1] === node.id).map(e => { const other = e[0] === node.id ? e[1] : e[0]; const l = s.links.find(x => (x.a === node.t && e[0] === node.id) || (x.b === node.t && e[1] === node.id)); return { other: smp.nodes.find(n => n.id === other), name: e[0] === node.id ? e[2] : (l?.bName || e[2] + '（反向）') }; }).filter(x => x.other);
    const groups = [...new Set(rel.map(r => r.name))];
    return <div className="og-om-objpage">
      <div className="og-om-th"><span className="og-om-ticon lg" style={{ background: nt.color }}><Icon name={nt.icon} size={22} /></span>
        <div className="grow"><h2>{node.label}</h2><div className="sub">{nt.name} · <code>{node.id}</code>{node.risk ? ' · 高风险' : ''}</div></div></div>
      <div className="og-om-ov">
        <section className="og-om-blk"><div className="og-om-blk-h"><h3>属性</h3></div><dl className="og-om-kv">
          <div><dt>{nt.props.find(p => p.id === nt.pk)?.name || '编号'}</dt><dd><code>{node.id}</code></dd></div>
          <div><dt>{nt.props.find(p => p.id === nt.title)?.name || '名称'}</dt><dd>{node.label}</dd></div>
          {node.d && <div><dt>摘要</dt><dd>{node.d}</dd></div>}</dl></section>
        <section className="og-om-blk"><div className="og-om-blk-h"><h3>关联对象</h3><em className="num">{rel.length}</em><span className="sub">点一个继续往下看</span></div>
          {groups.length ? groups.map(g => <div key={g} className="og-om-relg"><h4>{g}</h4><div>{rel.filter(r => r.name === g).slice(0, 24).map(r => { const ot = s.types.find(x => x.id === r.other!.t); return <button key={r.other!.id} type="button" className="og-om-objchip" onClick={() => open(r.other!.id, node.id)}><i style={{ background: ot?.color || typeDef(o, r.other!.t).color }} />{r.other!.label}</button>; })}</div></div>) : <p className="sub">没有关联对象。</p>}</section>
      </div>
      <nav className="og-om-trail" aria-label="走过的路径"><button type="button" className="og-om-link" onClick={() => app.query({ obj: '', path: '' })}>{t.name}列表</button>
        {path.map((id, i) => { const n = smp.nodes.find(x => x.id === id); return <span key={i}><Icon name="ChevronRight" size={13} /><button type="button" className="og-om-link" onClick={() => app.query({ obj: id, path: path.slice(0, i).join(',') })}>{n?.label || id}</button></span>; })}
        <span><Icon name="ChevronRight" size={13} /><b>{node.label}</b></span></nav>
    </div>;
  }
  const list = smp.nodes.filter(n => n.t === t.id && (!q || (n.label + n.id).toLowerCase().includes(q.toLowerCase())));
  return <div className="og-om-list">
    <div className="og-om-list-h"><h2>{t.name}</h2><em className="num">{list.length}</em><span className="sub">实例样本</span><span className="grow" /><label className="og-om-filter"><Icon name="Search" size={14} /><input aria-label="搜索对象" placeholder="搜索对象" value={q} onChange={e => setQ(e.target.value)} /></label></div>
    {list.length ? <table className="og-om-table"><thead><tr><th>{t.props.find(p => p.id === t.title)?.name || '名称'}</th><th>{t.props.find(p => p.id === t.pk)?.name || '编号'}</th><th>摘要</th></tr></thead>
      <tbody>{list.slice(0, 200).map(n => <tr key={n.id} onClick={() => open(n.id)} tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') open(n.id); }}><td><b>{n.label}</b></td><td><code>{n.id}</code></td><td className="sub">{n.d}</td></tr>)}</tbody></table>
      : <p className="sub">这个类型还没有对象：新建的类型要等数据接入后才有。</p>}
  </div>;
}
