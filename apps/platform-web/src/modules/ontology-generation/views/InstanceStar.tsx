/* 实例星图（PRD 4.3.3、8.4.4）：实例样本画成深色关系网。
   着色：类型 / 产线分组 / 热度（连接数），图例随着色方式变化。
   点击：看邻居（1 跳 / 2 跳，发出实例）或找路径（发出路径）。查找、时间回放（带播放）。
   高亮完全由 pick 决定：实例 → 看邻居并居中；类型 → 该类型全部实例并缩放；路径 → 路径变黄。 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type cytoscape from 'cytoscape';
import { Pause, Play } from 'lucide-react';
import { useApp } from '../../../context';
import { DAYS, RISK_FROM } from '../data';
import { fmt, sample, sampleKey, total, typeDef, type Onto } from '../api';
import { Quiet, Seg } from '../bits';
import { Cyto } from '../charts';
import { FONT_CY, lineName, pathPick, pickKey, pickPath, type ViewProps } from './shared';
import './views.css';

export type StarColor = 'type' | 'line' | 'heat';
const RISK = '#FF5A4E';
const LINE_C: Record<number, string> = { 1: '#4FC3F7', 2: '#FFB74D', 3: '#BA68C8', 4: '#81C784' };
const NO_LINE = '#B0BEC5';
const SIZE: Record<string, number> = { line: 30, eq: 15, staff: 8, point: 6, wo: 6, mt: 6, event: 7, ins: 6, meter: 6 };
const HEAT: [number, number, number][] = [[38, 70, 120], [30, 160, 200], [250, 190, 70], [240, 80, 60]];
const heat = (x: number) => { const p = Math.max(0, Math.min(1, x)) * 3, i = Math.min(2, Math.floor(p)), f = p - i; return `rgb(${HEAT[i].map((v, j) => Math.round(v + (HEAT[i + 1][j] - v) * f)).join(',')})`; };
const LAST = DAYS.length - 1;

const STYLES: cytoscape.StylesheetJson = [
  { selector: 'node', style: { width: 'data(s)', height: 'data(s)', 'background-color': 'data(c)', 'border-width': 0, 'underlay-color': 'data(c)', 'underlay-opacity': .28, 'underlay-padding': 3, 'underlay-shape': 'ellipse',
    label: 'data(label)', color: '#D5E6F0', 'font-family': FONT_CY, 'font-size': 7, 'text-valign': 'bottom', 'text-margin-y': 3, 'min-zoomed-font-size': 7, 'text-outline-color': '#08121A', 'text-outline-width': 1.5 } },
  { selector: 'node.line', style: { 'font-size': 26, 'font-weight': 600, 'text-margin-y': 6, 'underlay-opacity': .35, 'underlay-padding': 12, color: '#FFFFFF', 'min-zoomed-font-size': 0 } },
  { selector: 'node.eq', style: { 'underlay-padding': 5, 'underlay-opacity': .32 } },
  { selector: 'node[?rk]', style: { 'underlay-padding': 9, 'underlay-opacity': .55 } },
  { selector: 'edge', style: { width: .6, 'curve-style': 'haystack', 'haystack-radius': 0, 'line-color': '#6FA8C8', opacity: .22 } },
  { selector: '.hid', style: { display: 'none' } },
  { selector: '.dim', style: { opacity: .07 } },
  { selector: 'node.hl', style: { 'underlay-opacity': .6, 'underlay-padding': 6, label: 'data(full)', 'font-size': 8, 'min-zoomed-font-size': 0 } },
  { selector: 'edge.hl', style: { opacity: .85, width: 1.2, 'line-color': '#9FD3F0' } },
  { selector: 'node.path', style: { 'background-color': '#FFD54F', 'underlay-color': '#FFD54F', 'underlay-opacity': .7, 'underlay-padding': 7, label: 'data(full)', 'font-size': 9, color: '#FFF3C4', 'min-zoomed-font-size': 0 } },
  { selector: 'edge.path', style: { opacity: 1, width: 2.4, 'line-color': '#FFD54F' } },
  { selector: 'node.pa', style: { 'border-width': 2, 'border-color': '#FFD54F' } },
];

/** 固定布局：四条产线在四角，设备围着产线，测点、工单等在设备外侧扇形排开，人员在中央 */
function build(o: Onto) {
  const { nodes, edges } = sample(o);
  const pos: Record<string, { x: number; y: number }> = {};
  const kids = new Map<string, typeof nodes>(); nodes.forEach(n => { if (n.par) { const l = kids.get(n.par) || []; l.push(n); kids.set(n.par, l); } });
  const LC: Record<number, [number, number]> = { 1: [-1, -1], 2: [1, -1], 3: [1, 1], 4: [-1, 1] };
  for (let l = 1; l <= 4; l++) {
    const cx = LC[l][0] * 470, cy = LC[l][1] * 330; pos['L' + l] = { x: cx, y: cy };
    const eqs = nodes.filter(n => n.t === 'eq' && n.line === l);
    eqs.forEach((e, i) => {
      const a = i / eqs.length * Math.PI * 2 + l; const R = 175 + (i % 2) * 40; pos[e.id] = { x: cx + R * Math.cos(a), y: cy + R * Math.sin(a) };
      const ks = kids.get(e.id) || []; ks.forEach((c, j) => { const b = a + (j - (ks.length - 1) / 2) * .42; const rr = 44 + (j % 3) * 13; pos[c.id] = { x: pos[e.id].x + rr * Math.cos(b), y: pos[e.id].y + rr * Math.sin(b) }; });
    });
  }
  const st = nodes.filter(n => n.t === 'staff'); st.forEach((n, i) => { const a = i / st.length * Math.PI * 2; const R = 120 + (i % 3) * 26; pos[n.id] = { x: R * Math.cos(a) * 1.25, y: R * Math.sin(a) }; });
  const deg = new Map<string, number>(); edges.forEach(([a, b]) => { deg.set(a, (deg.get(a) || 0) + 1); deg.set(b, (deg.get(b) || 0) + 1); });
  const degs = nodes.map(n => deg.get(n.id) || 0); const maxDeg = Math.max(1, ...degs); const minDeg = degs.length ? Math.min(...degs) : 0;
  const els: cytoscape.ElementDefinition[] = nodes.map(n => {
    const d = deg.get(n.id) || 0; const tc = typeDef(o, n.t).color;
    return { data: { id: n.id, label: n.t === 'line' || n.t === 'eq' ? n.label : '', full: n.label, t: n.t, d: n.d, risk: !!n.risk, rk: !!n.risk,
      cT: tc, cC: LINE_C[n.line] || NO_LINE, cH: heat(Math.sqrt(d / maxDeg)), c: n.risk ? RISK : tc, s: SIZE[n.t] || 6 }, position: pos[n.id] || { x: 0, y: 0 }, classes: n.t };
  });
  edges.forEach(([a, b, r], i) => { if (pos[a] && pos[b]) els.push({ data: { id: 'e' + i, source: a, target: b, r } }); });
  return { els, nodes, minDeg, maxDeg };
}

export function InstanceStar({ onto, pick, onPick, defaultColor = 'type', showTime = true }: ViewProps & { defaultColor?: StarColor; showTime?: boolean }) {
  const app = useApp();
  const key = sampleKey(onto);
  const g = useMemo(() => build(onto), [key]);
  const [color, setColor] = useState<StarColor>(defaultColor);
  const [mode, setMode] = useState<'ego' | 'path'>('ego');
  const [hops, setHops] = useState<'1' | '2'>('1');
  const [day, setDay] = useState(LAST);
  const [playing, setPlaying] = useState(false);
  const [start, setStart] = useState<string | null>(null);
  const [tip, setTip] = useState('');
  const [q, setQ] = useState('');
  const cyRef = useRef<cytoscape.Core | null>(null);
  const [ready, setReady] = useState(0);
  const zoomNext = useRef<number | null>(null);
  const dd = DAYS[day];
  // 换了本体或样本：丢掉没选完的起点；隐藏时间回放时回到今天
  useEffect(() => { setStart(null); }, [onto.id, key]);
  useEffect(() => { if (!showTime) { setPlaying(false); setDay(LAST); } }, [showTime]);

  // 颜色与时间回放：节点按首次出现日期显隐；高风险只在生效日之后显示
  useEffect(() => {
    const cy = cyRef.current; if (!cy) return;
    cy.batch(() => cy.nodes().forEach(n => {
      const rk = !!n.data('risk') && dd >= (RISK_FROM[n.id()] || DAYS[0]);
      n.data({ rk, c: color === 'type' ? (rk ? RISK : n.data('cT')) : color === 'line' ? n.data('cC') : n.data('cH') });
      if (n.data('d') > dd) n.addClass('hid'); else n.removeClass('hid');
    }));
  }, [color, dd, ready]);

  // 播放：每秒前进一天，到今天停止
  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => { if (day < LAST) setDay(day + 1); else setPlaying(false); }, 1000);
    return () => clearTimeout(t);
  }, [playing, day]);

  // 高亮：完全由 pick 决定
  const pk = pickKey(pick); const prevPk = useRef('');
  useEffect(() => {
    const cy = cyRef.current; if (!cy) return;
    const changed = prevPk.current !== pk; prevPk.current = pk;
    let focus: cytoscape.CollectionReturnValue | null = null; let note = '';
    cy.batch(() => {
      cy.elements().removeClass('dim hl path pa');
      const path = pickPath(pick);
      if (path) {
        const ns = cy.collection(); path.forEach(id => { const n = cy.getElementById(id); if (n.nonempty()) { ns.merge(n); if (n.hasClass('hid')) note = '路径上有实例在这一天还没有进入本体'; } });
        let es = cy.collection(); for (let i = 1; i < path.length; i++) es = es.union(cy.getElementById(path[i - 1]).edgesWith(cy.getElementById(path[i])).first());
        cy.elements().addClass('dim'); ns.union(es).removeClass('dim').addClass('path');
      } else if (pick?.inst) {
        const n = cy.getElementById(pick.inst);
        if (n.nonempty() && !n.hasClass('hid')) {
          let nb = n.closedNeighborhood().filter(x => !x.hasClass('hid'));
          if (hops === '2') { const nb2 = nb.closedNeighborhood().filter(x => !x.hasClass('hid')); if (nb2.nodes().length > 200) note = '二跳邻居过多，只高亮一跳'; else nb = nb2; }
          cy.elements().not(nb).addClass('dim'); nb.addClass('hl'); focus = n;
        }
      } else if (pick?.k) {
        const ns = cy.nodes().filter(n => n.data('t') === pick.k && !n.hasClass('hid'));
        if (ns.nonempty()) { cy.elements().addClass('dim'); ns.removeClass('dim').addClass('hl'); focus = ns; }
      }
      if (start) cy.getElementById(start).addClass('pa');
    });
    if (note) setTip(note);
    if (changed && focus) {
      const f: cytoscape.CollectionReturnValue = focus;
      if (pick?.inst) { const z = zoomNext.current; zoomNext.current = null; cy.animate(z ? { center: { eles: f }, zoom: z } : { center: { eles: f } }, { duration: 500 }); }
      else cy.animate({ fit: { eles: f, padding: 60 } }, { duration: 500 });
    }
  }, [pk, hops, ready, start, dd]);

  // 点击（读最新状态）
  const tap = useRef<(id: string | null) => void>(() => undefined);
  tap.current = id => {
    const cy = cyRef.current; if (!cy) return;
    if (id === null) { setStart(null); setTip(mode === 'path' ? '找路径：先点起点，再点终点' : ''); onPick(null); return; }
    const n = g.nodes.find(x => x.id === id); if (!n) return;
    if (mode === 'ego') { setTip(''); onPick({ inst: id, k: n.t }); return; }
    if (!start || !g.nodes.some(x => x.id === start)) { setStart(id); setTip(`起点 ${n.label}，再点一个终点`); return; }
    if (start === id) { setTip('请选另一个实例'); return; }
    const a = g.nodes.find(x => x.id === start)!;
    const r = cy.elements().not('.hid').aStar({ root: cy.getElementById(start), goal: cy.getElementById(id), directed: false });
    setStart(null);
    if (!r.found) { setTip('这两个实例之间没有路径'); return; }
    const ids = r.path.nodes().map(x => x.id());
    setTip(`${a.label} → ${n.label}：${ids.length - 1} 步`); onPick(pathPick(ids));
  };

  if (!g.nodes.length) return <div className="og-v-star"><Quiet title="这个本体没有实例样本">实例样本只覆盖工厂设备相关的类型。</Quiet></div>;

  const switchMode = (m: 'ego' | 'path') => { setMode(m); setStart(null); setTip(m === 'path' ? '找路径：先点起点，再点终点' : ''); if (pickPath(pick)) onPick(null); };
  const find = () => {
    const s = q.trim(); if (!s) return; const u = s.toUpperCase();
    const n = g.nodes.find(x => x.id.toUpperCase() === u || x.label.toUpperCase() === u);
    if (!n) { app.toast('没找到 ' + s); return; }
    if (n.d > dd) { app.toast(`${s} 在 ${n.d} 才进入本体`); return; }
    const cy = cyRef.current;
    if (pick?.inst === n.id) { if (cy) cy.animate({ center: { eles: cy.getElementById(n.id) }, zoom: 2 }, { duration: 500 }); return; }
    zoomNext.current = 2; onPick({ inst: n.id, k: n.t });
  };
  const reset = () => { setStart(null); setTip(''); setPlaying(false); setDay(LAST); onPick(null); const cy = cyRef.current; if (cy) cy.animate({ fit: { eles: cy.elements(), padding: 30 } }, { duration: 400 }); };
  const play = () => { if (playing) { setPlaying(false); return; } if (day >= LAST) setDay(0); setPlaying(true); };

  // 图例：随着色方式变化；数量按回放日期
  const vis = g.nodes.filter(n => n.d <= dd);
  let legend;
  if (color === 'type') legend = <>{onto.types.filter(k => g.nodes.some(n => n.t === k)).map(k => <span key={k}><i style={{ background: typeDef(onto, k).color, color: typeDef(onto, k).color }} />{typeDef(onto, k).name} {vis.filter(n => n.t === k).length}</span>)}
    <span><i style={{ background: RISK, color: RISK }} />高风险设备</span></>;
  else if (color === 'line') legend = <>{[1, 2, 3, 4].filter(l => g.nodes.some(n => n.line === l)).map(l => <span key={l}><i style={{ background: LINE_C[l], color: LINE_C[l] }} />L{l} {lineName(onto, l)} {vis.filter(n => n.line === l).length}</span>)}
    <span><i style={{ background: NO_LINE, color: NO_LINE }} />无产线 {vis.filter(n => n.line < 1).length}</span></>;
  else legend = <span className="og-v-heat">连接数 <b className="num">{g.minDeg}</b><i style={{ background: `linear-gradient(90deg, ${heat(0)}, ${heat(1 / 3)}, ${heat(2 / 3)}, ${heat(1)})` }} /><b className="num">{g.maxDeg}</b></span>;

  return (
    <div className="og-v-star">
      <div className="og-v-starctl">
        <div className="og-v-scrow"><span>着色</span><Seg dark label="着色" value={color} options={[['type', '类型'], ['line', '产线分组'], ['heat', '热度']]} onChange={setColor} /></div>
        <div className="og-v-scrow"><span>点击</span><Seg dark label="点击方式" value={mode} options={[['ego', '看邻居'], ['path', '找路径']]} onChange={switchMode} />
          {mode === 'ego' && <Seg dark label="邻居跳数" value={hops} options={[['1', '1 跳'], ['2', '2 跳']]} onChange={v => { setHops(v); setTip(''); }} />}</div>
        <div className="og-v-scrow"><span>查找</span><input className="og-v-darkin" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') find(); }} placeholder="如 EQ003、U-1107" aria-label="查找实例" /></div>
        {showTime && <div className="og-v-scrow"><span>时间</span>
          <button type="button" className="og-v-play" onClick={play} aria-label={playing ? '暂停' : '播放'} title={playing ? '暂停' : '播放'}>{playing ? <Pause size={13} /> : <Play size={13} />}</button>
          <input type="range" min={0} max={LAST} value={day} onChange={e => { setPlaying(false); setDay(+e.target.value); }} aria-label="时间回放" />
          <b className="num">截至 {dd}</b></div>}
        <span className="grow" />
        <button type="button" className="og-v-darkbtn" onClick={reset}>重置视图</button>
      </div>
      <div className="og-v-canvas">
        <Cyto elements={g.els} styles={STYLES} layout={{ name: 'preset', fit: true, padding: 30 }} options={{ minZoom: .2, maxZoom: 4, textureOnViewport: true }} label="实例星图"
          onReady={cy => {
            cyRef.current = cy;
            cy.on('tap', 'node', e => tap.current(e.target.id()));
            cy.on('tap', e => { if (e.target === cy) tap.current(null); });
            setReady(x => x + 1);
            return () => { if (cyRef.current === cy) cyRef.current = null; };
          }} />
        {tip && <div className="og-v-startip" role="status">{tip}</div>}
      </div>
      <div className="og-v-starlg">{legend}<em>样本 {vis.length} 个实例 · 本体共 {fmt(total(onto))} 个</em></div>
    </div>
  );
}
