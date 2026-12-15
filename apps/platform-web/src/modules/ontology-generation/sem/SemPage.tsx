/* 语义层页：夹在数据中台的表和本体之间。左栏：概览、映射、同步与索引、编辑与写回、结构迁移、业务词典、指标、语义查询、权限、接口与导出。
   当前子页记在网址参数 sem 里：home、maps、map:<类型>、sync、edits、wb、migs、mig:<编号>、impact、time、terms、metrics、query、policies、api。 */
import { useState, type ReactNode } from 'react';
import { ArrowRight, BookA, Boxes, Database, FileCode2, GitCompare, History, KeyRound, Layers3, ListTree, PenLine, RefreshCw, Search, Send, Sigma, TableProperties, Waypoints } from 'lucide-react';
import { useApp } from '../../../context';
import { Button } from '../../../ui';
import { PageHead } from '../PageHead';
import { Pill } from '../bits';
import { fmt } from '../api';
import { useSem } from './use';
import { objects, paramProp, runAction, sourceUpdate, stamp, tableByName, sourceOf, editProp, today } from './model';
import { linkName, minOf, recheck } from './innov';
import { AlertList, ImpactPage, Spark, TimePage, WritebackPage } from './SemInnov';
import { STAGES, type MapState, type Policy0, type SemState, type TypeMap } from './types';
import { Migs, MigPage, Terms, Metrics, QueryPage, Policies, ApiPage } from './SemMore';
import { ObjTable } from './ObjTable';
import '../om/om.css';
import './sem.css';

export type SemGo = (page: string, extra?: Record<string, string>) => void;
const NAV: [string, string, typeof Layers3][] = [['home', '概览', Layers3], ['maps', '映射', TableProperties], ['sync', '同步与索引', RefreshCw], ['edits', '编辑与写回', PenLine], ['wb', '写回与回流', Send], ['migs', '结构迁移', GitCompare],
  ['impact', '影响图', Waypoints], ['time', '时间线', History], ['terms', '业务词典', BookA], ['metrics', '指标', Sigma], ['query', '语义查询', Search], ['policies', '权限', KeyRound], ['api', '接口与导出', FileCode2]];
export const STATE_KIND: Record<MapState, 'ok' | 'warn' | 'gray'> = { 已确认: 'ok', 候选: 'warn', 已驳回: 'gray' };

export function SemPage() {
  const app = useApp(); const { o, sem } = useSem();
  const page = app.params.get('sem') || 'home';
  const go: SemGo = (p, extra = {}) => app.query({ sem: p, ...extra });
  const cand = sem.maps.reduce((n, m) => n + m.props.filter(p => p.state === '候选').length, 0) + sem.links.filter(l => l.state === '候选').length;
  const openMigs = sem.migs.filter(m => m.state !== '已切换' && m.state !== '已撤回').length;
  let body: ReactNode;
  if (page.startsWith('map:')) body = <MapPage t={page.slice(4)} go={go} />;
  else if (page.startsWith('mig:')) body = <MigPage id={page.slice(4)} go={go} />;
  else if (page === 'maps') body = <Maps go={go} />;
  else if (page === 'sync') body = <Sync go={go} />;
  else if (page === 'edits') body = <Edits go={go} />;
  else if (page === 'migs') body = <Migs go={go} />;
  else if (page === 'wb') body = <WritebackPage />;
  else if (page === 'impact') body = <ImpactPage />;
  else if (page === 'time') body = <TimePage />;
  else if (page === 'terms') body = <Terms />;
  else if (page === 'metrics') body = <Metrics />;
  else if (page === 'query') body = <QueryPage />;
  else if (page === 'policies') body = <Policies />;
  else if (page === 'api') body = <ApiPage />;
  else body = <Home go={go} />;
  const on = (k: string) => page === k || (k === 'maps' && page.startsWith('map:')) || (k === 'migs' && page.startsWith('mig:'));
  return <div className="og-page og-om-page og-sem">
    <PageHead icon="Layers3" title="语义层" desc={`${o.name} · 夹在数据中台的表和本体之间：映射、同步、编辑、迁移、词典、指标、查询、权限`} />
    <section className="og-card og-om">
      <div className="og-om-body">
        <nav className="og-om-nav" aria-label="语义层导航">
          {NAV.map(([k, n, I]) => <button key={k} type="button" className={on(k) ? 'on' : ''} onClick={() => go(k)}><I size={15} strokeWidth={1.7} /><span>{n}</span>
            {k === 'maps' && cand > 0 && <i className="num og-om-warn" title="待确认的映射">{cand}</i>}
            {k === 'edits' && sem.edits.length > 0 && <i className="num">{sem.edits.length}</i>}
            {k === 'migs' && openMigs > 0 && <i className="num og-om-warn">{openMigs}</i>}
            {k === 'wb' && (sem.outbox || []).some(x => x.state === '失败') && <i className="num og-om-warn">{(sem.outbox || []).filter(x => x.state === '失败').length}</i>}</button>)}
        </nav>
        <div className="og-om-main">{body}</div>
      </div>
    </section>
  </div>;
}

// ---------- 概览 ----------
function Home({ go }: { go: SemGo }) {
  const { o, s, sem, state } = useSem(); const app = useApp();
  const objs = objects(o, s, sem); const tables = new Set(sem.maps.map(m => m.table));
  const srcs = new Set(sem.maps.map(m => sourceOf(m.table)?.name).filter(Boolean));
  const cand = sem.maps.flatMap(m => m.props).filter(p => p.state === '候选').length;
  const virt = sem.maps.filter(m => m.mode === '虚拟').length; const fail = sem.jobs.filter(j => j.state === '失败').length;
  const pages = Object.values(state.ws.apps || {}).length;
  const layers: [string, string, ReactNode, string, typeof Database][] = [
    ['数据中台', `${srcs.size} 个数据源 · ${tables.size} 张表`, '只读；语义层不改源表', 'maps', Database],
    ['映射', `${sem.maps.length} 个类型 · ${sem.links.length} 条链接`, cand ? <b className="warn">{cand} 处待确认</b> : '全部已确认', 'maps', ListTree],
    ['对象存储', `${fmt(objs.length)} 个对象（样本）`, `${virt} 个类型虚拟映射${fail ? ` · ${fail} 个同步失败` : ''}`, 'sync', Boxes],
    ['编辑记录', `${sem.edits.filter(e => e.state === '生效').length} 条生效`, '读的时候盖在源数据上', 'edits', PenLine],
    ['本体', `${s.types.length} 类型 · ${s.links.length} 链接 · ${s.actions.length} 动作`, '本体管理的主干', '@本体管理', Layers3],
    ['应用与 AI', `${pages} 个演示页 · ${sem.terms.length} 个词条`, '只认本体，不直接查表', 'terms', Search],
  ];
  const cases: [string, string, string][] = [
    ['数据中台的数据变了', '同步任务算出变更（超过 80% 改全量），和编辑合并后建索引，索引就绪才上线。和编辑冲突时按类型的冲突策略处理。', 'sync'],
    ['用户改了数据（动作、表格里改）', '写进编辑记录，不改源表。读对象时盖在源数据上；需要给下游用时，另出一张「源数据 + 编辑」的合并表。', 'edits'],
    ['本体结构改了（本体管理保存或合并）', '先出新版本；改主键、改类型、删有编辑的属性这类破坏性改动，要先选好怎么处理已有的编辑，再试运行、影子执行、切换。', 'migs'],
    ['源表的列变了（中台回调）', '在映射上生成迁移单：试运行看影响，影子执行，校验通过再切换，可以撤回；切换后本体才跟着改。', 'migs'],
  ];
  return <div className="og-sem-home">
    <div className="og-om-sec-h"><h2>这一层在哪</h2><span className="sub">点每一层进去看</span></div>
    <div className="og-sem-layers">{layers.map(([n, a, b, to, I], i) => <div key={n} className="og-sem-lwrap">
      <button type="button" className={'og-sem-layer' + (i === 1 || i === 2 || i === 3 ? ' mid' : '')} onClick={() => to.startsWith('@') ? app.query({ tab: to.slice(1), sem: '' }) : go(to)}>
        <I size={18} strokeWidth={1.7} /><b>{n}</b><span>{a}</span><small>{b}</small></button>
      {i < layers.length - 1 && <ArrowRight size={16} className="og-sem-arrow" />}</div>)}</div>
    <p className="og-sem-brace">语义层 = 映射 + 对象存储 + 编辑记录。往下接数据中台，往上给本体、应用和 AI 用。</p>
    <div className="og-om-sec-h"><h2>改动先到哪一层</h2><span className="sub">照 Foundry 的做法：数据不直接改本体，也不改源表</span></div>
    <table className="og-om-table"><thead><tr><th style={{ width: 210 }}>发生了什么</th><th>语义层怎么做</th><th /></tr></thead>
      <tbody>{cases.map(([a, b, to]) => <tr key={a} onClick={() => go(to)}><td><b>{a}</b></td><td>{b}</td><td><ArrowRight size={14} /></td></tr>)}</tbody></table>
    <div className="og-om-sec-h"><h2>比 Foundry 多做的</h2><span className="sub">见《语义层创新方案》</span></div>
    <div className="og-sem-innov">{INNOV.map(([n, d, to]) => <button key={n} type="button" onClick={() => to.startsWith('@') ? app.query({ tab: to.slice(1), sem: '' }) : go(to)}><b>{n}</b><span>{d}</span></button>)}</div>
    <div className="og-om-sec-h"><h2>要处理的事</h2></div>
    <AlertList alerts={(sem.alerts || []).filter(a => a.level !== 'ok')} go={go} />
    <ul className="og-om-issues">{todo(sem).map((t, i) => <li key={i}><Pill kind={t[0]}>{t[0] === 'bad' ? '错误' : '待办'}</Pill><span>{t[1]}</span><Button onClick={() => go(t[2])}>去处理</Button></li>)}
      {!todo(sem).length && <li><Pill kind="ok">正常</Pill><span>映射都已确认，没有失败的同步，也没有待处理的迁移。</span></li>}</ul>
  </div>;
}
const INNOV: [string, string, string][] = [
  ['影响图 + 自动版本号', '改列、属性、链接之前，先算会波及哪些指标、动作、演示页部件和 AI 工具；版本号按改动自动定', 'impact'],
  ['活的置信度', '每次同步重算链接的包含率；低于契约自动降回候选并告警', 'sync'],
  ['迁移影子对比', '影子期用同一批查询比新旧两个版本的结果', 'migs'],
  ['编辑回流', '人反复做的同一种修正，变成给中台的数据质量问题或映射修正', 'wb'],
  ['扇出体检', '指标沿链接分组会不会把数字放大，保存时就拦下', 'metrics'],
  ['设计规范检查', 'ETL 字段、版本标记列、按部门拆类型、没人用的类型：本体管理的健康问题里', '@本体管理'],
  ['双时间', '业务生效时间 + 系统记录时间：问「当时」和「那天系统里看到的」', 'time'],
  ['统一编译器', '查询、指标、派生属性都先建计划再出 SQL；试编译拦下问题', 'query'],
  ['中文问数三件套', '模型只出查询 JSON；值链接把俗称对到真实取值；试编译', 'query'],
  ['可逆才可回写', '动作声明写回；只有直接映射的列能写回；可靠投递', 'wb'],
];
function todo(sem: SemState): ['bad' | 'warn', string, string][] {
  const out: ['bad' | 'warn', string, string][] = [];
  sem.maps.forEach(m => { const n = m.props.filter(p => p.state === '候选').length; if (n) out.push(['warn', `${m.table}：${n} 个属性映射是候选，要人确认`, 'map:' + m.t]); });
  sem.links.filter(l => l.state === '候选').forEach(l => out.push(['warn', `链接「${l.name}」的连接条件是推断的（覆盖率 ${l.coverage != null ? Math.round(l.coverage * 100) + '%' : '未知'}）`, 'maps']));
  sem.jobs.filter(j => j.state === '失败').forEach(j => out.push(['bad', `同步失败：${j.note}`, 'sync']));
  sem.migs.filter(m => m.state !== '已切换' && m.state !== '已撤回').forEach(m => out.push(['warn', `结构迁移「${m.title}」${m.state}`, 'mig:' + m.id]));
  return out;
}

// ---------- 映射 ----------
function Maps({ go }: { go: SemGo }) {
  const { s, sem, edit } = useSem(); const app = useApp();
  const tName = (id: string) => s.types.find(t => t.id === id)?.name || id;
  return <div>
    <div className="og-om-list-h"><h2>对象类型的映射</h2><em>{sem.maps.length}</em><span className="sub">每个类型对应中台的一张表；属性对应列或表达式</span></div>
    <table className="og-om-table"><thead><tr><th>对象类型</th><th>来源表</th><th>模式</th><th>主键列</th><th>属性映射</th><th>冲突策略</th></tr></thead>
      <tbody>{sem.maps.map(m => { const c = m.props.filter(p => p.state === '候选').length; const own = m.props.filter(p => p.own === '本体').length;
        return <tr key={m.t} onClick={() => go('map:' + m.t)}><td><b>{tName(m.t)}</b></td><td><code>{m.table}</code><div className="sub">{sourceOf(m.table)?.name}</div></td>
          <td><Pill kind={m.mode === '物化' ? 'info' : 'gray'}>{m.mode}</Pill></td><td><code>{m.pk}</code></td>
          <td>{m.props.length - c} 已确认{c > 0 && <Pill kind="warn">{c} 候选</Pill>}{own > 0 && <span className="sub"> · {own} 个本体自有</span>}{m.derived.length > 0 && <span className="sub"> · {m.derived.length} 个派生</span>}</td><td>{m.policy}</td></tr>; })}</tbody></table>
    {s.types.some(t => !t.ds) && <p className="sub">没有数据集的类型（{s.types.filter(t => !t.ds).map(t => t.name).join('、')}）没有映射：它们的对象全部来自编辑。</p>}
    <div className="og-om-list-h"><h2>链接的连接条件</h2><em>{sem.links.length}</em><span className="sub">a 是起点表，b 是终点表</span></div>
    <table className="og-om-table og-sem-links"><thead><tr><th>链接</th><th>中文句子</th><th>连接条件</th><th>包含率</th><th>走势 · 契约</th><th>状态</th><th /></tr></thead>
      <tbody>{sem.links.map(l => <tr key={l.link} className="static"><td><b>{tName(l.a)}</b> → {l.name} → <b>{tName(l.b)}</b></td>
        <td><input className="og-sem-expr" aria-label={'句子 ' + l.name} value={l.tpl ?? `{${tName(l.a)}} ${l.name} {${tName(l.b)}}`} onChange={e => edit(x => { const y = x.links.find(z => z.link === l.link); if (y) y.tpl = e.target.value; })} /></td>
        <td><input className="og-sem-expr" aria-label={'连接条件 ' + l.name} value={l.on} placeholder="如 a.equip_id = b.equip_id" onChange={e => edit(x => { const y = x.links.find(z => z.link === l.link); if (y) y.on = e.target.value; })} /></td>
        <td>{l.coverage != null ? Math.round(l.coverage * 100) + '%' : '—'}</td><td><Spark hist={l.hist} min={minOf(l)} /><div className="sub">≥ {Math.round(minOf(l) * 100)}%</div></td><td><Pill kind={STATE_KIND[l.state]}>{l.state}</Pill>{l.auto && <div className="sub">同步时自动降级</div>}</td>
        <td className="og-sem-acts">{l.state !== '已确认' && <Button onClick={() => { edit(x => { const y = x.links.find(z => z.link === l.link); if (y) y.state = '已确认'; }); app.toast('已确认连接条件'); }}>确认</Button>}
          {l.state === '候选' && <Button onClick={() => edit(x => { const y = x.links.find(z => z.link === l.link); if (y) y.state = '已驳回'; })}>驳回</Button>}</td></tr>)}</tbody></table>
  </div>;
}

function MapPage({ t, go }: { t: string; go: SemGo }) {
  const { o, s, sem, edit } = useSem(); const app = useApp();
  const m = sem.maps.find(x => x.t === t); const type = s.types.find(x => x.id === t);
  const [dname, setDname] = useState(''); const [dexpr, setDexpr] = useState('');
  if (!m || !type) return <p className="sub">这个类型没有映射。<Button onClick={() => go('maps')}>回到映射</Button></p>;
  const tb = tableByName(m.table); const set = (fn: (x: TypeMap) => void) => edit(x => { const y = x.maps.find(z => z.t === t); if (y) fn(y); });
  const used = new Set(m.props.map(p => p.expr)); const unused = tb?.cols.filter(c => !used.has(c[0])) || [];
  const rows = objects(o, s, sem, t).slice(0, 6);
  const links = s.links.filter(l => l.b === t).map(l => ({ l, a: s.types.find(x => x.id === l.a)?.name }));
  return <div>
    <div className="og-om-th"><div className="grow"><h2>{type.name} ← <code>{m.table}</code></h2><div className="sub">{sourceOf(m.table)?.name} · {fmt(tb?.rows || 0)} 行 · {tb?.cn}</div></div><Button onClick={() => go('maps')}>回到映射</Button></div>
    <div className="og-om-two og-sem-form">
      <label>模式<select value={m.mode} onChange={e => set(x => { x.mode = e.target.value as TypeMap['mode']; })}><option value="物化">物化：建索引，查得快</option><option value="虚拟">虚拟：不建索引，查询时下推到中台</option></select></label>
      <label>主键列<select value={m.pk} onChange={e => set(x => { x.pk = e.target.value; })}>{tb?.cols.map(c => <option key={c[0]} value={c[0]}>{c[0]}（{c[2]}）</option>)}</select></label>
      <label>冲突策略<select value={m.policy} onChange={e => set(x => { x.policy = e.target.value as Policy0; })}><option value="编辑优先">编辑优先：用户编辑一直盖在源数据上</option><option value="时间新的优先">时间新的优先：源数据更新得晚就以源数据为准</option></select></label>
      <label>时间戳列<small>时间新的优先要用</small><select value={m.tsCol} onChange={e => set(x => { x.tsCol = e.target.value; })}><option value="">（没有）</option>{tb?.cols.map(c => <option key={c[0]} value={c[0]}>{c[0]}</option>)}</select></label>
      <label className="wide">过滤条件<small>只把满足条件的行建成对象，例如 status &lt;&gt; '报废'</small><input value={m.where} onChange={e => set(x => { x.where = e.target.value; })} placeholder="（不过滤）" /></label>
    </div>
    {m.policy === '时间新的优先' && !m.tsCol && <p className="og-om-msg warn">时间新的优先要选一个时间戳列，否则按编辑优先处理。</p>}
    <div className="og-om-list-h"><h3>属性映射</h3><em>{m.props.length}</em><span className="sub">源表：从列取值；本体：中台没有这一列，值只来自编辑；派生：读的时候算</span></div>
    <table className="og-om-table og-sem-maptable"><thead><tr><th>属性</th><th>归属</th><th>列或表达式</th><th>依据</th><th>置信度</th><th>状态</th><th /></tr></thead>
      <tbody>{m.props.map(pm => { const p = type.props.find(x => x.id === pm.prop); if (!p) return null;
        const bad = pm.own === '源表' && pm.expr && /^[a-z_][a-z0-9_]*$/i.test(pm.expr) && !tb?.cols.some(c => c[0] === pm.expr);
        return <tr key={pm.prop} className="static"><td><b>{p.name}</b>{p.id === type.pk && <em className="og-om-tag pk">主键</em>}{p.id === type.title && <em className="og-om-tag tt">标题</em>}<div className="sub">{p.base}</div></td>
          <td><select aria-label={p.name + ' 归属'} value={pm.own} onChange={e => set(x => { const y = x.props.find(z => z.prop === pm.prop); if (y) y.own = e.target.value as typeof pm.own; })}><option>源表</option><option>本体</option></select></td>
          <td><input className="og-sem-expr" aria-label={p.name + ' 表达式'} disabled={pm.own !== '源表'} value={pm.expr} placeholder={pm.own === '本体' ? '（值来自编辑）' : '列名或表达式'} onChange={e => set(x => { const y = x.props.find(z => z.prop === pm.prop); if (y) { y.expr = e.target.value; y.state = '已确认'; y.how = '人工修改'; y.conf = 1; } })} />
            {bad && <div className="og-om-msg err">表里没有列 {pm.expr}</div>}</td>
          <td className="sub">{pm.how}</td><td>{pm.conf != null ? Math.round(pm.conf * 100) + '%' : '—'}</td><td><Pill kind={STATE_KIND[pm.state]}>{pm.state}</Pill></td>
          <td className="og-sem-acts">{pm.state === '候选' && <><Button onClick={() => set(x => { const y = x.props.find(z => z.prop === pm.prop); if (y) y.state = '已确认'; })}>确认</Button><Button onClick={() => set(x => { const y = x.props.find(z => z.prop === pm.prop); if (y) y.state = '已驳回'; })}>驳回</Button></>}</td></tr>; })}
        {m.derived.map(d => <tr key={d.prop} className="static"><td><b>{d.name}</b><div className="sub">数字</div></td><td><Pill kind="info">派生</Pill></td><td><code>{d.expr}</code></td><td className="sub">{d.how}</td><td>—</td><td><Pill kind="ok">已确认</Pill></td>
          <td><Button onClick={() => set(x => { x.derived = x.derived.filter(z => z.prop !== d.prop); })}>删除</Button></td></tr>)}</tbody></table>
    <div className="og-sem-inline">
      <b>加派生属性</b><input aria-label="派生属性名称" placeholder="名称，如 工单数" value={dname} onChange={e => setDname(e.target.value)} />
      <select aria-label="派生规则" value={dexpr} onChange={e => setDexpr(e.target.value)}><option value="">数一数关联的…</option>{links.map(({ l, a }) => <option key={l.id} value={`计数 ${a}.${l.aName}`}>计数 {a}（{l.aName}）</option>)}</select>
      <Button disabled={!dname.trim() || !dexpr} onClick={() => { set(x => { x.derived.push({ prop: 'd:' + Date.now().toString(36), name: dname.trim(), expr: dexpr, state: '已确认', how: '读的时候数关联的对象', conf: null, own: '派生' }); }); setDname(''); setDexpr(''); app.toast('已加派生属性：读对象时现算，不进索引'); }}>添加</Button>
    </div>
    {unused.length > 0 && <><div className="og-om-list-h"><h3>表里还没用到的列</h3><em>{unused.length}</em><span className="sub">要变成属性，去本体管理给类型加属性，再回到这里映射</span></div>
      <div className="og-om-chips">{unused.map(c => <span key={c[0]} className="og-om-gchip"><code>{c[0]}</code> {c[2]}</span>)}</div></>}
    <div className="og-om-list-h"><h3>按这个映射建出来的对象</h3><span className="sub">样本前 6 个；带 ✎ 的值来自编辑记录</span></div>
    <ObjTable t={t} rows={rows} />
  </div>;
}

// ---------- 同步与索引 ----------
function Sync({ go }: { go: SemGo }) {
  const { o, s, sem, edit } = useSem(); const app = useApp();
  const tName = (id: string) => s.types.find(t => t.id === id)?.name || id;
  const run = (t: string, ratio?: number) => edit(x => { const m = x.maps.find(y => y.t === t); const tb = m && tableByName(m.table); if (!m || !tb) return;
    const changed = Math.round(tb.rows * (ratio ?? 0.002 + (x.seq % 7) / 1000)); const full = changed / Math.max(1, tb.rows) > 0.8;
    x.jobs.unshift({ id: 'j' + x.seq++, t, at: stamp(), kind: full ? '全量' : '增量', rows: tb.rows, changed, ms: m.mode === '虚拟' ? 0 : 300 + (x.seq % 9) * 210, state: '成功', stage: 4,
      note: m.mode === '虚拟' ? '虚拟映射：只刷新元数据，查询时下推到中台' : full ? `变更 ${Math.round(changed / tb.rows * 100)}% 超过 80%，改为全量重建` : `增量：${changed} 行变更，和 ${x.edits.filter(e => e.t === t && e.state === '生效').length} 条编辑合并后建索引` });
    // 映射即数据契约：每次同步都重算链接的包含率
    const al = recheck(x, s, [t]); if (al.length) x.jobs[0].note += `；${al.length} 条映射契约告警`; });
  // 中台推来一批数据，改到了用户编辑过的属性：演示冲突策略
  const push = () => { const e = sem.edits.find(x => x.state === '生效' && x.src && x.prop !== '—'); if (!e) { app.toast('还没有编辑。先去「编辑与写回」执行一个动作'); return; }
    let hit = 0; edit(x => { hit = sourceUpdate(x, e.obj, e.prop).filter(y => y.state === '被覆盖').length; run(e.t);
      x.jobs[0].note = `中台更新了 ${e.obj} 的这一属性；冲突策略「${x.maps.find(m => m.t === e.t)?.policy}」` + (hit ? '：源数据更新得晚，编辑被覆盖' : '：编辑优先，编辑继续生效'); });
    app.toast(hit ? '源数据更新得晚，按「时间新的优先」以源数据为准' : '按「编辑优先」，编辑继续盖在源数据上'); };
  const n = objects(o, s, sem).length;
  const wo = sem.links.find(l => l.a === 'wo' && l.b === 'eq');
  const breakCode = (on: boolean) => { if (!wo) return; edit(x => { (x.drift ||= {})[wo.link] = on ? 0.22 : 0; }); run('wo'); app.toast(on ? '中台改了设备编码规则：工单里的设备编号有 22% 对不上了' : '中台修好了编码规则'); };
  return <div>
    <div className="og-om-list-h"><h2>同步与索引</h2><span className="sub">每次同步四步：{STAGES.join(' → ')}。索引就绪才上线，旧索引在这之前照常服务</span></div>
    <div className="og-sem-stats"><div><b>{fmt(n)}</b><span>对象（样本）</span></div><div><b>{sem.maps.filter(m => m.mode === '物化').length}</b><span>物化类型</span></div><div><b>{sem.maps.filter(m => m.mode === '虚拟').length}</b><span>虚拟类型</span></div>
      <div><b>{sem.jobs.filter(j => j.state === '成功').length}</b><span>成功的同步</span></div></div>
    <div className="og-sem-bar"><Button onClick={() => { sem.maps.forEach(m => run(m.t)); app.toast('已同步全部类型'); }}><RefreshCw size={14} />全部同步一次</Button>
      <Button onClick={push}>模拟中台推来一批数据（改到已编辑的属性）</Button>
      {wo && (sem.drift?.[wo.link] ? <Button onClick={() => breakCode(false)}>模拟中台修好编码规则</Button> : <Button onClick={() => breakCode(true)}>模拟中台改了设备编码规则</Button>)}</div>
    <AlertList alerts={sem.alerts || []} go={go} />
    {wo && <p className="sub">映射即数据契约：链接「{linkName(s, wo)}」要求包含率 ≥ {Math.round(minOf(wo) * 100)}%，现在 {wo.coverage != null ? Math.round(wo.coverage * 100) + '%' : '—'}，状态 {wo.state}。</p>}
    <table className="og-om-table"><thead><tr><th>时间</th><th>类型</th><th>方式</th><th>行数 / 变更</th><th>四步</th><th>耗时</th><th>说明</th><th /></tr></thead>
      <tbody>{sem.jobs.slice(0, 30).map(j => <tr key={j.id} className="static"><td>{j.at}</td><td><b>{tName(j.t)}</b></td><td><Pill kind={j.kind === '全量' ? 'warn' : 'info'}>{j.kind}</Pill></td><td>{fmt(j.rows)} / {fmt(j.changed)}</td>
        <td><span className="og-sem-stages">{STAGES.map((st, i) => <i key={st} className={i < (j.stage ?? 4) ? 'done' : ''} title={st}>{st}</i>)}</span></td><td>{j.ms ? (j.ms / 1000).toFixed(1) + ' 秒' : '—'}</td><td className="sub">{j.note}</td>
        <td><Button onClick={() => run(j.t)}>再同步</Button></td></tr>)}</tbody></table>
  </div>;
}

// ---------- 编辑与写回 ----------
function Edits({ go }: { go: SemGo }) {
  const { o, s, sem, edit } = useSem(); const app = useApp();
  const acts = s.actions.filter(a => a.rules.some(r => r.op === '修改'));
  const [aid, setAid] = useState(acts[0]?.id || ''); const a = s.actions.find(x => x.id === aid);
  const t = s.types.find(x => x.id === a?.rules[0]?.type); const objs = t ? objects(o, s, sem, t.id) : [];
  const [obj, setObj] = useState(''); const [vals, setVals] = useState<Record<string, string>>({}); const [vt, setVt] = useState('');
  const target = objs.find(x => x.id === (obj || objs[0]?.id));
  const [mt, setMt] = useState(sem.maps[0]?.t || ''); const mm = sem.maps.find(x => x.t === mt);
  const merged = mm ? objects(o, s, sem, mm.t).filter(r => Object.keys(r.edited).length).slice(0, 8) : [];
  const submit = () => { if (!a || !target) return; let n = 0, w = 0; edit((x) => { const before = (x.outbox || []).length; n = runAction(x, s, o, a, target.id, vals, undefined, vt).length; w = (x.outbox || []).length - before; });
    app.toast(n ? `已执行「${a.name}」：写了 ${n} 条编辑，源表没改${w ? `；${w} 条写回消息进了投递箱` : ''}` : '没有要改的值（和现在一样，或参数对不上属性）'); setVals({}); };
  return <div>
    <div className="og-om-list-h"><h2>编辑与写回</h2><span className="sub">动作和表格里的修改写进编辑记录，不改中台的源表；读对象时盖在源数据上</span></div>
    <div className="og-om-blk og-sem-run">
      <div className="og-om-blk-h"><h3>执行一个动作</h3><span className="sub">动作类型来自本体管理</span></div>
      {!acts.length ? <p className="sub">本体里还没有「修改」类的动作。去本体管理新建一个。</p> : <div className="og-om-two og-sem-form">
        <label>动作<select value={aid} onChange={e => { setAid(e.target.value); setObj(''); setVals({}); }}>{acts.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label>对象<select value={target?.id || ''} onChange={e => { setObj(e.target.value); setVals({}); }}>{objs.slice(0, 60).map(x => <option key={x.id} value={x.id}>{x.label}{x.label !== x.id ? `（${x.id}）` : ''}</option>)}</select></label>
        {a?.params.filter(p => t && paramProp(t, p.name)?.id !== t.pk).map(p => { const pp = t && paramProp(t, p.name); const opts = pp?.base === '枚举' ? (pp.sample || '').split(/\s*\/\s*/).filter(Boolean) : [];
          return <label key={p.name}>{p.name}{pp ? <small>改「{pp.name}」，现在是 {target?.v[pp.id] || '空'}</small> : <small>对不上属性，只记在日志里</small>}
            {opts.length ? <select value={vals[p.name] || ''} onChange={e => setVals({ ...vals, [p.name]: e.target.value })}><option value="">（不改）</option>{opts.map(v => <option key={v}>{v}</option>)}</select>
              : <input value={vals[p.name] || ''} onChange={e => setVals({ ...vals, [p.name]: e.target.value })} />}</label>; })}
        <label>业务生效日期<small>不填就是今天（{today()}）；补录过去的事就填当天</small><input type="date" aria-label="业务生效日期" value={vt} onChange={e => setVt(e.target.value)} /></label>
        <div className="wide"><Button primary onClick={submit} disabled={!target}>执行</Button>{a && sem.wb?.[a.id] && <span className="sub"> 这个动作会写回中台（可逆的属性）</span>}</div></div>}
    </div>
    <div className="og-om-list-h"><h3>编辑记录</h3><em>{sem.edits.length}</em><span className="sub">每条都记谁、什么时候、通过哪个动作、改前改后；撤回只标记，不删记录</span></div>
    <table className="og-om-table"><thead><tr><th>时间</th><th>谁</th><th>通过</th><th>对象</th><th>属性</th><th>改前 → 改后</th><th>状态</th><th /></tr></thead>
      <tbody>{sem.edits.slice(0, 50).map(e => { const ty = s.types.find(x => x.id === e.t); return <tr key={e.id} className="static"><td>{e.at}</td><td>{e.who}</td><td>{e.action}<div className="sub">{e.src}</div></td><td>{e.obj}<div className="sub">{ty?.name}</div></td>
        <td>{ty?.props.find(p => p.id === e.prop)?.name || e.prop}</td><td><s>{e.from || '空'}</s> → <b>{e.to}</b></td><td><Pill kind={e.state === '生效' ? 'ok' : e.state === '被覆盖' ? 'warn' : 'gray'}>{e.state}</Pill></td>
        <td>{e.state === '生效' && <Button onClick={() => edit(x => { const y = x.edits.find(z => z.id === e.id); if (y) y.state = '已撤回'; x.edits.unshift({ ...e, id: 'e' + x.seq++, at: stamp(), action: '撤回 ' + e.id, from: e.to, to: e.from, state: '已撤回' }); })}>撤回</Button>}</td></tr>; })}
        {!sem.edits.length && <tr className="static"><td colSpan={8} className="sub">还没有编辑。上面执行一个动作试试。</td></tr>}</tbody></table>
    <div className="og-om-list-h"><h3>合并表（给下游用）</h3><span className="sub">源数据 + 生效的编辑，按主键合并成一张表，下游管线读它，不读编辑记录</span></div>
    <div className="og-sem-bar"><select aria-label="合并表的类型" value={mt} onChange={e => setMt(e.target.value)}>{sem.maps.map(m => <option key={m.t} value={m.t}>{m.table}__merged</option>)}</select>
      <span className="sub">{merged.length ? `有编辑的 ${merged.length} 行` : '这个类型还没有编辑，合并表和源表一样'}</span><Button onClick={() => go('api')}>看导出</Button></div>
    {mm && merged.length > 0 && <ObjTable t={mm.t} rows={merged} />}
    <p className="sub">表格里直接改值也会写一条编辑（来源记为「表格直接改」）。演示：<Button onClick={() => { const r = objs[0]; const p = t?.props.find(x => x.base === '文本' && x.id !== t.pk && x.id !== t.title); if (r && p) { edit(x => { editProp(x, o, s, r.id, p.id, (r.v[p.id] || '') + '（已核对）'); }); app.toast('已写一条编辑'); } }}>给第一个对象改一个文本属性</Button></p>
  </div>;
}

