/* 演示搭建的编辑器面板（对照 Foundry Workshop 的编辑器）：
   左侧「布局」（页面 → 模块的树）、「模块库」、「变量」；右侧「配置」（选中模块的数据设置、显示、JSON；没选模块时是页面设置）；版本列表。
   面板只负责界面，改动都通过 Ed.change 写回草稿，撤销由演示页统一记。 */
import { useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Copy, EyeOff, FileText, Pencil, Plus, Trash2, X } from 'lucide-react';
import { Button, Modal } from '../../../ui';
import type { ExtraSource, Onto } from '../api';
import { Pill } from '../bits';
import { objects } from '../sem/model';
import { useSem } from '../sem/use';
import { condText, diffBodies, nid, PICK_DEF, propOf, setObjs, type Slot } from './app';
import { MOD, MODULE_LIST } from './registry';
import { GROUPS, HEIGHT_CN, PICK_VAR, VAR_CN, type AppBody, type ModuleDef, type Opt, type ShowCond, type VarType, type Vars, type WidgetCfg, type WsApp, type WsButton, type WsPage, type WsVar, type WsVersion } from './types';

/** 页头已经有标题，网格里不再放「页面标题」模块 */
const HIDDEN = new Set(['title']);
export const LIB = MODULE_LIST.filter(m => !HIDDEN.has(m.k));
export const wName = (w: WidgetCfg) => w.title || MOD[w.kind]?.name || w.kind;

/** 编辑器面板共用的东西 */
export interface Ed {
  app: WsApp; page: WsPage; sel: WidgetCfg | undefined; onto: Onto; extra: ExtraSource[];
  vars: Vars; live: (v: WsVar) => string; overridden: (id: string) => boolean; resetVar: (id: string) => void;
  /** 改草稿。undoable 为字符串时，连续同一个键的改动（例如打字）只记一步撤销 */
  change: (fn: (a: WsApp) => void, undoable?: boolean | string) => void;
  setPage: (id: string) => void; select: (id: string) => void; addPage: () => void; delPage: (id: string) => void;
  dup: (w: WidgetCfg) => void; del: (w: WidgetCfg) => void;
  toast: (t: string) => void;
}
const findW = (a: AppBody, id: string) => a.pages.flatMap(p => p.widgets).find(w => w.id === id);
const pageOf = (a: AppBody, id: string) => a.pages.find(p => p.id === id);

// ---------- 左侧 ----------
export type LeftTab = 'tree' | 'lib' | 'vars';
export function LeftPanel({ tab, setTab, ed, lib }: { tab: LeftTab; setTab: (t: LeftTab) => void; ed: Ed; lib: ReactNode }) {
  const tabs: [LeftTab, string][] = [['tree', '布局'], ['lib', '模块库'], ['vars', '变量']];
  return <aside className="og-card og-ws-left" aria-label="编辑面板">
    <div className="og-ws-ptabs" role="tablist">{tabs.map(([k, n]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{n}{k === 'vars' && <i>{ed.app.vars.length + 1}</i>}</button>)}</div>
    <div className="og-ws-left-b">{tab === 'tree' ? <Outline ed={ed} /> : tab === 'lib' ? lib : <VarPanel ed={ed} />}</div>
  </aside>;
}

function Outline({ ed }: { ed: Ed }) {
  const byPos = (a: WidgetCfg, b: WidgetCfg) => a.r - b.r || a.c - b.c;
  return <div className="og-ws-tree" aria-label="布局">
    {ed.app.pages.map(p => <div key={p.id}>
      <button className={'og-ws-tree-p' + (p.id === ed.page.id && !ed.sel ? ' on' : '')} onClick={() => { ed.setPage(p.id); ed.select(''); }}><FileText size={13} /><span>{p.name}</span><i>{p.widgets.length}</i></button>
      {p.widgets.slice().sort(byPos).map(w => <button key={w.id} className={'og-ws-tree-w' + (ed.sel?.id === w.id ? ' on' : '')} onClick={() => { ed.setPage(p.id); ed.select(w.id); }}>
        <span>{wName(w)}</span>{w.show && w.show.mode !== 'always' && <EyeOff size={12} aria-label="有显示条件" />}<small>{w.r + 1}·{w.c + 1}</small></button>)}
      {!p.widgets.length && <p className="og-ws-tree-none">还没有模块</p>}
    </div>)}
    <button className="og-wc-add" onClick={ed.addPage}><Plus size={12} />新建页面</button>
  </div>;
}

// ---------- 模块库 ----------
export function Library({ q, setQ, add, count, canAdd, free, slot }: { q: string; setQ: (v: string) => void; add: (k: string) => void; count: (k: string) => number; canAdd: (k: string) => boolean; free: number; slot: Slot | null }) {
  const hit = (m: ModuleDef) => !q || (m.name + m.desc + m.ref + m.foundry).toLowerCase().includes(q.toLowerCase());
  const nApp = LIB.filter(m => m.g === '应用部件').length;
  return <div className="og-ws-lib" aria-label="模块库">
    <div className="og-ws-lib-h"><small>{LIB.length - nApp} 个模块 · {nApp} 个应用部件 · 每页默认只能放一个，标「可多次」的除外</small></div>
    <p className={'og-ws-lib-where' + (free ? '' : ' full')}>{slot ? `点一个模块，放到第 ${slot.r + 1} 行第 ${slot.c + 1} 列` : free ? `这一页还有 ${free} 个空格。点模块放到第一个空格，或先点网格里的空格` : '这一页的格子已经放满。删掉一个模块或把网格调大后再添加'}</p>
    <input className="og-ws-q" placeholder="搜索模块" aria-label="搜索模块" value={q} onChange={e => setQ(e.target.value)} />
    {GROUPS.map(g => { const ms = LIB.filter(m => m.g === g && hit(m)); if (!ms.length) return null;
      return <div key={g} className="og-ws-lib-g"><h4>{g}</h4>{ms.map(m => { const n = count(m.k), ok = canAdd(m.k);
        return <button key={m.k} className={'og-ws-lib-it' + (ok ? '' : ' used')} title={ok ? '放到网格里' : '已在页面上，点击定位'} onClick={() => add(m.k)}>
          <b>{m.name}{m.multi && <em className="tag">可多次</em>}{n > 0 && <em className="tag ok">已放{m.multi && n > 1 ? ' ' + n : ''}</em>}{m.fromV2 && <em className="tag v2">原有功能</em>}</b>
          <span>{m.desc}</span></button>; })}</div>; })}
    {!LIB.some(hit) && <p className="sub">没有匹配的模块</p>}
  </div>;
}

// ---------- 变量 ----------
/** 哪些模块用到这个变量（输入、输出、显示条件、按钮事件） */
function users(a: AppBody, id: string) {
  return a.pages.flatMap(p => p.widgets).filter(w => w.inVar === id || w.outVar === id || w.show?.v === id || ((w.buttons || []) as WsButton[]).some(b => b.evs.some(e => 'v' in e && e.v === id)));
}
function source(a: AppBody, v: WsVar) {
  const out = a.pages.flatMap(p => p.widgets).filter(w => w.outVar === v.id || ((w.buttons || []) as WsButton[]).some(b => b.evs.some(e => e.kind === 'setVar' && e.v === v.id)));
  const by = out.length ? '模块输出（' + out.map(wName).join('、') + '）' : '';
  if (v.id === PICK_VAR) return '内置：原有模块点选时写入' + (by ? '；' + by : '');
  if (v.type === 'set') return '对象集定义' + (by ? '；' + by : '');
  if (v.type === 'num' && v.agg) return `变量转换：对「${a.vars.find(x => x.id === v.agg!.v)?.name || '已删除'}」${{ count: '计数', sum: '求和', avg: '平均' }[v.agg.fn]}`;
  return by || '静态值';
}
function VarPanel({ ed }: { ed: Ed }) {
  const [form, setForm] = useState<WsVar | 'new' | null>(null);
  const save = (v: WsVar) => { const isNew = !ed.app.vars.some(x => x.id === v.id);
    ed.change(a => { if (isNew) a.vars.push(v); else a.vars = a.vars.map(x => x.id === v.id ? v : x); });
    ed.resetVar(v.id); setForm(null); ed.toast((isNew ? '已新建变量「' : '已修改变量「') + v.name + '」'); };
  const del = (v: WsVar) => { const n = users(ed.app, v.id).length;
    ed.change(a => { a.vars = a.vars.filter(x => x.id !== v.id); });
    ed.toast(`已删除变量「${v.name}」${n ? `，用到它的 ${n} 个模块需要重新选` : ''}，可以撤销`); };
  return <div className="og-ws-vars" aria-label="变量">
    <Button onClick={() => setForm('new')}><Plus size={14} />新建变量</Button>
    {[PICK_DEF, ...ed.app.vars].map(d => { const v = ed.vars.get(d.id) || d;
      return <div key={d.id} className="og-ws-var" data-var={d.name}>
        <div className="og-ws-var-h"><b>{d.name}</b><em>{VAR_CN[d.type]}</em>
          {d.id !== PICK_VAR && <><button className="ic-btn" aria-label={'编辑变量' + d.name} onClick={() => setForm(d)}><Pencil size={12} /></button>
            <button className="ic-btn del" aria-label={'删除变量' + d.name} onClick={() => del(d)}><Trash2 size={12} /></button></>}</div>
        <small>来源：{source(ed.app, d)}</small>
        <div className="og-ws-var-v" aria-label={d.name + '的当前值'}>{ed.live(v)}</div>
        {ed.overridden(d.id) && <button className="og-ws-var-reset" onClick={() => ed.resetVar(d.id)}>运行中被模块改过 · 回到默认值</button>}
      </div>; })}
    {form && <VarForm init={form === 'new' ? undefined : form} ed={ed} onSave={save} onClose={() => setForm(null)} />}
  </div>;
}

function VarForm({ init, ed, onSave, onClose }: { init?: WsVar; ed: Ed; onSave: (v: WsVar) => void; onClose: () => void }) {
  const { o, s, sem } = useSem(ed.onto.id);
  const [v, setV] = useState<WsVar>(() => init ? structuredClone(init) : { id: nid('v'), name: '', type: 'set', t: s.types[0]?.id, filters: [] });
  const up = (p: Partial<WsVar>) => setV({ ...v, ...p });
  const t = s.types.find(x => x.id === v.t);
  const sets = ed.app.vars.filter(x => x.type === 'set' && x.id !== v.id);
  const aggT = s.types.find(x => x.id === sets.find(y => y.id === v.agg?.v)?.t);
  const setType = (type: VarType) => setV({ id: v.id, name: v.name, type, ...(type === 'set' || type === 'obj' ? { t: v.t || s.types[0]?.id } : {}), ...(type === 'set' ? { filters: [] } : { value: '' }) });
  const fs = v.filters || [];
  const dupName = ed.app.vars.some(x => x.name === v.name.trim() && x.id !== v.id) || v.name.trim() === PICK_DEF.name;
  return <Modal title={init ? '编辑变量' : '新建变量'} onClose={onClose}>
    <form className="og-wa-form" onSubmit={e => { e.preventDefault(); if (v.name.trim() && !dupName) onSave({ ...v, name: v.name.trim() }); }}>
      <label><span>名称</span><input aria-label="变量名称" autoFocus value={v.name} maxLength={20} onChange={e => up({ name: e.target.value })} placeholder="例如：高风险设备" /></label>
      {dupName && <p className="og-wa-warn">已经有叫这个名字的变量</p>}
      <label><span>类型</span><select aria-label="变量类型" value={v.type} onChange={e => setType(e.target.value as VarType)}>{Object.entries(VAR_CN).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
      {(v.type === 'set' || v.type === 'obj') && <label><span>对象类型</span><select aria-label="变量的对象类型" value={v.t || ''} onChange={e => up({ t: e.target.value, filters: v.type === 'set' ? [] : undefined, value: '' })}>{s.types.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
      {v.type === 'set' && t && <fieldset><legend>筛选（都满足的对象进这个集合）</legend>
        {fs.map((f, i) => { const p = propOf(t, f.prop); const opts = p?.base === '枚举' ? p.sample.split(/\s*\/\s*/).filter(Boolean) : null;
          const put = (g: Partial<typeof f>) => up({ filters: fs.map((x, j) => j === i ? { ...x, ...g } : x) });
          return <div key={i} className="og-wc-row">
            <select aria-label="筛选属性" value={f.prop} onChange={e => put({ prop: e.target.value, val: '' })}>{t.props.map(q => <option key={q.id} value={q.id}>{q.name}</option>)}</select>=
            {opts ? <select aria-label="筛选值" value={f.val} onChange={e => put({ val: e.target.value })}><option value="">请选择</option>{opts.map(x => <option key={x} value={x}>{x}</option>)}</select>
              : <input aria-label="筛选值" value={f.val} onChange={e => put({ val: e.target.value })} />}
            <button type="button" className="ic-btn" aria-label="删除筛选" onClick={() => up({ filters: fs.filter((_, j) => j !== i) })}><X size={13} /></button></div>; })}
        <button type="button" className="og-wc-add" onClick={() => up({ filters: [...fs, { prop: (t.props.find(p => p.base === '枚举') || t.props[0]).id, val: '' }] })}><Plus size={12} />加筛选条件</button>
        <p className="og-wa-note">现在有 {setObjs(o, s, sem, { ...v, filters: fs.filter(f => f.val) }).length} 个对象</p>
      </fieldset>}
      {v.type === 'obj' && t && <label><span>默认对象</span><select aria-label="默认对象" value={v.value || ''} onChange={e => up({ value: e.target.value })}><option value="">不选（空）</option>{objects(o, s, sem, t.id).slice(0, 300).map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>}
      {v.type === 'text' && <label><span>默认值</span><input aria-label="默认值" value={v.value || ''} onChange={e => up({ value: e.target.value })} /></label>}
      {v.type === 'num' && <>
        <label><span>取值</span><select aria-label="数字来源" value={v.agg ? 'agg' : 'static'} onChange={e => up(e.target.value === 'agg' ? { agg: { v: sets[0]?.id || '', fn: 'count' }, value: undefined } : { agg: undefined, value: '' })}><option value="static">静态值</option><option value="agg" disabled={!sets.length}>对象集聚合{sets.length ? '' : '（先建一个对象集变量）'}</option></select></label>
        {v.agg ? <div className="og-wc-row">
          <select aria-label="聚合的对象集" value={v.agg.v} onChange={e => up({ agg: { ...v.agg!, v: e.target.value, prop: undefined } })}>{sets.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
          <select aria-label="聚合方式" value={v.agg.fn} onChange={e => up({ agg: { ...v.agg!, fn: e.target.value as 'count' } })}><option value="count">计数</option><option value="sum">求和</option><option value="avg">平均</option></select>
          {v.agg.fn !== 'count' && <select aria-label="聚合的属性" value={v.agg.prop || ''} onChange={e => up({ agg: { ...v.agg!, prop: e.target.value } })}><option value="">选属性</option>{(aggT?.props || []).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
        </div> : <label><span>默认值</span><input aria-label="默认值" inputMode="decimal" value={v.value || ''} onChange={e => up({ value: e.target.value.replace(/[^\d.-]/g, '') })} /></label>}
      </>}
      <div className="actions"><Button onClick={onClose}>取消</Button><Button primary type="submit" disabled={!v.name.trim() || dupName}>保存变量</Button></div>
    </form>
  </Modal>;
}

// ---------- 右侧配置 ----------
/** 配置的值已经不在可选项里（例如类型被移出本体）：下拉框要照实显示，不能看起来选中了第一项 */
const missingOpt = (o: Opt, w: WidgetCfg, onto: Onto, extra: ExtraSource[]) => typeof w[o.key] === 'string' && !o.choices({ onto, extra }).some(([v]) => v === w[o.key]);
const FOLLOW_CN = { type: '类型', inst: '实例', any: '类型、关系或实例' };

export function ConfigPanel({ ed }: { ed: Ed }) {
  const [tab, setTab] = useState<'data' | 'show'>('data');
  const [json, setJson] = useState(false);
  const w = ed.sel;
  if (!w) return <aside className="og-card og-ws-cfg" aria-label="配置"><PageCfg ed={ed} /></aside>;
  const m = MOD[w.kind];
  const set = (patch: Partial<WidgetCfg>, undo: boolean | string = true) => ed.change(a => { const x = findW(a, w.id); if (x) Object.assign(x, patch); }, undo);
  const all = [PICK_DEF, ...ed.app.vars];
  const varSel = (label: string, key: 'inVar' | 'outVar', type: VarType) => { const list = all.filter(v => v.type === type); const cur = w[key];
    return <label className="og-wc-f"><span>{label}（{VAR_CN[type]}）</span><select aria-label={label} value={cur || ''} onChange={e => set({ [key]: e.target.value || undefined })}>
      <option value="">不绑定</option>{cur && !list.some(v => v.id === cur) && <option value={cur}>已删除的变量</option>}
      {list.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</select></label>; };
  const show: ShowCond = w.show || { mode: 'always' };
  const setShow = (c: Partial<ShowCond>) => set({ show: { ...show, ...c } });
  return <aside className="og-card og-ws-cfg" aria-label="配置">
    <div className="og-ws-cfg-h"><b>{wName(w)}</b><small>{m.name} · 对照 Foundry {m.foundry.split(/[；;]/)[0]}</small>
      <button className="ic-btn" aria-label="取消选中" onClick={() => ed.select('')}><X size={14} /></button></div>
    <div className="og-ws-ptabs" role="tablist">{([['data', '数据设置'], ['show', '显示']] as const).map(([k, n]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{n}</button>)}</div>
    <div className="og-ws-cfg-b">
      {tab === 'data' ? <>
        {m.inp && varSel('输入变量', 'inVar', m.inp)}
        {m.out && varSel('输出变量', 'outVar', m.out)}
        {m.Config && <m.Config w={w} set={p => set(p, 'cfg:' + w.id)} app={ed.app} ontoId={ed.onto.id} />}
        {(m.opts || []).map(o => <label key={o.key} className="og-wc-f"><span>{o.label}</span>
          <select aria-label={m.name + o.label} value={String(w[o.key] ?? o.def({ onto: ed.onto }))} onChange={e => set({ [o.key]: e.target.value })}>
            {missingOpt(o, w, ed.onto, ed.extra) && <option value={String(w[o.key])} disabled>已不在本体里</option>}
            {o.choices({ onto: ed.onto, extra: ed.extra }).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>)}
        {!m.inp && !m.out && !m.Config && !(m.opts || []).length && <p className="og-wa-note">这个模块没有数据设置。</p>}
        {m.g !== '应用部件' && <p className="og-wa-note">{m.follows ? `输入：内置变量「当前选中」（跟随选中的${FOLLOW_CN[m.follows]}）。` : ''}原有模块通过内置变量「当前选中」和其他模块联动：在图或列表里点一个东西就写入它。</p>}
      </> : <>
        <label className="og-wc-f"><span>标题</span><input aria-label="模块标题" value={w.title || ''} placeholder={m.name} maxLength={30} onChange={e => set({ title: e.target.value || undefined }, 'title:' + w.id)} /></label>
        <div className="og-wc-f"><span>位置和大小</span><p className="og-wa-note">第 {w.r + 1} 行第 {w.c + 1} 列，占 {w.rs} 行 × {w.cs} 列。高度跟着网格走，这个模块建议{HEIGHT_CN[m.h]}{m.h === 'xs' ? '高度' : '一些'}{m.chart ? '；图表类不要只占半行' : ''}。在模块标题栏上调整跨格。</p></div>
        <fieldset className="og-wc-f"><legend>显示条件</legend>
          <select aria-label="显示条件" value={show.mode} onChange={e => setShow({ mode: e.target.value as ShowCond['mode'], v: show.v || all[1]?.id || PICK_VAR })}>
            <option value="always">总是显示</option><option value="has">变量有值时显示</option><option value="eq">变量等于某个值时显示</option></select>
          {show.mode !== 'always' && <select aria-label="条件变量" value={show.v || ''} onChange={e => setShow({ v: e.target.value })}>{all.map(v => <option key={v.id} value={v.id}>{v.name}（{VAR_CN[v.type]}）</option>)}</select>}
          {show.mode === 'eq' && <input aria-label="条件值" placeholder="值；对象集比较的是对象数" value={show.val || ''} onChange={e => setShow({ val: e.target.value })} />}
          {show.mode !== 'always' && <p className="og-wa-note">{condText(show, all)}。编辑时半透明显示，查看时条件不满足就隐藏。</p>}
        </fieldset>
        <div className="og-wc-row">
          <Button onClick={() => ed.dup(w)} disabled={!m.multi} title={m.multi ? '复制到这一页的空格' : '这个模块每页只能放一个'}><Copy size={14} />复制</Button>
          <Button onClick={() => ed.del(w)}><Trash2 size={14} />删除模块</Button></div>
      </>}
      <button className="og-ws-json-t" aria-expanded={json} onClick={() => setJson(!json)}>{json ? '收起 JSON' : '查看 JSON'}</button>
      {json && <pre className="og-ws-json" aria-label="模块配置 JSON">{JSON.stringify(w, null, 2)}</pre>}
    </div>
  </aside>;
}

function PageCfg({ ed }: { ed: Ed }) {
  const p = ed.page; const ps = ed.app.pages; const i = ps.findIndex(x => x.id === p.id);
  const move = (d: number) => ed.change(a => { const j = a.pages.findIndex(x => x.id === p.id); const [x] = a.pages.splice(j, 1); a.pages.splice(j + d, 0, x); });
  return <>
    <div className="og-ws-cfg-h"><b>页面设置</b><small>第 {i + 1} 页，共 {ps.length} 页</small></div>
    <div className="og-ws-cfg-b">
      <label className="og-wc-f"><span>页面名称</span><input aria-label="页面名称" value={p.name} maxLength={16} onChange={e => ed.change(a => { const x = pageOf(a, p.id); if (x) x.name = e.target.value; }, 'pname:' + p.id)} /></label>
      <p className="og-wa-note">网格 {p.rows} 行 × {p.cols} 列，{p.widgets.length} 个模块。网格大小在页头调整。</p>
      <div className="og-wc-row">
        <Button onClick={() => move(-1)} disabled={i === 0}><ArrowLeft size={14} />左移</Button>
        <Button onClick={() => move(1)} disabled={i === ps.length - 1}><ArrowRight size={14} />右移</Button></div>
      <div className="og-wc-row"><Button onClick={ed.addPage}><Plus size={14} />新建页面</Button><Button onClick={() => ed.delPage(p.id)} disabled={ps.length < 2}><Trash2 size={14} />删除这一页</Button></div>
      <p className="og-wa-note">点网格里的模块，在这里配置它的变量、标题和显示条件。</p>
    </div>
  </>;
}

// ---------- 版本 ----------
/** 模板、版本的缩略图：网格里各格放了什么 */
export function MiniMap({ rows, cols, items }: { rows: number; cols: number; items: { kind: string; r: number; c: number; rs?: number; cs?: number; title?: string }[] }) {
  return <div className="og-ws-mini" style={{ gridTemplateRows: `repeat(${rows}, 24px)`, gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
    {items.filter(x => MOD[x.kind]).map((x, i) => <i key={i} style={{ gridRow: `${x.r + 1} / span ${x.rs || 1}`, gridColumn: `${x.c + 1} / span ${x.cs || 1}` }}>{x.title || MOD[x.kind].name}</i>)}
  </div>;
}
export function Versions({ app, onRestore, onPublish, onClose }: { app: WsApp; onRestore: (v: WsVersion) => void; onPublish: (v: WsVersion) => void; onClose: () => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const draft = app.versions[0] ? diffBodies(app.versions[0].body, app, wName) : ['还没有保存过'];
  return <Modal title="版本" wide onClose={onClose}>
    <p className="og-ws-tip">每次保存记一个版本，保留最近 10 个。查看模式显示「已发布」的版本；恢复旧版本会把它另存为最新版本，可以撤销。</p>
    <div className="og-ws-vers">
      <div className="og-ws-ver draft"><div className="og-ws-ver-h"><b>编辑中</b><Pill kind="warn">草稿</Pill></div><ul>{draft.slice(0, 8).map((x, i) => <li key={i}>{x}</li>)}</ul></div>
      {app.versions.map((v, i) => <div key={v.ver} className="og-ws-ver" data-ver={v.ver}>
        <div className="og-ws-ver-h"><b>v{v.ver}</b><span>{v.at} · {v.who}</span>{app.pub?.ver === v.ver && <Pill kind="ok">已发布</Pill>}<em>{v.note}</em>
          <Button onClick={() => setOpen(open === v.ver ? null : v.ver)}>{open === v.ver ? '收起' : '看页面'}</Button>
          <Button onClick={() => onRestore(v)}>恢复这个版本</Button>
          <Button onClick={() => onPublish(v)} disabled={app.pub?.ver === v.ver}>发布这个版本</Button></div>
        <ul>{diffBodies(app.versions[i + 1]?.body, v.body, wName).slice(0, 8).map((x, k) => <li key={k}>{x}</li>)}</ul>
        {open === v.ver && <div className="og-ws-ver-pages">{v.body.pages.map(p => <div key={p.id}><small>{p.name}</small><MiniMap rows={p.rows} cols={p.cols} items={p.widgets} /></div>)}</div>}
      </div>)}
      {!app.versions.length && <p className="sub">还没有保存过版本。</p>}
    </div>
    <div className="actions"><Button onClick={onClose}>关闭</Button></div>
  </Modal>;
}
