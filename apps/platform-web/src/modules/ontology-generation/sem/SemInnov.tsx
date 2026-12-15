/* 语义层的创新子页：影响图与版本（I-1）、时间线（I-7）、写回与回流（I-10、I-4），以及几处共用的小部件：置信度走势、编译计划、告警。 */
import { useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useApp } from '../../../context';
import { Button } from '../../../ui';
import { Pill } from '../bits';
import { useSem } from './use';
import { asOf, appsOf, countByKind, curSemver, downstream, editFeedback, impactGraph, IKINDS, seedTimeline, timeline, upstream, type IKind, type INode } from './innov';
import { deliver, editProp, objects, reversible, ttOf, vtOf } from './model';
import type { Alert, ConfPoint } from './types';
import type { PNode } from './compile';
import type { SemGo } from './SemPage';

// ---------- 小部件 ----------
/** 置信度走势：最近 12 次同步的包含率，虚线是契约下限 */
export function Spark({ hist, min }: { hist?: ConfPoint[]; min: number }) {
  if (!hist || hist.length < 2) return <span className="sub">—</span>;
  const W = 72, H = 20; const lo = Math.min(min - 0.05, ...hist.map(h => h.v)); const y = (v: number) => H - 2 - (v - lo) / Math.max(0.001, 1 - lo) * (H - 4);
  const pts = hist.map((h, i) => `${(i / (hist.length - 1)) * W},${y(h.v).toFixed(1)}`).join(' '); const bad = hist[hist.length - 1].v < min;
  return <svg className="og-sem-spark" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-label={`包含率走势，最新 ${Math.round(hist[hist.length - 1].v * 100)}%`}>
    <line x1={0} x2={W} y1={y(min)} y2={y(min)} className="min" /><polyline points={pts} className={bad ? 'bad' : ''} /></svg>;
}
/** 编译计划：一串节点，有问题的标红 */
export function PlanView({ plan }: { plan: PNode[] }) {
  return <div className="og-sem-plan" aria-label="查询计划">{plan.map((n, i) => <div key={n.id} className="og-sem-pstep">
    <div className={'og-sem-pnode' + (n.warn ? ' warn' : '')}><b>{n.op}</b><span>{n.detail}</span></div>{i < plan.length - 1 && <ArrowRight size={14} className="og-sem-arrow" />}</div>)}</div>;
}
export function AlertList({ alerts, go }: { alerts: Alert[]; go: SemGo }) {
  if (!alerts.length) return null;
  return <ul className="og-om-issues og-sem-alerts">{alerts.slice(0, 6).map(a => <li key={a.id}><Pill kind={a.level}>{a.level === 'bad' ? '告警' : a.level === 'ok' ? '恢复' : '提醒'}</Pill><span><span className="sub">{a.at} · </span>{a.text}</span><Button onClick={() => go(a.to)}>去看</Button></li>)}</ul>;
}

// ---------- I-1 影响图与版本 ----------
const PICK: IKind[] = ['列', '属性', '链接', '指标', '动作'];
export function ImpactPage() {
  const { o, s, sem, state } = useSem(); const app = useApp();
  const g = useMemo(() => impactGraph(s, sem, appsOf(state.ws.apps, o.id)), [s, sem, state.ws.apps, o.id]);
  const all = [...g.nodes.values()]; const st = s.types.find(t => t.id === 'eq')?.props.find(p => p.name === '状态');
  const [kind, setKind] = useState<IKind>('属性'); const id = app.params.get('node') || (st ? `p:eq.${st.id}` : all.find(n => n.kind === '属性')?.id || '');
  const cur = g.nodes.get(id); const down = downstream(g, [id]); const up = upstream(g, id);
  const opts = all.filter(n => n.kind === kind);
  const level = cur?.kind === '属性' || cur?.kind === '列' ? '删除或改类型 → 主版本；改名 → 修订' : cur?.kind === '链接' ? '删除、改两端或基数 → 主版本' : cur?.kind === '动作' ? '删除、改参数 → 主版本' : '—';
  const Group = ({ ns }: { ns: INode[] }) => <div className="og-sem-impact">{IKINDS.map(k => { const xs = ns.filter(n => n.kind === k); return xs.length ? <div key={k}><h4>{k}<em>{xs.length}</em></h4>
    <ul>{xs.map(n => <li key={n.id}><button type="button" className="og-om-link" onClick={() => app.query({ node: n.id })}>{n.name}</button>{n.sub && <span className="sub"> · {n.sub}</span>}</li>)}</ul></div> : null; })}</div>;
  return <div>
    <div className="og-om-list-h"><h2>影响图</h2><span className="sub">中台的列 → 属性 / 链接 → 派生、指标、动作 → 演示页的变量和部件、词条、权限、AI 工具。改之前先看会波及什么</span></div>
    <div className="og-sem-stats">{(['列', '属性', '指标', '部件'] as IKind[]).map(k => <div key={k}><b>{all.filter(n => n.kind === k).length}</b><span>{k}</span></div>)}</div>
    <div className="og-sem-bar"><select aria-label="节点种类" value={kind} onChange={e => setKind(e.target.value as IKind)}>{PICK.map(k => <option key={k}>{k}</option>)}</select>
      <select aria-label="选一个节点" value={cur?.kind === kind ? id : ''} onChange={e => app.query({ node: e.target.value })}><option value="">（选一个{kind}）</option>{opts.map(n => <option key={n.id} value={n.id}>{n.name}</option>)}</select></div>
    {cur && <div className="og-om-blk"><div className="og-om-blk-h"><h3>{cur.kind}：{cur.name}</h3><span className="sub">{cur.sub}</span></div>
      <p className="og-sem-hit"><b>改它会波及 {down.length} 处</b>{countByKind(down).map(([k, n]) => <Pill key={k} kind={k === '部件' || k === 'AI 工具' ? 'warn' : 'info'}>{n} 个{k}</Pill>)}<span className="sub">版本规则：{level}</span></p>
      <div className="og-om-list-h"><h3>下游（会受影响）</h3></div>{down.length ? <Group ns={down} /> : <p className="sub">没有东西用到它。</p>}
      <div className="og-om-list-h"><h3>上游（它依赖）</h3></div>{up.length ? <Group ns={up} /> : <p className="sub">它是源头。</p>}</div>}
    <div className="og-om-list-h"><h2>版本记录</h2><em>{curSemver(sem)}</em><span className="sub">本体管理每次保存，按改动自动定版本号：删、改类型、改主键、换来源是主版本；只加不减是次版本；改名和说明是修订</span></div>
    <table className="og-om-table"><thead><tr><th>时间</th><th>版本</th><th>级别</th><th>原因</th></tr></thead>
      <tbody>{(sem.vers || []).map(v => <tr key={v.ver + v.semver} className="static"><td>{v.at}</td><td><b>{v.semver}</b><div className="sub">主干 v{v.ver}</div></td><td><Pill kind={v.level === '主版本' ? 'bad' : v.level === '次版本' ? 'info' : 'gray'}>{v.level}</Pill></td><td>{v.reasons.slice(0, 4).join('；')}{v.reasons.length > 4 ? ` 等 ${v.reasons.length} 处` : ''}</td></tr>)}
        {!(sem.vers || []).length && <tr className="static"><td colSpan={4} className="sub">还是 1.0.0。去本体管理改点东西并保存，这里会出现新版本。</td></tr>}</tbody></table>
  </div>;
}

// ---------- I-7 时间线 ----------
export function TimePage() {
  const { o, s, sem, edit } = useSem(); const app = useApp();
  const [t, setT] = useState('eq'); const ty = s.types.find(x => x.id === t) || s.types[0]; const objs = objects(o, s, sem, ty.id);
  const [obj, setObj] = useState('EQ003'); const target = objs.find(x => x.id === obj) || objs[0];
  const y = new Date().getFullYear(); const [vt, setVt] = useState(`${y}-11-03`); const [kt, setKt] = useState(`${y}-11-03`);
  const seeded = sem.edits.some(e => e.obj === 'EQ003' && e.src === '中台同步');
  const now = target && objs.find(x => x.id === target.id); const thenNow = target && asOf(o, s, sem, vt, undefined, ty.id).find(x => x.id === target.id); const thenKnown = target && asOf(o, s, sem, vt, kt, ty.id).find(x => x.id === target.id);
  const tl = target ? timeline(sem, target.id) : [];
  return <div>
    <div className="og-om-list-h"><h2>时间线</h2><span className="sub">每个值记两种时间：业务上什么时候生效、系统什么时候记下。旧值只标失效，不删除。可以问「当时是什么样」和「那天系统里看到的是什么」</span></div>
    <div className="og-sem-bar">
      <select aria-label="时间线的类型" value={ty.id} onChange={e => { setT(e.target.value); setObj(''); }}>{s.types.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
      <select aria-label="时间线的对象" value={target?.id || ''} onChange={e => setObj(e.target.value)}>{objs.slice(0, 80).map(x => <option key={x.id} value={x.id}>{x.label}{x.label !== x.id ? `（${x.id}）` : ''}</option>)}</select>
      {!seeded && <Button onClick={() => { edit(x => { seedTimeline(x, s); }); setT('eq'); setObj('EQ003'); app.toast('已载入 3 号压缩机的三次状态变化：其中一次是 11-05 才到的 11-02 数据'); }}>载入示例：3 号压缩机的状态变化</Button>}
    </div>
    <div className="og-sem-form og-om-two">
      <label>业务时间<small>想知道哪一天的情况</small><input type="date" aria-label="业务时间" value={vt} onChange={e => setVt(e.target.value)} /></label>
      <label>系统时间<small>只用那天系统里已经记下的</small><input type="date" aria-label="系统时间" value={kt} onChange={e => setKt(e.target.value)} /></label>
    </div>
    {target && <table className="og-om-table og-sem-asof"><thead><tr><th>属性</th><th>现在</th><th>{vt.slice(5)} 当时（现在知道的）</th><th>{vt.slice(5)} 当时（{kt.slice(5)} 那天系统里看到的）</th></tr></thead>
      <tbody>{ty.props.slice(0, 8).map(p => { const a = now?.v[p.id] ?? '', b = thenNow?.v[p.id] ?? '', c = thenKnown?.v[p.id] ?? '';
        return <tr key={p.id} className="static"><td><b>{p.name}</b></td><td>{a}</td><td className={b !== a ? 'diff' : ''}>{b}</td><td className={c !== b ? 'diff' : ''}>{c}</td></tr>; })}</tbody></table>}
    <div className="og-om-list-h"><h3>这个对象的时间线</h3><em>{tl.length}</em><span className="sub">按业务生效时间排；中台带来的变化和人的编辑在同一条线上</span></div>
    <table className="og-om-table"><thead><tr><th>业务生效</th><th>系统记录</th><th>属性</th><th>改前 → 改后</th><th>来源</th><th>状态</th><th>说明</th></tr></thead>
      <tbody>{tl.map(e => <tr key={e.id} className="static"><td><b>{vtOf(e)}</b></td><td>{ttOf(e)}{vtOf(e) < ttOf(e).slice(0, 10) && tl.some(x => x !== e && x.prop === e.prop && ttOf(x) < ttOf(e)) && <Pill kind="warn">迟到</Pill>}</td><td>{ty.props.find(p => p.id === e.prop)?.name || e.prop}</td><td><s>{e.from || '空'}</s> → <b>{e.to}</b></td>
        <td>{e.src}<div className="sub">{e.who} · {e.action}</div></td><td><Pill kind={e.state === '生效' ? (e.sup ? 'gray' : 'ok') : e.state === '被覆盖' ? 'warn' : 'gray'}>{e.state === '生效' && e.sup ? `已失效（被 ${e.sup} 取代）` : e.state}</Pill></td><td className="sub">{e.note || ''}</td></tr>)}
        {!tl.length && <tr className="static"><td colSpan={7} className="sub">这个对象还没有变化记录：所有时点看到的都是源数据的当前值。</td></tr>}</tbody></table>
  </div>;
}

// ---------- I-10 写回与 I-4 回流 ----------
export function WritebackPage() {
  const { o, s, sem, edit } = useSem(); const app = useApp();
  const acts = s.actions.filter(a => a.rules.some(r => r.op === '修改'));
  const fb = editFeedback(sem, s).filter(f => !(sem.issues || []).some(i => i.key === f.key)); const ob = sem.outbox || [];
  const model = s.types.find(t => t.id === 'eq')?.props.find(p => p.name === '型号');
  return <div>
    <div className="og-om-list-h"><h2>写回与回流</h2><span className="sub">编辑先落在语义层（以它为准）；声明了写回的动作再把修改发回中台。只有可逆的映射能写回。人反复做的同一种修正，汇总成给中台的问题</span></div>
    <div className="og-om-list-h"><h3>动作写回设置</h3><span className="sub">可逆 = 直接映射到一列；表达式、本体自有、派生、主键都不能写回，给原因码</span></div>
    <table className="og-om-table"><thead><tr><th>动作</th><th>写回源系统</th><th>参数 → 属性 → 能不能写回</th></tr></thead>
      <tbody>{acts.map(a => <tr key={a.id} className="static"><td><b>{a.name}</b></td>
        <td><label className="og-om-check"><input type="checkbox" aria-label={'写回 ' + a.name} checked={!!sem.wb?.[a.id]} onChange={e => edit(x => { (x.wb ||= {})[a.id] = e.target.checked; })} />写回</label></td>
        <td>{a.rules.filter(r => r.op === '修改').flatMap(r => { const t = s.types.find(x => x.id === r.type); return a.params.map(pa => { const p = t?.props.find(x => x.name === pa.name.replace(/^新的?/, '')) || t?.props.find(x => pa.name.includes(x.name));
          if (!t || !p) return <div key={pa.name} className="og-sem-rev sub">{pa.name}：对不上属性，不写回</div>; const rv = reversible(s, sem, t.id, p.id); return <div key={pa.name} className="og-sem-rev"><span>{pa.name} → {t.name}.{p.name}</span><Pill kind={rv.ok ? 'ok' : 'gray'}>{rv.ok ? '可逆' : rv.code}</Pill><span className="sub">{rv.why}</span></div>; }); })}</td></tr>)}</tbody></table>
    <div className="og-om-list-h"><h3>投递箱</h3><em>{ob.length}</em><span className="sub">先记一条待发消息，发成功再标记；失败自动重试，最多 3 次，状态一直看得见</span>
      <span className="grow" /><Button disabled={!ob.some(x => x.state === '待发送' || (x.state === '失败' && x.tries < 3))} onClick={() => { let r = { ok: 0, fail: 0 }; edit(x => { r = deliver(x); }); app.toast(`投递一轮：${r.ok} 条送达${r.fail ? `，${r.fail} 条失败，下一轮重试` : ''}`); }}>投递一轮</Button></div>
    <table className="og-om-table"><thead><tr><th>时间</th><th>动作 / 编辑</th><th>写到中台</th><th>状态</th><th>次数</th><th>说明</th></tr></thead>
      <tbody>{ob.slice(0, 30).map(x => <tr key={x.id} className="static"><td>{x.at}</td><td>{x.action}<div className="sub">{x.edit}</div></td><td><code>{x.stmt}</code></td>
        <td><Pill kind={x.state === '已送达' ? 'ok' : x.state === '失败' ? 'bad' : x.state === '拒绝' ? 'gray' : 'info'}>{x.state}</Pill>{x.code && <div className="sub">{x.code}</div>}</td><td>{x.tries}</td><td className="sub">{x.err}</td></tr>)}
        {!ob.length && <tr className="static"><td colSpan={6} className="sub">还没有要写回的消息。勾上一个动作的「写回」，再去「编辑与写回」执行它。</td></tr>}</tbody></table>
    <div className="og-om-list-h"><h3>编辑回流</h3><em>{fb.length}</em><span className="sub">同一个源值被改成同一个新值 2 次以上 → 映射修正建议；同一属性有 3 个以上对象被改 → 数据质量问题</span>
      <span className="grow" />{model && <Button onClick={() => { edit(x => { ['EQ001', 'EQ002', 'EQ004'].forEach((id, i) => editProp(x, o, s, id, model.id, 'CFM56-7B26', ['机修一班', '机修二班', '点检员'][i])); }); app.toast('已写 3 条编辑：三台设备的型号都从 CFM56-7B 改成 CFM56-7B26'); }}>模拟：现场把 3 台设备的型号改成同一个值</Button>}</div>
    <ul className="og-om-issues">{fb.map(f => <li key={f.key}><Pill kind="warn">{f.kind}</Pill><span><b>{f.title}</b><div className="sub">{f.detail} · 涉及 {f.objs.join('、')}</div></span>
      <Button onClick={() => { edit(x => { (x.issues ||= []).unshift({ id: 'DQ-' + String(x.seq++).padStart(4, '0'), key: f.key, at: new Date().toISOString().slice(5, 16).replace('T', ' '), kind: f.kind, t: f.t, prop: f.prop, title: f.title, detail: f.detail, objs: f.objs, state: '已提交' }); }); app.toast('已提交给中台'); }}>提交给中台</Button>
      {f.kind === '映射修正建议' && /^[a-z_][a-z0-9_]*$/i.test(f.col) && <Button onClick={() => { edit(x => { const pm = x.maps.find(m => m.t === f.t)?.props.find(p => p.prop === f.prop); if (pm) { pm.expr = `CASE WHEN ${f.col} = '${f.from}' THEN '${f.to}' ELSE ${f.col} END`; pm.how = '编辑回流：值转换'; pm.state = '已确认'; }
        (x.issues ||= []).unshift({ id: 'DQ-' + String(x.seq++).padStart(4, '0'), key: f.key, at: new Date().toISOString().slice(5, 16).replace('T', ' '), kind: f.kind, t: f.t, prop: f.prop, title: f.title, detail: '已在映射里加值转换', objs: f.objs, state: '已应用到映射' }); }); app.toast('已在映射里加值转换；这一列变成表达式，不能再写回'); }}>应用到映射</Button>}</li>)}
      {!fb.length && <li><Pill kind="ok">没有</Pill><span>还没有重复的修正。</span></li>}</ul>
    {(sem.issues || []).length > 0 && <table className="og-om-table"><thead><tr><th>编号</th><th>类型</th><th>内容</th><th>状态</th></tr></thead>
      <tbody>{sem.issues!.map(i => <tr key={i.id} className="static"><td><code>{i.id}</code><div className="sub">{i.at}</div></td><td>{i.kind}</td><td>{i.title}<div className="sub">{i.detail}</div></td><td><Pill kind={i.state === '已提交' ? 'info' : 'ok'}>{i.state}</Pill></td></tr>)}</tbody></table>}
  </div>;
}
