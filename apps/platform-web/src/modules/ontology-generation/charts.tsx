/* 图表与图谱的 React 封装：echarts 和 cytoscape。
   负责创建、跟随容器尺寸调整、卸载时销毁。事件通过 onEvents / onReady 绑定。 */
import { useEffect, useRef, type CSSProperties } from 'react';
import * as echarts from 'echarts';
import cytoscape from 'cytoscape';

export { echarts };
export type EOption = echarts.EChartsCoreOption;
export type EParams = echarts.ECElementEvent;
export const FONT = '"Microsoft YaHei","PingFang SC",-apple-system,Arial,sans-serif';
/** 坐标轴的统一样式 */
export const AX = { axisLine: { lineStyle: { color: '#E3E8EE' } }, axisTick: { show: false }, axisLabel: { color: '#7d8997', fontSize: 11 }, splitLine: { lineStyle: { color: '#EEF1F4' } } };

/** option 变化时整体替换（notMerge）。onEvents 的键是 echarts 事件名，例如 click */
export function EChart({ option, onEvents, className = '', style, label }: { option: EOption; onEvents?: Record<string, (p: EParams) => void>; className?: string; style?: CSSProperties; label?: string }) {
  const el = useRef<HTMLDivElement>(null); const inst = useRef<echarts.ECharts | null>(null);
  const events = useRef(onEvents); events.current = onEvents;
  useEffect(() => {
    const c = echarts.init(el.current!); inst.current = c;
    const ro = new ResizeObserver(() => c.resize()); ro.observe(el.current!);
    const names = ['click', 'dblclick', 'mouseover'];
    names.forEach(n => c.on(n, p => events.current?.[n]?.(p as EParams)));
    return () => { ro.disconnect(); c.dispose(); inst.current = null; };
  }, []);
  useEffect(() => { inst.current?.setOption({ textStyle: { fontFamily: FONT }, ...option }, { notMerge: true }); }, [option]);
  return <div ref={el} className={'og-chart ' + className} style={style} role="img" aria-label={label} />;
}

/** cytoscape 画布。elements 变化（引用变化）时重建；onReady 拿到实例绑定事件，返回的函数在重建或卸载前调用 */
export function Cyto({ elements, styles, layout, options, onReady, className = '', style, label }: {
  elements: cytoscape.ElementDefinition[]; styles: cytoscape.StylesheetJson; layout?: cytoscape.LayoutOptions;
  options?: Partial<cytoscape.CytoscapeOptions>; onReady?: (cy: cytoscape.Core) => void | (() => void);
  className?: string; style?: CSSProperties; label?: string;
}) {
  const el = useRef<HTMLDivElement>(null);
  const ready = useRef(onReady); ready.current = onReady;
  const cfg = useRef({ styles, layout, options }); cfg.current = { styles, layout, options };
  useEffect(() => {
    const { styles, layout, options } = cfg.current;
    const cy = cytoscape({ container: el.current!, elements, style: styles, layout: layout || { name: 'preset', fit: true, padding: 40 }, minZoom: .2, maxZoom: 3, wheelSensitivity: .25, boxSelectionEnabled: false, ...options });
    const off = ready.current?.(cy);
    // 容器尺寸变了（网格格子刚排好、窗口缩放、进出全屏）就重新铺满
    let size = el.current!.clientWidth + 'x' + el.current!.clientHeight;
    const ro = new ResizeObserver(([e]) => { const k = Math.round(e.contentRect.width) + 'x' + Math.round(e.contentRect.height); if (k === size) return; size = k; cy.resize(); if (cy.nodes().length) cy.fit(undefined, 30); });
    ro.observe(el.current!);
    return () => { ro.disconnect(); if (typeof off === 'function') off(); cy.destroy(); };
  }, [elements]);
  return <div ref={el} className={'og-cy ' + className} style={style} role="img" aria-label={label} />;
}
