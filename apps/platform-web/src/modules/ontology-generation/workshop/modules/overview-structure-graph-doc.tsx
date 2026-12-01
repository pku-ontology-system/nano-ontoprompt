/* 结构组：关系弦图（8.3.5）、本体说明书（8.3.6）。 */
import { useMemo, useRef, useState } from 'react';
import { fmt, ontoRels, relCount, relKey, typeAttrs, typeCount, typeDef, typeName, type ExtraSource, type Onto } from '../../api';
import type { Rel } from '../../data';
import { Dot, Quiet } from '../../bits';
import { EChart, type EOption, type EParams } from '../../charts';
import { useApp } from '../../../../context';
import { useOg } from '../../store';
import type { ModCtx, WidgetCfg } from '../types';
import { EmptyOnto, esc, tableNames, thousands } from './overview-structure-common';

type Props = { w: WidgetCfg; ctx: ModCtx };

// ---------- 关系弦图 ----------
const OTHER = '__other';
const MAX_NODES = 30; const MAX_LINKS = 100;
interface ChordNode { id: string; name: string; value: number; k?: string }
interface ChordLink { source: number; target: number; rel: string; n: string; v: number; from: string; to: string }

export function Chord({ ctx }: Props) {
  const o = ctx.onto;
  const model = useMemo(() => {
    // 超过 30 个类型：只画实例数前 30 的，其余合并为「其他」
    let keep = o.types;
    if (o.types.length > MAX_NODES) { const top = new Set([...o.types].sort((a, b) => typeCount(o, b) - typeCount(o, a)).slice(0, MAX_NODES)); keep = o.types.filter(k => top.has(k)); }
    const rest = o.types.filter(k => !keep.includes(k));
    const nodes: ChordNode[] = keep.map(k => ({ id: k, k, name: typeName(o, k), value: typeCount(o, k) }));
    if (rest.length) nodes.push({ id: OTHER, name: `其他 ${rest.length} 个类型`, value: rest.reduce((a, k) => a + typeCount(o, k), 0) });
    const idx = new Map(nodes.map((n, i) => [n.id, i]));
    const at = (k: string) => idx.get(keep.includes(k) ? k : OTHER)!;
    const all = ontoRels(o).filter(r => at(r[0]) !== at(r[1]) || keep.includes(r[0]));
    // 关系超过 100 条：只画实例数前 100 条
    const drawn: Rel[] = all.length > MAX_LINKS ? [...all].sort((a, b) => relCount(o, b) - relCount(o, a)).slice(0, MAX_LINKS) : all;
    const max = Math.max(1, ...drawn.map(r => relCount(o, r)));
    const seen = new Map<string, number>();
    const links = drawn.map(r => {
      const s = at(r[0]); const t = at(r[1]); const pair = [s, t].sort().join('-'); const i = seen.get(pair) ?? 0; seen.set(pair, i + 1);
      const v = relCount(o, r);
      return { source: s, target: t, rel: relKey(r), n: r[2], v, from: typeName(o, r[0]), to: typeName(o, r[1]),
        lineStyle: { width: 1 + 7 * v / max, color: keep.includes(r[0]) ? typeDef(o, r[0]).color : '#B8C2CC', opacity: .55, curveness: [.3, .2, .4, .5, .6][i] ?? Math.min(.9, .6 + .04 * (i - 4)) } };
    });
    return { nodes, links, hidden: all.length - drawn.length };
  }, [o]);

  const option = useMemo<EOption>(() => {
    const one = model.nodes.length === 1;
    return {
      tooltip: {
        confine: true,
        formatter: (p: { dataType?: string; data: unknown }) => {
          if (p.dataType === 'edge') { const l = p.data as ChordLink; return `${esc(l.n)}：${thousands(l.v)} 条<br/>${esc(l.from)} → ${esc(l.to)}`; }
          const n = p.data as ChordNode; return `${esc(n.name)}：${thousands(n.value)} 个`;
        },
      },
      series: [{
        type: 'graph', layout: one ? 'none' : 'circular', circular: { rotateLabel: true }, roam: false, top: 48, bottom: 48, left: 80, right: 80,
        label: { show: true, position: 'right', fontSize: 12, color: '#3d5266' },
        edgeSymbol: ['none', 'arrow'], edgeSymbolSize: [0, 7],
        emphasis: { focus: 'adjacency', lineStyle: { opacity: .9 } },
        data: model.nodes.map(n => ({ ...n, ...(one ? { x: 0, y: 0 } : {}), symbolSize: 14 + 6 * Math.log10(n.value + 1), itemStyle: { color: n.k ? typeDef(o, n.k).color : '#B8C2CC' } })),
        links: model.links,
      }],
    };
  }, [model, o]);

  if (!o.types.length) return <EmptyOnto ctx={ctx} />;
  const onClick = (p: EParams) => {
    if (p.dataType === 'edge') { const l = p.data as ChordLink | undefined; if (l?.rel) ctx.setPick({ rel: l.rel }); return; }
    const n = p.data as ChordNode | undefined; if (n?.k) ctx.setPick({ k: n.k });
  };
  return <div className="og-os-chord" style={{ height: ctx.height === 'auto' ? 360 : '100%' }}>
    <div className="og-os-chord-chart">
      <EChart option={option} onEvents={{ click: onClick }} label="类型之间的关系弦图，线越粗关系实例越多" />
      {!model.links.length && <div className="og-os-chord-none">这个本体还没有关系</div>}
    </div>
    {model.hidden > 0 && <p className="sub og-os-foot">另有 {thousands(model.hidden)} 条较小的关系未画出</p>}
  </div>;
}

// ---------- 本体说明书 ----------
interface DocPara { k: string; name: string; color: string; count: number; tables: string[]; attrs: string[]; out: string[]; inn: string[] }
const MAX_DOC_ATTRS = 40;

function buildDoc(o: Onto, extra: ExtraSource[], counts: Record<string, number>): DocPara[] {
  const rels = ontoRels(o);
  return o.types.map(k => ({
    k, name: typeName(o, k), color: typeDef(o, k).color, count: counts[k] ?? typeCount(o, k), tables: tableNames(o, k, extra),
    attrs: typeAttrs(o, k).map(a => a[0]),
    out: rels.filter(r => r[0] === k).map(r => `${r[2]}「${typeName(o, r[1])}」`),
    // 指向本类型的关系单独成句，没有出向关系的类型（例如人员）也能看到它和谁有关
    inn: rels.filter(r => r[1] === k && r[0] !== k).map(r => `「${typeName(o, r[0])}」${r[2]}`),
  }));
}
/** 一段的正文句子：来源、属性、关系 */
function sentences(p: DocPara, cut: boolean) {
  const attrs = cut && p.attrs.length > MAX_DOC_ATTRS ? p.attrs.slice(0, MAX_DOC_ATTRS).join('、') + ` 等 ${p.attrs.length} 个` : p.attrs.join('、');
  return {
    src: p.tables.length ? p.tables : null,
    attrs: p.attrs.length ? `属性：${attrs}。` : '属性：无。',
    rel: [p.out.length ? `关系：${p.out.join('、')}。` : '', p.inn.length ? `被关联：${p.inn.join('、')}。` : '', !p.out.length && !p.inn.length ? '没有关系。' : ''].join(''),
  };
}
const nowText = () => { const d = new Date(); const z = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`; };
const htmlEsc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function toMarkdown(o: Onto, paras: DocPara[]) {
  const head = `# ${o.name} 说明书\n\n${o.name} · v${o.ver} · 导出时间 ${nowText()}\n\n由本体自动生成，共 ${paras.length} 个类型。\n`;
  return head + paras.map(p => { const s = sentences(p, false);
    return `\n## ${p.name}（${fmt(p.count)} 个）\n\n来自 ${s.src ? s.src.map(t => '`' + t + '`').join('、') : '—'}。${s.attrs}${s.rel}\n`; }).join('');
}
function toHtml(o: Onto, paras: DocPara[]) {
  const body = paras.map(p => { const s = sentences(p, false);
    return `<h2><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${htmlEsc(p.color)};margin-right:6px"></span>${htmlEsc(p.name)} <small>${htmlEsc(fmt(p.count))} 个</small></h2>
<p>来自 ${s.src ? s.src.map(t => `<code>${htmlEsc(t)}</code>`).join('、') : '—'}。${htmlEsc(s.attrs)}${htmlEsc(s.rel)}</p>`; }).join('\n');
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>${htmlEsc(o.name)} 说明书</title>
<style>body{font:14px/1.7 "Microsoft YaHei","PingFang SC",sans-serif;color:#172238;max-width:820px;margin:32px auto;padding:0 16px}h1{font-size:22px}h2{font-size:16px;margin:20px 0 4px}small{color:#8395a4;font-weight:400}code{font-family:Menlo,Consolas,monospace;background:#f7f8fa;padding:0 4px;border-radius:3px}.sub{color:#65748a}</style></head>
<body><h1>${htmlEsc(o.name)} 说明书</h1><p class="sub">${htmlEsc(o.name)} · v${o.ver} · 导出时间 ${nowText()}</p><p class="sub">由本体自动生成，共 ${paras.length} 个类型。</p>
${body}
</body></html>`;
}
function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type: type + ';charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Doc({ ctx }: Props) {
  const o = ctx.onto; const { state } = useOg(); const app = useApp();
  // 实例数不追实时：打开时取一次，本体或版本变化时重取
  const snapKey = o.id + '@' + o.ver + ':' + o.types.join(',');
  const take = () => ({ key: snapKey, counts: Object.fromEntries(o.types.map(k => [k, typeCount(o, k)])) as Record<string, number> });
  const [snap, setSnap] = useState(take);
  const cur = snap.key === snapKey ? snap : take();
  if (snap.key !== snapKey) setSnap(cur);
  const paras = useMemo(() => buildDoc(o, state.extra, cur.counts), [o, state.extra, cur.counts]);
  const refs = useRef(new Map<string, HTMLElement>());

  if (!o.types.length) return <EmptyOnto ctx={ctx} />;
  const exp = (fmtKind: 'md' | 'html') => {
    try {
      const base = `${o.name}_v${o.ver}_说明书`;
      if (fmtKind === 'md') download(base + '.md', toMarkdown(o, paras), 'text/markdown');
      else download(base + '.html', toHtml(o, paras), 'text/html');
    } catch { app.toast('导出没有成功，请重试'); }
  };
  return <div className="og-os-doc og-scroll">
    <div className="og-os-doc-bar">
      <p className="sub">由本体自动生成，共 {paras.length} 个类型。</p>
      <button type="button" className="btn sm" onClick={() => exp('md')}>导出 Markdown</button>
      <button type="button" className="btn sm" onClick={() => exp('html')}>导出 HTML</button>
    </div>
    {paras.length > 30 && <nav className="og-os-doc-toc" aria-label="类型目录">{paras.map(p =>
      <button key={p.k} type="button" onClick={() => refs.current.get(p.k)?.scrollIntoView({ block: 'start', behavior: 'smooth' })}>{p.name}</button>)}</nav>}
    {paras.map(p => { const s = sentences(p, true);
      return <section key={p.k} ref={el => { if (el) refs.current.set(p.k, el); else refs.current.delete(p.k); }}>
        <h4><Dot c={p.color} />{p.name}<small className="num">{fmt(p.count)} 个</small></h4>
        <p>来自 {s.src ? s.src.map((t, i) => <span key={t}>{i > 0 && '、'}<code>{t}</code></span>) : '—'}。{s.attrs}{s.rel}</p>
      </section>; })}
    {!paras.length && <Quiet title="这个本体还没有数据" />}
  </div>;
}
