/* 关系矩阵（PRD 4.3.5、8.3.9）：行是起点类型，列是终点类型，格子颜色按关系实例数（对数色阶）。
   同一对类型之间的多条关系合并在一个格子里分行显示；含推断关系的格子加紫色虚线框。
   点格子在下方列出这对类型之间的关系（名称、数量、样例）并发出关系；点右侧柱子发出类型。 */
import { useMemo, useState } from 'react';
import { fmt, ontoRels, relCount, relKey, sample, typeCount, typeDef } from '../api';
import type { Rel } from '../data';
import { MethodChip, Seg } from '../bits';
import { AX, EChart, type EOption } from '../charts';
import { pickPath, type ViewProps } from './shared';
import './views.css';

interface Cell { key: string; from: string; to: string; rels: Rel[]; sum: number; inf: boolean }
type Sort = 'order' | 'rels' | 'name';
interface P { dataIndex: number }

export function MatrixView({ onto, pick, onPick }: ViewProps) {
  const [sort, setSort] = useState<Sort>('order');
  const [local, setLocal] = useState<string | null>(null);
  const rels = ontoRels(onto);
  // 行列顺序：类型顺序 / 关系总数 / 名称
  const deg = (k: string) => rels.filter(r => r[0] === k || r[1] === k).reduce((a, r) => a + relCount(onto, r), 0);
  const ks = sort === 'order' ? onto.types : onto.types.slice().sort(sort === 'rels' ? (a, b) => deg(b) - deg(a) : (a, b) => typeDef(onto, a).name.localeCompare(typeDef(onto, b).name, 'zh'));
  const names = ks.map(k => typeDef(onto, k).name);
  const cells: Cell[] = [];
  rels.forEach(r => {
    const key = r[0] + '>' + r[1]; let c = cells.find(x => x.key === key);
    if (!c) { c = { key, from: r[0], to: r[1], rels: [], sum: 0, inf: false }; cells.push(c); }
    c.rels.push(r); c.sum += relCount(onto, r); if (r[3] === '推断') c.inf = true;
  });
  const realPick = pickPath(pick) ? null : pick;
  const selK = realPick?.rel ? undefined : realPick?.k;
  const selName = selK ? typeDef(onto, selK).name : '';
  const cell = cells.find(c => c.rels.some(r => relKey(r) === realPick?.rel)) || cells.find(c => c.key === local);

  const label = (v: string) => v === selName ? `{b|${v}}` : v;
  const hm: EOption = {
    grid: { left: 86, right: 16, top: 34, bottom: 56 },
    tooltip: { confine: true, formatter: (p: P) => cells[p.dataIndex].rels.map(r => `${typeDef(onto, r[0]).name} <b>${r[2]}</b> ${typeDef(onto, r[1]).name}<br/>${r[3]} · ${fmt(relCount(onto, r))} 条`).join('<br/>') },
    xAxis: { type: 'category', data: names, position: 'top', axisTick: { show: false }, axisLine: { show: false }, axisLabel: { color: '#3D4B58', fontSize: 12, interval: 0, formatter: label, rich: { b: { fontWeight: 700, color: '#17212B' } } }, splitArea: { show: true, areaStyle: { color: ['#FAFBFC', '#FFFFFF'] } }, name: '终点', nameLocation: 'start', nameTextStyle: { color: '#8A96A3' } },
    yAxis: { type: 'category', data: names, inverse: true, axisTick: { show: false }, axisLine: { show: false }, axisLabel: { color: '#3D4B58', fontSize: 12, interval: 0, formatter: label, rich: { b: { fontWeight: 700, color: '#17212B' } } }, splitArea: { show: true, areaStyle: { color: ['#FAFBFC', '#FFFFFF'] } }, name: '起点', nameTextStyle: { color: '#8A96A3' } },
    visualMap: { show: true, min: 0, max: 4, calculable: false, orient: 'horizontal', left: 'center', bottom: 4, itemWidth: 10, itemHeight: 140, text: ['多', '少'], textStyle: { color: '#8A96A3' }, inRange: { color: ['#D7ECF3', '#5BAFC9', '#0F6E8C', '#0A3F52'] }, dimension: 2 },
    graphic: rels.length ? [] : [{ type: 'text', left: 'center', top: 'middle', style: { text: '这个本体还没有关系', fill: '#8A96A3', fontSize: 13 } }],
    series: [{ type: 'heatmap',
      data: cells.map(c => ({ value: [ks.indexOf(c.to), ks.indexOf(c.from), Math.log10(c.sum + 1)],
        itemStyle: cell === c ? { borderColor: '#17212B', borderWidth: 2, borderType: 'solid' } : c.inf ? { borderColor: '#8C7AE6', borderWidth: 2, borderType: 'dashed' } : undefined })),
      itemStyle: { borderColor: '#fff', borderWidth: 3, borderRadius: 6 },
      label: { show: true, formatter: (p: P) => cells[p.dataIndex].rels.map(r => cells[p.dataIndex].rels.length > 1 ? `{n|${r[2]}} {c|${fmt(relCount(onto, r))}}` : `{n|${r[2]}}\n{c|${fmt(relCount(onto, r))}}`).join('\n'),
        rich: { n: { fontSize: 12, fontWeight: 600, color: '#fff', lineHeight: 17 }, c: { fontSize: 11, color: 'rgba(255,255,255,.85)', lineHeight: 15 } } },
      emphasis: { itemStyle: { borderColor: '#17212B', borderWidth: 2 } } }],
  };
  const sorted = onto.types.slice().sort((a, b) => typeCount(onto, a) - typeCount(onto, b));
  const bars: EOption = {
    grid: { left: 70, right: 56, top: 10, bottom: 30 },
    tooltip: { trigger: 'axis', axisPointer: { type: 'none' }, formatter: (ps: P[]) => `${typeDef(onto, sorted[ps[0].dataIndex]).name}：${fmt(typeCount(onto, sorted[ps[0].dataIndex]))}` },
    xAxis: { ...AX, type: 'log', logBase: 10, min: 1, axisLabel: { ...AX.axisLabel, formatter: (v: number) => fmt(v) } },
    yAxis: { ...AX, type: 'category', data: sorted.map(k => typeDef(onto, k).name), axisLabel: { color: '#3D4B58', formatter: label, rich: { b: { fontWeight: 700, color: '#17212B' } } } },
    series: [{ type: 'bar', barWidth: 14,
      data: sorted.map(k => ({ value: typeCount(onto, k) || null, itemStyle: { color: typeDef(onto, k).color, borderRadius: [0, 4, 4, 0], ...(k === selK ? { borderColor: '#17212B', borderWidth: 2 } : {}) } })),
      label: { show: true, position: 'right', color: '#5E6B78', formatter: (p: P) => fmt(typeCount(onto, sorted[p.dataIndex])) } }],
  };
  // 样例：样本里这条关系的前 3 条边
  const smp = useMemo(() => sample(onto), [onto.types.join(',')]);
  const examples = (r: Rel) => { const byId = new Map(smp.nodes.map(n => [n.id, n])); return smp.edges.filter(e => e[2] === r[2] && byId.get(e[0])?.t === r[0] && byId.get(e[1])?.t === r[1]).slice(0, 3).map(e => `${byId.get(e[0])!.label} → ${byId.get(e[1])!.label}`); };

  return (
    <div className="og-v-view">
      <div className="og-v-tools"><span className="sub og-v-small">格子里是关系名称和实例数，颜色越深实例越多；紫色虚线框是推断关系</span><span className="grow" />
        <Seg label="排序" value={sort} options={[['order', '类型顺序'], ['rels', '关系总数'], ['name', '名称']]} onChange={setSort} /></div>
      <div className="og-v-mx">
        <div className="og-v-mxmain">
          <h3>类型 × 类型</h3>
          <EChart option={hm} label="关系矩阵" className="og-v-mxchart" onEvents={{ click: p => { const c = cells[p.dataIndex]; if (!c) return; setLocal(c.key); onPick({ rel: relKey(c.rels[0]) }); } }} />
          {cell && <div className="og-v-mxlist">
            <b>{typeDef(onto, cell.from).name} → {typeDef(onto, cell.to).name}<small> · {cell.rels.length} 条关系，合计 {fmt(cell.sum)} 条实例</small></b>
            {cell.rels.map(r => { const ex = examples(r); return (
              <button type="button" key={relKey(r)} className={'og-v-mxrow' + (realPick?.rel === relKey(r) ? ' on' : '')} onClick={() => onPick({ rel: relKey(r) })}>
                <span className="nm">{r[2]}</span><MethodChip m={r[3]} /><span className="num">{fmt(relCount(onto, r))} 条</span>
                <span className="sub ex">{ex.length ? '样例：' + ex.join('，') : '样本中没有样例'}</span>
              </button>); })}
          </div>}
        </div>
        <div className="og-v-mxside">
          <h3>各类型实例数</h3>
          <EChart option={bars} label="各类型实例数" className="og-v-mxchart" onEvents={{ click: p => { const k = sorted[p.dataIndex]; if (k) onPick({ k }); } }} />
        </div>
      </div>
    </div>
  );
}
