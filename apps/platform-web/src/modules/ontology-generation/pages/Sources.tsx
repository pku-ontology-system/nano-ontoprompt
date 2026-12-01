/* 页面一：数据源（PRD 4.1）。登记和浏览数据源，勾选表后打开生成面板，生成过程在本页展示（4.2）。 */
import { useMemo, useState } from 'react';
import { Activity, ArrowRight, ChevronDown, Database, FileText, Layers, Plus, RotateCcw, Search, Upload, type LucideIcon } from 'lucide-react';
import { Button, Empty, Modal } from '../../../ui';
import { useApp } from '../../../context';
import { Pill, Quiet } from '../bits';
import { KIND_CN, allSources, clock, fmt } from '../api';
import { CATALOG, TODAY, type Source } from '../data';
import { useOg } from '../store';
import { ontoHref } from '../resources';
import { useSession } from '../session';
import { PageHead } from '../PageHead';
import { GenRun, GenSetup, type GenOpt, type PickItem } from './sources-gen';
import './sources.css';

const KIND_IC: Record<string, LucideIcon> = { 数据中台: Layers, 业务数据库: Database, 时序数据: Activity, 文件: FileText };
const KIND_CLS: Record<string, string> = { 数据中台: 'k-dp', 业务数据库: 'k-db', 时序数据: 'k-ts', 文件: 'k-file' };
const KINDS = ['全部', '数据中台', '业务数据库', '时序数据', '文件'];
type Status = 'none' | 'done' | 'live';
const STATUS_CN: Record<Status, string> = { none: '未生成', done: '已生成', live: '持续更新中' };

const SrcIcon = ({ kind, big = false }: { kind: string; big?: boolean }) => {
  const C = KIND_IC[kind] || FileText;
  return <span className={'og-src-ic ' + (KIND_CLS[kind] || '') + (big ? ' big' : '')} title={kind} aria-hidden="true"><C size={big ? 22 : 17} strokeWidth={1.7} /></span>;
};
const StatusPill = ({ st }: { st: Status }) => st === 'live' ? <Pill kind="live">持续更新中</Pill> : st === 'done' ? <Pill kind="ok">已生成</Pill> : <Pill>未生成</Pill>;
const Flag = ({ f }: { f?: string }) => !f ? null : f === 'pk' ? <span className="og-src-flag pk">主键</span> : f === 'code' ? <span className="og-src-flag code">码表</span>
  : f.startsWith('fk:') ? <span className="og-src-flag fk">外键 → {f.slice(3)}</span> : null;

type Sel = Record<string, string[]>;

export default function Sources() {
  const { state, reset } = useOg(); const app = useApp();
  const srcs = useMemo(() => allSources(state.extra), [state.extra]);
  const [q, setQ] = useSession('src:q', ''); const [kind, setKind] = useSession('src:kind', '全部'); const [stat, setStat] = useSession<'all' | Status>('src:stat', 'all');
  const [openId, setOpenId] = useSession('src:open', 'dp'); const [fieldsOf, setFieldsOf] = useState<string | null>(null);
  const [sel, setSel] = useSession<Sel>('src:sel', {});
  const [dlg, setDlg] = useState<null | 'connect' | 'add' | 'reset' | 'gen'>(null);
  const [run, setRun] = useState<{ n: number; list: PickItem[]; opt: GenOpt } | null>(null);

  if (run) return <GenRun key={run.n} list={run.list} opt={run.opt} onExit={() => setRun(null)} />;

  const ontoOf = (id: string) => state.ontos.find(o => o.src.includes(id));
  const statusOf = (id: string): Status => { const o = ontoOf(id); return !o ? 'none' : o.dynamic ? 'live' : 'done'; };
  const kw = q.trim().toLowerCase();
  const shown = srcs.filter(s => (kind === '全部' || s.kind === kind) && (stat === 'all' || statusOf(s.id) === stat)
    && (!kw || (s.name + s.note + s.tables.map(t => t.name + t.cn).join(' ')).toLowerCase().includes(kw)));
  const open = srcs.find(s => s.id === openId) || srcs[0];
  const nTables = srcs.reduce((a, s) => a + s.tables.length, 0);
  // 勾选的表（跨数据源）
  const picked: PickItem[] = Object.keys(sel).flatMap(id => { const s = srcs.find(x => x.id === id); return s ? s.tables.filter(t => sel[id].includes(t.name)).map(t => ({ s, t, kind: t.kind })) : []; });
  const pickedSrc = [...new Set(picked.map(x => x.s.name))];
  const setTable = (sid: string, names: string[], on: boolean) => setSel(prev => {
    const a = new Set(prev[sid] || []); names.forEach(n => on ? a.add(n) : a.delete(n));
    const next = { ...prev }; if (a.size) next[sid] = [...a]; else delete next[sid]; return next;
  });
  const openSource = (id: string) => { setOpenId(id); setFieldsOf(null); };
  const seeOnto = (id: string) => app.go(app.source(ontoHref(id)));
  const clearFilters = () => { setQ(''); setKind('全部'); setStat('all'); };
  const startGen = (list: PickItem[], opt: GenOpt) => { setDlg(null); setSel({}); setRun(r => ({ n: (r?.n || 0) + 1, list, opt })); };

  return <div className="og-page og-src">
    <PageHead icon="Database" title="数据源" desc="勾选要生成本体的表，再点「生成本体」。只读取元数据和样本，不改动源数据。">
      <div className="og-src-actions">
        <button type="button" className="btn ghost" onClick={() => setDlg('reset')}><RotateCcw size={15} />重置演示数据</button>
        <button type="button" className="btn" onClick={() => setDlg('add')}><Plus size={16} />添加数据源</button>
        <button type="button" className="btn primary" onClick={() => setDlg('connect')}><Layers size={16} />连接数据中台</button>
      </div>
    </PageHead>

    <div className="og-src-kpis">
      <div className="og-card"><small>数据源</small><b className="num">{srcs.length}</b><span>{srcs.filter(s => s.kind === '数据中台').length} 个来自数据中台</span></div>
      <div className="og-card"><small>表 · 数据集</small><b className="num">{nTables}</b><span>其中时序 {srcs.reduce((a, s) => a + s.tables.filter(t => t.kind === 'ts').length, 0)} 个</span></div>
      <div className="og-card"><small>已生成本体</small><b className="num">{state.ontos.length}</b><span><button type="button" className="og-src-link" onClick={() => seeOnto(state.cur)}>去本体总览 →</button></span></div>
      <div className="og-card"><small>持续更新中</small><b className="num live">{state.ontos.filter(o => o.dynamic).length}</b><span>数据源更新后本体跟着更新</span></div>
    </div>

    <div className="og-src-toolbar">
      <div className="og-src-search"><Search size={15} aria-hidden="true" /><input aria-label="搜索数据源或表名" placeholder="搜索数据源或表名" value={q} onChange={e => setQ(e.target.value)} /></div>
      <div className="og-seg" role="group" aria-label="按种类筛选">{KINDS.map(k => <button key={k} type="button" className={kind === k ? 'on' : ''} aria-pressed={kind === k} onClick={() => setKind(k)}>{k}</button>)}</div>
      <select className="og-src-stat" aria-label="按本体状态筛选" value={stat} onChange={e => setStat(e.target.value as 'all' | Status)}>
        <option value="all">全部本体状态</option>{(Object.keys(STATUS_CN) as Status[]).map(k => <option key={k} value={k}>{STATUS_CN[k]}</option>)}</select>
    </div>

    <div className="og-src-split">
      <div className="og-card og-src-list">
        <table className="og-tbl"><thead><tr><th>名称</th><th className="c-kind">种类</th><th className="r">表 · 数据集</th><th className="r">数据量</th><th>最近更新</th><th>本体状态</th></tr></thead>
          <tbody>{shown.map(s => { const n = (sel[s.id] || []).length; return <tr key={s.id} className={'clickable' + (open?.id === s.id ? ' on' : '')} onClick={() => openSource(s.id)}>
            <td><div className="og-src-nm"><SrcIcon kind={s.kind} /><div>
              <b><button type="button" className="og-src-nmbtn" aria-pressed={open?.id === s.id} onClick={e => { e.stopPropagation(); openSource(s.id); }}>{s.name}</button>{n > 0 && <em className="og-src-selno">已选 {n}</em>}</b>
              <small title={s.note}>{s.note}</small></div></div></td>
            <td className="c-kind"><span className={'og-src-tag ' + (KIND_CLS[s.kind] || '')}>{s.kind}</span></td>
            <td className="r num">{s.tables.length}</td>
            <td className="r num">{s.tables.length ? fmt(s.tables.reduce((a, t) => a + t.rows, 0)) + ' 行' : '—'}</td>
            <td className="sub">{s.updated}</td><td><StatusPill st={statusOf(s.id)} /></td></tr>; })}
            {!shown.length && <tr><td colSpan={6}><Empty title="没有符合条件的数据源"><Button onClick={clearFilters}>清除条件</Button></Empty></td></tr>}
          </tbody></table>
      </div>
      {open && <Detail s={open} sel={sel[open.id] || []} st={statusOf(open.id)} onto={ontoOf(open.id)} fieldsOf={fieldsOf}
        onFields={n => setFieldsOf(fieldsOf === n ? null : n)} onCheck={(names, on) => setTable(open.id, names, on)} onSeeOnto={seeOnto} />}
    </div>

    <div className="og-src-selbar" role="region" aria-label="已选的表">
      {picked.length ? <>
        <div className="og-src-selinfo"><b>已选 {picked.length} 张表</b><span>来自 {pickedSrc.join('、')} · 约 {fmt(picked.reduce((a, x) => a + x.t.rows, 0))} 行</span></div>
        <button type="button" className="btn ghost" onClick={() => setSel({})}>清空</button>
        <button type="button" className="btn primary og-src-lg" onClick={() => setDlg('gen')}>生成本体<ArrowRight size={16} /></button>
      </> : <>
        <div className="og-src-selinfo"><span>在右侧勾选表以后，可以生成本体</span></div>
        <button type="button" className="btn primary og-src-lg" disabled>生成本体<ArrowRight size={16} /></button>
      </>}
    </div>

    {dlg === 'connect' && <ConnectDlg onClose={() => setDlg(null)} onDone={id => { setDlg(null); openSource(id); }} />}
    {dlg === 'add' && <AddDlg onClose={() => setDlg(null)} onDone={id => { setDlg(null); openSource(id); }} />}
    {dlg === 'gen' && picked.length > 0 && <GenSetup list={picked} onClose={() => setDlg(null)} onStart={startGen} />}
    {dlg === 'reset' && <Modal title="重置演示数据" onClose={() => setDlg(null)}>
      <div className="og-srcd">
        <p>会清除本浏览器里本模块的数据：新生成的本体、新增的数据源、结构变化和推断关系的处理结果、演示页的配置。平台其他内容不受影响。</p>
        <div className="og-srcd-foot"><span className="grow" /><button type="button" className="btn" onClick={() => setDlg(null)}>取消</button>
          <button type="button" className="btn danger" onClick={() => { app.query({ resource: '' }); reset(); setSel({}); setOpenId('dp'); setFieldsOf(null); clearFilters(); setDlg(null); app.toast('已恢复初始数据。'); }}>重置</button></div>
      </div>
    </Modal>}
  </div>;
}

// ---------- 预览面板 ----------
function Detail({ s, sel, st, onto, fieldsOf, onFields, onCheck, onSeeOnto }: {
  s: Source; sel: string[]; st: Status; onto?: { id: string; name: string; dynamic: boolean }; fieldsOf: string | null;
  onFields: (name: string) => void; onCheck: (names: string[], on: boolean) => void; onSeeOnto: (id: string) => void;
}) {
  const all = s.tables.length > 0 && sel.length === s.tables.length;
  return <div className="og-card og-src-detail">
    <div className="og-src-dh"><SrcIcon kind={s.kind} big /><div className="grow"><h2>{s.name}</h2><p>{s.note}</p></div><StatusPill st={st} /></div>
    <div className="og-src-meta">
      <div><small>接入方式</small><b>{s.access}</b></div><div><small>最近更新</small><b>{s.updated}</b></div>
      <div><small>负责人</small><b>{s.meta.owner}</b></div><div><small>同步任务</small><b>{s.meta.job}</b></div>
      <div><small>血缘</small><b>{s.meta.lineage}</b></div><div><small>质量分</small><b>{s.meta.quality}</b></div>
    </div>
    {onto && <div className="og-src-onto"><span>已生成「<b>{onto.name}</b>」{onto.dynamic ? ' · 持续更新中' : ''}</span>
      <button type="button" className="og-src-link" onClick={() => onSeeOnto(onto.id)}>查看本体 →</button></div>}
    <div className="og-src-sech"><h3>表 · 数据集 <small>{s.tables.length}</small></h3>
      {s.tables.length > 0 && <label className="og-src-chk"><input type="checkbox" checked={all} aria-label={'全选 ' + s.name + ' 的表'} onChange={e => onCheck(s.tables.map(t => t.name), e.target.checked)} />全选</label>}</div>
    {s.tables.length ? <div className="og-src-tbls">{s.tables.map(t => { const on = sel.includes(t.name), x = fieldsOf === t.name; return <div key={t.name}>
      <div className={'og-src-trow' + (on ? ' checked' : '') + (x ? ' open' : '')}>
        <label className="og-src-chk"><input type="checkbox" checked={on} aria-label={'选择 ' + t.name} onChange={e => onCheck([t.name], e.target.checked)} /></label>
        <button type="button" className="og-src-tn" aria-expanded={x} onClick={() => onFields(t.name)}><code>{t.name}</code><span>{t.cn}</span></button>
        <span className={'og-src-tag t-' + t.kind}>{KIND_CN[t.kind]}</span><span className="og-src-rows num">{fmt(t.rows)} 行</span>
        <button type="button" className="ic-btn" aria-label={(x ? '收起字段：' : '查看字段：') + t.name} aria-expanded={x} onClick={() => onFields(t.name)}><ChevronDown size={15} /></button>
      </div>
      {x && <div className="og-src-fields"><table className="og-tbl"><thead><tr><th>字段</th><th>类型</th><th>说明</th><th>样本</th><th /></tr></thead><tbody>
        {t.cols.map(c => <tr key={c[0]}><td><code>{c[0]}</code></td><td className="sub">{c[1]}</td><td>{c[2] || '—'}</td><td className="sub">{c[3]}</td><td><Flag f={c[4]} /></td></tr>)}
      </tbody></table></div>}
    </div>; })}</div>
      : <div className="og-src-empty"><Quiet title="还没有读取到表">连接接通后会自动扫描表和字段。</Quiet></div>}
  </div>;
}

// ---------- 连接数据中台 ----------
function ConnectDlg({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const { state, mutate } = useOg(); const app = useApp();
  const reg = new Set(state.extra.flatMap(x => 'cat' in x ? [x.cat] : []));
  const [pick, setPick] = useState<number[]>([]);
  const go = () => {
    const cats = pick.map(i => CATALOG[i]);
    if (!cats.length) { app.toast('请先勾选要接入的主题库。'); return; }
    let last = '';
    if (!mutate(d => { cats.forEach(c => { last = 'dp' + d.seq++; d.extra.push({ id: last, cat: c.name }); }); })) return;
    app.toast(`已接入 ${cats.map(c => c.name).join('、')}，读取到 ${cats.reduce((a, c) => a + c.tables, 0)} 张表。`); onDone(last);
  };
  return <Modal title="连接数据中台" onClose={onClose}>
    <div className="og-srcd">
      <p className="og-srcd-lead">从数据中台的资产目录里选主题库。用中台分配的只读服务账号访问，不需要填写数据库密码。</p>
      <div className="og-srcd-form">
        <label htmlFor="og-cn-url">中台地址</label><div className="og-srcd-inline"><input id="og-cn-url" value="https://dataplatform.factory.local" readOnly /><Pill kind="ok">已连接</Pill></div>
        <label htmlFor="og-cn-acc">服务账号</label><input id="og-cn-acc" value="svc-ontology（只读）" readOnly />
        <label htmlFor="og-cn-cb">更新通知</label><input id="og-cn-cb" value="主题库物化完成后回调本平台" readOnly />
      </div>
      <h4>资产目录</h4>
      <div className="og-srcd-cats">{CATALOG.map((c, i) => {
        const done = !!c.reg || reg.has(c.name); const can = !done && !!c.tablesDef;
        return <label key={c.name} className={'og-srcd-cat' + (done ? ' done' : '') + (!done && !can ? ' locked' : '')}>
          <input type="checkbox" checked={done || pick.includes(i)} disabled={!can} onChange={e => setPick(p => e.target.checked ? [...p, i] : p.filter(x => x !== i))} />
          <SrcIcon kind="数据中台" /><div className="grow"><b>{c.name}</b><code>{c.path}</code></div><span className="sub">{c.tables} 张表</span>
          {done ? <Pill kind="ok">已接入</Pill> : can ? <Pill>可接入</Pill> : <Pill kind="warn">需要在中台申请权限</Pill>}</label>;
      })}</div>
      <div className="og-srcd-foot"><span className="grow" /><button type="button" className="btn" onClick={onClose}>取消</button><button type="button" className="btn primary" onClick={go}>接入所选主题库</button></div>
    </div>
  </Modal>;
}

// ---------- 添加数据源 ----------
const ADD_KINDS = ['业务数据库', '时序数据', '文件'] as const;
type AddKind = typeof ADD_KINDS[number];
function AddDlg({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const { mutate } = useOg(); const app = useApp();
  const [kind, setKind] = useState<AddKind>('业务数据库'); const [name, setName] = useState(''); const [tested, setTested] = useState(false);
  const save = () => {
    const nm = name.trim(); if (!nm) { app.toast('请填写名称。'); return; }
    let id = '';
    const ok = mutate(d => { id = 'u' + d.seq++; d.extra.push({ id, name: nm, note: kind + ' · 新添加', kind, access: kind === '文件' ? '上传' : kind === '时序数据' ? '订阅' : '变更捕获',
      updated: TODAY + ' ' + clock(), live: kind !== '文件', meta: { owner: app.state.profile.name || '—', job: '—', lineage: '—', quality: '—' }, tables: [] }); });
    if (ok) { app.toast('已添加数据源「' + nm + '」。'); onDone(id); }
  };
  return <Modal title="添加数据源" onClose={onClose}>
    <div className="og-srcd">
      <p className="og-srcd-lead">没有进数据中台的数据，可以直接接入业务库、时序数据或文件。</p>
      <div className="og-srcd-kinds" role="group" aria-label="数据源种类">{ADD_KINDS.map(k => <button key={k} type="button" className={kind === k ? 'on' : ''} aria-pressed={kind === k} onClick={() => { setKind(k); setTested(false); }}><SrcIcon kind={k} />{k}</button>)}</div>
      <div className="og-srcd-form">
        <label htmlFor="og-add-name">名称</label><input id="og-add-name" placeholder="给数据源起个名字" value={name} onChange={e => setName(e.target.value)} />
        {kind === '业务数据库' && <>
          <label htmlFor="og-add-db">数据库类型</label><select id="og-add-db" defaultValue="PostgreSQL">{['PostgreSQL', 'MySQL', 'Oracle', 'SQL Server'].map(x => <option key={x}>{x}</option>)}</select>
          <label htmlFor="og-add-host">地址</label><div className="og-srcd-inline"><input id="og-add-host" placeholder="例如 10.2.0.15" /><input className="w90" aria-label="端口" placeholder="端口" defaultValue="5432" /></div>
          <label htmlFor="og-add-dbn">数据库</label><input id="og-add-dbn" placeholder="例如 mes" />
          <label htmlFor="og-add-user">账号</label><input id="og-add-user" placeholder="只读账号" autoComplete="off" />
          <label htmlFor="og-add-pw">密码</label><input id="og-add-pw" type="password" placeholder="只用于读取元数据和样本" autoComplete="new-password" />
          <label htmlFor="og-add-mode">更新方式</label><select id="og-add-mode" defaultValue="cdc"><option value="cdc">变更捕获（推荐，持续更新）</option><option value="full">定时全量读取</option></select>
        </>}
        {kind === '时序数据' && <>
          <label htmlFor="og-add-proto">协议</label><select id="og-add-proto" defaultValue="MQTT">{['MQTT', 'Kafka', 'OPC UA'].map(x => <option key={x}>{x}</option>)}</select>
          <label htmlFor="og-add-url">地址</label><input id="og-add-url" placeholder="例如 mqtt://10.2.0.40:1883" />
          <label htmlFor="og-add-topic">主题</label><input id="og-add-topic" placeholder="例如 plant/+/metrics" />
          <label htmlFor="og-add-win">聚合窗口</label><select id="og-add-win" defaultValue="10 秒">{['10 秒', '1 分钟', '10 分钟'].map(x => <option key={x}>{x}</option>)}</select>
        </>}
        {kind === '文件' && <><span className="og-srcd-flabel">文件</span><div className="og-srcd-drop"><Upload size={22} /><b>拖入 Excel 或 CSV 文件</b><span>支持 CSV、Excel、Parquet</span></div></>}
      </div>
      {tested && <div className="og-note og-srcd-test">暂时无法测试：连接服务还没有接通。可以先保存，接通后会检查网络和账号权限，并读取表清单。</div>}
      <div className="og-srcd-foot"><button type="button" className="btn" onClick={() => setTested(true)}>测试连接</button><span className="grow" />
        <button type="button" className="btn" onClick={onClose}>取消</button><button type="button" className="btn primary" onClick={save}>保存</button></div>
    </div>
  </Modal>;
}
