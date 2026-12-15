/* 演示搭建：照 Foundry Workshop 的演示应用。一个应用有多个页面，每页是一屏的网格（最多 3 行 × 3 列），每格放一个模块，模块可以跨格；按企业保存。
   编辑时三栏：左边布局、模块库、变量，中间网格，右边配置。模块之间通过变量联动（内置变量「当前选中」接原有的选中联动），按钮和表格发出事件。
   保存记版本，查看模式显示已发布的版本。模块定义在 registry.ts；数据和模板在 app.ts；编辑器面板在 Editor.tsx；这里负责状态、网格、事件和全屏。 */
import { Component, useCallback, useEffect, useLayoutEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { ArrowDownToLine, ArrowRightToLine, GripVertical, History, Maximize2, Minimize2, Plus, Shrink, X } from 'lucide-react';
import { useApp } from '../../../context';
import { Button, Modal } from '../../../ui';
import { Pill, Quiet } from '../bits';
import { ontoHref } from '../resources';
import { mainOf, objById, runAction, SEM_ME, stamp } from '../sem/model';
import { useSem } from '../sem/use';
import { useLive, useOg, type OgState } from '../store';
import type { OAction } from '../om/model';
import { bodyFromTpl, bodyOf, emptySlots, ENT_TPL, fits, liveText, LV, migrate, newApp, nid, PICK_DEF, propOf, sameBody, showOk, TPL, type Slot } from './app';
import { ConfigPanel, LeftPanel, Library, MiniMap, Versions, wName, type Ed, type LeftTab } from './Editor';
import { ActionForm, PropList } from './modules/app-widgets';
import { MOD } from './registry';
import { PICK_VAR, type AppBody, type ModCtx, type ModuleDef, type Pick as PickSel, type VarVal, type WidgetCfg, type WsApp, type WsAppV4, type WsEvent, type WsPage, type WsVar } from './types';
import './workshop.css';

export const ENTS: [string, string][] = [['hd', '华东动力工厂'], ['bf', '北方能源公司'], ['lab', '实验室演示']];
const KINDS = new Set(Object.keys(MOD));
const kindsOk = (ws: WidgetCfg[]) => ws.every(w => MOD[w.kind]);
const valid = (a: WsApp | WsAppV4 | undefined, s: OgState): a is WsApp => !!a && a.lv === LV && a.pages?.length > 0 && a.pages.every(p => kindsOk(p.widgets)) && s.ontos.some(o => o.id === a.ontology_id);
/** 旧格式（lv 4）而且模块都还在：迁移，不丢布局 */
const migratable = (a: WsApp | WsAppV4 | undefined, s: OgState): a is WsAppV4 => !!a && a.lv === 4 && Array.isArray(a.widgets) && kindsOk(a.widgets) && s.ontos.some(o => o.id === a.ontology_id);
const appOf = (d: OgState) => d.ws.apps[d.ws.ent] as WsApp;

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
  // 旧格式转成多页面；没有存过、模块已不在模块库或绑定的本体已不存在时，按企业的默认模板新建
  const tpl0 = stored?.tpl;
  useEffect(() => {
    if (migratable(stored, state)) mutate(d => { d.ws.ent = ent; const a = d.ws.apps[ent]; if (a?.lv === 4) d.ws.apps[ent] = migrate(a); }); // 开发模式下效果会跑两次，第二次已经是新格式
    else if (!valid(stored, state)) mutate(d => { d.ws.ent = ent; const o = d.ontos.find(x => x.id === d.cur) || d.ontos[0]; d.ws.apps[ent] = newApp(tpl0 && TPL[tpl0] ? tpl0 : ENT_TPL[ent], o.id, mainOf(d, o), KINDS); });
  }, [stored, state, ent, mutate, tpl0]);
  const cur = valid(stored, state) ? stored : null;
  const onto = og.onto(cur?.ontology_id);
  useLive(cur ? onto.id : undefined);
  const { s, sem, edit: semEdit } = useSem(onto.id);

  const [editing, setEditing] = useState(false);
  const [pick, setPick] = useState<PickSel>(null);
  const [hist, setHist] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [slot, setSlot] = useState<Slot | null>(null);
  const [dlg, setDlg] = useState<'' | 'tpl' | 'ver' | 'save'>('');
  const [flash, setFlash] = useState('');
  const [full, setFull] = useState(false);
  const [pageId, setPageId] = useState('');
  const [sel, setSel] = useState('');
  const [left, setLeft] = useState<LeftTab>('lib');
  const [rt, setRt] = useState<Record<string, VarVal>>({});
  const [drawer, setDrawer] = useState('');
  const [act, setAct] = useState<{ a: OAction; obj: string; rest: WsEvent[] } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const lastUndo = useRef({ key: '', at: 0 });
  useEffect(() => { setPick(null); setHist([]); setSlot(null); setRt({}); setPageId(''); setSel(''); setDrawer(''); setAct(null); }, [ent, cur?.ontology_id]);
  useEffect(() => () => { if (document.fullscreenElement) void document.exitFullscreen(); }, []);
  // 页面高度：从页面顶端到窗口底部，网格占满剩下的空间，不出现上下滚动
  const [top, setTop] = useState(0);
  const ready = !!cur;
  useLayoutEffect(() => { const f = () => { if (root.current && !document.fullscreenElement) setTop(root.current.getBoundingClientRect().top + window.scrollY); }; f(); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, [ready, app.path]); // 地址变化时，上方的「返回来源」条可能出现或消失
  useEffect(() => { const f = () => setFull(!!root.current && document.fullscreenElement === document.documentElement); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, []);

  /** 改当前企业的草稿；先记一步撤销。undoable 为字符串时，连续同一个键的改动只记一步（打字） */
  const change = useCallback((fn: (a: WsApp) => void, undoable: boolean | string = true) => {
    if (!cur) return;
    const now = Date.now(); const merge = typeof undoable === 'string' && lastUndo.current.key === undoable && now - lastUndo.current.at < 1500;
    lastUndo.current = { key: typeof undoable === 'string' ? undoable : '', at: now };
    if (undoable && !merge) setHist(h => [...h.slice(-29), JSON.stringify(bodyOf(cur))]);
    mutate(d => fn(appOf(d)));
  }, [cur, mutate]);
  const blink = (id: string) => { setFlash(id); setTimeout(() => setFlash(''), 1200); };

  if (!cur) return <div className="og-page"><Quiet title="正在准备演示页" /></div>;
  const entName = ENTS.find(e => e[0] === ent)![1];
  // 查看模式显示已发布的版本；还没发布过时显示草稿
  const body: AppBody = !editing && cur.pub ? cur.pub.body : cur;
  const page = body.pages.find(p => p.id === pageId) || body.pages[0];
  const dirty = !cur.pub || !sameBody(cur, cur.pub.body);
  const changePage = (fn: (p: WsPage, a: WsApp) => void, undoable: boolean | string = true) => change(a => { const p = a.pages.find(x => x.id === page.id); if (p) fn(p, a); }, undoable);
  const count = (k: string) => page.widgets.filter(w => w.kind === k).length;
  const canAdd = (k: string) => !!MOD[k].multi || !count(k);
  const free = emptySlots(page);

  // ---------- 变量 ----------
  const vget = (id: string | undefined): WsVar | undefined => {
    if (!id) return undefined;
    if (id === PICK_VAR) return { ...PICK_DEF, t: pick?.k, value: pick?.inst || pick?.k || pick?.rel || '' };
    const d = body.vars.find(v => v.id === id); return d && { ...d, ...rt[id] };
  };
  const vset = (id: string | undefined, val: VarVal) => {
    if (!id) return;
    if (id === PICK_VAR) { setPick(val.value ? { inst: val.value, k: objById(onto, s, sem, val.value)?.t } : null); return; }
    setRt(r => ({ ...r, [id]: { ...r[id], ...val } }));
  };
  const vars = { list: [PICK_DEF, ...body.vars], get: vget, set: vset };

  // ---------- 事件：按顺序执行；执行动作要先填表，后面的事件等提交成功后再执行 ----------
  const emit = (evs: WsEvent[], obj?: string) => {
    for (let i = 0; i < evs.length; i++) {
      const ev = evs[i];
      if (ev.kind === 'page') { if (body.pages.some(p => p.id === ev.page)) { setPageId(ev.page); setSel(''); } else app.toast('要切换的页面已经删除'); }
      else if (ev.kind === 'drawer') setDrawer(ev.v);
      else if (ev.kind === 'setVar') { const v = vget(ev.v); if (!v) { app.toast('变量已经删除'); continue; }
        if (v.type === 'set') { const [k, x] = ev.val.split(/\s*=\s*/); const t = s.types.find(y => y.id === v.t); const p = propOf(t, k || '');
          vset(ev.v, { filters: !ev.val ? [] : p ? [...(v.filters || []).filter(f => f.prop !== p.id), { prop: p.id, val: x || '' }] : v.filters }); }
        else vset(ev.v, { value: ev.val }); }
      else { const a = s.actions.find(x => x.id === ev.action); const id = obj || vget(ev.v)?.value;
        if (!a) app.toast('这个动作类型已经不在本体里');
        else if (!id || !objById(onto, s, sem, id)) app.toast(`先选一个对象，再执行「${a.name}」`);
        else setAct({ a, obj: id, rest: evs.slice(i + 1) });
        return; }
    }
  };
  const submitAction = (values: Record<string, string>) => {
    if (!act) return; let n = 0;
    semEdit(d => { n = runAction(d, s, onto, act.a, act.obj, values).length; });
    app.toast(n ? `已执行「${act.a.name}」：写了 ${n} 条编辑，源表不变` : `「${act.a.name}」没有改动任何属性`);
    const rest = act.rest; setAct(null); if (rest.length) emit(rest, act.obj);
  };
  const visible = (w: WidgetCfg) => showOk(w.show, onto, s, sem, vget);

  // ---------- 编辑 ----------
  const add = (k: string) => {
    const m = MOD[k];
    if (!canAdd(k)) { const w = page.widgets.find(x => x.kind === k)!; app.toast(`「${m.name}」已经在第 ${w.r + 1} 行第 ${w.c + 1} 列，这个模块每页只能放一个`); blink(w.id); setSel(w.id); return; }
    const at = slot && free.some(x => x.r === slot.r && x.c === slot.c) ? slot : free[0];
    if (!at) { app.toast('这一页的格子已经放满。先删掉一个模块，或者把网格调大'); return; }
    const id = nid(); changePage(p => { p.widgets.push({ id, kind: k, r: at.r, c: at.c, rs: 1, cs: 1 }); });
    setSlot(null); setSel(id); app.toast(`已把「${m.name}」放到第 ${at.r + 1} 行第 ${at.c + 1} 列`); blink(id);
  };
  const resize = (rows: number, cols: number) => {
    const out = page.widgets.filter(w => w.r >= rows || w.c >= cols);
    changePage(p => { p.rows = rows; p.cols = cols; p.widgets = p.widgets.filter(w => w.r < rows && w.c < cols).map(w => ({ ...w, rs: Math.min(w.rs, rows - w.r), cs: Math.min(w.cs, cols - w.c) })); });
    if (out.length) app.toast(`网格变小，${out.map(w => '「' + wName(w) + '」').join('')}放不下，已移出（可以撤销）`);
  };
  const undo = () => { const last = hist[hist.length - 1]; if (!last) return; const h: AppBody = JSON.parse(last); setHist(hist.slice(0, -1)); lastUndo.current.key = ''; mutate(d => {
    const a = appOf(d); const text = new Map(a.pages.flatMap(p => p.widgets).map(w => [w.id, w.text]));
    // 文字不算一步操作：撤销布局时，后来写的标题和文字说明要留下。换模板会连标题一起换，撤销时一起还原
    const keep = a.tpl === h.tpl ? { title: a.title, sub: a.sub } : {};
    Object.assign(a, h, keep); a.pages.forEach(p => p.widgets.forEach(w => { if (typeof text.get(w.id) === 'string') w.text = text.get(w.id); }));
  }); app.toast('已撤销'); };
  /** 记一个版本（保留最近 10 个）；publish 时同时发布 */
  const snapshot = (a: WsApp, note: string, publish: boolean) => { a.ver++; a.saved = stamp(); const v = { ver: a.ver, at: a.saved, who: SEM_ME, note, body: bodyOf(a) };
    a.versions = [v, ...(a.versions || [])].slice(0, 10); if (publish) a.pub = v; };
  const saveApp = (note: string, publish: boolean) => { mutate(d => snapshot(appOf(d), note || '保存', publish)); setDlg(''); setHist([]); setSlot(null);
    if (publish) setEditing(false);
    app.toast(publish ? `已保存为 v${cur.ver + 1} 并发布，「${entName}」的人员打开就是这个样子` : `已保存为 v${cur.ver + 1}（草稿），查看模式仍显示已发布的版本`); };
  const setEnt = (k: string) => { mutate(d => { d.ws.ent = k; }); setHist([]); app.toast(`已切换到「${ENTS.find(x => x[0] === k)![1]}」的演示页`); };
  // 整个页面进入全屏，演示页盖住其余部分。只把演示页放进全屏的话，平台的提示条在它外面，看不见
  const toggleFull = () => { if (document.fullscreenElement) void document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => app.toast('浏览器不允许全屏。可以按 F11 或把窗口最大化')); };
  /** 拖一个模块到别处：空格就移过去（放得下时保留跨格），落在别的模块上就互换位置 */
  const drop = (id: string, target: Slot | string) => {
    const w = page.widgets.find(x => x.id === id); if (!w) return;
    if (typeof target === 'string') {
      if (target === id) return;
      changePage(p => { const x = p.widgets.find(y => y.id === id)!, y = p.widgets.find(z => z.id === target)!; const rx = { r: x.r, c: x.c, rs: x.rs, cs: x.cs }; Object.assign(x, { r: y.r, c: y.c, rs: y.rs, cs: y.cs }); Object.assign(y, rx); });
    } else {
      const keep = fits(page, { ...target, rs: w.rs, cs: w.cs }, id);
      changePage(p => { const x = p.widgets.find(y => y.id === id)!; Object.assign(x, target, keep ? {} : { rs: 1, cs: 1 }); });
    }
    blink(id);
  };
  const goPage = (id: string) => { setPageId(id); setSlot(null); };
  const ed: Ed = {
    app: cur, page, sel: editing ? page.widgets.find(w => w.id === sel) : undefined, onto, extra: state.extra,
    vars, live: v => liveText(onto, s, sem, v, vget), overridden: id => id === PICK_VAR ? !!pick : !!rt[id], resetVar: id => { if (id === PICK_VAR) setPick(null); else setRt(r => { const x = { ...r }; delete x[id]; return x; }); },
    change, setPage: goPage, select: setSel, toast: app.toast,
    addPage: () => { const id = nid('pg'); change(a => { a.pages.push({ id, name: '页面 ' + (a.pages.length + 1), rows: 2, cols: 2, widgets: [] }); }); goPage(id); setSel(''); app.toast('已新建页面，在右侧可以改名'); },
    delPage: id => { const p = cur.pages.find(x => x.id === id); if (!p || cur.pages.length < 2) return; change(a => { a.pages = a.pages.filter(x => x.id !== id); }); if (page.id === id) goPage(''); setSel(''); app.toast(`已删除页面「${p.name}」，可以撤销`); },
    dup: w => { const at = emptySlots(page)[0]; if (!at) { app.toast('这一页没有空格了'); return; } const id = nid(); changePage(p => { p.widgets.push({ ...structuredClone(w), id, r: at.r, c: at.c, rs: 1, cs: 1 }); }); setSel(id); blink(id); },
    del: w => { changePage(p => { p.widgets = p.widgets.filter(x => x.id !== w.id); }); if (sel === w.id) setSel(''); app.toast('已删除「' + wName(w) + '」，可以撤销'); },
  };

  const ctxFor = (w: WidgetCfg, height: number): ModCtx => ({
    onto, pick, editing, ent, height, setPick, vars, emit,
    setCfg: patch => change(a => { const x = a.pages.flatMap(p => p.widgets).find(y => y.id === w.id); if (x) Object.assign(x, patch); }, !(('text' in patch) || ('sub' in patch))),
    setOntology: id => { change(a => { a.ontology_id = id; }); setPick(null); },
    goTab: tab => { if (document.fullscreenElement) void document.exitFullscreen(); app.go(app.source(ontoHref(onto.id, tab))); },
  });
  const shown = editing ? page.widgets : page.widgets.filter(visible);
  const drawerVar = drawer ? vget(drawer) : undefined;

  return <div ref={root} className={'og-ws' + (editing ? ' editing' : '') + (full ? ' full' : '')} style={full ? undefined : { height: `calc(100vh - ${Math.max(0, top)}px)` }}>
    <header className="og-ws-head">
      <div className="og-ws-titles">
        {editing ? <>
          <input className="og-ws-in-t" aria-label="页面标题" maxLength={30} value={cur.title} onChange={e => change(a => { a.title = e.target.value; }, false)} placeholder="页面标题" />
          <input className="og-ws-in-s" aria-label="一句说明" maxLength={80} value={cur.sub} onChange={e => change(a => { a.sub = e.target.value; }, false)} placeholder="一句说明（可不填）" />
        </> : <><h1>{body.title || entName}</h1>{body.sub && <p>{body.sub}</p>}</>}
      </div>
      <div className="og-ws-meta">
        <span className="og-ws-onto">{onto.name}</span>
        {onto.dynamic ? <Pill kind="live">持续更新中 · {onto.updated}</Pill> : <Pill>未开启持续更新</Pill>}
        {editing ? <Pill kind={dirty ? 'warn' : 'ok'}>{dirty ? '草稿' : '和已发布的一致'}</Pill> : null}
        <small>{entName} · {TPL[cur.tpl]?.name || '自定义'} · {!editing && cur.pub ? `已发布 v${cur.pub.ver}` : `v${cur.ver}`}</small>
      </div>
      <div className="og-ws-ctl">
        {!full && <select value={ent} onChange={e => setEnt(e.target.value)} aria-label="企业">{ENTS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>}
        {!full && <div className="og-seg" role="group" aria-label="模式"><button className={editing ? '' : 'on'} aria-pressed={!editing} onClick={() => { setEditing(false); setSlot(null); }}>查看</button><button className={editing ? 'on' : ''} aria-pressed={editing} onClick={() => setEditing(true)}>编辑</button></div>}
        {editing ? <>
          <span className="og-ws-grid-ctl">网格
            <select aria-label="行数" value={page.rows} onChange={e => resize(+e.target.value, page.cols)}>{[1, 2, 3].map(n => <option key={n} value={n}>{n} 行</option>)}</select>×
            <select aria-label="列数" value={page.cols} onChange={e => resize(page.rows, +e.target.value)}>{[1, 2, 3].map(n => <option key={n} value={n}>{n} 列</option>)}</select></span>
          <Button onClick={() => setDlg('tpl')}>换模板</Button><Button onClick={() => setDlg('ver')}><History size={14} />版本</Button><Button onClick={undo} disabled={!hist.length}>撤销</Button><Button primary onClick={() => setDlg('save')}>保存</Button>
        </> : <>
          {!full && <Button onClick={() => setEditing(true)}>编辑这个演示</Button>}
          <Button primary onClick={toggleFull}>{full ? <Minimize2 size={15} /> : <Maximize2 size={15} />}{full ? '退出全屏' : '全屏'}</Button>
        </>}
      </div>
    </header>
    <div className="og-ws-body">
      {editing && <LeftPanel tab={left} setTab={setLeft} ed={ed} lib={<Library q={q} setQ={setQ} add={add} count={count} canAdd={canAdd} free={free.length} slot={slot} />} />}
      <div className="og-ws-center">
        {(editing || body.pages.length > 1) && <nav className="og-ws-pages" aria-label="页面">
          {body.pages.map(p => <button key={p.id} className={p.id === page.id ? 'on' : ''} aria-current={p.id === page.id ? 'page' : undefined} onClick={() => { goPage(p.id); setSel(''); }}>{p.name || '未命名'}</button>)}
          {editing && <button className="add" aria-label="新建页面" onClick={ed.addPage}><Plus size={13} /></button>}
        </nav>}
        <div className="og-ws-grid" style={{ gridTemplateRows: `repeat(${page.rows}, minmax(0, 1fr))`, gridTemplateColumns: `repeat(${page.cols}, minmax(0, 1fr))` }}>
          {shown.map(w => <Cell key={w.id} w={w} page={page} editing={editing} sel={editing && sel === w.id} off={editing && !visible(w)} flash={flash === w.id} onto={onto} ctxFor={ctxFor} changePage={changePage} drop={drop} select={setSel} del={ed.del} />)}
          {free.map(x => { const on = slot?.r === x.r && slot.c === x.c;
            return <div key={x.r + ',' + x.c} className={'og-ws-slot' + (on ? ' on' : '')} style={{ gridRow: x.r + 1, gridColumn: x.c + 1 }}
              onDragOver={e => { if (editing) e.preventDefault(); }} onDrop={e => { const id = e.dataTransfer.getData('text/og-widget'); if (id) drop(id, x); }}>
              {editing && <button type="button" onClick={() => { setSlot(x); setLeft('lib'); }}>{on ? '在左侧模块库里点一个模块，放到这里' : '＋ 放一个模块'}</button>}
            </div>; })}
        </div>
        {drawerVar && <aside className="og-ws-drawer" aria-label="抽屉">
          <div className="og-ws-drawer-h"><b>{drawerVar.name}</b><button className="ic-btn" aria-label="关闭抽屉" onClick={() => setDrawer('')}><X size={14} /></button></div>
          <PropList ontoId={onto.id} id={drawerVar.value} />
        </aside>}
      </div>
      {editing && <ConfigPanel key={sel || page.id} ed={ed} />}
    </div>
    {act && <ActionForm ontoId={onto.id} a={act.a} obj={act.obj} onClose={() => setAct(null)} onSubmit={submitAction} />}
    {dlg === 'save' && <SaveDialog ver={cur.ver + 1} onClose={() => setDlg('')} onSave={saveApp} />}
    {dlg === 'ver' && <Versions app={cur} onClose={() => setDlg('')}
      onRestore={v => { change(a => { Object.assign(a, structuredClone(v.body)); snapshot(a, `恢复 v${v.ver}`, false); }); goPage(''); setSel(''); setDlg(''); app.toast(`已恢复 v${v.ver} 的内容，另存为 v${cur.ver + 1}；要让查看模式也显示它，请发布`); }}
      onPublish={v => { mutate(d => { appOf(d).pub = structuredClone(v); }); app.toast(`已发布 v${v.ver}，查看模式显示这个版本`); }} />}
    {dlg === 'tpl' && <Modal title="换模板" wide onClose={() => setDlg('')}>
      <p className="og-ws-tip">模板是一组预先摆好位置的模块，有的带多个页面和变量。换模板会替换当前的页面、模块和变量，可以撤销。</p>
      <div className="og-ws-tpls">{Object.entries(TPL).map(([k, t]) => <button key={k} className={'og-ws-tpl' + (cur.tpl === k ? ' on' : '')} onClick={() => { setDlg(''); change(a => { Object.assign(a, bodyFromTpl(k, s, KINDS)); }); goPage(''); setSel(''); setRt({}); app.toast('已套用模板「' + t.name + '」'); }}>
        <b>{t.name}{t.pages.length > 1 && <em className="tag">{t.pages.length} 页</em>}</b><span>{t.desc}</span><MiniMap rows={t.pages[0].rows} cols={t.pages[0].cols} items={t.pages[0].ws.map(x => ({ ...x, title: x.cfg?.title }))} /></button>)}</div>
      <div className="actions"><Button onClick={() => setDlg('')}>取消</Button></div>
    </Modal>}
  </div>;
}

function SaveDialog({ ver, onSave, onClose }: { ver: number; onSave: (note: string, publish: boolean) => void; onClose: () => void }) {
  const [note, setNote] = useState(''); const [pub, setPub] = useState(true);
  return <Modal title={`保存为 v${ver}`} onClose={onClose}>
    <form className="og-wa-form" onSubmit={e => { e.preventDefault(); onSave(note.trim(), pub); }}>
      <label><span>这次改了什么（可不填）</span><input aria-label="版本说明" autoFocus maxLength={60} value={note} onChange={e => setNote(e.target.value)} placeholder="例如：加了工单页" /></label>
      <label className="og-wc-inline"><input type="checkbox" checked={pub} onChange={e => setPub(e.target.checked)} />保存后发布（查看模式和企业人员看到这个版本）</label>
      <div className="actions"><Button onClick={onClose}>取消</Button><Button primary type="submit">确定保存</Button></div>
    </form>
  </Modal>;
}

// ---------- 一个格子里的模块 ----------
function Cell({ w, page, editing, sel, off, flash, onto, ctxFor, changePage, drop, select, del }: { w: WidgetCfg; page: WsPage; editing: boolean; sel: boolean; off: boolean; flash: boolean; onto: ModCtx['onto']; ctxFor: (w: WidgetCfg, h: number) => ModCtx; changePage: (fn: (p: WsPage) => void) => void; drop: (id: string, t: Slot | string) => void; select: (id: string) => void; del: (w: WidgetCfg) => void }) {
  const m = MOD[w.kind]; const name = wName(w);
  const body = useRef<HTMLDivElement>(null); const [h, setH] = useState(200);
  useLayoutEffect(() => { const el = body.current; if (!el) return; const ro = new ResizeObserver(() => setH(Math.max(60, Math.round(el.clientHeight)))); ro.observe(el); return () => ro.disconnect(); }, []);
  const set = (patch: Partial<WidgetCfg>) => changePage(p => { const x = p.widgets.find(y => y.id === w.id); if (x) Object.assign(x, patch); });
  const canRight = fits(page, { r: w.r, c: w.c, rs: w.rs, cs: w.cs + 1 }, w.id);
  const canDown = fits(page, { r: w.r, c: w.c, rs: w.rs + 1, cs: w.cs }, w.id);
  const head = editing || !m.bare;
  const Body = m.Component;
  return <section className={'og-ws-cell k-' + w.kind + (flash ? ' flash' : '') + (sel ? ' sel' : '') + (off ? ' off' : '') + (m.bare && !editing ? ' bare' : '')} aria-label={name}
    style={{ gridRow: `${w.r + 1} / span ${w.rs}`, gridColumn: `${w.c + 1} / span ${w.cs}` }} onMouseDownCapture={() => { if (editing) select(w.id); }}
    onDragOver={e => { if (editing) e.preventDefault(); }} onDrop={(e: DragEvent) => { const id = e.dataTransfer.getData('text/og-widget'); if (id) drop(id, w.id); }}>
    {head && <div className="og-ws-cell-h" draggable={editing} onDragStart={e => { e.dataTransfer.setData('text/og-widget', w.id); e.dataTransfer.effectAllowed = 'move'; }} title={editing ? '点一下在右侧配置；拖动标题栏可以移到空格，或和别的模块换位置' : undefined}>
      {editing && <GripVertical size={14} className="og-ws-grip" aria-hidden="true" />}
      <b>{name}</b>
      {!editing && follows(m, w, onto) && <small className="og-ws-follow">跟随选中</small>}
      {off && <small className="og-ws-cond">条件不满足，查看时隐藏</small>}
      {editing && <div className="og-ws-tools">
        <button className="ic-btn" title="向右多占一格" aria-label={name + '向右多占一格'} disabled={!canRight} onClick={() => set({ cs: w.cs + 1 })}><ArrowRightToLine size={14} /></button>
        <button className="ic-btn" title="向下多占一格" aria-label={name + '向下多占一格'} disabled={!canDown} onClick={() => set({ rs: w.rs + 1 })}><ArrowDownToLine size={14} /></button>
        {(w.rs > 1 || w.cs > 1) && <button className="ic-btn" title="缩回一格" aria-label={name + '缩回一格'} onClick={() => set({ rs: 1, cs: 1 })}><Shrink size={14} /></button>}
        <button className="ic-btn del" title="删除" aria-label={'删除' + name} onClick={() => del(w)}><X size={14} /></button>
      </div>}
    </div>}
    <div ref={body} className="og-ws-cell-b"><Guard name={name}><Body w={w} ctx={ctxFor(w, h)} /></Guard></div>
  </section>;
}

