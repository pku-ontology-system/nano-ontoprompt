/* 类型图（PRD 4.3.2、8.3.7）：节点是实体类型（大小按实例数，圆里是图标和实例数），边是关系。
   推断关系紫色虚线，时序识别青绿实线，其他灰色实线。
   布局默认固定位置，可切换力导；选中类型后可只看 1 跳 / 2 跳；可导出图片。
   高亮完全由 pick 决定：类型、实例（高亮所属类型）、关系；其他情况清除高亮。 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type cytoscape from 'cytoscape';
import { fmt, ontoRels, relKey, typeCount, typeDef, type Onto } from '../api';
import { Quiet, Seg } from '../bits';
import { Cyto } from '../charts';
import { FONT_CY, LineLegend, REL_COLOR, REL_TEXT, download, pickKey, pickPath, relCls, type ViewProps } from './shared';
import './views.css';

/** 固定位置：设备居中，其余围绕（与数据源页的生成画面一致） */
const TYPE_POS: Record<string, { x: number; y: number }> = { eq: { x: 0, y: 0 }, line: { x: -250, y: -150 }, point: { x: 250, y: -150 }, event: { x: 290, y: 110 }, wo: { x: -270, y: 120 },
  mt: { x: -20, y: 230 }, staff: { x: -300, y: 330 }, ins: { x: 250, y: 290 }, meter: { x: 20, y: -270 }, tariff: { x: 260, y: -330 } };
/** 不在表里的类型：按类型键算角度放在外圈椭圆上，离已有圆心不足 90 像素时沿椭圆顺延 */
function positions(types: string[]) {
  const out: Record<string, { x: number; y: number }> = {}; const used: { x: number; y: number }[] = [];
  types.forEach(k => { if (TYPE_POS[k]) { out[k] = TYPE_POS[k]; used.push(TYPE_POS[k]); } });
  types.forEach(k => {
    if (out[k]) return;
    let h = 0; for (const c of k) h = (h * 31 + c.charCodeAt(0)) % 360;
    for (let step = 0; step < 72; step++) {
      const a = (h + step * 5) / 180 * Math.PI; const p = { x: Math.round(430 * Math.cos(a)), y: Math.round(380 * Math.sin(a)) };
      if (step === 71 || used.every(q => Math.hypot(q.x - p.x, q.y - p.y) >= 90)) { out[k] = p; used.push(p); break; }
    }
  });
  return out;
}

/** 类型图标（24 × 24 线条） */
const ICON: Record<string, string> = {
  line: '<path d="M2 20h20M4 20V9l5 3V9l5 3V5h6v15"/>',
  eq: '<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 2v2M15 2v2M9 20v2M15 20v2M2 9h2M2 15h2M20 9h2M20 15h2"/>',
  point: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  wo: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M9 12h6M9 16h4"/>',
  mt: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z"/>',
  staff: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  event: '<path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-6 1-9z"/>',
  ins: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  meter: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
  tariff: '<path d="M6 4l6 8 6-8M12 12v9M7 13h10M7 17h10"/>',
};
function nodeImg(k: string, n: number) {
  const s = fmt(n).replace(' ', ''); const fs = s.length > 5 ? 19 : s.length > 3 ? 23 : 29;
  const icon = ICON[k] || '<circle cx="12" cy="12" r="6"/>';
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><g transform="translate(39 15) scale(.92)" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" opacity=".88">${icon}</g><text x="50" y="62" dominant-baseline="middle" text-anchor="middle" font-family="-apple-system,PingFang SC,Helvetica,Arial,sans-serif" font-size="${fs}" font-weight="700" fill="#ffffff">${s}</text></svg>`);
}

const STYLES: cytoscape.StylesheetJson = [
  { selector: 'node', style: { width: 'data(size)', height: 'data(size)', 'background-color': 'data(color)', 'background-image': 'data(img)', 'background-width': '100%', 'background-height': '100%', 'background-clip': 'none',
    'border-width': 4, 'border-color': '#FFFFFF', 'border-opacity': .95, label: 'data(name)', 'text-valign': 'bottom', 'text-margin-y': 8, 'font-family': FONT_CY, 'font-size': 15, 'font-weight': 600, color: '#17212B',
    'text-background-color': '#FFFFFF', 'text-background-opacity': .9, 'text-background-padding': '3px', 'text-background-shape': 'roundrectangle',
    'underlay-color': 'data(color)', 'underlay-opacity': .12, 'underlay-padding': 7, 'underlay-shape': 'ellipse', 'transition-property': 'opacity', 'transition-duration': 200 } },
  { selector: 'edge', style: { width: 2.4, 'curve-style': 'bezier', 'line-color': REL_COLOR.decl, 'target-arrow-color': REL_COLOR.decl, 'target-arrow-shape': 'triangle', 'arrow-scale': .9, label: 'data(label)', 'font-family': FONT_CY, 'font-size': 13, 'font-weight': 500, color: REL_TEXT.decl,
    'text-background-color': '#FFFFFF', 'text-background-opacity': 1, 'text-background-padding': '3px', 'text-background-shape': 'roundrectangle', 'text-border-width': 1, 'text-border-color': '#E3E8EE', 'text-border-opacity': 1, 'transition-property': 'opacity', 'transition-duration': 200 } },
  { selector: 'edge.inf', style: { 'line-style': 'dashed', 'line-dash-pattern': [6, 4], 'line-color': REL_COLOR.inf, 'target-arrow-color': REL_COLOR.inf, color: REL_TEXT.inf } },
  { selector: 'edge.tsr', style: { 'line-color': REL_COLOR.tsr, 'target-arrow-color': REL_COLOR.tsr, color: REL_TEXT.tsr } },
  { selector: '.dim', style: { opacity: .18 } },
  { selector: '.hid', style: { display: 'none' } },
  { selector: 'node.sel', style: { 'underlay-opacity': .35, 'underlay-padding': 10, 'border-color': '#17212B', 'border-width': 3 } },
  { selector: 'edge.sel', style: { width: 3.5 } },
  // 悬停：点亮这个类型和它的关系，其余淡出
  { selector: '.fade', style: { opacity: .28 } },
  { selector: 'node.hov', style: { 'underlay-opacity': .3, 'underlay-padding': 11 } },
  { selector: 'edge.hov', style: { width: 3.6, 'font-weight': 700, 'text-border-color': '#9FB3D1' } },
];

/** 类型太多时只画实例数前 60 的类型（PRD 8.3.7：超过 180 个） */
function shownTypes(o: Onto) {
  if (o.types.length <= 180) return o.types;
  return o.types.slice().sort((a, b) => typeCount(o, b) - typeCount(o, a)).slice(0, 60);
}

export function TypeGraph({ onto, pick, onPick }: ViewProps) {
  const [layout, setLayout] = useState<'fixed' | 'force'>('fixed');
  const [hops, setHops] = useState<'all' | '1' | '2'>('all');
  const cyRef = useRef<cytoscape.Core | null>(null);
  const [ready, setReady] = useState(0);
  const emit = useRef(onPick); emit.current = onPick;

  const types = shownTypes(onto);
  const rels = ontoRels(onto).filter(r => types.includes(r[0]) && types.includes(r[1]));
  const struct = types.join(',') + '|' + rels.map(r => relKey(r) + r[3]).join(',');
  const pos = useMemo(() => positions(types), [struct]);
  // 结构不变时不重建图；实例数变化由下面的 effect 更新圆内数字
  const elements = useMemo<cytoscape.ElementDefinition[]>(() => [
    ...types.map(k => { const d = typeDef(onto, k); const n = typeCount(onto, k); return { data: { id: k, name: d.name, color: d.color, n, img: nodeImg(k, n), size: Math.round(56 + 12 * Math.log10(n + 1)) }, position: { ...pos[k] } }; }),
    ...rels.map(r => ({ data: { id: relKey(r), source: r[0], target: r[1], label: r[2] }, classes: relCls(r) })),
  ], [struct]);

  // 实例数刷新：只改圆内数字，圆的大小不变
  const counts = types.map(k => typeCount(onto, k)).join(',');
  useEffect(() => {
    const cy = cyRef.current; if (!cy) return;
    cy.batch(() => types.forEach(k => { const n = cy.getElementById(k); const c = typeCount(onto, k); if (n.nonempty() && n.data('n') !== c) n.data({ n: c, img: nodeImg(k, c) }); }));
  }, [counts, ready]);

  // 高亮与跳数过滤
  const pk = pickKey(pick); const prevHops = useRef(hops);
  const focusK = pickPath(pick) ? undefined : pick?.rel ? undefined : pick?.k;
  useEffect(() => {
    const cy = cyRef.current; if (!cy) return;
    cy.batch(() => {
      cy.elements().removeClass('dim sel hid');
      if (pick?.rel && !pickPath(pick)) {
        const e = cy.getElementById(pick.rel);
        if (e.nonempty()) { cy.elements().not(e.union(e.connectedNodes())).addClass('dim'); e.addClass('sel'); }
        return;
      }
      if (!focusK) return;
      const n = cy.getElementById(focusK); if (n.empty()) return;
      let lit: cytoscape.CollectionReturnValue = n.closedNeighborhood();
      if (hops !== 'all') {
        let vis = n.closedNeighborhood().nodes();
        if (hops === '2') vis = vis.union(vis.closedNeighborhood().nodes());
        cy.nodes().not(vis).addClass('hid');
        if (hops === '2') lit = vis.union(vis.edgesWith(vis));
      }
      cy.elements().not(lit).addClass('dim'); n.addClass('sel');
    });
    if (prevHops.current !== hops) { prevHops.current = hops; cy.animate({ fit: { eles: cy.elements().not('.hid'), padding: 50 } }, { duration: 400 }); }
  }, [pk, hops, ready]);

  // 布局切换：固定位置 / 力导
  const prevLayout = useRef(layout);
  useEffect(() => {
    const cy = cyRef.current; if (!cy || prevLayout.current === layout && layout === 'fixed') { prevLayout.current = layout; return; }
    prevLayout.current = layout;
    if (layout === 'force') cy.layout({ name: 'cose', animate: true, animationDuration: 600, fit: true, padding: 50, nodeRepulsion: () => 12000, idealEdgeLength: () => 150, randomize: false }).run();
    else cy.layout({ name: 'preset', positions: pos, animate: true, animationDuration: 500, fit: true, padding: 50 }).run();
  }, [layout, ready]);

  if (!onto.types.length) return <Quiet title="这个本体还没有数据">去数据源页生成本体后，这里会画出实体类型和关系。</Quiet>;
  const fit = () => { const cy = cyRef.current; if (cy) cy.animate({ fit: { eles: cy.elements().not('.hid'), padding: 50 } }, { duration: 400 }); };
  const exportPng = () => { const cy = cyRef.current; if (cy) download(cy.png({ full: true, scale: 2, bg: '#ffffff', output: 'base64uri' }), onto.name + '-类型图.png'); };
  return (
    <div className="og-v-view">
      <div className="og-v-tools">
        <LineLegend />
        <span className="grow" />
        <Seg label="布局" value={layout} options={[['fixed', '固定'], ['force', '力导']]} onChange={setLayout} />
        <Seg label="跳数" value={hops} options={[['all', '全部'], ['1', '1 跳'], ['2', '2 跳']]} onChange={setHops} />
        <button type="button" className="btn sm" onClick={fit}>适应画布</button>
        <button type="button" className="btn sm" onClick={exportPng}>导出图片</button>
      </div>
      <div className="og-v-canvas og-v-grid">
        <Cyto elements={elements} styles={STYLES} layout={{ name: 'preset', fit: true, padding: 36 }} options={{ minZoom: .3, maxZoom: 2.5 }} label="类型图"
          onReady={cy => {
            cyRef.current = cy;
            cy.on('tap', 'node', e => emit.current({ k: e.target.id() }));
            cy.on('tap', 'edge', e => emit.current({ rel: e.target.id() }));
            cy.on('tap', e => { if (e.target === cy) emit.current(null); });
            cy.on('mouseover', 'node', e => { const lit = e.target.closedNeighborhood(); cy.batch(() => { cy.elements().not(lit).addClass('fade'); lit.addClass('hov'); }); cy.container()!.style.cursor = 'pointer'; });
            cy.on('mouseout', 'node', () => { cy.batch(() => cy.elements().removeClass('fade hov')); cy.container()!.style.cursor = ''; });
            cy.on('mouseover', 'edge', e => { const lit = e.target.union(e.target.connectedNodes()); cy.batch(() => { cy.elements().not(lit).addClass('fade'); lit.addClass('hov'); }); });
            cy.on('mouseout', 'edge', () => cy.batch(() => cy.elements().removeClass('fade hov')));
            // 新建的图总是固定位置；当前是力导时由布局 effect 重新排一次
            setReady(x => x + 1); prevLayout.current = 'fixed';
            return () => { if (cyRef.current === cy) cyRef.current = null; };
          }} />
        <div className="og-v-tip">{hops !== 'all' && !focusK ? '先点一个类型，再按跳数筛选' : '滚轮缩放 · 拖动节点调整位置 · 点击查看详情'}</div>
        {onto.types.length > types.length && <div className="og-v-cap">类型太多，只画实例数前 {types.length} 的类型；建议用关系矩阵查看全部 {onto.types.length} 个</div>}
      </div>
    </div>
  );
}
