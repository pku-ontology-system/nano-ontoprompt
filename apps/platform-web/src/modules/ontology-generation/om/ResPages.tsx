/* 链接类型页、动作类型页，以及共享属性、分组、接口、值类型的列表和编辑。 */
import { useState } from 'react';
import { Button, Modal } from '../../../ui';
import { Icon } from './icons';

import { useOm, ops } from './ops';
import { BASES, COLORS, propName, tName, type Base, type Card, type Kind, type OAction, type OLink, type Snap, type Status } from './model';
import type { Go } from './Manager';
import { StatusPill } from './Manager';

type NB = (f: () => void) => void;
function useWork() { const { b, edit } = useOm(); return { can: !b || b.state === 'open', work: (fn: (s: Snap) => void) => edit(x => { ops.work(x, fn); }) }; }

export function LinkPage({ id, go, needBranch }: { id: string; go: Go; needBranch: NB }) {
  const { s } = useOm(); const { can, work } = useWork(); const l = s.links.find(x => x.id === id);
  if (!l) return <div className="og-om-list"><h2>没有这个链接类型</h2><Button onClick={() => go('links')}>回到链接类型</Button></div>;
  const A = s.types.find(t => t.id === l.a); const B = s.types.find(t => t.id === l.b);
  const set = (fn: (x: OLink) => void) => work(ss => { const x = ss.links.find(y => y.id === id); if (x) fn(x); });
  return <div className="og-om-res">
    <div className="og-om-th"><span className="og-om-ticon lg" style={{ background: '#5B6B85' }}><Icon name="ArrowLeftRight" size={22} /></span>
      <div className="grow"><h2>{A?.name} {l.aName} {B?.name}</h2><div className="sub">链接类型 · {l.kind} · {l.card}</div></div>
      <Button onClick={() => needBranch(() => { work(ss => { ss.links = ss.links.filter(x => x.id !== id); }); go('links'); })}>删除</Button></div>
    {l.method === '推断' && <div className="og-om-ai"><Icon name="Sparkles" size={15} /><span>这条关系是推断出来的（{l.desc}），置信度 {l.conf ?? '—'}。确认无误后把状态改为「启用」。</span></div>}
    <div className="og-om-lview">
      <div className="og-om-lside"><span className="og-om-ticon" style={{ background: A?.color }}><Icon name={A?.icon || 'Box'} size={16} /></span><b>{A?.name}</b><small>{l.kind === '外键' ? '外键属性：' + propName(A, l.fk || '') : '主键：' + propName(A, A?.pk || '')}</small></div>
      <div className="og-om-larrow"><span>{l.aName} →</span><i /><span>← {l.bName}</span><em>{l.kind}{l.kind === '连接表' && l.join ? ' · ' + l.join : ''}{l.kind === '中间对象' && l.via ? ' · 经过 ' + tName(s, l.via) : ''}</em></div>
      <div className="og-om-lside"><span className="og-om-ticon" style={{ background: B?.color }}><Icon name={B?.icon || 'Box'} size={16} /></span><b>{B?.name}</b><small>主键：{propName(B, B?.pk || '')}</small></div>
    </div>
    <fieldset disabled={!can} className="og-om-form og-om-narrow">
      {!can && <p className="sub">提案审阅中，不能修改。</p>}
      <div className="og-om-two"><label>{A?.name} → {B?.name} 的名称<input value={l.aName} onChange={e => set(x => { x.aName = e.target.value; })} /></label><label>{B?.name} → {A?.name} 的名称<input value={l.bName} onChange={e => set(x => { x.bName = e.target.value; })} /></label></div>
      <div className="og-om-two"><label>基数<select value={l.card} onChange={e => set(x => { x.card = e.target.value as Card; })}>{['多对一', '一对一', '多对多'].map(c => <option key={c}>{c}</option>)}</select></label>
        <label>状态<select value={l.status} onChange={e => set(x => { x.status = e.target.value as Status; })}>{['试验', '启用', '弃用'].map(c => <option key={c}>{c}</option>)}</select></label></div>
      {l.kind === '外键' && <label>{A?.name} 上哪个属性等于 {B?.name} 的主键<select value={l.fk || ''} onChange={e => set(x => { x.fk = e.target.value || null; })}><option value="">（未选）</option>{A?.props.map(p => <option key={p.id} value={p.id}>{p.name}{p.col ? ' · ' + p.col : ''}</option>)}</select></label>}
    </fieldset>
    <p className="sub">识别方式：{l.method}{l.desc && ' · ' + l.desc}</p>
  </div>;
}

export function ActionPage({ id, go, needBranch }: { id: string; go: Go; needBranch: NB }) {
  const { s } = useOm(); const { can, work } = useWork(); const a = s.actions.find(x => x.id === id);
  if (!a) return <div className="og-om-list"><h2>没有这个动作类型</h2><Button onClick={() => go('actions')}>回到动作类型</Button></div>;
  const set = (fn: (x: OAction) => void) => work(ss => { const x = ss.actions.find(y => y.id === id); if (x) fn(x); });
  return <div className="og-om-res">
    <div className="og-om-th"><span className="og-om-ticon lg" style={{ background: '#E89A2E' }}><Icon name="Zap" size={22} /></span>
      <div className="grow"><h2>{a.name}</h2><div className="sub">动作类型 · <code>{a.api}</code> · <StatusPill v={a.status} /></div></div>
      <Button onClick={() => needBranch(() => { work(ss => { ss.actions = ss.actions.filter(x => x.id !== id); }); go('actions'); })}>删除</Button></div>
    <div className="og-om-flow">
      <div><h4>输入（参数）</h4>{a.params.map((p, i) => <div key={i} className="og-om-fnode in"><Icon name="CornerDownRight" size={13} />{p.name}<small>{p.base}</small></div>)}</div>
      <Icon name="ArrowRight" size={20} />
      <div><h4>规则（改哪些对象）</h4>{a.rules.map((r, i) => <div key={i} className="og-om-fnode out"><Icon name={r.op === '新建' ? 'Plus' : r.op === '删除' ? 'Trash2' : 'Pencil'} size={13} />{r.op}「{tName(s, r.type)}」</div>)}</div>
    </div>
    <fieldset disabled={!can} className="og-om-form og-om-narrow">
      {!can && <p className="sub">提案审阅中，不能修改。</p>}
      <label>名称<input value={a.name} onChange={e => set(x => { x.name = e.target.value; })} /></label>
      <label>描述<textarea rows={2} value={a.desc} onChange={e => set(x => { x.desc = e.target.value; })} /></label>
      <div className="og-om-two"><label>谁能执行<input value={a.who} onChange={e => set(x => { x.who = e.target.value; })} /></label><label>状态<select value={a.status} onChange={e => set(x => { x.status = e.target.value as Status; })}>{['试验', '启用', '弃用'].map(c => <option key={c}>{c}</option>)}</select></label></div>
    </fieldset>
    <p className="sub">用到它的地方：演示搭建里的对象表格可以直接执行这个动作。</p>
  </div>;
}

/** 共享属性、分组、接口、值类型：列表 + 编辑弹窗 */
export function SimplePage({ kind, filter, needBranch }: { kind: Kind; filter: string; needBranch: NB }) {
  const { s } = useOm(); const [open, setOpen] = useState<string | null>(null);
  const used = (k: 'shared' | 'vt', id: string) => s.types.flatMap(t => t.props.filter(p => (k === 'shared' ? p.shared : p.vt) === id).map(p => t.name + '.' + p.name));
  const m = (x: string) => !filter || x.toLowerCase().includes(filter);
  let rows: React.ReactNode;
  if (kind === 'shared') rows = <table className="og-om-table"><thead><tr><th>名称</th><th>基础类型</th><th>描述</th><th>被哪些属性用</th></tr></thead><tbody>{s.shared.filter(x => m(x.name)).map(x => <tr key={x.id} onClick={() => needBranch(() => setOpen(x.id))}><td><b>{x.name}</b></td><td>{x.base}</td><td>{x.desc}</td><td>{used('shared', x.id).join('、') || <span className="sub">没有</span>}</td></tr>)}</tbody></table>;
  else if (kind === 'vtypes') rows = <table className="og-om-table"><thead><tr><th>名称</th><th>基础类型</th><th>规则</th><th>被哪些属性用</th></tr></thead><tbody>{s.vtypes.filter(x => m(x.name)).map(x => <tr key={x.id} onClick={() => needBranch(() => setOpen(x.id))}><td><b>{x.name}</b></td><td>{x.base}</td><td><code>{x.rule}</code></td><td>{used('vt', x.id).join('、') || <span className="sub">没有</span>}</td></tr>)}</tbody></table>;
  else if (kind === 'groups') rows = <table className="og-om-table"><thead><tr><th>分组</th><th>包含的对象类型</th></tr></thead><tbody>{s.groups.filter(x => m(x.name)).map(g => <tr key={g.id} onClick={() => needBranch(() => setOpen(g.id))}><td><span className="og-om-gchip"><i style={{ background: g.color }} />{g.name}</span></td><td>{g.types.map(id => tName(s, id)).join('、') || <span className="sub">空</span>}</td></tr>)}</tbody></table>;
  else rows = <table className="og-om-table"><thead><tr><th>接口</th><th>属性（* 必填）</th><th>实现它的类型</th></tr></thead><tbody>{s.ifaces.filter(x => m(x.name)).map(f => <tr key={f.id} onClick={() => needBranch(() => setOpen(f.id))}><td><b>{f.name}</b><div className="sub">{f.desc}</div></td><td>{f.props.map(p => p.name + (p.req ? '*' : '')).join('、')}</td><td>{f.impl.map(id => tName(s, id)).join('、') || <span className="sub">没有</span>}</td></tr>)}</tbody></table>;
  return <>{rows}{open && <SimpleForm kind={kind} id={open} onClose={() => setOpen(null)} />}</>;
}

/** 新建或编辑共享属性、分组、接口、值类型。id 为空时新建 */
export function SimpleForm({ kind, id, onClose }: { kind: Kind; id: string | null; onClose: () => void }) {
  const { s, edit } = useOm();
  const cur = id ? (s[kind] as { id: string }[]).find(x => x.id === id) as Record<string, unknown> | undefined : undefined;
  const [name, setName] = useState((cur?.name as string) || ''); const [desc, setDesc] = useState((cur?.desc as string) || '');
  const [base, setBase] = useState<Base>((cur?.base as Base) || '文本'); const [rule, setRule] = useState((cur?.rule as string) || '');
  const [types, setTypes] = useState<string[]>((cur?.types as string[]) || (cur?.impl as string[]) || []);
  const [props, setProps] = useState<{ name: string; base: Base; req: boolean }[]>((cur?.props as { name: string; base: Base; req: boolean }[]) || [{ name: '名称', base: '文本', req: true }]);
  const title = { shared: '共享属性', vtypes: '值类型', groups: '分组', ifaces: '接口' }[kind as string] || '';
  const done = () => { edit(x => { ops.work(x, ss => {
    const arr = ss[kind] as { id: string }[]; let r = arr.find(y => y.id === id) as Record<string, unknown> | undefined;
    if (!r) { const pre = { shared: 's', vtypes: 'v', groups: 'g', ifaces: 'i' }[kind as string] || 'x'; let n = arr.length + 1; while (arr.some(y => y.id === pre + n)) n++; r = { id: pre + n }; arr.push(r as { id: string }); }
    r.name = name.trim();
    if (kind === 'shared') Object.assign(r, { base, desc });
    if (kind === 'vtypes') Object.assign(r, { base, rule, desc });
    if (kind === 'groups') { Object.assign(r, { color: (r.color as string) || COLORS[arr.length % COLORS.length], types }); ss.types.forEach(t => { if (types.includes(t.id)) t.group = r!.id as string; else if (t.group === r!.id) t.group = null; }); ss.groups.forEach(g => { if (g.id !== r!.id) g.types = g.types.filter(t => !types.includes(t)); }); }
    if (kind === 'ifaces') Object.assign(r, { desc, props, impl: types });
  }); }); onClose(); };
  const del = () => { edit(x => { ops.work(x, ss => { (ss[kind] as { id: string }[]).splice((ss[kind] as { id: string }[]).findIndex(y => y.id === id), 1); if (kind === 'groups') ss.types.forEach(t => { if (t.group === id) t.group = null; }); ss.types.forEach(t => t.props.forEach(p => { if (p.shared === id) p.shared = null; if (p.vt === id) p.vt = null; })); }); }); onClose(); };
  return <Modal title={(id ? '编辑' : '新建') + title} onClose={onClose}>
    <div className="og-om-form">
      <label>名称<input autoFocus value={name} onChange={e => setName(e.target.value)} /></label>
      {(kind === 'shared' || kind === 'vtypes') && <label>基础类型<select value={base} onChange={e => setBase(e.target.value as Base)}>{BASES.map(b => <option key={b}>{b}</option>)}</select></label>}
      {kind === 'vtypes' && <label>规则<input value={rule} placeholder="如：枚举 正常 / 关注 / 停机；正则 ^EQ\d{3}$；范围 0–100" onChange={e => setRule(e.target.value)} /></label>}
      {kind !== 'groups' && <label>描述<textarea rows={2} value={desc} onChange={e => setDesc(e.target.value)} /></label>}
      {kind === 'ifaces' && <div><b>接口属性</b>{props.map((p, i) => <div key={i} className="og-om-row"><input aria-label="属性名" value={p.name} onChange={e => setProps(props.map((q, j) => j === i ? { ...q, name: e.target.value } : q))} /><select aria-label="基础类型" value={p.base} onChange={e => setProps(props.map((q, j) => j === i ? { ...q, base: e.target.value as Base } : q))}>{BASES.map(b => <option key={b}>{b}</option>)}</select><label className="og-om-check"><input type="checkbox" checked={p.req} onChange={e => setProps(props.map((q, j) => j === i ? { ...q, req: e.target.checked } : q))} />必填</label><button type="button" className="og-om-x" aria-label="删除这个属性" onClick={() => setProps(props.filter((_, j) => j !== i))}><Icon name="X" size={14} /></button></div>)}
        <button type="button" className="og-om-link" onClick={() => setProps([...props, { name: '', base: '文本', req: false }])}>+ 加一个属性</button></div>}
      {(kind === 'groups' || kind === 'ifaces') && <div><b>{kind === 'groups' ? '包含的对象类型' : '实现它的对象类型'}</b><div className="og-om-chips">{s.types.map(t => <label key={t.id} className="og-om-check"><input type="checkbox" checked={types.includes(t.id)} onChange={e => setTypes(e.target.checked ? [...types, t.id] : types.filter(x => x !== t.id))} />{t.name}</label>)}</div></div>}
    </div>
    <div className="actions">{id && <Button onClick={del}>删除</Button>}<span className="grow" /><Button onClick={onClose}>取消</Button><Button primary disabled={!name.trim()} onClick={done}>{id ? '完成' : '创建'}</Button></div>
  </Modal>;
}
