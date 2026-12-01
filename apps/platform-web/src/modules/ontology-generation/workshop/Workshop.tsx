/* 演示搭建：一屏的网格大屏。专员选网格大小（最多 3 行 × 3 列），每格放一个模块，模块可以跨格；模块之间联动，按企业保存。
   模块定义在 registry.ts；这里负责网格、编辑、模板、全屏和选中联动。 */
import { Component, useCallback, useEffect, useLayoutEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { ArrowDownToLine, ArrowRightToLine, Copy, GripVertical, Maximize2, Minimize2, Shrink, X } from 'lucide-react';
import { useApp } from '../../../context';
import { Button, Modal } from '../../../ui';
import { clock, type ExtraSource } from '../api';
import { Pill, Quiet } from '../bits';
import { ontoHref } from '../resources';
import { useLive, useOg, type OgState } from '../store';
import { MOD, MODULE_LIST } from './registry';
import { GROUPS, type ModCtx, type ModuleDef, type Opt, type Pick as PickSel, type WidgetCfg, type WsApp } from './types';
import './workshop.css';

export const ENTS: [string, string][] = [['hd', '华东动力工厂'], ['bf', '北方能源公司'], ['lab', '实验室演示']];
const LV = 4;
/** 页头已经有标题，网格里不再放「页面标题」模块 */
const HIDDEN = new Set(['title']);
const LIB = MODULE_LIST.filter(m => !HIDDEN.has(m.k));

// ---------- 模板 ----------
type Seed = { kind: string; r: number; c: number; rs?: number; cs?: number };
const S = (kind: string, r: number, c: number, rs = 1, cs = 1): Seed => ({ kind, r, c, rs, cs });
interface Tpl { name: string; desc: string; title: string; sub: string; rows: number; cols: number; ws: Seed[] }
export const TPL: Record<string, Tpl> = {
  review: { name: '本体审阅', desc: '看生成结果对不对：类型、关系、待确认的推断、健康检查', title: '本体审阅', sub: '核对生成的类型、关系和字段来源；推断出来的关系逐条确认', rows: 3, cols: 3,
    ws: [S('type', 0, 0, 2, 2), S('detail', 0, 2, 2, 1), S('pending', 2, 0), S('health', 2, 1), S('attrs', 2, 2)] },
  dynamic: { name: '动态本体监控', desc: '看数据变化有没有及时进到本体，结构变化是否已处理', title: '动态本体监控', sub: '数据中台每次更新后，本体是否跟着变；结构变化是否已处理', rows: 3, cols: 3,
    ws: [S('daily', 0, 0, 1, 2), S('feed', 0, 2, 2, 1), S('ts', 1, 0, 1, 2), S('versions', 2, 0), S('upstream', 2, 1), S('banner', 2, 2)] },
  show: { name: '演示展示', desc: '给企业领导看的大屏，以图为主', title: '工厂设备本体一览', sub: '由数据中台「工厂主题库」自动生成，持续更新', rows: 3, cols: 3,
    ws: [S('star', 0, 0, 2, 2), S('stats', 0, 2), S('detail', 1, 2), S('share', 2, 0), S('chord', 2, 1), S('daily', 2, 2)] },
  quality: { name: '质量与来源核对', desc: '每个类型从哪来、怎么识别的、还有哪些要人工处理', title: '质量与来源核对', sub: '给数据中台和业务部门一起核对：来源、映射、识别方式', rows: 2, cols: 3,
    ws: [S('health', 0, 0), S('lineage', 0, 1, 1, 2), S('methods', 1, 0), S('mapping', 1, 1), S('pending', 1, 2)] },
  handoff: { name: '上下游对接', desc: '本体从哪来（中台）、给谁用（下游接口），附本体说明书', title: '上下游对接', sub: '上游：数据中台资产；下游：查询、订阅、导出接口', rows: 2, cols: 3,
    ws: [S('upstream', 0, 0), S('downstream', 0, 1, 1, 2), S('lineage', 1, 0, 1, 2), S('doc', 1, 2)] },
  blank: { name: '空白演示', desc: '从零开始挑模块，默认 3 × 3', title: '新演示', sub: '', rows: 3, cols: 3, ws: [] },
};
const ENT_TPL: Record<string, string> = { hd: 'review', bf: 'dynamic', lab: 'show' };

let seq = 1; const nid = () => 'w' + Date.now().toString(36) + (seq++);
const widgets = (tpl: string): WidgetCfg[] => TPL[tpl].ws.filter(x => MOD[x.kind]).map(x => ({ id: nid(), kind: x.kind, r: x.r, c: x.c, rs: x.rs || 1, cs: x.cs || 1 }));
const newApp = (tpl: string, ontology_id: string): WsApp => { const t = TPL[tpl]; return { lv: LV, tpl, ver: 1, saved: '—', ontology_id, title: t.title, sub: t.sub, rows: t.rows, cols: t.cols, widgets: widgets(tpl) }; };
const valid = (a: WsApp | undefined, s: OgState): boolean => !!a && a.lv === LV && a.widgets.every(w => MOD[w.kind]) && s.ontos.some(o => o.id === a.ontology_id);

// ---------- 网格占用 ----------
type Rect = { r: number; c: number; rs: number; cs: number };
type Slot = { r: number; c: number };
const cellsOf = (x: Rect) => { const out: string[] = []; for (let i = x.r; i < x.r + x.rs; i++) for (let j = x.c; j < x.c + x.cs; j++) out.push(i + ',' + j); return out; };
/** 矩形在网格内，且不和别的模块（except 除外）重叠 */
function fits(a: WsApp, x: Rect, except?: string) {
  if (x.r < 0 || x.c < 0 || x.r + x.rs > a.rows || x.c + x.cs > a.cols) return false;
  const used = new Set(a.widgets.filter(w => w.id !== except).flatMap(cellsOf));
  return cellsOf(x).every(k => !used.has(k));
}
const emptySlots = (a: WsApp) => { const used = new Set(a.widgets.flatMap(cellsOf)); const out: Slot[] = []; for (let r = 0; r < a.rows; r++) for (let c = 0; c < a.cols; c++) if (!used.has(r + ',' + c)) out.push({ r, c }); return out; };

/** 配置的值已经不在可选项里（例如类型被移出本体）：下拉框要照实显示，不能看起来选中了第一项 */
const missingOpt = (o: Opt, w: WidgetCfg, onto: ModCtx['onto'], extra: ExtraSource[]) => typeof w[o.key] === 'string' && !o.choices({ onto, extra }).some(([v]) => v === w[o.key]);

/** 跟随选中的设置：模块有「follow」配置项时按配置，否则只要模块声明了跟随就跟随 */
function follows(m: ModuleDef, w: WidgetCfg, onto: ModCtx['onto']) {
  if (!m.follows) return false; const opt = m.opts?.find(o => o.key === 'follow' || (o.key === 'target' && m.k === 'time'));
  return !opt || (w[opt.key] ?? opt.def({ onto })) !== 'fixed';
}

// ---------- 单个模块出错时不影响整页 ----------
class Guard extends Component<{ children: ReactNode; name: string }, { err: boolean }> {
  state = { err: false };
  static getDerivedStateFromError() { return { err: true }; }
  componentDidCatch(e: unknown) { console.error(e); }
  render() { return this.state.err ? <Quiet title="这个模块加载失败">{this.props.name}暂时无法显示，其他模块不受影响。刷新页面可以重试。</Quiet> : this.props.children; }
}

export default function Workshop() {
  const app = useApp(); const og = useOg(); const { state, mutate } = og;
  const ent = ENTS.some(e => e[0] === state.ws.ent) ? state.ws.ent : 'hd';
  const stored = state.ws.apps[ent];
  // 没有存过、格式过旧或绑定的本体已不存在时，按企业的默认模板新建
  useEffect(() => { if (!valid(stored, state)) mutate(d => { d.ws.ent = ent; d.ws.apps[ent] = newApp(stored && TPL[stored.tpl] ? stored.tpl : ENT_TPL[ent], d.cur); }); }, [stored, state, ent, mutate]);
  const cur = valid(stored, state) ? stored! : null;
  const onto = og.onto(cur?.ontology_id);
  useLive(cur ? onto.id : undefined);

  const [editing, setEditing] = useState(false);
  const [pick, setPick] = useState<PickSel>(null);
  const [hist, setHist] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [slot, setSlot] = useState<Slot | null>(null);
  const [tplOpen, setTplOpen] = useState(false);
  const [flash, setFlash] = useState('');
  const [full, setFull] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { setPick(null); setHist([]); setSlot(null); }, [ent, cur?.ontology_id]);
  useEffect(() => () => { if (document.fullscreenElement) void document.exitFullscreen(); }, []);
  // 页面高度：从页面顶端到窗口底部，网格占满剩下的空间，不出现上下滚动
  const [top, setTop] = useState(0);
  const ready = !!cur;
  useLayoutEffect(() => { const f = () => { if (root.current && !document.fullscreenElement) setTop(root.current.getBoundingClientRect().top + window.scrollY); }; f(); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, [ready, app.path]); // 地址变化时，上方的「返回来源」条可能出现或消失
  useEffect(() => { const f = () => setFull(!!root.current && document.fullscreenElement === document.documentElement); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, []);

  /** 改当前企业的演示页；先记一步撤销 */
  const change = useCallback((fn: (a: WsApp) => void, undoable = true) => {
    if (!cur) return;
    if (undoable) setHist(h => [...h.slice(-29), JSON.stringify({ widgets: cur.widgets, rows: cur.rows, cols: cur.cols, tpl: cur.tpl, title: cur.title, sub: cur.sub })]);
    mutate(d => fn(d.ws.apps[d.ws.ent]));
  }, [cur, mutate]);
  const blink = (id: string) => { setFlash(id); setTimeout(() => setFlash(''), 1200); };

  if (!cur) return <div className="og-page"><Quiet title="正在准备演示页" /></div>;
  const entName = ENTS.find(e => e[0] === ent)![1];
  const count = (k: string) => cur.widgets.filter(w => w.kind === k).length;
  const canAdd = (k: string) => !!MOD[k].multi || !count(k);
  const free = emptySlots(cur);

  const add = (k: string) => {
    const m = MOD[k];
    if (!canAdd(k)) { const w = cur.widgets.find(x => x.kind === k)!; app.toast(`「${m.name}」已经在第 ${w.r + 1} 行第 ${w.c + 1} 列，这个模块只能放一个`); blink(w.id); return; }
    const at = slot && free.some(s => s.r === slot.r && s.c === slot.c) ? slot : free[0];
    if (!at) { app.toast('格子已经放满。先删掉一个模块，或者把网格调大'); return; }
    const id = nid(); change(a => { a.widgets.push({ id, kind: k, r: at.r, c: at.c, rs: 1, cs: 1 }); });
    setSlot(null); app.toast(`已把「${m.name}」放到第 ${at.r + 1} 行第 ${at.c + 1} 列`); blink(id);
  };
  const resize = (rows: number, cols: number) => {
    const out = cur.widgets.filter(w => w.r >= rows || w.c >= cols);
    change(a => { a.rows = rows; a.cols = cols; a.widgets = a.widgets.filter(w => w.r < rows && w.c < cols).map(w => ({ ...w, rs: Math.min(w.rs, rows - w.r), cs: Math.min(w.cs, cols - w.c) })); });
    if (out.length) app.toast(`网格变小，${out.map(w => '「' + MOD[w.kind].name + '」').join('')}放不下，已移出（可以撤销）`);
  };
  const undo = () => { const last = hist[hist.length - 1]; if (!last) return; const h: Pick<WsApp, 'widgets' | 'rows' | 'cols' | 'tpl' | 'title' | 'sub'> = JSON.parse(last); setHist(hist.slice(0, -1)); mutate(d => {
    const a = d.ws.apps[d.ws.ent]; const text = new Map(a.widgets.map(w => [w.id, w.text]));
    // 文字不算一步操作：撤销布局时，后来写的标题和文字说明要留下。换模板会连标题一起换，撤销时一起还原
    const keep = a.tpl === h.tpl ? { title: a.title, sub: a.sub } : {};
    Object.assign(a, h, keep); a.widgets.forEach(w => { if (typeof text.get(w.id) === 'string') w.text = text.get(w.id); });
  }); app.toast('已撤销'); };
  const saveApp = () => { mutate(d => { const a = d.ws.apps[d.ws.ent]; a.ver++; a.saved = '11-17 ' + clock(); }); setEditing(false); setHist([]); setSlot(null); app.toast(`已保存为 v${cur.ver + 1}，「${entName}」的人员打开就是这个样子`); };
  const setEnt = (k: string) => { mutate(d => { d.ws.ent = k; }); setHist([]); app.toast(`已切换到「${ENTS.find(x => x[0] === k)![1]}」的演示页`); };
  // 整个页面进入全屏，演示页盖住其余部分。只把演示页放进全屏的话，平台的提示条在它外面，看不见
  const toggleFull = () => { if (document.fullscreenElement) void document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => app.toast('浏览器不允许全屏。可以按 F11 或把窗口最大化')); };
  /** 拖一个模块到别处：空格就移过去（放得下时保留跨格），落在别的模块上就互换位置 */
  const drop = (id: string, target: Slot | string) => {
    const w = cur.widgets.find(x => x.id === id); if (!w) return;
    if (typeof target === 'string') {
      if (target === id) return;
      change(a => { const x = a.widgets.find(y => y.id === id)!, y = a.widgets.find(z => z.id === target)!; const rx = { r: x.r, c: x.c, rs: x.rs, cs: x.cs }; Object.assign(x, { r: y.r, c: y.c, rs: y.rs, cs: y.cs }); Object.assign(y, rx); });
    } else {
      const keep = fits(cur, { ...target, rs: w.rs, cs: w.cs }, id);
      change(a => { const x = a.widgets.find(y => y.id === id)!; Object.assign(x, target, keep ? {} : { rs: 1, cs: 1 }); });
    }
    blink(id);
  };

  const ctxFor = (w: WidgetCfg, height: number): ModCtx => ({
    onto, pick, editing, ent, height, setPick,
    setCfg: patch => change(a => { const x = a.widgets.find(y => y.id === w.id); if (x) Object.assign(x, patch); }, !(('text' in patch) || ('sub' in patch))),
    setOntology: id => { change(a => { a.ontology_id = id; }); setPick(null); },
    goTab: tab => { if (document.fullscreenElement) void document.exitFullscreen(); app.go(app.source(ontoHref(onto.id, tab))); },
  });

  return <div ref={root} className={'og-ws' + (editing ? ' editing' : '') + (full ? ' full' : '')} style={full ? undefined : { height: `calc(100vh - ${Math.max(0, top)}px)` }}>
    <header className="og-ws-head">
      <div className="og-ws-titles">
        {editing ? <>
          <input className="og-ws-in-t" aria-label="页面标题" maxLength={30} value={cur.title} onChange={e => change(a => { a.title = e.target.value; }, false)} placeholder="页面标题" />
          <input className="og-ws-in-s" aria-label="一句说明" maxLength={80} value={cur.sub} onChange={e => change(a => { a.sub = e.target.value; }, false)} placeholder="一句说明（可不填）" />
        </> : <><h1>{cur.title || entName}</h1>{cur.sub && <p>{cur.sub}</p>}</>}
      </div>
      <div className="og-ws-meta">
        <span className="og-ws-onto">{onto.name}</span>
        {onto.dynamic ? <Pill kind="live">持续更新中 · {onto.updated}</Pill> : <Pill>未开启持续更新</Pill>}
        <small>{entName} · {TPL[cur.tpl]?.name || '自定义'} · v{cur.ver}</small>
      </div>
      <div className="og-ws-ctl">
        {!full && <select value={ent} onChange={e => setEnt(e.target.value)} aria-label="企业">{ENTS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>}
        {!full && <div className="og-seg" role="group" aria-label="模式"><button className={editing ? '' : 'on'} aria-pressed={!editing} onClick={() => { setEditing(false); setSlot(null); }}>查看</button><button className={editing ? 'on' : ''} aria-pressed={editing} onClick={() => setEditing(true)}>编辑</button></div>}
        {editing ? <>
          <span className="og-ws-grid-ctl">网格
            <select aria-label="行数" value={cur.rows} onChange={e => resize(+e.target.value, cur.cols)}>{[1, 2, 3].map(n => <option key={n} value={n}>{n} 行</option>)}</select>×
            <select aria-label="列数" value={cur.cols} onChange={e => resize(cur.rows, +e.target.value)}>{[1, 2, 3].map(n => <option key={n} value={n}>{n} 列</option>)}</select></span>
          <Button onClick={() => setTplOpen(true)}>换模板</Button><Button onClick={undo} disabled={!hist.length}>撤销</Button><Button primary onClick={saveApp}>保存</Button>
        </> : <>
          {!full && <Button onClick={() => setEditing(true)}>编辑这个演示</Button>}
          <Button primary onClick={toggleFull}>{full ? <Minimize2 size={15} /> : <Maximize2 size={15} />}{full ? '退出全屏' : '全屏'}</Button>
        </>}
      </div>
    </header>
    <div className="og-ws-body">
      {editing && <Library q={q} setQ={setQ} add={add} count={count} canAdd={canAdd} free={free.length} slot={slot} />}
      <div className="og-ws-grid" style={{ gridTemplateRows: `repeat(${cur.rows}, minmax(0, 1fr))`, gridTemplateColumns: `repeat(${cur.cols}, minmax(0, 1fr))` }}>
        {cur.widgets.map(w => <Cell key={w.id} w={w} cur={cur} editing={editing} flash={flash === w.id} onto={onto} ctxFor={ctxFor} change={change} drop={drop} toast={app.toast} free={free} />)}
        {free.map(s => { const on = slot?.r === s.r && slot.c === s.c;
          return <div key={s.r + ',' + s.c} className={'og-ws-slot' + (on ? ' on' : '')} style={{ gridRow: s.r + 1, gridColumn: s.c + 1 }}
            onDragOver={e => { if (editing) e.preventDefault(); }} onDrop={e => { const id = e.dataTransfer.getData('text/og-widget'); if (id) drop(id, s); }}>
            {editing && <button type="button" onClick={() => setSlot(s)}>{on ? '在左侧模块库里点一个模块，放到这里' : '＋ 放一个模块'}</button>}
          </div>; })}
      </div>
    </div>
    {tplOpen && <Modal title="换模板" wide onClose={() => setTplOpen(false)}>
      <p className="og-ws-tip">模板是一组预先摆好位置的模块。换模板会替换当前页面上的模块和网格大小，可以撤销。</p>
      <div className="og-ws-tpls">{Object.entries(TPL).map(([k, t]) => <button key={k} className={'og-ws-tpl' + (cur.tpl === k ? ' on' : '')} onClick={() => { setTplOpen(false); change(a => { Object.assign(a, { tpl: k, title: t.title, sub: t.sub, rows: t.rows, cols: t.cols, widgets: widgets(k) }); }); app.toast('已套用模板「' + t.name + '」'); }}>
        <b>{t.name}</b><span>{t.desc}</span><MiniMap t={t} /></button>)}</div>
      <div className="actions"><Button onClick={() => setTplOpen(false)}>取消</Button></div>
    </Modal>}
  </div>;
}

// ---------- 模块库 ----------
function Library({ q, setQ, add, count, canAdd, free, slot }: { q: string; setQ: (v: string) => void; add: (k: string) => void; count: (k: string) => number; canAdd: (k: string) => boolean; free: number; slot: Slot | null }) {
  const hit = (m: ModuleDef) => !q || (m.name + m.desc + m.ref).toLowerCase().includes(q.toLowerCase());
  return <aside className="og-card og-ws-lib" aria-label="模块库">
    <div className="og-ws-lib-h"><b>模块库</b><small>{LIB.length} 个模块 · 每个默认只能放一个，标「可多次」的除外</small></div>
    <p className={'og-ws-lib-where' + (free ? '' : ' full')}>{slot ? `点一个模块，放到第 ${slot.r + 1} 行第 ${slot.c + 1} 列` : free ? `还有 ${free} 个空格。点模块放到第一个空格，或先点网格里的空格` : '格子已经放满。删掉一个模块或把网格调大后再添加'}</p>
    <input className="og-ws-q" placeholder="搜索模块" aria-label="搜索模块" value={q} onChange={e => setQ(e.target.value)} />
    {GROUPS.map(g => { const ms = LIB.filter(m => m.g === g && hit(m)); if (!ms.length) return null;
      return <div key={g} className="og-ws-lib-g"><h4>{g}</h4>{ms.map(m => { const n = count(m.k), ok = canAdd(m.k);
        return <button key={m.k} className={'og-ws-lib-it' + (ok ? '' : ' used')} title={ok ? '放到网格里' : '已在页面上，点击定位'} onClick={() => add(m.k)}>
          <b>{m.name}{m.multi && <em className="tag">可多次</em>}{n > 0 && <em className="tag ok">已放{m.multi && n > 1 ? ' ' + n : ''}</em>}{m.fromV2 && <em className="tag v2">原有功能</em>}</b>
          <span>{m.desc}</span></button>; })}</div>; })}
    {!LIB.some(hit) && <p className="sub">没有匹配的模块</p>}
  </aside>;
}

// ---------- 一个格子里的模块 ----------
function Cell({ w, cur, editing, flash, onto, ctxFor, change, drop, toast, free }: { w: WidgetCfg; cur: WsApp; editing: boolean; flash: boolean; onto: ModCtx['onto']; ctxFor: (w: WidgetCfg, h: number) => ModCtx; change: (fn: (a: WsApp) => void, undoable?: boolean) => void; drop: (id: string, t: Slot | string) => void; toast: (t: string) => void; free: Slot[] }) {
  const m = MOD[w.kind]; const { extra } = useOg().state;
  const body = useRef<HTMLDivElement>(null); const [h, setH] = useState(200);
  useLayoutEffect(() => { const el = body.current; if (!el) return; const ro = new ResizeObserver(() => setH(Math.max(60, Math.round(el.clientHeight)))); ro.observe(el); return () => ro.disconnect(); }, []);
  const set = (patch: Partial<WidgetCfg>) => change(a => { const x = a.widgets.find(y => y.id === w.id); if (x) Object.assign(x, patch); });
  const canRight = fits(cur, { r: w.r, c: w.c, rs: w.rs, cs: w.cs + 1 }, w.id);
  const canDown = fits(cur, { r: w.r, c: w.c, rs: w.rs + 1, cs: w.cs }, w.id);
  const head = editing || !m.bare;
  const Body = m.Component;
  return <section className={'og-ws-cell k-' + w.kind + (flash ? ' flash' : '') + (m.bare && !editing ? ' bare' : '')} aria-label={m.name}
    style={{ gridRow: `${w.r + 1} / span ${w.rs}`, gridColumn: `${w.c + 1} / span ${w.cs}` }}
    onDragOver={e => { if (editing) e.preventDefault(); }} onDrop={(e: DragEvent) => { const id = e.dataTransfer.getData('text/og-widget'); if (id) drop(id, w.id); }}>
    {head && <div className="og-ws-cell-h" draggable={editing} onDragStart={e => { e.dataTransfer.setData('text/og-widget', w.id); e.dataTransfer.effectAllowed = 'move'; }} title={editing ? '拖动标题栏可以移到空格，或和别的模块换位置' : undefined}>
      {editing && <GripVertical size={14} className="og-ws-grip" aria-hidden="true" />}
      <b>{m.name}</b>
      {!editing && follows(m, w, onto) && <small className="og-ws-follow">跟随选中</small>}
      {editing && <div className="og-ws-tools">
        {(m.opts || []).map(o => <select key={o.key} title={o.label} aria-label={m.name + o.label} value={String(w[o.key] ?? o.def({ onto }))} onChange={e => set({ [o.key]: e.target.value })}>
          {missingOpt(o, w, onto, extra) && <option value={String(w[o.key])} disabled>{o.label}：已不在本体里</option>}
          {o.choices({ onto, extra }).map(([v, l]) => <option key={v} value={v}>{o.label}：{l}</option>)}</select>)}
        <button className="ic-btn" title="向右多占一格" aria-label={m.name + '向右多占一格'} disabled={!canRight} onClick={() => set({ cs: w.cs + 1 })}><ArrowRightToLine size={14} /></button>
        <button className="ic-btn" title="向下多占一格" aria-label={m.name + '向下多占一格'} disabled={!canDown} onClick={() => set({ rs: w.rs + 1 })}><ArrowDownToLine size={14} /></button>
        {(w.rs > 1 || w.cs > 1) && <button className="ic-btn" title="缩回一格" aria-label={m.name + '缩回一格'} onClick={() => set({ rs: 1, cs: 1 })}><Shrink size={14} /></button>}
        {m.multi && <button className="ic-btn" title="复制一个到空格" aria-label={'复制一个' + m.name} onClick={() => { const s = free[0]; if (!s) { toast('没有空格了'); return; } change(a => { a.widgets.push({ ...w, id: nid(), r: s.r, c: s.c, rs: 1, cs: 1 }); }); }}><Copy size={14} /></button>}
        <button className="ic-btn del" title="删除" aria-label={'删除' + m.name} onClick={() => { change(a => { a.widgets = a.widgets.filter(x => x.id !== w.id); }); toast('已删除「' + m.name + '」，可以撤销'); }}><X size={14} /></button>
      </div>}
    </div>}
    <div ref={body} className="og-ws-cell-b"><Guard name={m.name}><Body w={w} ctx={ctxFor(w, h)} /></Guard></div>
  </section>;
}

/** 模板缩略图：网格里各格放了什么 */
function MiniMap({ t }: { t: Tpl }) {
  return <div className="og-ws-mini" style={{ gridTemplateRows: `repeat(${t.rows}, 24px)`, gridTemplateColumns: `repeat(${t.cols}, 1fr)` }}>
    {t.ws.filter(x => MOD[x.kind]).map((x, i) => <i key={i} style={{ gridRow: `${x.r + 1} / span ${x.rs || 1}`, gridColumn: `${x.c + 1} / span ${x.cs || 1}` }}>{MOD[x.kind].name}</i>)}
  </div>;
}
