/* 语义层页的其余子页：结构迁移、业务词典、指标、语义查询、权限、接口与导出。 */
import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { useApp } from '../../../context';
import { Button } from '../../../ui';
import { Pill } from '../bits';
import { clock, fmt } from '../api';
import { actions as ogActions } from '../store';
import { useSem } from './use';
import { dryRun, mappingYaml, objects, project, ROLES, stamp, type Cond } from './model';
import { compile, metricQ, runQuery, type SemQ } from './compile';
import { ask as askQ, type AskResult } from './ask';
import { evalMetric, fanoutAll, fanRisk, shadowCompare } from './innov';
import { PlanView } from './SemInnov';
import type { Metric, MigWay, Policy, SemState, Term } from './types';
import type { SemGo } from './SemPage';
import { ObjTable } from './ObjTable';

const WAYS: MigWay[] = ['丢弃编辑', '迁移编辑', '类型转换', '回填'];
const MIG_KIND: Record<string, 'warn' | 'info' | 'ok' | 'gray'> = { 待试运行: 'warn', 已试运行: 'info', 影子执行中: 'info', 已切换: 'ok', 已撤回: 'gray' };

// ---------- 结构迁移 ----------
export function Migs({ go }: { go: SemGo }) {
  const { sem } = useSem();
  return <div>
    <div className="og-om-list-h"><h2>结构迁移</h2><em>{sem.migs.length}</em><span className="sub">源表结构变了，或本体有破坏性改动，都在这里走：试运行 → 影子执行 → 切换，可以撤回</span></div>
    <div className="og-sem-steps">{['试运行：只检查，不改数据', '影子执行：新版本在旁边建，旧版本照常服务', '切换：校验通过后一次切过去', '撤回：回到旧版本，编辑和映射都还原'].map((x, i) => <div key={x}><b>{i + 1}</b>{x}</div>)}</div>
    <table className="og-om-table"><thead><tr><th>时间</th><th>迁移</th><th>来自</th><th>步骤</th><th>状态</th></tr></thead>
      <tbody>{sem.migs.map(m => <tr key={m.id} onClick={() => go('mig:' + m.id)}><td>{m.at}</td><td><b>{m.title}</b></td><td>{m.from === 'source' ? '数据中台' : '本体管理'}</td>
        <td>{m.steps.length} 步{m.steps.some(s => s.breaking) && <Pill kind="bad">破坏性</Pill>}</td><td><Pill kind={MIG_KIND[m.state]}>{m.state}</Pill></td></tr>)}
        {!sem.migs.length && <tr className="static"><td colSpan={5} className="sub">没有迁移。中台的表结构变了，或在本体管理里改了主键、类型、删了有编辑的属性，这里会自动出现。</td></tr>}</tbody></table>
  </div>;
}

export function MigPage({ id, go }: { id: string; go: SemGo }) {
  const { o, s, sem, edit } = useSem(); const app = useApp();
  const m = sem.migs.find(x => x.id === id); if (!m) return <p className="sub">没有这个迁移。<Button onClick={() => go('migs')}>回到列表</Button></p>;
  const upd = (fn: (x: SemState, d: Parameters<Parameters<typeof edit>[0]>[1]) => void) => edit((x, d) => fn(x, d));
  const needWay = m.steps.filter(x => x.breaking && x.way === '不需要');
  const doSwitch = () => upd((x, d) => { const y = x.migs.find(z => z.id === id)!;
    y.steps.forEach(st => { if (st.way === '丢弃编辑') { const [tn, pn] = st.target.split('.'); const t = s.types.find(q => q.name === tn); x.edits.filter(e => e.t === t?.id && (!pn || t?.props.find(p => p.id === e.prop)?.name === pn) && e.state === '生效').forEach(e => { e.state = '已撤回'; }); } });
    if (y.from === 'source' && y.table === 'dwd_maintenance') ogActions.applyDrift(d, d.cur);
    y.state = '已切换'; y.log.push(`${stamp()} 校验通过，切换到新版本${y.from === 'source' ? '；本体总览里「维保记录」多了属性「备注」' : ''}`); });
  const undo = () => upd((x, d) => { const y = x.migs.find(z => z.id === id)!;
    if (y.from === 'source' && y.table === 'dwd_maintenance') { const o = d.ontos.find(q => q.id === d.cur); if (o) { o.extra.mt = (o.extra.mt || []).filter(a => a[2] !== 'remark'); o.drift = 'open'; o.ver++; o.feed.unshift([clock(), '撤回结构迁移：「维保记录」去掉属性「备注」', 'schema']); } }
    y.steps.filter(st => st.way === '丢弃编辑').forEach(st => { const [tn] = st.target.split('.'); const t = s.types.find(q => q.name === tn); x.edits.filter(e => e.t === t?.id && e.state === '已撤回' && !e.action.startsWith('撤回')).forEach(e => { e.state = '生效'; }); });
    y.state = '已撤回'; y.log.push(`${stamp()} 撤回：回到旧版本，丢弃的编辑已恢复`); });
  return <div>
    <div className="og-om-th"><div className="grow"><h2>{m.title}</h2><div className="sub">{m.at} · 来自{m.from === 'source' ? '数据中台' : '本体管理'} · <Pill kind={MIG_KIND[m.state]}>{m.state}</Pill></div></div><Button onClick={() => go('migs')}>回到列表</Button></div>
    <table className="og-om-table"><thead><tr><th>操作</th><th>对象</th><th>内容</th><th>影响</th><th>已有编辑怎么办</th><th>试运行</th></tr></thead>
      <tbody>{m.steps.map((st, i) => <tr key={i} className="static"><td><b>{st.op}</b>{st.breaking && <Pill kind="bad">破坏性</Pill>}</td><td>{st.target}</td><td>{st.detail}</td><td className="sub">{st.impact}</td>
        <td>{st.breaking ? <select aria-label={'处理方式 ' + st.target} value={st.way} disabled={m.state !== '待试运行' && m.state !== '已试运行'} onChange={e => upd(x => { const y = x.migs.find(z => z.id === id)!; y.steps[i].way = e.target.value as MigWay; if (y.state === '已试运行') y.state = '待试运行'; })}>
          <option value="不需要" disabled>（要选一个）</option>{WAYS.map(w => <option key={w}>{w}</option>)}</select> : <span className="sub">不涉及</span>}</td>
        <td>{m.state === '待试运行' ? '—' : st.ok ? <Pill kind="ok">可以执行</Pill> : <Pill kind="bad">不能执行</Pill>}</td></tr>)}</tbody></table>
    {needWay.length > 0 && <p className="og-om-msg warn">有 {needWay.length} 个破坏性步骤还没选怎么处理已有的编辑，选好才能试运行（照 Foundry：不选不让保存）。</p>}
    <div className="og-sem-bar">
      {m.state === '待试运行' && <Button primary disabled={needWay.length > 0} onClick={() => { upd(x => { dryRun(x.migs.find(z => z.id === id)!, s); }); app.toast('试运行完成：没有改任何数据'); }}>试运行</Button>}
      {m.state === '已试运行' && <Button primary disabled={m.steps.some(x => !x.ok)} onClick={() => { upd(x => { const y = x.migs.find(z => z.id === id)!;
        // 影子期：同一批典型查询在新旧两个版本上各跑一遍；选了「丢弃编辑」的属性，新版本里不带那些编辑
        const dropped = y.steps.filter(st => st.way === '丢弃编辑').map(st => { const [tn, pn] = st.target.split('.'); const t = s.types.find(q => q.name === tn); return `${t?.id}.${t?.props.find(p => p.name === pn)?.id}`; });
        y.shadow = shadowCompare(o, y.prev || s, s, x, dropped); y.seen = false; const n = y.shadow.filter(r => r[1] !== r[2]).length;
        y.state = '影子执行中'; y.log.push(`${stamp()} 影子执行：新版本在旁边建，旧版本照常服务；${y.shadow.length} 个典型查询里 ${n} 个结果不同`); }); }}>影子执行</Button>}
      {m.state === '影子执行中' && <Button primary disabled={!!m.shadow?.some(r => r[1] !== r[2]) && !m.seen} onClick={doSwitch}>校验并切换</Button>}
      {m.state === '已切换' && <Button onClick={undo}>撤回</Button>}
    </div>
    {(m.semver || m.impact?.length) && <p className="og-sem-hit">{m.semver && <><b>版本 {m.semver}</b><Pill kind="bad">主版本</Pill></>}{m.impact?.length ? <span>波及 {m.impact.join('、')}</span> : null}<Button onClick={() => go('impact')}>看影响图</Button></p>}
    {m.shadow && <><div className="og-om-list-h"><h3>影子对比</h3><em>{m.shadow.filter(r => r[1] !== r[2]).length} 处不同</em><span className="sub">同一批典型查询在旧版本和新版本上的结果；有不同要先看过才能切换</span></div>
      <table className="og-om-table og-sem-shadow"><thead><tr><th>典型查询</th><th>旧版本</th><th>新版本</th><th /></tr></thead>
        <tbody>{m.shadow.map(([n, a, b]) => <tr key={n} className={'static' + (a !== b ? ' diff' : '')}><td>{n}</td><td>{a}</td><td>{b}</td><td>{a === b ? <Pill kind="ok">一致</Pill> : <Pill kind="bad">不同</Pill>}</td></tr>)}</tbody></table>
      {m.state === '影子执行中' && m.shadow.some(r => r[1] !== r[2]) && <label className="og-om-check og-om-ack"><input type="checkbox" checked={!!m.seen} onChange={e => upd(x => { x.migs.find(z => z.id === id)!.seen = e.target.checked; })} />我看过这些差异，结果符合预期</label>}</>}
    <div className="og-om-list-h"><h3>日志</h3></div>
    <ul className="og-sem-log">{m.log.map((l, i) => <li key={i}>{l}</li>)}</ul>
  </div>;
}

// ---------- 业务词典 ----------
const targets = (s: ReturnType<typeof useSem>['s']): [string, string][] => [
  ...s.types.map(t => [t.id, '类型：' + t.name] as [string, string]),
  ...s.types.flatMap(t => t.props.map(p => [`${t.id}.${p.name}`, `属性：${t.name}.${p.name}`] as [string, string])),
  ...s.actions.map(a => ['action:' + a.name, '动作：' + a.name] as [string, string])];
export function Terms() {
  const { s, sem, edit } = useSem(); const app = useApp();
  const blank: Term = { id: '', term: '', aliases: [], def: '', to: s.types[0]?.id || '', unit: '' };
  const [f, setF] = useState<Term>(blank); const T = targets(s);
  const save = () => { edit(x => { if (f.id) { const i = x.terms.findIndex(y => y.id === f.id); x.terms[i] = f; } else x.terms.push({ ...f, id: 'g' + x.seq++ }); }); setF(blank); app.toast('已保存词条'); };
  return <div>
    <div className="og-om-list-h"><h2>业务词典</h2><em>{sem.terms.length}</em><span className="sub">业务上的说法、俗称对到本体里的类型、属性、动作。语义查询和 AI 问答靠它听懂人话</span></div>
    <table className="og-om-table"><thead><tr><th>说法</th><th>别名 / 俗称</th><th>意思</th><th>对到</th><th /></tr></thead>
      <tbody>{sem.terms.map(t => <tr key={t.id} onClick={() => setF(t)} className={f.id === t.id ? 'sel' : ''}><td><b>{t.term}</b>{t.unit && <span className="sub"> · {t.unit}</span>}</td><td>{t.aliases.join('、') || '—'}</td><td>{t.def}</td><td>{T.find(x => x[0] === t.to)?.[1] || t.to}</td>
        <td onClick={e => e.stopPropagation()}><Button onClick={() => edit(x => { x.terms = x.terms.filter(y => y.id !== t.id); })}>删除</Button></td></tr>)}</tbody></table>
    <div className="og-om-blk og-sem-editor"><div className="og-om-blk-h"><h3>{f.id ? '改词条' : '加词条'}</h3></div>
      <div className="og-om-two og-sem-form">
        <label>说法<input value={f.term} onChange={e => setF({ ...f, term: e.target.value })} placeholder="如 停机" /></label>
        <label>别名<small>用顿号或逗号分开</small><input value={f.aliases.join('、')} onChange={e => setF({ ...f, aliases: e.target.value.split(/[、,，]\s*/).filter(Boolean) })} placeholder="如 趴窝、停了" /></label>
        <label>对到<select value={f.to} onChange={e => setF({ ...f, to: e.target.value })}>{T.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>
        <label>单位<input value={f.unit} onChange={e => setF({ ...f, unit: e.target.value })} /></label>
        <label className="wide">意思<small>写成「属性 = 值」时，语义查询会直接用它做条件</small><input value={f.def} onChange={e => setF({ ...f, def: e.target.value })} placeholder="如 设备状态 = 停机" /></label>
      </div>
      <div className="og-sem-bar"><Button primary disabled={!f.term.trim()} onClick={save}>保存</Button>{f.id && <Button onClick={() => setF(blank)}>新加一个</Button>}</div></div>
  </div>;
}

// ---------- 指标 ----------
export function Metrics() {
  const { o, s, sem, edit } = useSem(); const app = useApp();
  const blank: Metric = { id: '', name: '', t: s.types[0]?.id || '', agg: '计数', prop: '', where: '', dims: [], unit: '', desc: '' };
  const [f, setF] = useState<Metric>(blank); const ft = s.types.find(x => x.id === f.t);
  const [sqlOf, setSqlOf] = useState(''); const fl = s.links.filter(l => l.a === f.t || l.b === f.t);
  const vl = f.via ? s.links.find(l => l.id === f.via) : undefined; const vt = vl && s.types.find(t => t.id === (vl.a === f.t ? vl.b : vl.a));
  const fr = f.via ? fanRisk(s, f.via, f.t, f.agg) : null; const fan = fanoutAll(s, sem);
  return <div>
    <div className="og-om-list-h"><h2>指标</h2><em>{sem.metrics.length}</em><span className="sub">挂在对象类型上的聚合（照 dbt MetricFlow）：一处定义，大屏、报表、AI 问答都用同一个口径</span></div>
    <div className="og-sem-metrics">{sem.metrics.map(m => { const r = evalMetric(o, s, sem, m); const bad = !!r.risk?.risk && !m.dedup; const shown = bad && r.naive ? r.naive : r; const max = Math.max(1, ...shown.groups.map(g => g[1]));
      const ml = m.via ? s.links.find(l => l.id === m.via) : undefined; const c = sqlOf === m.id ? compile(s, sem, metricQ(s, m)) : null;
      return <div key={m.id} className={'og-om-blk' + (bad ? ' og-sem-fan' : '')}><div className="og-om-blk-h"><h3>{m.name}</h3><span className="grow" /><Button onClick={() => setSqlOf(sqlOf === m.id ? '' : m.id)}>{sqlOf === m.id ? '收起 SQL' : '看 SQL'}</Button><Button onClick={() => setF(m)}>改</Button><Button onClick={() => edit(x => { x.metrics = x.metrics.filter(y => y.id !== m.id); })}>删除</Button></div>
        <div className="og-sem-big">{fmt(Math.round(shown.total * 10) / 10)}<small>{m.unit}</small></div>
        <div className="sub">{s.types.find(t => t.id === m.t)?.name} · {m.agg}{m.prop ? ' ' + m.prop : ''}{m.where ? ' · ' + m.where : ''}{ml ? ` · 沿「${ml.aName}」按${m.dims[0] || ''}分组` : ''}（样本）</div>
        {bad && r.naive && <div className="og-om-msg err">扇出：{r.risk!.why}。直接连接算出 {fmt(r.naive.total)}，按主键去重应为 {fmt(r.total)}。<Button onClick={() => edit(x => { const y = x.metrics.find(z => z.id === m.id); if (y) y.dedup = true; })}>改成按主键去重</Button></div>}
        {m.via && m.dedup && <div className="og-om-msg ok">已按主键去重：每个对象在每组里只算一次</div>}
        {shown.groups.length > 0 && <div className="og-sem-bars">{shown.groups.map(([k, v]) => <div key={k}><span>{k}</span><i style={{ width: (v / max * 100) + '%' }} /><b>{Math.round(v * 10) / 10}</b></div>)}</div>}
        {c && <><PlanView plan={c.plan} /><pre className="og-sem-sql">{c.sql || '—'}</pre>{c.errors.map(e => <div key={e} className="og-om-msg err">{e}</div>)}</>}</div>; })}</div>
    <div className="og-om-blk og-sem-editor"><div className="og-om-blk-h"><h3>{f.id ? '改指标' : '加指标'}</h3></div>
      <div className="og-om-two og-sem-form">
        <label>名称<input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="如 停机设备数" /></label>
        <label>对象类型<select value={f.t} onChange={e => setF({ ...f, t: e.target.value, prop: '', dims: [] })}>{s.types.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
        <label>聚合<select value={f.agg} onChange={e => setF({ ...f, agg: e.target.value as Metric['agg'] })}>{['计数', '求和', '平均', '最大', '最小'].map(a => <option key={a}>{a}</option>)}</select></label>
        <label>聚合哪个属性<select value={f.prop} disabled={f.agg === '计数'} onChange={e => setF({ ...f, prop: e.target.value })}><option value="">（计数不用选）</option>{ft?.props.map(p => <option key={p.id} value={p.name}>{p.name}</option>)}</select></label>
        <label>条件<small>属性 = 值</small><input value={f.where} onChange={e => setF({ ...f, where: e.target.value })} placeholder="如 状态 = 停机" /></label>
        <label>沿链接<small>按另一端的属性分组</small><select value={f.via || ''} onChange={e => setF({ ...f, via: e.target.value || undefined, dims: [], dedup: false })}><option value="">（不沿链接）</option>{fl.map(l => <option key={l.id} value={l.id}>{s.types.find(t => t.id === l.a)?.name} {l.aName} {s.types.find(t => t.id === l.b)?.name}</option>)}</select></label>
        <label>按什么分组<select value={f.dims[0] || ''} onChange={e => setF({ ...f, dims: e.target.value ? [e.target.value] : [] })}><option value="">（不分组）</option>{(vt || ft)?.props.filter(p => p.base === '枚举' || /产线|类型|班组|车间|名称/.test(p.name)).map(p => <option key={p.id}>{p.name}</option>)}</select></label>
        {fr?.risk && <div className="wide og-om-msg err">扇出体检：{fr.why}，{f.agg}会被放大。<label className="og-om-check"><input type="checkbox" checked={!!f.dedup} onChange={e => setF({ ...f, dedup: e.target.checked })} />按主键去重</label></div>}
        {fr && !fr.risk && <div className="wide og-om-msg ok">扇出体检：{fr.why}</div>}
        <label>单位<input value={f.unit} onChange={e => setF({ ...f, unit: e.target.value })} /></label>
      </div>
      <div className="og-sem-bar"><Button primary disabled={!f.name.trim() || (!!fr?.risk && !f.dedup)} onClick={() => { edit(x => { if (f.id) { const i = x.metrics.findIndex(y => y.id === f.id); x.metrics[i] = f; } else x.metrics.push({ ...f, id: 'k' + x.seq++ }); }); setF(blank); app.toast('已保存指标'); }}>保存</Button>{f.id && <Button onClick={() => setF(blank)}>新加一个</Button>}
        {fr?.risk && !f.dedup && <span className="sub">会扇出：勾上「按主键去重」才能保存</span>}</div></div>
    <div className="og-om-list-h"><h3>扇出体检</h3><em>{fan.filter(x => x.risk).length} 处会放大</em><span className="sub">每个指标 × 它的类型上的每条链接：按这条链接分组会不会把数字放大（照 Cube 和 MetricFlow 的连接检查）</span></div>
    <table className="og-om-table"><thead><tr><th>指标</th><th>沿链接</th><th>结论</th><th>原因</th></tr></thead>
      <tbody>{fan.map(x => <tr key={x.m.id + x.l} className={'static' + (x.used ? ' sel' : '')}><td><b>{x.m.name}</b>{x.used && <span className="sub"> · 正在用</span>}</td><td>{x.name}</td><td><Pill kind={x.risk ? 'bad' : 'ok'}>{x.risk ? '会放大' : '安全'}</Pill></td><td className="sub">{x.why}{x.used && x.m.dedup ? '；已按主键去重' : ''}</td></tr>)}</tbody></table>
  </div>;
}

// ---------- 语义查询 ----------
export function QueryPage() {
  const { o, s, sem, state } = useSem(); const app = useApp();
  const [q, setQ] = useState<SemQ>({ t: s.types[0]?.id || '', where: [], around: '', cols: [], limit: 20 });
  const [role, setRole] = useState(''); const [ask, setAsk] = useState('停机的压缩机有哪些'); const [res0, setRes0] = useState<AskResult | null>(null);
  const t = s.types.find(x => x.id === q.t); const m = sem.maps.find(x => x.t === q.t);
  const c = useMemo(() => compile(s, sem, q, role), [s, sem, q, role]); const res = useMemo(() => runQuery(o, s, sem, q, role), [o, s, sem, q, role]);
  const links = s.links.filter(l => l.a === q.t || l.b === q.t);
  const usedCand = !!m && [...q.where.map(x => x.prop), ...q.cols].some(pid => m.props.find(p => p.prop === pid)?.state === '候选');
  const linkCand = !!q.around && sem.links.find(l => l.link === q.around)?.state === '候选';
  const doAsk = () => { const r = askQ(o, ask, s, sem, role); if (!r) { app.toast('没听懂：在业务词典里加上这个说法，或说出类型名'); return; } setQ(r.q); setRes0(r); };
  const groups = useMemo(() => { if (!q.agg) return []; const mm: Metric = { id: '', name: '', t: q.t, agg: q.agg.fn, prop: '', where: '', dims: (q.group || []).map(g => { const ot = q.around ? s.types.find(x => x.id === (s.links.find(l => l.id === q.around)?.a === q.t ? s.links.find(l => l.id === q.around)?.b : s.links.find(l => l.id === q.around)?.a)) : t; return (g.startsWith('b:') ? ot : t)?.props.find(p => p.id === g.replace(/^b:/, ''))?.name || ''; }), unit: '', desc: '', via: q.around || undefined, dedup: true };
    const r = evalMetric(o, s, sem, mm, res.rows.length ? runQuery(o, s, sem, { ...q, limit: 1e6 }, role).rows : []); return [['合计', r.total] as [string, number], ...r.groups]; }, [q, o, s, sem, role, res, t]);
  return <div>
    <div className="og-om-list-h"><h2>语义查询</h2><span className="sub">按本体的名字查。所有读（对象查询、指标、派生属性、问数）都先编译成同一种查询计划，试编译通过再出 SQL</span></div>
    <div className="og-sem-ask"><input aria-label="用业务的话问" value={ask} onChange={e => setAsk(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') doAsk(); }} placeholder="用业务的话问，如 停机的压缩机有哪些、趴窝的设备、每条产线有几台高风险设备、11月3日当时三号机是什么状态" /><Button primary onClick={doAsk}>翻译成查询</Button></div>
    <div className="og-om-chips og-sem-examples">{['趴窝的设备有哪些', '三号机现在什么状态', '每种工单类型针对多少台设备', '11月3日当时三号机是什么状态', '11月3日那天系统里三号机是什么状态'].map(x => <button key={x} type="button" className="og-om-gchip" onClick={() => setAsk(x)}>{x}</button>)}</div>
    {res0 && <div className="og-sem-three">
      <div><h4>① 模型输出的查询 JSON</h4><pre className="og-sem-sql">{JSON.stringify(res0.json, null, 1)}</pre></div>
      <div><h4>② 值链接</h4><ul className="og-sem-notes">{res0.notes.map(n => <li key={n}>{n}</li>)}{res0.dropped.map(n => <li key={n} className="bad">{n}</li>)}</ul></div>
      <div><h4>③ 试编译</h4>{res0.compiled.errors.length ? <>{res0.compiled.errors.map(e => <div key={e} className="og-om-msg err">{e}</div>)}<div className="sub">可用属性：{res0.compiled.avail.join('、')}</div></> : <div className="og-om-msg ok">通过：{res0.compiled.plan.length} 步计划，{res0.compiled.problems.length ? res0.compiled.problems.length + ' 个提醒' : '没有问题'}</div>}</div>
    </div>}
    <div className="og-sem-qb">
      <label>查什么<select value={q.t} onChange={e => setQ({ t: e.target.value, where: [], around: '', cols: [], limit: q.limit })}>{s.types.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
      <div className="og-sem-conds"><b>条件</b>{q.where.map((x, i) => <div key={i} className="og-sem-cond">
        <select aria-label="条件属性" value={x.prop} onChange={e => setQ({ ...q, where: q.where.map((y, j) => j === i ? { ...y, prop: e.target.value } : y) })}>{t?.props.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <select aria-label="比较" value={x.op} onChange={e => setQ({ ...q, where: q.where.map((y, j) => j === i ? { ...y, op: e.target.value as Cond['op'] } : y) })}>{['=', '≠', '包含', '>', '<'].map(y => <option key={y}>{y}</option>)}</select>
        <input aria-label="值" value={x.val} onChange={e => setQ({ ...q, where: q.where.map((y, j) => j === i ? { ...y, val: e.target.value } : y) })} />
        <button type="button" className="og-om-x" aria-label="去掉条件" onClick={() => setQ({ ...q, where: q.where.filter((_, j) => j !== i) })}>×</button></div>)}
        <button type="button" className="og-om-link" onClick={() => t && setQ({ ...q, where: [...q.where, { prop: t.props[0].id, op: '=', val: '' }] })}>+ 加条件</button></div>
      <label>沿链接带出<select value={q.around} onChange={e => setQ({ ...q, around: e.target.value, group: (q.group || []).filter(g => !g.startsWith('b:')) })}><option value="">（不带）</option>{links.map(l => <option key={l.id} value={l.id}>{l.a === q.t ? l.aName : l.bName} → {s.types.find(x => x.id === (l.a === q.t ? l.b : l.a))?.name}</option>)}</select></label>
      <label>用谁的身份看<select value={role} onChange={e => setRole(e.target.value)}>{ROLES.map(r => <option key={r} value={r}>{r || '管理员（不限）'}</option>)}</select></label>
      <label>当时<small>按业务时间回看</small><input type="date" aria-label="当时" value={q.asOf || ''} onChange={e => setQ({ ...q, asOf: e.target.value || undefined, known: undefined })} /></label>
    </div>
    <div className="og-om-list-h"><h3>查询计划</h3><span className="sub">统一编译器先建计划，再出 SQL</span></div>
    <PlanView plan={c.plan} />
    <div className="og-sem-two">
      <div><div className="og-om-list-h"><h3>下推到中台的 SQL</h3>{m && <Pill kind={m.mode === '物化' ? 'info' : 'gray'}>{m.mode}</Pill>}</div>
        <pre className="og-sem-sql" aria-label="下推到中台的 SQL">{c.sql || '—'}</pre>{c.errors.map(p => <div key={p} className="og-om-msg err">{p}</div>)}{c.problems.map(p => <div key={p} className="og-om-msg warn">{p}</div>)}</div>
      <div><div className="og-om-list-h"><h3>结果说明</h3></div>
        <dl className="og-om-kv"><div><dt>本体版本</dt><dd>主干 v{state.om?.[o.id]?.ver || 1} · {sem.vers?.[0]?.semver || '1.0.0'}（映射按此版本）</dd></div><div><dt>来源表</dt><dd><code>{m?.table || '—'}</code></dd></div>
          <div><dt>身份</dt><dd>{role || '管理员'}{res.masked.length > 0 && `：${res.masked.length} 个属性打码`}{res.hidden > 0 && `，${res.hidden} 个对象看不到`}</dd></div>
          {q.asOf && <div><dt>时点</dt><dd>业务时间 {q.asOf}{q.known ? `，只用 ${q.known} 那天系统里已有的` : '，用现在知道的'}</dd></div>}
          <div><dt>状态</dt><dd>{usedCand || linkCand ? <Pill kind="warn">可能不准：用到了候选映射</Pill> : <Pill kind="ok">就绪</Pill>}</dd></div>
          <div><dt>结果</dt><dd>{fmt(res.total)} 个（样本）</dd></div></dl></div></div>
    {q.agg ? <table className="og-om-table og-sem-agg"><thead><tr><th>分组</th><th>{q.agg.fn}</th></tr></thead><tbody>{groups.map(([k, v]) => <tr key={k} className="static"><td>{k}</td><td>{fmt(Math.round(v * 10) / 10)}</td></tr>)}</tbody></table>
      : t && <ObjTable t={t.id} rows={res.rows} />}
  </div>;
}

// ---------- 权限 ----------
export function Policies() {
  const { o, s, sem, edit } = useSem(); const app = useApp();
  const blank: Policy = { id: '', role: '外包人员', scope: 'type', t: s.types[0]?.id || '', prop: '', effect: '允许', cond: '', note: '' };
  const [f, setF] = useState<Policy>(blank); const [role, setRole] = useState('外包人员'); const ft = s.types.find(x => x.id === f.t);
  return <div>
    <div className="og-om-list-h"><h2>权限</h2><em>{sem.policies.length}</em><span className="sub">按角色管对象（行）和属性（列）。拒绝优先；属性被拒绝时值打码；条件只能写「属性 = 值」，不能写 SQL</span></div>
    <table className="og-om-table"><thead><tr><th>角色</th><th>范围</th><th>允许 / 拒绝</th><th>条件</th><th>说明</th><th /></tr></thead>
      <tbody>{sem.policies.map(p => <tr key={p.id} onClick={() => setF(p)} className={f.id === p.id ? 'sel' : ''}><td><b>{p.role}</b></td><td>{s.types.find(t => t.id === p.t)?.name}{p.scope === 'prop' ? '.' + p.prop : '（对象）'}</td>
        <td><Pill kind={p.effect === '允许' ? 'ok' : 'bad'}>{p.effect}</Pill></td><td>{p.cond || '—'}</td><td className="sub">{p.note}</td><td onClick={e => e.stopPropagation()}><Button onClick={() => edit(x => { x.policies = x.policies.filter(y => y.id !== p.id); })}>删除</Button></td></tr>)}</tbody></table>
    <div className="og-om-blk og-sem-editor"><div className="og-om-blk-h"><h3>{f.id ? '改规则' : '加规则'}</h3></div>
      <div className="og-om-two og-sem-form">
        <label>角色<input value={f.role} onChange={e => setF({ ...f, role: e.target.value })} /></label>
        <label>类型<select value={f.t} onChange={e => setF({ ...f, t: e.target.value, prop: '' })}>{s.types.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
        <label>范围<select value={f.scope} onChange={e => setF({ ...f, scope: e.target.value as Policy['scope'] })}><option value="type">整个对象（行）</option><option value="prop">一个属性（列）</option></select></label>
        {f.scope === 'prop' && <label>属性<select value={f.prop} onChange={e => setF({ ...f, prop: e.target.value })}><option value="">（选一个）</option>{ft?.props.map(p => <option key={p.id}>{p.name}</option>)}</select></label>}
        <label>允许 / 拒绝<select value={f.effect} onChange={e => setF({ ...f, effect: e.target.value as Policy['effect'] })}><option>允许</option><option>拒绝</option></select></label>
        {f.scope === 'type' && <label>条件<small>只看满足条件的对象，如 类型 = 保养</small><input value={f.cond} onChange={e => setF({ ...f, cond: e.target.value })} /></label>}
        <label className="wide">说明<input value={f.note} onChange={e => setF({ ...f, note: e.target.value })} /></label>
      </div>
      <div className="og-sem-bar"><Button primary disabled={!f.role.trim() || (f.scope === 'prop' && !f.prop)} onClick={() => { edit(x => { if (f.id) { const i = x.policies.findIndex(y => y.id === f.id); x.policies[i] = f; } else x.policies.push({ ...f, id: 'r' + x.seq++ }); }); setF(blank); app.toast('已保存规则'); }}>保存</Button></div></div>
    <div className="og-om-list-h"><h3>按角色预览</h3><select aria-label="预览角色" value={role} onChange={e => setRole(e.target.value)}>{[...new Set(['外包人员', '车间主任', ...sem.policies.map(p => p.role)])].map(r => <option key={r}>{r}</option>)}</select></div>
    <table className="og-om-table"><thead><tr><th>类型</th><th>能看到的对象</th><th>打码的属性</th></tr></thead>
      <tbody>{s.types.map(t => { const pr = project(s, sem, role, t.id); const all = objects(o, s, sem, t.id); const n = all.filter(pr.rowOk).length;
        return <tr key={t.id} className="static"><td>{t.name}</td><td>{pr.denyType ? <Pill kind="bad">看不到</Pill> : `${n} / ${all.length}`}</td><td>{pr.masked.map(id => t.props.find(p => p.id === id)?.name).join('、') || '—'}</td></tr>; })}</tbody></table>
  </div>;
}

// ---------- 接口与导出 ----------
const download = (name: string, text: string, type = 'text/plain') => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
export function ApiPage() {
  const { o, s, sem } = useSem();
  const yaml = mappingYaml(s, sem);
  const onto = JSON.stringify({ apiVersion: 'onto/v1', name: o.name, objectTypes: s.types.map(t => ({ apiName: t.api, displayName: t.name, description: t.desc, aliases: t.aliases, primaryKey: t.props.find(p => p.id === t.pk)?.api, titleProperty: t.props.find(p => p.id === t.title)?.api,
    properties: t.props.map(p => ({ apiName: p.api, displayName: p.name, baseType: p.base, unit: p.unit || undefined, valueType: p.vt || undefined })) })),
    linkTypes: s.links.map(l => ({ from: s.types.find(t => t.id === l.a)?.api, to: s.types.find(t => t.id === l.b)?.api, name: l.aName, reverseName: l.bName, cardinality: l.card })),
    actionTypes: s.actions.map(a => ({ apiName: a.api, displayName: a.name, parameters: a.params, rules: a.rules.map(r => ({ op: r.op, objectType: s.types.find(t => t.id === r.type)?.api })) })) }, null, 2);
  const ts = s.types.slice(0, 2).map(t => `// ${t.name}\nconst ${t.api.replace(/^\w/, c => c.toLowerCase())}s = await client(${t.api}).where({ ${t.props.find(p => p.base === '枚举')?.api || t.props[0].api}: { $eq: '…' } }).fetchPage({ pageSize: 50 });`).join('\n\n');
  const api: [string, string, string][] = [
    ['GET', '/semantic/v1/ontologies/{id}/objects/{type}?where=&select=&pageToken=', '按本体的名字查对象；带权限投影，返回结果说明（版本、来源、状态）'],
    ['POST', '/semantic/v1/ontologies/{id}/query', '语义查询：类型、条件、沿链接、列；返回下推 SQL 和结果'],
    ['POST', '/semantic/v1/ontologies/{id}/actions/{action}/apply', '执行动作：校验参数和权限，写编辑记录，返回编辑编号'],
    ['GET', '/semantic/v1/ontologies/{id}/edits?since=', '编辑记录增量；下游同步用'],
    ['GET', '/semantic/v1/ontologies/{id}/materializations/{type}', '合并表（源数据 + 编辑）的位置和版本'],
    ['POST', '/semantic/v1/hooks/datahub/schema-changed', '数据中台回调：表结构变了，生成结构迁移单'],
    ['POST', '/semantic/v1/hooks/datahub/data-changed', '数据中台回调：数据更新了，触发增量同步'],
    ['POST', '/semantic/v1/ontologies/{id}/migrations/{mig}:dryRun | :shadow | :switch | :rollback', '结构迁移的四步'],
  ];
  return <div>
    <div className="og-om-list-h"><h2>接口与导出</h2><span className="sub">给数据中台和下游应用：本体和映射分两份文件（照 Apache Ossie），接口按本体的名字，不暴露表名</span></div>
    <div className="og-sem-bar"><Button onClick={() => download(`${o.name}-映射.yaml`, yaml)}><Download size={14} />下载映射 YAML</Button><Button onClick={() => download(`${o.name}-本体.json`, onto, 'application/json')}><Download size={14} />下载本体 JSON</Button></div>
    <div className="og-sem-two"><div><div className="og-om-list-h"><h3>映射（mapping.yaml）</h3></div><pre className="og-sem-sql tall">{yaml}</pre></div>
      <div><div className="og-om-list-h"><h3>本体（ontology.json）</h3></div><pre className="og-sem-sql tall">{onto}</pre></div></div>
    <div className="og-om-list-h"><h3>接口</h3><span className="sub">规划，后端还没实现</span></div>
    <table className="og-om-table"><tbody>{api.map(([m, p, d]) => <tr key={p} className="static"><td><Pill kind={m === 'GET' ? 'info' : 'ok'}>{m}</Pill></td><td><code>{p}</code></td><td className="sub">{d}</td></tr>)}</tbody></table>
    <div className="og-om-list-h"><h3>前端调用（照 OSDK 的写法）</h3></div><pre className="og-sem-sql">{ts}</pre>
  </div>;
}
