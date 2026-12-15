/* 应用部件（对照 Foundry Workshop 的部件）：对象表格、筛选列表、指标卡、属性列表、按钮组。
   数据都从语义层的对象存储读（useSem → objects），所以动作和直接修改写进编辑记录后，表格里马上能看到新值，并带「改」的标记。
   部件之间不直接引用，只通过变量（ctx.vars）传值；按钮和行菜单发出事件（ctx.emit），由演示页执行。 */
import { useState, type ReactNode } from 'react';
import { MoreHorizontal, Plus, Trash2, X } from 'lucide-react';
import { Button, Modal } from '../../../../ui';
import type { OAction, OType, Snap } from '../../om/model';
import { editProp, objById, objects, paramProp, type Obj } from '../../sem/model';
import { useSem } from '../../sem/use';
import { actionsFor, aggregate, filterText, PICK_DEF, propOf, setObjs } from '../app';
import { EVENT_CN, VAR_CN, type AppBody, type ModCtx, type ModuleDef, type WidgetCfg, type WsButton, type WsEvent, type WsVar } from '../types';

type P = { w: WidgetCfg; ctx: ModCtx };
type CfgP = { w: WidgetCfg; set: (patch: Partial<WidgetCfg>) => void; app: AppBody; ontoId: string };
const Hint = ({ children }: { children: ReactNode }) => <div className="og-wa-hint">{children}</div>;
const enumOpts = (sample: string) => sample.split(/\s*\/\s*/).filter(Boolean);
/** 表格默认的列：前 4 个不是时间序列的属性 */
const defCols = (t: OType) => t.props.filter(p => p.base !== '时间序列' && p.vis !== '隐藏').slice(0, 4).map(p => p.id);

/** 一个值；来自编辑记录时带「改」的标记，悬停看是谁、什么时候、从什么改过来的 */
function Val({ x, pid }: { x: Obj; pid: string }) {
  const e = x.edited[pid];
  return <>{x.v[pid] || <span className="sub">—</span>}{e && <i className="og-wa-edited" title={`${e.who} ${e.at} ${e.action}（原值 ${e.from || '空'}）`}>改</i>}</>;
}

// ---------- 对象表格 ----------
function ObjectTable({ w, ctx }: P) {
  const { o, s, sem, edit } = useSem(ctx.onto.id);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [cell, setCell] = useState<{ id: string; p: string } | null>(null);
  const v = ctx.vars.get(w.inVar);
  const t = s.types.find(x => x.id === (v?.type === 'set' ? v.t : w.type));
  if (!t) return <Hint>在右侧配置里选一个对象集变量或对象类型</Hint>;
  const rows = v?.type === 'set' ? setObjs(o, s, sem, v) : objects(o, s, sem, t.id);
  const cols = ((w.cols as string[] | undefined) || defCols(t)).filter(id => t.props.some(p => p.id === id));
  const sel = ctx.vars.get(w.outVar)?.value;
  const acts = actionsFor(s, t);
  const canEdit = w.inline === 'on' && t.edits;
  const save = (id: string, p: string, val: string) => { setCell(null); edit(d => { editProp(d, o, s, id, p, val); }); };
  return <div className="og-wa-table">
    <div className="og-wa-scroll"><table>
      <thead><tr>{cols.map(id => <th key={id}>{t.props.find(p => p.id === id)!.name}</th>)}<th aria-label="操作" /></tr></thead>
      <tbody>{rows.slice(0, 200).map(x => <tr key={x.id} className={sel === x.id ? 'on' : ''} aria-selected={sel === x.id}
        onClick={() => ctx.vars.set(w.outVar, { value: x.id })}
        onContextMenu={e => { if (!acts.length) return; e.preventDefault(); setMenu({ id: x.id, x: e.clientX, y: e.clientY }); }}>
        {cols.map(pid => <td key={pid} onDoubleClick={() => { if (canEdit && pid !== t.pk) setCell({ id: x.id, p: pid }); }}>
          {cell?.id === x.id && cell.p === pid
            ? <input autoFocus aria-label="改值" defaultValue={x.v[pid]} onClick={e => e.stopPropagation()} onKeyDown={e => { if (e.key === 'Enter') save(x.id, pid, e.currentTarget.value); if (e.key === 'Escape') setCell(null); }} onBlur={e => save(x.id, pid, e.target.value)} />
            : <Val x={x} pid={pid} />}</td>)}
        <td className="og-wa-more">{acts.length > 0 && <button className="ic-btn" aria-label={'操作 ' + x.label} onClick={e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); setMenu({ id: x.id, x: r.left - 150, y: r.bottom }); }}><MoreHorizontal size={14} /></button>}</td>
      </tr>)}</tbody>
    </table></div>
    <small className="og-wa-foot">{t.name} {rows.length} 个{rows.length > 200 ? '，显示前 200 个' : ''}{canEdit ? ' · 双击单元格可以改值' : ''}{acts.length ? ' · 右键一行可以执行动作' : ''}</small>
    {menu && <div className="og-wa-menu-mask" onClick={() => setMenu(null)} onContextMenu={e => { e.preventDefault(); setMenu(null); }}>
      <div className="og-wa-menu" role="menu" style={{ left: Math.max(4, menu.x), top: menu.y }}>
        <small>{objById(o, s, sem, menu.id)?.label}</small>
        {acts.map(a => <button key={a.id} role="menuitem" onClick={() => { setMenu(null); ctx.vars.set(w.outVar, { value: menu.id }); ctx.emit([{ kind: 'action', action: a.id, v: w.outVar || '' }], menu.id); }}>{a.name}</button>)}
      </div></div>}
  </div>;
}

// ---------- 筛选列表 ----------
function FilterList({ w, ctx }: P) {
  const { o, s, sem } = useSem(ctx.onto.id);
  const v = ctx.vars.get(w.outVar);
  const t = s.types.find(x => x.id === v?.t);
  if (!v || v.type !== 'set' || !t) return <Hint>在右侧配置里选一个对象集变量，点这里的值会改它的筛选</Hint>;
  const fs = v.filters || [];
  const all = objects(o, s, sem, t.id);
  const props = t.props.filter(p => p.base === '枚举' && (!Array.isArray(w.props) || (w.props as string[]).includes(p.id)));
  const toggle = (pid: string, val: string) => { const on = fs.some(f => f.prop === pid && f.val === val);
    ctx.vars.set(w.outVar, { filters: [...fs.filter(f => f.prop !== pid), ...(on ? [] : [{ prop: pid, val }])] }); };
  if (!props.length) return <Hint>「{t.name}」没有枚举属性</Hint>;
  return <div className="og-wa-filter">
    {props.map(p => {
      // 每个值的数量按其他属性的筛选来算，这个属性自己的筛选不算（和 Foundry 的筛选列表一样）
      const base = all.filter(x => fs.every(f => f.prop === p.id || x.v[f.prop] === f.val));
      const vals = [...new Set([...enumOpts(p.sample), ...base.map(x => x.v[p.id]).filter(Boolean)])];
      return <div key={p.id} className="og-wa-fgroup"><h4>{p.name}</h4>
        {vals.map(val => { const n = base.filter(x => x.v[p.id] === val).length; const on = fs.some(f => f.prop === p.id && f.val === val); const max = Math.max(1, base.length);
          return <button key={val} className={on ? 'on' : ''} aria-pressed={on} onClick={() => toggle(p.id, val)}>
            <span>{val}</span><i style={{ width: (n / max) * 100 + '%' }} /><b className="num">{n}</b></button>; })}
      </div>; })}
    {fs.length > 0 && <button className="og-wa-clear" onClick={() => ctx.vars.set(w.outVar, { filters: [] })}>清除筛选（{filterText(t, fs)}）</button>}
  </div>;
}

// ---------- 指标卡 ----------
const AGG_CN: Record<string, string> = { count: '计数', sum: '求和', avg: '平均' };
function MetricCard({ w, ctx }: P) {
  const { o, s, sem } = useSem(ctx.onto.id);
  const v = ctx.vars.get(w.inVar);
  if (!v || v.type !== 'set') return <Hint>在右侧配置里选一个对象集变量</Hint>;
  const t = s.types.find(x => x.id === v.t); const fn = typeof w.agg === 'string' ? w.agg : 'count';
  const n = aggregate(setObjs(o, s, sem, v), fn, w.prop as string | undefined);
  const warn = typeof w.warn === 'string' && w.warn !== '' ? +w.warn : NaN;
  const hot = !isNaN(warn) && n >= warn;
  const fs = filterText(t, v.filters);
  return <div className={'og-wa-metric' + (hot ? ' hot' : '')}>
    <b className="num">{n.toLocaleString('en-US')}</b>
    <small>{fn === 'count' ? `${t?.name || ''}数量` : `${propOf(t, String(w.prop || ''))?.name || '属性'}${AGG_CN[fn]}`}{fs ? ' · ' + fs : ''}{hot ? ` · 已到 ${warn}` : ''}</small>
  </div>;
}

// ---------- 属性列表 ----------
/** 一个对象的全部属性，编辑过的带标记。抽屉里也用它 */
export function PropList({ ontoId, id }: { ontoId: string; id: string | undefined }) {
  const { o, s, sem } = useSem(ontoId);
  const x = id ? objById(o, s, sem, id) : undefined;
  if (!x) return <Hint>还没有选中对象。在对象表格里点一行</Hint>;
  const t = s.types.find(y => y.id === x.t);
  return <div className="og-wa-props">
    <div className="og-wa-props-h"><b>{x.label}</b><small>{t?.name}</small></div>
    <dl>{(t?.props || []).filter(p => p.vis !== '隐藏').map(p => <div key={p.id}><dt>{p.name}</dt><dd><Val x={x} pid={p.id} /></dd></div>)}</dl>
  </div>;
}
function PropertyList({ w, ctx }: P) {
  const v = ctx.vars.get(w.inVar);
  if (!v || v.type !== 'obj') return <Hint>在右侧配置里选一个对象变量</Hint>;
  return <PropList ontoId={ctx.onto.id} id={v.value} />;
}

// ---------- 按钮组 ----------
const buttonsOf = (w: WidgetCfg) => (Array.isArray(w.buttons) ? w.buttons : []) as WsButton[];
function ButtonGroup({ w, ctx }: P) {
  const bs = buttonsOf(w);
  if (!bs.length) return <Hint>在右侧配置里加按钮</Hint>;
  return <div className="og-wa-btns">{bs.map(b => <Button key={b.id} primary={b.primary} onClick={() => ctx.emit(b.evs)}>{b.label || '按钮'}</Button>)}</div>;
}

// ---------- 动作表单 ----------
/** 动作参数对到哪个属性：先在对象自己的类型上找，再在动作规则的目标类型上找 */
function paramField(s: Snap, a: OAction, ot: OType | undefined, name: string) {
  if (ot && (name === ot.name || paramProp(ot, name)?.id === ot.pk)) return { fixed: true };
  for (const t of [ot, ...a.rules.map(r => s.types.find(x => x.id === r.type))]) { const p = t && paramProp(t, name); if (p) return { fixed: false, p, own: t === ot }; }
  return { fixed: false };
}
/** 执行动作前填参数。对象本身的参数已经填好；枚举参数按属性的可选值给下拉框；修改类参数默认填当前值 */
export function ActionForm({ ontoId, a, obj, onClose, onSubmit }: { ontoId: string; a: OAction; obj: string; onClose: () => void; onSubmit: (values: Record<string, string>) => void }) {
  const { o, s, sem } = useSem(ontoId);
  const x = objById(o, s, sem, obj); const ot = s.types.find(t => t.id === x?.t);
  const fields = a.params.map(pa => ({ pa, f: paramField(s, a, ot, pa.name) }));
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(fields.map(({ pa, f }) => [pa.name, f.fixed ? obj : f.p && f.own && x ? x.v[f.p.id] || '' : ''])));
  return <Modal title={a.name} onClose={onClose}>
    <form className="og-wa-form" onSubmit={e => { e.preventDefault(); onSubmit(vals); }}>
      <p className="og-ws-tip">{a.desc}{a.desc && '。'}改动写进语义层的编辑记录，不改源表。</p>
      {fields.map(({ pa, f }) => <label key={pa.name}><span>{pa.name}</span>
        {f.fixed ? <input value={x ? `${x.label}（${obj}）` : obj} readOnly aria-label={pa.name} />
          : pa.base === '枚举' && f.p ? <select aria-label={pa.name} value={vals[pa.name]} onChange={e => setVals({ ...vals, [pa.name]: e.target.value })}>
            <option value="">请选择</option>{enumOpts(f.p.sample).map(v => <option key={v} value={v}>{v}</option>)}</select>
            : <input aria-label={pa.name} value={vals[pa.name]} onChange={e => setVals({ ...vals, [pa.name]: e.target.value })} />}
      </label>)}
      <div className="actions"><Button onClick={onClose}>取消</Button><Button primary type="submit">提交</Button></div>
    </form>
  </Modal>;
}

// ---------- 配置区 ----------
function TypeCols({ w, set, ontoId, app }: CfgP) {
  const { s } = useSem(ontoId);
  const t = s.types.find(x => x.id === (app.vars.find(v => v.id === w.inVar)?.t || w.type));
  return <>
    {!w.inVar && <label className="og-wc-f"><span>没有输入变量时的类型</span><select aria-label="对象类型" value={w.type || ''} onChange={e => set({ type: e.target.value, cols: undefined })}><option value="">不选</option>{s.types.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
    {t && <fieldset className="og-wc-f"><legend>显示的列</legend><div className="og-wc-checks">{t.props.map(p => { const cur = (w.cols as string[] | undefined) || defCols(t); const on = cur.includes(p.id);
      return <label key={p.id}><input type="checkbox" checked={on} onChange={() => set({ cols: on ? cur.filter(x => x !== p.id) : t.props.filter(q => q.id === p.id || cur.includes(q.id)).map(q => q.id) })} />{p.name}</label>; })}</div></fieldset>}
    {t && <label className="og-wc-f"><span>直接改值</span><select aria-label="直接改值" value={w.inline === 'on' ? 'on' : 'off'} onChange={e => set({ inline: e.target.value })}><option value="off">不允许</option><option value="on">允许双击改值{t.edits ? '' : '（这个类型没开编辑）'}</option></select></label>}
  </>;
}
function MetricCfg({ w, set, ontoId, app }: CfgP) {
  const { s } = useSem(ontoId);
  const t = s.types.find(x => x.id === app.vars.find(v => v.id === w.inVar)?.t);
  const nums = (t?.props || []).filter(p => p.base === '整数' || p.base === '小数' || /^\d/.test(p.sample));
  return <>
    <label className="og-wc-f"><span>聚合</span><select aria-label="聚合" value={String(w.agg || 'count')} onChange={e => set({ agg: e.target.value })}>{Object.entries(AGG_CN).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
    {w.agg && w.agg !== 'count' && <label className="og-wc-f"><span>数字属性</span><select aria-label="数字属性" value={String(w.prop || '')} onChange={e => set({ prop: e.target.value })}><option value="">请选择</option>{nums.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
    <label className="og-wc-f"><span>到多少变红（不填不变色）</span><input aria-label="阈值" inputMode="numeric" value={String(w.warn || '')} onChange={e => set({ warn: e.target.value.replace(/[^\d.]/g, '') })} /></label>
  </>;
}
const evDefault = (k: WsEvent['kind'], app: AppBody, s: Snap): WsEvent =>
  k === 'page' ? { kind: k, page: app.pages[0]?.id || '' } : k === 'drawer' ? { kind: k, v: app.vars.find(v => v.type === 'obj')?.id || PICK_DEF.id }
    : k === 'setVar' ? { kind: k, v: app.vars[0]?.id || '', val: '' } : { kind: k, action: s.actions[0]?.id || '', v: app.vars.find(v => v.type === 'obj')?.id || PICK_DEF.id };
/** 一个事件的参数 */
function EventRow({ ev, onChange, onDel, app, s }: { ev: WsEvent; onChange: (e: WsEvent) => void; onDel: () => void; app: AppBody; s: Snap }) {
  const vars: WsVar[] = [PICK_DEF, ...app.vars]; const objVars = vars.filter(v => v.type === 'obj');
  const varSel = (v: string, list: WsVar[], set: (v: string) => void) => <select aria-label="变量" value={v} onChange={e => set(e.target.value)}>{!list.some(x => x.id === v) && <option value={v}>已删除的变量</option>}{list.map(x => <option key={x.id} value={x.id}>{x.name}（{VAR_CN[x.type]}）</option>)}</select>;
  return <div className="og-wc-ev">
    <select aria-label="事件" value={ev.kind} onChange={e => onChange(evDefault(e.target.value as WsEvent['kind'], app, s))}>{Object.entries(EVENT_CN).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
    {ev.kind === 'action' && <><select aria-label="动作类型" value={ev.action} onChange={e => onChange({ ...ev, action: e.target.value })}>{!s.actions.some(a => a.id === ev.action) && <option value={ev.action}>已不在本体里</option>}{s.actions.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>{varSel(ev.v, objVars, v => onChange({ ...ev, v }))}</>}
    {ev.kind === 'page' && <select aria-label="页面" value={ev.page} onChange={e => onChange({ ...ev, page: e.target.value })}>{app.pages.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
    {ev.kind === 'drawer' && varSel(ev.v, objVars, v => onChange({ ...ev, v }))}
    {ev.kind === 'setVar' && <>{varSel(ev.v, app.vars, v => onChange({ ...ev, v }))}<input aria-label="值" placeholder="值；对象集写 属性=值" value={ev.val} onChange={e => onChange({ ...ev, val: e.target.value })} /></>}
    <button type="button" className="ic-btn" aria-label="删除事件" onClick={onDel}><X size={13} /></button>
  </div>;
}
function ButtonsCfg({ w, set, ontoId, app }: CfgP) {
  const { s } = useSem(ontoId);
  const bs = buttonsOf(w);
  const put = (i: number, b: WsButton | null) => set({ buttons: b ? bs.map((x, j) => j === i ? b : x) : bs.filter((_, j) => j !== i) });
  return <div className="og-wc-btns">
    {bs.map((b, i) => <div key={b.id} className="og-wc-btn">
      <div className="og-wc-row"><input aria-label="按钮文字" value={b.label} onChange={e => put(i, { ...b, label: e.target.value })} />
        <label className="og-wc-inline"><input type="checkbox" checked={!!b.primary} onChange={e => put(i, { ...b, primary: e.target.checked })} />主按钮</label>
        <button type="button" className="ic-btn" aria-label={'删除按钮' + b.label} onClick={() => put(i, null)}><Trash2 size={13} /></button></div>
      {b.evs.map((ev, k) => <EventRow key={k} ev={ev} app={app} s={s} onChange={e => put(i, { ...b, evs: b.evs.map((x, j) => j === k ? e : x) })} onDel={() => put(i, { ...b, evs: b.evs.filter((_, j) => j !== k) })} />)}
      <button type="button" className="og-wc-add" onClick={() => put(i, { ...b, evs: [...b.evs, evDefault('action', app, s)] })}><Plus size={12} />加一个事件（按顺序执行）</button>
    </div>)}
    <button type="button" className="og-wc-add" onClick={() => set({ buttons: [...bs, { id: 'b' + Date.now().toString(36), label: '新按钮', evs: [] }] })}><Plus size={12} />加按钮</button>
  </div>;
}
function FilterCfg({ w, set, ontoId, app }: CfgP) {
  const { s } = useSem(ontoId);
  const t = s.types.find(x => x.id === app.vars.find(v => v.id === w.outVar)?.t);
  const es = (t?.props || []).filter(p => p.base === '枚举'); const cur = Array.isArray(w.props) ? w.props as string[] : es.map(p => p.id);
  return t ? <fieldset className="og-wc-f"><legend>筛选哪些属性</legend><div className="og-wc-checks">{es.map(p => { const on = cur.includes(p.id);
    return <label key={p.id}><input type="checkbox" checked={on} onChange={() => set({ props: on ? cur.filter(x => x !== p.id) : [...cur, p.id] })} />{p.name}</label>; })}</div></fieldset> : null;
}

const base = { g: '应用部件' as const, ref: 'Palantir Foundry Workshop', multi: true };
export const MODULES: ModuleDef[] = [
  { ...base, k: 'wtable', name: '对象表格', desc: '按对象集变量列出对象；点一行写输出变量，右键执行动作，改过的值带标记', foundry: 'Object Table', h: 'l', inp: 'set', out: 'obj', Config: TypeCols, Component: ObjectTable },
  { ...base, k: 'wfilter', name: '筛选列表', desc: '枚举属性的取值和数量，点一个值就改对象集变量的筛选', foundry: 'Filter List', h: 'm', out: 'set', Config: FilterCfg, Component: FilterList },
  { ...base, k: 'wmetric', name: '指标卡', desc: '对象集的数量，或数字属性的求和、平均；可以设到多少变红', foundry: 'Metric Card', h: 's', inp: 'set', Config: MetricCfg, Component: MetricCard },
  { ...base, k: 'wprops', name: '属性列表', desc: '对象变量里那个对象的全部属性', foundry: 'Property List', h: 'm', inp: 'obj', Component: PropertyList },
  { ...base, k: 'wbuttons', name: '按钮组', desc: '按钮执行动作、设置变量、切换页面或打开抽屉，可以连着做几件事', foundry: 'Button Group', h: 'xs', Config: ButtonsCfg, Component: ButtonGroup },
];
