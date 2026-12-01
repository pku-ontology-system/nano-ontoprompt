/* 概览组：本体指标卡（8.2.1）、类型实例占比（8.2.2）、生成入口（8.2.3）。 */
import { useMemo, useState } from 'react';
import { allSources, fmt, summary, typeCount, typeDef, type Onto } from '../../api';
import { EChart, type EOption, type EParams } from '../../charts';
import { useOg } from '../../store';
import type { ModCtx, WidgetCfg } from '../types';
import { EmptyOnto, esc, pctText, thousands, useSize } from './overview-structure-common';

type Props = { w: WidgetCfg; ctx: ModCtx };

// ---------- 本体指标卡 ----------
export function Stats({ ctx }: Props) {
  const o = ctx.onto; const s = summary(o);
  const cards: [label: string, shown: string, tip: string][] = [
    ['实体类型', thousands(s.types), `实体类型 ${thousands(s.types)}：本体当前版本的类型个数`],
    ['属性', thousands(s.attrs), `属性 ${thousands(s.attrs)}：${s.types} 个类型的属性个数之和`],
    ['关系', thousands(s.rels), `关系 ${thousands(s.rels)}：类型之间的关系定义条数，不是关系实例数`],
    ['实例', fmt(s.instances), s.instances ? `实例 ${thousands(s.instances)}：${s.types} 个类型的实例数之和，不含关系实例和测点读数` : '实例 0：数据尚未装载'],
    ['数据源', thousands(s.sources), `数据源 ${thousands(s.sources)}：本体用到的数据源个数，按数据源计，不按表计`],
    ['版本', 'v' + s.ver, `版本 v${s.ver}：结构变化被应用时加 1，数据变化不改版本号`],
  ];
  return <div className="og-os-stats-wrap">
    <div className="og-os-stats">{cards.map(([l, n, t]) => <div key={l} title={t}><b className="num">{n}</b><small>{l}</small></div>)}</div>
    {!o.types.length && <EmptyOnto ctx={ctx} />}
  </div>;
}

// ---------- 类型实例占比 ----------
interface Rect { x: number; y: number; w: number; h: number }
/** 与 echarts 矩形树图相同的 squarify 排法，用来判断每块有多大、能不能放下文字 */
function squarify(values: number[], W: number, H: number): Rect[] {
  const sum = values.reduce((a, b) => a + b, 0); if (!sum || W <= 0 || H <= 0) return values.map(() => ({ x: 0, y: 0, w: 0, h: 0 }));
  const ratio = .5 * (1 + Math.sqrt(5)); const areas = values.map(v => v * W * H / sum);
  const out: Rect[] = []; const r = { x: 0, y: 0, w: W, h: H };
  const worst = (row: number[], side: number) => {
    if (!row.length) return Infinity; const s = row.reduce((a, b) => a + b, 0); const mx = Math.max(...row); const mn = Math.min(...row);
    return Math.max(side * side * mx * ratio / (s * s), s * s / (side * side * mn * ratio));
  };
  const place = (row: number[]) => {
    const s = row.reduce((a, b) => a + b, 0); if (!s) return;
    if (r.w >= r.h) { const cw = s / r.h; let y = r.y; row.forEach(a => { const h = a / cw; out.push({ x: r.x, y, w: cw, h }); y += h; }); r.x += cw; r.w -= cw; }
    else { const rh = s / r.w; let x = r.x; row.forEach(a => { const w = a / rh; out.push({ x, y: r.y, w, h: rh }); x += w; }); r.y += rh; r.h -= rh; }
  };
  let row: number[] = []; let i = 0;
  while (i < areas.length) {
    const side = Math.min(r.w, r.h); const a = areas[i];
    if (!row.length || worst([...row, a], side) <= worst(row, side)) { row.push(a); i++; } else { place(row); row = []; }
  }
  place(row);
  return out;
}

interface ShareItem { k?: string; name: string; value: number; other?: [string, number][] }
const PAD = 6;
const OTHER_COLOR = '#B8C2CC';

export function Share({ ctx }: Props) {
  const o = ctx.onto;
  const [box, size] = useSize<HTMLDivElement>();
  const [otherOpen, setOtherOpen] = useState(false);
  const model = useMemo(() => {
    const sum = o.types.reduce((a, k) => a + typeCount(o, k), 0);
    // 按实例数从大到小；相同时按 schema 顺序
    const all = o.types.map((k, i) => ({ k, i, n: typeCount(o, k) })).sort((a, b) => b.n - a.n || a.i - b.i);
    const drawable = all.filter(x => x.n > 0 && x.n / sum >= .001);
    const hidden = all.filter(x => !(x.n > 0 && x.n / sum >= .001));
    let blocks: ShareItem[] = drawable.map(x => ({ k: x.k, name: typeDef(o, x.k).name, value: x.n }));
    // 超过 20 个类型：前 19 个画块，其余合成「其他」
    if (o.types.length > 20 && blocks.length > 19) {
      const rest = blocks.slice(19);
      blocks = [...blocks.slice(0, 19), { name: `其他 ${rest.length} 个类型`, value: rest.reduce((a, b) => a + b.value, 0), other: rest.map(b => [b.name, b.value]) }];
    }
    return { sum, blocks, hidden };
  }, [o]);

  const option = useMemo<EOption>(() => {
    const rects = squarify(model.blocks.map(b => b.value), size.w - PAD * 2, size.h - PAD * 2);
    return {
      tooltip: {
        confine: true,
        formatter: (p: { data: unknown }) => {
          const d = p.data as ShareItem;
          if (d.other) return esc(d.name) + '<br/>' + d.other.slice(0, 10).map(([n, v]) => `${esc(n)}：${thousands(v)} 个`).join('<br/>') + (d.other.length > 10 ? '<br/>等' : '');
          return `${esc(d.name)}：${thousands(d.value)} 个，占 ${pctText(d.value, model.sum)}`;
        },
      },
      series: [{
        type: 'treemap', roam: false, nodeClick: false, sort: false, breadcrumb: { show: false }, top: PAD, left: PAD, right: PAD, bottom: PAD,
        animationDurationUpdate: 300,
        label: { formatter: (p: { name: string; value: unknown }) => `${p.name}\n${thousands(Number(p.value))}`, fontSize: 13, lineHeight: 17 },
        data: model.blocks.map((b, i) => ({ ...b,
          // 块宽不小于 60、高不小于 36 才显示文字，避免窄条上出现被截断的数字
          label: { show: !!rects[i] && rects[i].w >= 60 && rects[i].h >= 36 },
          itemStyle: { color: b.k ? typeDef(o, b.k).color : OTHER_COLOR, borderColor: '#fff', borderWidth: 2 } })),
      }],
    };
  }, [model, size.w, size.h, o]);

  const other = model.blocks.find(b => b.other);
  const onClick = (p: EParams) => {
    const d = p.data as ShareItem | undefined; if (!d) return;
    if (d.k) ctx.setPick({ k: d.k }); else if (d.other) setOtherOpen(true);
  };
  // 没有数据时外框也保留，尺寸监听才不会断
  if (!model.sum) return <div className="og-os-share" ref={box}><EmptyOnto ctx={ctx} /></div>;
  return <div className="og-os-share" style={{ height: ctx.height === 'auto' ? 320 : '100%' }}>
    <div className="og-os-share-chart" ref={box}><EChart option={option} onEvents={{ click: onClick }} label="各类型实例数的矩形树图" /></div>
    {model.hidden.length > 0 && <div className="og-os-share-hidden"><span className="sub">未画出：</span>
      {model.hidden.map(x => <button key={x.k} type="button" onClick={() => ctx.setPick({ k: x.k })} title={`${typeDef(o, x.k).name}：${thousands(x.n)} 个，占 ${pctText(x.n, model.sum)}`}>
        <i style={{ background: typeDef(o, x.k).color }} />{typeDef(o, x.k).name} <span className="num">{thousands(x.n)}</span></button>)}</div>}
    {otherOpen && other?.other && <div className="og-os-share-hidden"><span className="sub">{other.name}：</span>
      {other.other.slice(0, 10).map(([n, v]) => <span key={n}>{n} <span className="num">{thousands(v)}</span></span>)}{other.other.length > 10 && <span>等</span>}
      <button type="button" className="og-os-link" onClick={() => setOtherOpen(false)}>收起</button></div>}
  </div>;
}

// ---------- 生成入口 ----------
/** 生成本体是专员的操作（PRD 8.1.7）。平台目前没有角色信息，进入演示搭建的都按专员处理；接入角色后在这里判断 */
const canGenerate = () => true;

function sourceText(o: Onto, names: Map<string, string>) {
  const list = o.src.map(id => names.get(id)).filter((x): x is string => !!x);
  if (!list.length) return '—';
  return list.length > 3 ? list.slice(0, 3).join('、') + ` 等 ${list.length} 个` : list.join('、');
}

export function Gen({ ctx }: Props) {
  const { state } = useOg();
  const names = useMemo(() => new Map(allSources(state.extra).map(s => [s.id, s.name])), [state.extra]);
  const n = state.ontos.length; const o = ctx.onto;
  const cur = `当前：${o.name}，来自 ${sourceText(o, names)}`;
  return <div className="og-os-gen">
    <div className="grow">
      <b>{n ? `${thousands(n)} 个本体` : '还没有本体'}</b>
      {n > 0 && <small title={cur}>{cur}</small>}
    </div>
    {canGenerate() && <button type="button" className="btn primary sm" onClick={() => ctx.goTab('数据源')}>去生成本体</button>}
  </div>;
}
