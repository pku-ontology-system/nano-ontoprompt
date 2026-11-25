/* 演示搭建（PRD 4.5）：专员从模块库挑模块，放到六个位置（顶部整行、左上、右上、左下、右下、底部整行），模块之间联动，按企业保存。
   模块定义在 registry.ts；这里负责页面骨架、编辑、模板和选中联动。 */
import { Component, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Copy, X } from 'lucide-react';
import { useApp } from '../../../context';
import { Button, Modal } from '../../../ui';
import { clock } from '../api';
import { Quiet } from '../bits';
import { useLive, useOg, type OgState } from '../store';
import { MOD, MODULE_LIST } from './registry';
import { GROUPS, HEIGHT_CN, HEIGHT_PX, type Height, type ModCtx, type ModuleDef, type Pick, type WidgetCfg, type WsApp, type Zone } from './types';
import './workshop.css';

const ZONES: [Zone, string][] = [['top', '顶部整行'], ['tl', '左上'], ['tr', '右上'], ['bl', '左下'], ['br', '右下'], ['bottom', '底部整行']];
const Z_CN = Object.fromEntries(ZONES) as Record<Zone, string>;
const RATIOS = ['1:1', '2:1', '1:2', '3:1', '1:3'];
export const ENTS: [string, string][] = [['hd', '华东动力工厂'], ['bf', '北方能源公司'], ['lab', '实验室演示']];
const LV = 3;
/** 可多次的模块在一页上的上限（PRD 第八章各模块的状态与边界） */
const MAX: Record<string, number> = { typecard: 8 };

// ---------- 模板 ----------
type Seed = { kind: string; zone: Zone; h?: Height; text?: string; sub?: string };
const W = (kind: string, zone: Zone, extra: Partial<WidgetCfg> = {}): Seed => ({ kind, zone, ...extra });
interface Tpl { name: string; desc: string; ratios: { up: string; low: string }; ws: () => Seed[] }
export const TPL: Record<string, Tpl> = {
  review: { name: '本体审阅', desc: '看生成结果对不对：类型、关系、待确认的推断、健康检查', ratios: { up: '2:1', low: '1:1' }, ws: () => [
    W('title', 'top', { text: '本体审阅', sub: '核对生成的类型、关系和字段来源；推断出来的关系逐条确认' }), W('bar', 'top'), W('banner', 'top'),
    W('type', 'tl'), W('detail', 'tr'), W('pending', 'bl'), W('health', 'br'), W('attrs', 'bottom', { h: 'm' })] },
  dynamic: { name: '动态本体监控', desc: '看数据变化有没有及时进到本体，结构变化是否已处理', ratios: { up: '2:1', low: '1:1' }, ws: () => [
    W('title', 'top', { text: '动态本体监控', sub: '数据中台每次更新后，本体是否跟着变；结构变化是否已处理' }), W('bar', 'top'), W('banner', 'top'),
    W('daily', 'tl'), W('feed', 'tr'), W('ts', 'bl'), W('versions', 'br'), W('upstream', 'bottom')] },
  show: { name: '演示展示', desc: '给企业领导看的展示页，以图为主', ratios: { up: '2:1', low: '1:1' }, ws: () => [
    W('title', 'top', { text: '工厂设备本体一览', sub: '由数据中台「工厂主题库」自动生成，持续更新' }), W('stats', 'top'),
    W('star', 'tl'), W('detail', 'tr'), W('share', 'bl'), W('chord', 'br')] },
  quality: { name: '质量与来源核对', desc: '每个类型从哪来、怎么识别的、还有哪些要人工处理', ratios: { up: '1:1', low: '1:1' }, ws: () => [
    W('title', 'top', { text: '质量与来源核对', sub: '给数据中台和业务部门一起核对：来源、映射、识别方式' }), W('health', 'top', { h: 'xs' }),
    W('lineage', 'tl'), W('methods', 'tr'), W('mapping', 'bl'), W('pending', 'br')] },
  handoff: { name: '上下游对接', desc: '本体从哪来（中台）、给谁用（下游接口），附本体说明书', ratios: { up: '1:1', low: '1:1' }, ws: () => [
    W('title', 'top', { text: '上下游对接', sub: '上游：数据中台资产；下游：查询、订阅、导出接口' }), W('stats', 'top'),
    W('upstream', 'tl'), W('downstream', 'tr'), W('lineage', 'bl'), W('doc', 'br')] },
  blank: { name: '空白演示', desc: '从零开始挑模块', ratios: { up: '1:1', low: '1:1' }, ws: () => [W('title', 'top', { text: '新演示', sub: '从左侧模块库添加模块' })] },
};
const ENT_TPL: Record<string, string> = { hd: 'review', bf: 'dynamic', lab: 'show' };

let seq = 1; const nid = () => 'w' + Date.now().toString(36) + (seq++);
const widgets = (tpl: string) => TPL[tpl].ws().filter(x => MOD[x.kind]).map(x => ({ id: nid(), ...x, h: x.h || MOD[x.kind].h }) as WidgetCfg);
const newApp = (tpl: string, ontology_id: string): WsApp => ({ lv: LV, tpl, ver: 1, saved: '—', ontology_id, ratios: { ...TPL[tpl].ratios }, widgets: widgets(tpl) });
const valid = (a: WsApp | undefined, s: OgState): boolean => !!a && a.lv === LV && a.widgets.every(w => MOD[w.kind]) && s.ontos.some(o => o.id === a.ontology_id);

/** 跟随选中的设置：模块有「follow」配置项时按配置，否则只要模块声明了跟随就跟随 */
function follows(m: ModuleDef, w: WidgetCfg, onto: ModCtx['onto']) {
  if (!m.follows) return false; const opt = m.opts?.find(o => o.key === 'follow');
  return !opt || (w.follow ?? opt.def({ onto })) !== 'fixed';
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
  const [pick, setPickState] = useState<Pick>(null);
  const [hist, setHist] = useState<string[]>([]);
  const [q, setQ] = useState(''); const [target, setTarget] = useState<'auto' | Zone>('auto');
  const [tplOpen, setTplOpen] = useState(false);
  const [flash, setFlash] = useState('');
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { setPickState(null); setHist([]); }, [ent, cur?.ontology_id]);

  /** 改当前企业的演示页；先记一步撤销 */
  const change = useCallback((fn: (a: WsApp) => void, undoable = true) => {
    if (!cur) return;
    if (undoable) setHist(h => [...h.slice(-29), JSON.stringify({ widgets: cur.widgets, ratios: cur.ratios, tpl: cur.tpl })]);
    mutate(d => fn(d.ws.apps[d.ws.ent]));
  }, [cur, mutate]);
  const locate = (id: string) => setTimeout(() => { const el = root.current?.querySelector(`[data-wid="${id}"]`); el?.scrollIntoView({ behavior: 'smooth', block: 'center' }); setFlash(id); setTimeout(() => setFlash(''), 1200); }, 60);

  if (!cur) return <div className="og-page"><Quiet title="正在准备演示页" /></div>;
  const entName = ENTS.find(e => e[0] === ent)![1];
  const count = (k: string) => cur.widgets.filter(w => w.kind === k).length;
  const canAdd = (k: string) => MOD[k].multi ? count(k) < (MAX[k] ?? Infinity) : !count(k);
  const autoZone = (k: string): Zone => { const m = MOD[k]; if (m.h === 'xs' || m.layout && k === 'title') return 'top'; return (['tl', 'tr', 'bl', 'br'] as Zone[]).find(z => !cur.widgets.some(w => w.zone === z)) || 'bottom'; };

  const add = (k: string) => {
    const m = MOD[k];
    if (!canAdd(k)) { const w = cur.widgets.find(x => x.kind === k)!; app.toast(m.multi ? `「${m.name}」一页最多放 ${MAX[k]} 个` : `「${m.name}」已经在「${Z_CN[w.zone]}」，这个模块只能加一次`); locate(w.id); return; }
    const id = nid(); const zone = target === 'auto' ? autoZone(k) : target;
    change(a => { a.widgets.push({ id, kind: k, zone, h: m.h }); });
    app.toast(`已添加「${m.name}」到${Z_CN[zone]}`); locate(id);
  };
  const undo = () => { const last = hist[hist.length - 1]; if (!last) return; const h = JSON.parse(last); setHist(hist.slice(0, -1)); mutate(d => { const a = d.ws.apps[d.ws.ent]; a.widgets = h.widgets; a.ratios = h.ratios; a.tpl = h.tpl; }); app.toast('已撤销'); };
  const saveApp = () => { mutate(d => { const a = d.ws.apps[d.ws.ent]; a.ver++; a.saved = '11-17 ' + clock(); }); setEditing(false); setHist([]); app.toast(`已保存为 v${cur.ver + 1}，「${entName}」的人员打开就是这个样子`); };
  const setEnt = (k: string) => { mutate(d => { d.ws.ent = k; }); setHist([]); app.toast(`已切换到「${ENTS.find(x => x[0] === k)![1]}」的演示页`); };

  const ctxFor = (w: WidgetCfg): ModCtx => ({
    onto, pick, editing, ent, height: HEIGHT_PX[w.h] ?? HEIGHT_PX[MOD[w.kind].h],
    setPick: p => setPickState(p),
    setCfg: patch => change(a => { const x = a.widgets.find(y => y.id === w.id); if (x) Object.assign(x, patch); }, !(('text' in patch) || ('sub' in patch))),
    setOntology: id => { change(a => { a.ontology_id = id; }, true); setPickState(null); },
    goTab: tab => app.query({ tab }),
  });

  return <div ref={root} className={'og-page og-ws' + (editing ? ' editing' : '')}>
    <div className="og-card og-ws-top">
      <div className="grow"><small className="og-ws-eye">演示搭建 · 本体展示与定制</small>
        <div className="og-ws-title"><b>{entName}</b><span className="sub">{TPL[cur.tpl]?.name || '自定义'} · {cur.widgets.length} 个模块 · v{cur.ver} · 保存于 {cur.saved}</span></div></div>
      <label className="og-ws-ctl"><span>企业</span><select value={ent} onChange={e => setEnt(e.target.value)} aria-label="企业">{ENTS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
      <div className="og-seg" role="group" aria-label="模式"><button className={editing ? '' : 'on'} aria-pressed={!editing} onClick={() => setEditing(false)}>查看</button><button className={editing ? 'on' : ''} aria-pressed={editing} onClick={() => setEditing(true)}>编辑</button></div>
      {editing ? <><Button onClick={() => setTplOpen(true)}>换模板</Button><Button onClick={undo} disabled={!hist.length}>撤销</Button><Button primary onClick={saveApp}>保存</Button></>
        : <Button primary onClick={() => setEditing(true)}>编辑这个演示</Button>}
    </div>
    <div className="og-ws-body">
      {editing && <Library cur={cur} q={q} setQ={setQ} target={target} setTarget={setTarget} add={add} count={count} canAdd={canAdd} />}
      <div className="og-ws-canvas">
        {!cur.widgets.length ? <Quiet title="页面是空的">点「编辑这个演示」，从模块库添加模块。</Quiet> : <Canvas cur={cur} editing={editing} flash={flash} onto={onto} ctxFor={ctxFor} change={change} setTarget={z => { setTarget(z); app.toast('接下来添加的模块会放到「' + Z_CN[z] + '」'); }} locate={locate} toast={app.toast} />}
      </div>
    </div>
    {tplOpen && <Modal title="换模板" wide onClose={() => setTplOpen(false)}>
      <p className="og-ws-tip">模板是一组预先摆好位置的模块。换模板会替换当前页面上的模块，可以撤销。</p>
      <div className="og-ws-tpls">{Object.entries(TPL).map(([k, t]) => { const ws = t.ws(); return <button key={k} className={'og-ws-tpl' + (cur.tpl === k ? ' on' : '')} onClick={() => { setTplOpen(false); change(a => { a.tpl = k; a.widgets = widgets(k); a.ratios = { ...t.ratios }; }); app.toast('已套用模板「' + t.name + '」'); }}>
        <b>{t.name}</b><span>{t.desc}</span><MiniMap ws={ws} /><small>{ws.filter(x => MOD[x.kind] && !MOD[x.kind].layout).map(x => MOD[x.kind].name).join(' · ')}</small></button>; })}</div>
      <div className="actions"><Button onClick={() => setTplOpen(false)}>取消</Button></div>
    </Modal>}
  </div>;
}

// ---------- 模块库 ----------
function Library({ cur, q, setQ, target, setTarget, add, count, canAdd }: { cur: WsApp; q: string; setQ: (v: string) => void; target: 'auto' | Zone; setTarget: (z: 'auto' | Zone) => void; add: (k: string) => void; count: (k: string) => number; canAdd: (k: string) => boolean }) {
  const hit = (m: ModuleDef) => !q || (m.name + m.desc + m.ref).toLowerCase().includes(q.toLowerCase());
  return <aside className="og-card og-ws-lib" aria-label="模块库">
    <div className="og-ws-lib-h"><b>模块库</b><small>{MODULE_LIST.length} 个模块 · 默认每个只能加一次，标「可多次」的除外</small></div>
    <input className="og-ws-q" placeholder="搜索模块" aria-label="搜索模块" value={q} onChange={e => setQ(e.target.value)} />
    <label className="og-ws-target"><span>添加到</span><select value={target} onChange={e => setTarget(e.target.value as 'auto' | Zone)}><option value="auto">自动选位置</option>{ZONES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
    {GROUPS.map(g => { const ms = MODULE_LIST.filter(m => m.g === g && hit(m)); if (!ms.length) return null;
      return <div key={g} className="og-ws-lib-g"><h4>{g}</h4>{ms.map(m => { const n = count(m.k), ok = canAdd(m.k);
        return <button key={m.k} className={'og-ws-lib-it' + (ok ? '' : ' used')} title={ok ? '添加' : '已在页面上，点击定位'} onClick={() => add(m.k)}>
          <b>{m.name}{m.multi && <em className="tag">可多次</em>}{n > 0 && <em className="tag ok">已添加{m.multi && n > 1 ? ' ' + n : ''}</em>}{m.fromV2 && <em className="tag v2">原有功能</em>}</b>
          <span>{m.desc}</span>{m.ref && m.ref !== '—' && <small>参考：{m.ref}</small>}</button>; })}</div>; })}
    {!MODULE_LIST.some(hit) && <p className="sub">没有匹配的模块</p>}
    <p className="og-ws-lib-note">联动：在任一模块里点中一个类型、关系或实例，详情面板、类型卡片、实例卡、邻居网络和各视图会一起定位。{cur.widgets.length} 个模块已在页面上。</p>
  </aside>;
}

// ---------- 画布：顶部整行 → 上排（左上 | 右上）→ 下排（左下 | 右下）→ 底部整行；查看时空的位置不占地方 ----------
function Canvas({ cur, editing, flash, onto, ctxFor, change, setTarget, locate, toast }: { cur: WsApp; editing: boolean; flash: string; onto: ModCtx['onto']; ctxFor: (w: WidgetCfg) => ModCtx; change: (fn: (a: WsApp) => void, undoable?: boolean) => void; setTarget: (z: Zone) => void; locate: (id: string) => void; toast: (t: string) => void }) {
  const by = (z: Zone) => cur.widgets.filter(w => w.zone === z);
  const zone = (z: Zone) => { const ws = by(z); if (!ws.length && !editing) return null;
    return <div className={'og-ws-zone z-' + z} data-zone={z}>
      {editing && <div className="og-ws-zone-h"><b>{Z_CN[z]}</b><small>{ws.length} 个模块</small><button className="btn ghost sm" onClick={() => setTarget(z)}>添加到这里</button></div>}
      {ws.map(w => <Cell key={w.id} w={w} cur={cur} editing={editing} flash={flash === w.id} onto={onto} ctx={ctxFor(w)} change={change} locate={locate} toast={toast} />)}
      {!ws.length && editing && <div className="og-ws-zone-empty">空位置。在左侧选「添加到：{Z_CN[z]}」，或点上面的「添加到这里」。</div>}
    </div>; };
  const row = (key: 'up' | 'low', a: Zone, b: Zone) => { const A = zone(a), B = zone(b); if (!A && !B) return null;
    const [x, y] = (cur.ratios[key] || '1:1').split(':');
    return <div className="og-ws-row-wrap">
      {editing && <label className="og-ws-ratio"><span>{key === 'up' ? '上排' : '下排'}左右宽度</span><select value={cur.ratios[key]} onChange={e => change(c => { c.ratios[key] = e.target.value; })}>{RATIOS.map(r => <option key={r}>{r}</option>)}</select></label>}
      <div className="og-ws-row" style={{ gridTemplateColumns: A && B ? `${x}fr ${y}fr` : '1fr' }}>{A}{B}</div></div>; };
  return <>{zone('top')}{row('up', 'tl', 'tr')}{row('low', 'bl', 'br')}{zone('bottom')}</>;
}

function Cell({ w, cur, editing, flash, onto, ctx, change, locate, toast }: { w: WidgetCfg; cur: WsApp; editing: boolean; flash: boolean; onto: ModCtx['onto']; ctx: ModCtx; change: (fn: (a: WsApp) => void, undoable?: boolean) => void; locate: (id: string) => void; toast: (t: string) => void }) {
  const m = MOD[w.kind]; const h = HEIGHT_PX[w.h] ?? HEIGHT_PX[m.h];
  const hs: Height[] = m.chart ? ['s', 'm', 'l'] : ['xs', 's', 'm', 'l'];
  const idx = (a: WsApp) => a.widgets.findIndex(x => x.id === w.id);
  const move = (dir: number) => { const same = cur.widgets.filter(x => x.zone === w.zone); const j = same.findIndex(x => x.id === w.id) + dir;
    if (j < 0 || j >= same.length) { toast(dir < 0 ? '已经在这个位置的最上面' : '已经在这个位置的最下面'); return; }
    const other = same[j].id; change(a => { const i = idx(a), k = a.widgets.findIndex(x => x.id === other); [a.widgets[i], a.widgets[k]] = [a.widgets[k], a.widgets[i]]; }); };
  const Body = m.Component;
  const head = editing || !m.bare;
  return <section className={'og-ws-cell k-' + w.kind + (flash ? ' flash' : '')} data-wid={w.id} aria-label={m.name}>
    {head && <div className="og-ws-cell-h"><b>{m.name}</b>
      {!editing && follows(m, w, onto) && <small className="og-ws-follow">跟随选中</small>}
      {editing && <small className="og-ws-ref">{m.ref && m.ref !== '—' ? '参考：' + m.ref : m.desc}</small>}
      {editing && <div className="og-ws-tools">
        {(m.opts || []).map(o => <select key={o.key} title={o.label} aria-label={m.name + o.label} value={String(w[o.key] ?? o.def({ onto }))} onChange={e => change(a => { a.widgets[idx(a)][o.key] = e.target.value; })}>
          {o.choices({ onto }).map(([v, l]) => <option key={v} value={v}>{o.label}：{l}</option>)}</select>)}
        <select title="位置" aria-label={m.name + '位置'} value={w.zone} onChange={e => { const z = e.target.value as Zone; change(a => { const x = a.widgets.splice(idx(a), 1)[0]; x.zone = z; a.widgets.push(x); }); locate(w.id); }}>{ZONES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
        <select title="高度" aria-label={m.name + '高度'} value={hs.includes(w.h) ? w.h : m.h} onChange={e => change(a => { a.widgets[idx(a)].h = e.target.value as Height; })}>{hs.map(k => <option key={k} value={k}>高 {HEIGHT_CN[k]}</option>)}</select>
        <button className="ic-btn" title="在这个位置里上移" aria-label="上移" onClick={() => move(-1)}><ArrowUp size={14} /></button>
        <button className="ic-btn" title="在这个位置里下移" aria-label="下移" onClick={() => move(1)}><ArrowDown size={14} /></button>
        {m.multi && <button className="ic-btn" title="复制一个" aria-label="复制一个" onClick={() => { const id = nid(); change(a => { const i = idx(a); a.widgets.splice(i + 1, 0, { ...a.widgets[i], id }); }); toast('已复制一个「' + m.name + '」'); locate(id); }}><Copy size={14} /></button>}
        <button className="ic-btn del" title="删除" aria-label={'删除' + m.name} onClick={() => { change(a => { a.widgets.splice(idx(a), 1); }); toast('已删除「' + m.name + '」，可以撤销'); }}><X size={14} /></button>
      </div>}
    </div>}
    <div className={'og-ws-cell-b' + (h === 'auto' ? ' auto' : '')} style={h === 'auto' ? undefined : { height: h }}>
      <Guard name={m.name}><Body w={w} ctx={ctx} /></Guard>
    </div>
  </section>;
}

/** 模板缩略图：六个位置各放了什么 */
function MiniMap({ ws }: { ws: Seed[] }) {
  const z = (k: Zone) => ws.filter(w => w.zone === k && MOD[w.kind] && !MOD[w.kind].layout).map(w => MOD[w.kind].name).join('、');
  const box = (k: Zone) => z(k) ? <i>{z(k)}</i> : null;
  return <div className="og-ws-mini">{box('top') && <div className="mm-full">{box('top')}</div>}<div className="mm-row">{box('tl')}{box('tr')}</div><div className="mm-row">{box('bl')}{box('br')}</div>{box('bottom') && <div className="mm-full">{box('bottom')}</div>}</div>;
}
