/* 数据结构（PRD 4.3.4、8.3.8）：每个类型一张卡片，列出属性、数据类型、来源字段和识别方式；
   卡片之间按关系连线，连线两端标「多」「1」。
   点卡片或属性发出类型，点连线发出关系，点空白处清空。其他模块选中类型时，卡片闪两次并滚到可见处。 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useOg } from '../store';
import { fmt, methodGroup, ontoRels, relKey, srcTables, typeAttrs, typeCount, typeDef, METHOD_CLS } from '../api';
import type { Attr } from '../data';
import { MethodChip, Quiet } from '../bits';
import { LineLegend, REL_COLOR, REL_TEXT, pickKey, pickPath, relCls, type Pick, type ViewProps } from './shared';
import './views.css';

const SPOS: Record<string, [number, number]> = { line: [30, 30], wo: [30, 300], staff: [30, 560], eq: [420, 190], mt: [420, 520], point: [810, 20], event: [810, 270], ins: [810, 540], meter: [1200, 20], tariff: [1200, 280] };
const W = 300;
const SHORT: Record<string, string> = { 声明: '声明', 画像规则: '规则', 时序识别: '时序', 大模型补全: '大模型', 推断: '推断' };
interface Rect { l: number; t: number; r: number; b: number }
type Side = 'l' | 'r' | 't' | 'b';
const DIR: Record<Side, [number, number]> = { l: [-1, 0], r: [1, 0], t: [0, -1], b: [0, 1] };

export function StructView({ onto, pick, onPick }: ViewProps) {
  const { state } = useOg();
  const cards = useRef(new Map<string, HTMLDivElement>());
  const [rects, setRects] = useState<Record<string, Rect>>({});
  const [pulse, setPulse] = useState<{ k: string; n: number } | null>(null);
  const [attrSel, setAttrSel] = useState<{ k: string; a: string } | null>(null);
  const [open, setOpen] = useState<string[]>([]);
  const self = useRef('');
  const emit = (p: Pick) => { self.current = pickKey(p); onPick(p); };

  // 类型太多时只画一部分（PRD：超过 50 个）
  const rels = ontoRels(onto);
  let types = onto.types; let note = '';
  if (types.length > 50) {
    const k = pick?.k && onto.types.includes(pick.k) ? pick.k : null;
    types = k ? [k, ...new Set(rels.filter(r => r[0] === k || r[1] === k).flatMap(r => [r[0], r[1]]))].filter((x, i, a) => a.indexOf(x) === i)
      : onto.types.slice().sort((a, b) => typeCount(onto, b) - typeCount(onto, a)).slice(0, 20);
    note = `共 ${onto.types.length} 个类型，当前显示 ${types.length} 个`;
  }
  const shownRels = rels.filter(r => types.includes(r[0]) && types.includes(r[1]));

  // 卡片位置：固定四列，不在表里的依次放第四列末尾；整体左移到距左边 30 像素
  let extraI = 0; const P: Record<string, [number, number]> = {};
  types.forEach(k => { P[k] = SPOS[k] || [1200, 540 + 260 * extraI++]; });
  const minX = Math.min(...Object.values(P).map(p => p[0])); Object.keys(P).forEach(k => { P[k] = [P[k][0] - minX + 30, P[k][1]]; });

  // 画完后量出卡片的实际大小，用来画连线
  useLayoutEffect(() => {
    const next: Record<string, Rect> = {};
    cards.current.forEach((el, k) => { next[k] = { l: el.offsetLeft, t: el.offsetTop, r: el.offsetLeft + el.offsetWidth, b: el.offsetTop + el.offsetHeight }; });
    const same = Object.keys(next).length === Object.keys(rects).length && Object.entries(next).every(([k, r]) => { const o = rects[k]; return o && o.l === r.l && o.t === r.t && o.r === r.r && o.b === r.b; });
    if (!same) setRects(next);
  });

  // 其他模块选中类型（或实例所属类型）：闪两次并滚到可见处
  const pk = pickKey(pick);
  useEffect(() => {
    const k = pickPath(pick) || pick?.rel ? undefined : pick?.k;
    if (pk !== self.current) self.current = '';
    if (!k || pk === self.current && pk) return;
    setPulse(p => ({ k, n: (p?.n || 0) + 1 }));
    cards.current.get(k)?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [pk]);

  if (!onto.types.length) return <Quiet title="这个本体还没有数据">去数据源页生成本体后，这里会显示每个类型的数据结构。</Quiet>;

  const selfType = pk && pk === self.current && pick?.k && !pick.rel && !pickPath(pick) ? pick.k : null;
  const selRel = pick?.rel && !pickPath(pick) ? pick.rel : null;
  const maxX = Math.max(...Object.values(P).map(p => p[0])) + W + 30;
  const maxY = Math.max(...types.map(k => (rects[k]?.b ?? P[k][1] + 200))) + 40;

  // 连线：按两张卡片的相对位置决定出入边；同一条边上的多条线等距分布
  const ends: { i: number; k: string; s: Side; o: string }[] = [];
  shownRels.forEach((r, i) => {
    const A = rects[r[0]], B = rects[r[1]]; if (!A || !B) return; let sa: Side, sb: Side;
    if (B.l > A.r + 20) { sa = 'r'; sb = 'l'; } else if (B.r < A.l - 20) { sa = 'l'; sb = 'r'; } else if (B.t > A.b) { sa = 'b'; sb = 't'; } else { sa = 't'; sb = 'b'; }
    ends.push({ i, k: r[0], s: sa, o: r[1] }, { i, k: r[1], s: sb, o: r[0] });
  });
  const pt: Record<string, { x: number; y: number; s: Side }> = {}; const grp = new Map<string, typeof ends>();
  ends.forEach(e => { const g = grp.get(e.k + e.s) || []; g.push(e); grp.set(e.k + e.s, g); });
  const cen = (k: string) => { const q = rects[k]; return { x: (q.l + q.r) / 2, y: (q.t + q.b) / 2 }; };
  grp.forEach(g => {
    const R = rects[g[0].k]; const vert = g[0].s === 'l' || g[0].s === 'r';
    g.sort((a, b) => vert ? cen(a.o).y - cen(b.o).y : cen(a.o).x - cen(b.o).x);
    g.forEach((e, j) => { const f = (j + 1) / (g.length + 1);
      pt[e.i + ':' + e.k] = e.s === 'l' ? { x: R.l, y: R.t + 30 + (R.b - R.t - 40) * f, s: 'l' } : e.s === 'r' ? { x: R.r, y: R.t + 30 + (R.b - R.t - 40) * f, s: 'r' } : e.s === 't' ? { x: R.l + (R.r - R.l) * f, y: R.t, s: 't' } : { x: R.l + (R.r - R.l) * f, y: R.b, s: 'b' }; });
  });
  const wires = shownRels.map((r, i) => {
    const a = pt[i + ':' + r[0]], b = pt[i + ':' + r[1]]; if (!a || !b) return null;
    const cls = relCls(r); const L = Math.max(50, Math.hypot(b.x - a.x, b.y - a.y) / 2.4);
    const c1 = { x: a.x + DIR[a.s][0] * L, y: a.y + DIR[a.s][1] * L }, c2 = { x: b.x + DIR[b.s][0] * L, y: b.y + DIR[b.s][1] * L };
    const at = (t: number) => { const u = 1 - t; return { x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x, y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y }; };
    const m = at(.5), m0 = at(.1), m1 = at(.9); const lw = r[2].length * 13 + 14; const d = `M${a.x} ${a.y}C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${b.x} ${b.y}`;
    const key = relKey(r);
    const dim = selRel ? selRel !== key : selfType ? r[0] !== selfType && r[1] !== selfType : false;
    return (
      <g key={key} className={'og-v-wire ' + cls + (dim ? ' dim' : '') + (selRel === key ? ' sel' : '')} onClick={e => { e.stopPropagation(); setAttrSel(null); emit({ rel: key }); }}>
        <title>{`${typeDef(onto, r[0]).name} ${r[2]} ${typeDef(onto, r[1]).name}（多对一）`}</title>
        <path d={d} stroke={REL_COLOR[cls]} markerEnd={`url(#og-v-ar-${cls})`} /><path className="hit" d={d} />
        <rect x={m.x - lw / 2} y={m.y - 10} width={lw} height={20} rx={10} /><text x={m.x} y={m.y + 4.5} fill={REL_TEXT[cls]}>{r[2]}</text>
        <text className="card" x={m0.x} y={m0.y - 6}>多</text><text className="card" x={m1.x} y={m1.y - 6}>1</text>
      </g>
    );
  });

  const row = (k: string, a: Attr, isNew: boolean) => {
    const on = attrSel?.k === k && attrSel.a === a[0];
    const mark = a[4] === '声明主键' ? <span className="pk" title="主键">PK</span> : a[1].includes('时间序列') || a[4] === '时序识别' ? <span className="tsk" title="时序">∿</span> : <span className="nk" />;
    return [
      <tr key={a[0]} className={(isNew ? 'new ' : '') + (on ? 'on' : '')} onClick={e => { e.stopPropagation(); setAttrSel(on ? null : { k, a: a[0] }); emit({ k }); }} title="点击查看来源字段和样本">
        <td>{mark}{a[0]}</td><td className="sub">{a[1]}</td><td><code title={a[2]}>{a[2]}</code></td>
        <td><span className={'og-v-mini ' + (METHOD_CLS[a[4]] || 'm-prof')} title={a[4]}>{SHORT[methodGroup(a[4])] || a[4]}</span></td>
      </tr>,
      on && <tr key={a[0] + ':info'} className="info"><td colSpan={4}>来源字段 <code>{a[2]}</code> · 样本 {a[3]} · <MethodChip m={a[4]} /></td></tr>,
    ];
  };

  return (
    <div className="og-v-view">
      <div className="og-v-tools"><LineLegend /><span className="sub og-v-small">连线从「多」的一侧指向「1」的一侧</span><span className="grow" />{note && <span className="sub og-v-small">{note}</span>}</div>
      <div className="og-v-structwrap og-v-grid" onClick={() => { setAttrSel(null); emit(null); }}>
        <div className="og-v-struct" style={{ width: maxX, height: maxY }}>
          <svg className="og-v-wires" width={maxX} height={maxY}>
            <defs>{(['decl', 'inf', 'tsr'] as const).map(c => <marker key={c} id={'og-v-ar-' + c} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill={REL_COLOR[c]} /></marker>)}</defs>
            {wires}
          </svg>
          {types.map(k => {
            const d = typeDef(onto, k); const attrs = typeAttrs(onto, k); const ext = (onto.extra[k] || []).map(a => a[0]);
            const tables = [...new Set(srcTables(onto, k, state.extra).map(x => x.table.name))];
            const all = open.includes(k); const show = all ? attrs : attrs.slice(0, 12);
            return (
              <div key={k} ref={el => { if (el) cards.current.set(k, el); else cards.current.delete(k); }}
                className={'og-v-scard' + (selfType === k ? ' on' : '')} style={{ left: P[k][0], top: P[k][1], width: W, '--c': d.color } as CSSProperties}
                onClick={e => { e.stopPropagation(); setAttrSel(null); emit({ k }); }}>
                {pulse?.k === k && <i key={pulse.n} className="og-v-pulse" aria-hidden="true" />}
                <div className="og-v-sch"><i /><b>{d.name}</b><span className="num">{fmt(typeCount(onto, k))}</span></div>
                <div className="og-v-scsrc" title={tables.join(' ')}>{tables.length ? tables.map(t => <code key={t}>{t}</code>) : <code>—</code>}</div>
                <table><tbody>{show.flatMap(a => row(k, a, ext.includes(a[0])))}</tbody></table>
                {attrs.length > 12 && <button type="button" className="og-v-more" onClick={e => { e.stopPropagation(); setOpen(all ? open.filter(x => x !== k) : [...open, k]); }}>{all ? '收起' : `还有 ${attrs.length - 12} 个属性`}</button>}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
