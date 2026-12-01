/* 时间与变化分组：每日变化量（8.5.1）、变化日历（8.5.2）、测点时序（8.5.3）、版本记录（8.5.4）。 */
import { useMemo, useState } from 'react';
import { clock, ontoRels, sample, total, typeAttrs, typeName, type Onto, type VersionRec } from '../../api';
import { DAILY, T50, T50_EVENTS, T50_TIMES, THRESH, TODAY, type InstNode } from '../../data';
import { AX, EChart, type EOption, type EParams } from '../../charts';
import { Quiet } from '../../bits';
import type { ModCtx, WidgetCfg } from '../types';
import { byId, dailyRows, fmtN, genDay, liveSum, nodeMap, pickedInst, weekday, type DayRow } from './instance-time-util';

const fill = (ctx: ModCtx) => ctx.height === 'auto' ? { height: 300 } : { height: '100%' };
const tipBox = { backgroundColor: '#fff', borderColor: '#e0e5ec', textStyle: { color: '#172238', fontSize: 12 } };

// ================= 每日变化量 =================
/** 某天的量低于前 7 天均值的一半（只算正常的日子，不算首次生成和生成前） */
function lowDays(rows: DayRow[]): Map<string, number> {
  const out = new Map<string, number>();
  rows.forEach((r, i) => {
    if (r.state !== 'day') return;
    const prev = rows.slice(Math.max(0, i - 7), i).filter(x => x.state === 'day');
    if (prev.length < 3) return;
    const mean = prev.reduce((a, x) => a + x.sum, 0) / prev.length;
    if (r.sum < mean / 2) out.set(r.day, Math.round(mean));
  });
  return out;
}

export function Daily({ w, ctx }: { w: WidgetCfg; ctx: ModCtx }) {
  const o = ctx.onto;
  const log = w.scale === 'log'; const split = w.split !== 'sum';
  const range = w.range === 'gen' || w.range === 'd30' ? w.range : 'all';
  const gen = genDay(o); const n = total(o); const live = liveSum(o);
  const option = useMemo<EOption>(() => {
    const all = dailyRows(o); const low = lowDays(all);
    const rows = range === 'gen' ? all.filter(r => r.day >= gen) : range === 'd30' ? all.slice(-30) : all;
    const pre = rows.filter(r => r.state === 'pre');
    const v = (x: number) => log && x <= 0 ? null : x;
    const item = (r: DayRow, x: number, light: boolean) => r.state === 'pre' ? null : {
      value: v(x),
      itemStyle: { color: low.has(r.day) ? (light ? '#F6D3A6' : '#E8A24E') : (light ? '#8FCBDD' : '#1F8FB3'), ...(r.state === 'today' ? { opacity: .6, borderColor: '#1F8FB3', borderType: 'dashed', borderWidth: 1 } : {}) },
      ...(r.state === 'gen' && !light ? { label: { show: true, position: 'top', formatter: '首次生成', color: '#3d5266', fontSize: 11 } } : {}),
    };
    const bar = { type: 'bar', stack: 'day', barMaxWidth: 18, emphasis: { focus: 'none' } };
    const series = split
      ? [{ ...bar, name: '新增', itemStyle: { color: '#1F8FB3' }, data: rows.map(r => item(r, r.added, false)) }, { ...bar, name: '修改', data: rows.map(r => item(r, r.changed, true)), itemStyle: { color: '#8FCBDD', borderRadius: [3, 3, 0, 0] } }]
      : [{ ...bar, name: '合计', data: rows.map(r => item(r, r.sum, false)), itemStyle: { borderRadius: [3, 3, 0, 0] } }];
    if (pre.length) Object.assign(series[0], { markArea: { silent: true, itemStyle: { color: '#F1F3F5' }, label: { color: '#8395a4', fontSize: 11, position: 'insideTop' }, data: [[{ name: '尚未生成', xAxis: pre[0].day }, { xAxis: pre[pre.length - 1].day }]] } });
    return {
      grid: { left: 48, right: 14, top: 30, bottom: 26 },
      legend: split ? { right: 10, top: 2, itemWidth: 10, itemHeight: 10, textStyle: { fontSize: 11, color: '#65748a' }, data: ['新增', '修改'] } : undefined,
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, ...tipBox, formatter: (ps: unknown) => {
        const i = (ps as { dataIndex: number }[])[0]?.dataIndex ?? 0; const r = rows[i]; if (!r) return '';
        const head = `<b>${r.day} ${weekday(r.day)}</b>`;
        if (r.state === 'pre') return `${head}<br/>尚未生成：本体 ${gen} 生成，此前没有数据`;
        return [head, `新增 ${fmtN(r.added)} · 修改 ${fmtN(r.changed)} · 合计 ${fmtN(r.sum)}`,
          r.state === 'gen' ? '首次生成' : '', r.state === 'today' ? '截至 ' + clock() : '',
          low.has(r.day) ? `明显低于前 7 天均值（${fmtN(low.get(r.day)!)} 条）` : ''].filter(Boolean).join('<br/>');
      } },
      xAxis: { ...AX, type: 'category', data: rows.map(r => r.day), axisLabel: { ...AX.axisLabel, hideOverlap: true, showMinLabel: true, showMaxLabel: true, formatter: (d: string) => d === gen ? `{b|${d}}` : d, rich: { b: { fontWeight: 'bold', color: '#3d5266', fontSize: 11 } } } },
      yAxis: { ...AX, type: log ? 'log' : 'value', min: log ? 1 : 0, axisLabel: { ...AX.axisLabel, formatter: (x: number) => fmtN(x) } },
      series,
    };
    // 本体的实例数、实时增量、生成日期变化时才重算
  }, [o.created, o.dynamic, n, live, log, split, range, gen]);
  if (!o.types.length) return <Quiet title="本体还没有生成">生成后每天的变化量会显示在这里。</Quiet>;
  return <div className="og-it-chartbox" style={fill(ctx)}>
    <EChart option={option} label="每日变化量柱状图" />
    {!o.dynamic && <p className="og-it-chartnote">这个本体没有开启持续更新，只有生成当天有数据。</p>}
  </div>;
}

// ================= 变化日历 =================
const CAL_MAX = 1200;
const CAL_COLORS = ['#EEF6F9', '#7FC3D8', '#0F6E8C'];
/** 'MM-DD' → '2026-MM-DD'，直接拼字符串，不经过 Date 和 UTC */
const ymd = (d: string) => '2026-' + d;

export function Calendar({ ctx }: { w: WidgetCfg; ctx: ModCtx }) {
  const o = ctx.onto;
  const n = total(o); const live = liveSum(o); const gen = genDay(o);
  const option = useMemo<EOption>(() => {
    const rows = dailyRows(o); const byDay = new Map(rows.map(r => [ymd(r.day), r]));
    const data = rows.filter(r => r.state !== 'pre').map(r => r.state === 'today'
      ? { value: [ymd(r.day), r.sum], itemStyle: { borderType: 'dashed', borderColor: '#0F6E8C', borderWidth: 1 } }
      : { value: [ymd(r.day), r.sum] });
    const pre = rows.filter(r => r.state === 'pre').map(r => [ymd(r.day), 0]);
    return {
      tooltip: { ...tipBox, formatter: (p: unknown) => {
        const { value, seriesIndex } = p as { value: [string, number]; seriesIndex: number };
        const r = byDay.get(value[0]); if (!r) return '';
        if (seriesIndex === 1) return `${value[0]}：尚未生成<br/>本体 ${gen} 生成，此前没有数据`;
        return [`${value[0]} ${weekday(r.day)}：${fmtN(r.sum)} 条`, `新增 ${fmtN(r.added)} · 修改 ${fmtN(r.changed)}`, r.state === 'today' ? '截至 ' + clock() : '', r.state === 'gen' ? '首次生成' : ''].filter(Boolean).join('<br/>');
      } },
      // 热力图的每个系列都要有自己的 visualMap：第二个系列（尚未生成）固定灰色
      visualMap: [{ show: false, min: 0, max: CAL_MAX, seriesIndex: 0, inRange: { color: CAL_COLORS } }, { show: false, min: 0, max: 1, seriesIndex: 1, inRange: { color: ['#E6EAEE', '#E6EAEE'] } }],
      calendar: {
        range: [ymd(DAILY[0].day), ymd(DAILY[DAILY.length - 1].day)], cellSize: ['auto', 16], top: 26, left: 30, right: 14, orient: 'horizontal',
        itemStyle: { color: '#FAFBFC', borderColor: '#fff', borderWidth: 2 }, splitLine: { show: true, lineStyle: { color: '#5e6b78', width: 1 } },
        dayLabel: { firstDay: 0, nameMap: ['日', '一', '二', '三', '四', '五', '六'], fontSize: 10, color: '#8395a4' },
        monthLabel: { nameMap: ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'], color: '#65748a', fontSize: 11 },
        yearLabel: { show: false },
      },
      series: [
        { type: 'heatmap', coordinateSystem: 'calendar', data },
        { type: 'heatmap', coordinateSystem: 'calendar', data: pre, itemStyle: { color: '#E6EAEE' } },
      ],
    };
  }, [o.created, o.dynamic, n, live, gen]);
  if (!o.types.length) return <Quiet title="本体还没有生成" />;
  return <div className="og-it-chartbox" style={fill(ctx)}>
    <EChart option={option} label="变化日历：每天一格，颜色越深变化越多" />
    <div className="og-it-legend" aria-hidden="true">
      <span><i className="pre" />尚未生成</span>
      <span>少{CAL_COLORS.map(c => <i key={c} style={{ background: c }} />)}多</span>
      <span>{fmtN(CAL_MAX)} 条及以上为最深色</span>
    </div>
  </div>;
}

// ================= 测点时序 =================
interface Series { name: string; unit: string; times: string[]; values: number[]; events: { start: number; end: number }[]; thresh: number }
/** 有时序数据的测点。目前只有 EQ003.T50 */
const SERIES: Record<string, Series> = {
  'EQ003.T50': { name: '低压涡轮出口温度', unit: '°R', times: T50_TIMES, values: T50, events: T50_EVENTS, thresh: THRESH },
};
export const DEFAULT_POINT = 'EQ003.T50';
export const pointChoices = ({ onto }: { onto: Onto }): [string, string][] =>
  sample(onto).nodes.filter(n => n.t === 'point').map(n => n.id).sort(byId).map(id => [id, id + (SERIES[id] ? '' : '（暂无时序数据）')]);
export const defaultPoint = (o: Onto) => { const ps = sample(o).nodes.filter(n => n.t === 'point'); return (ps.find(n => n.id === DEFAULT_POINT) || ps[0])?.id ?? ''; };

/** 设备的测点：先取有时序数据的，没有再取第一个 */
function pointOf(m: Map<string, InstNode>, eq: string) {
  const ps = [...m.values()].filter(x => x.t === 'point' && x.par === eq);
  return (ps.find(x => SERIES[x.id]) || ps[0])?.id;
}

export function TimeSeries({ w, ctx }: { w: WidgetCfg; ctx: ModCtx }) {
  const o = ctx.onto; const m = nodeMap(o);
  const follow = w.follow === 'pick';
  const cfg = typeof w.point === 'string' && m.has(w.point) ? w.point : defaultPoint(o);
  // 跟随时：选中测点就看它；选中设备看它的第一个测点；其他选中不改变
  const p = follow ? pickedInst(ctx) : undefined;
  const fromPick = p?.t === 'point' ? p.id : p?.t === 'eq' ? pointOf(m, p.id) : undefined;
  const [kept, setKept] = useState<string | undefined>(fromPick);
  if (fromPick && fromPick !== kept) setKept(fromPick);
  const id = follow ? fromPick ?? (kept && m.has(kept) ? kept : cfg) : cfg;
  const s = SERIES[id];
  const days = w.range === 'd7' ? 7 : 30;
  const showEv = w.events !== 'hide'; const fixedY = w.yaxis === 'fixed';
  const dev = m.get(id)?.par;
  const evInst = useMemo(() => dev ? [...m.values()].filter(x => x.t === 'event' && x.par === dev).map(x => x.id).sort(byId) : [], [dev, m]);

  const view = useMemo(() => {
    if (!s) return null;
    const from = Math.max(0, s.values.length - days * 4);
    const times = s.times.slice(from); const values = s.values.slice(from);
    const events = s.events.map((e, i) => ({ ...e, i })).filter(e => e.end >= from).map(e => ({ start: Math.max(e.start, from) - from, end: e.end - from, i: e.i }));
    return { times, values, events };
  }, [s, days]);

  const option = useMemo<EOption | null>(() => {
    if (!s || !view) return null;
    const { times, values, events } = view;
    const lo0 = Math.min(s.thresh, ...values); const hi0 = Math.max(s.thresh, ...values); const pad = (hi0 - lo0) * .05;
    const [lo, hi] = fixedY ? [1540, 1630] : [Math.floor(lo0 - pad), Math.ceil(hi0 + pad)];
    const step = days > 7 ? 4 : 1;
    return {
      grid: { left: 52, right: 18, top: 16, bottom: 26 },
      tooltip: { trigger: 'axis', ...tipBox, formatter: (ps: unknown) => {
        const i = (ps as { dataIndex: number }[])[0]?.dataIndex ?? 0; const inEv = events.find(e => i >= e.start && i <= e.end);
        return `<b>${times[i]}</b><br/>均值 ${values[i].toLocaleString('en-US', { minimumFractionDigits: 1 })} ${s.unit}${values[i] > s.thresh ? '（高于阈值）' : ''}${inEv ? '<br/>高温事件 ' + (evInst[inEv.i] ?? '') : ''}`;
      } },
      xAxis: { ...AX, type: 'category', data: times, boundaryGap: false, axisLabel: { ...AX.axisLabel, interval: (i: number, v: string) => v.endsWith(' 00:00') && Math.floor(i / 4) % step === 0, formatter: (v: string) => v.slice(0, 5) } },
      yAxis: { ...AX, type: 'value', min: lo, max: hi, axisLabel: { ...AX.axisLabel, formatter: (x: number) => fmtN(x) } },
      series: [{
        type: 'line', data: values, showSymbol: false, lineStyle: { color: '#22A88E', width: 2 }, itemStyle: { color: '#22A88E' },
        markLine: { symbol: 'none', silent: true, lineStyle: { color: '#D9443A', type: 'dashed' }, label: { position: 'insideEndTop', formatter: '阈值 ' + fmtN(s.thresh), color: '#D9443A', fontSize: 11 }, data: [{ yAxis: s.thresh }] },
        ...(showEv && events.length ? { markArea: { itemStyle: { color: 'rgba(217,68,58,.12)' }, label: { color: '#c9372c', fontSize: 11, position: 'insideTop' }, emphasis: { itemStyle: { color: 'rgba(217,68,58,.2)' } },
          data: events.map(e => [{ name: evInst[e.i] ?? '高温事件', xAxis: times[e.start] }, { xAxis: times[e.end] }]) } } : {}),
      }],
    };
  }, [s, view, fixedY, days, showEv, evInst]);

  if (!o.types.includes('point')) return <Quiet title="这个本体没有时序数据">本体里没有「测点」类型。</Quiet>;
  if (!m.has(id)) return <Quiet title={`测点 ${id} 已不在本体里`}>在配置里改选一个测点。</Quiet>;
  if (!s || !option || !view) return <Quiet title="暂无时序数据">{id} 在 10-20～11-16 没有数据。</Quiet>;
  const onClick = (e: EParams) => {
    if (e.componentType !== 'markArea' || !o.types.includes('event')) return;
    const ev = evInst.find(x => x === e.name) ?? evInst[0]; if (ev) ctx.setPick({ inst: ev, k: 'event' });
  };
  return <div className="og-it-chartbox" style={fill(ctx)}>
    <p className="og-it-tshead"><b>{id}</b> · {s.name} · 10 分钟窗口均值（每 6 小时取一个点） · 阈值 {fmtN(s.thresh)} {s.unit}<span className="sub">（时序识别 · 健康段统计）</span></p>
    <EChart option={option} onEvents={{ click: onClick }} label={`${id} 时序曲线，阈值 ${s.thresh}`} />
  </div>;
}

// ================= 版本记录 =================
const PAGE = 20;
/** 同一天写时:分，其余写月-日（8.1.8） */
const verTime = (at: string) => at.slice(0, 5) === TODAY && at.length > 6 ? at.slice(6) : at.slice(0, 5);
/** 变化明细：能认出「新增属性」的写成一条明细，其余照录说明 */
function details(o: Onto, text: string): string[] {
  const mm = text.match(/「(.+?)」新增属性「(.+?)」（(.+?)）/);
  if (!mm) return text.split('；');
  const [, tn, an, field] = mm;
  const k = o.types.find(t => typeName(o, t) === tn);
  const method = k ? typeAttrs(o, k).find(a => a[0] === an)?.[4] : undefined;
  return [`+ 属性 ${tn}.${an}（来源 ${field}${method ? '，' + method : ''}）`];
}

export function Versions({ ctx }: { w: WidgetCfg; ctx: ModCtx }) {
  const o = ctx.onto;
  const list: VersionRec[] = o.versions.length ? o.versions.slice().sort((a, b) => b.ver - a.ver)
    : [{ ver: o.ver || 1, at: o.created, text: `首次生成：${o.types.length} 个实体类型、${ontoRels(o).length} 条关系` }];
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<number | null>(null);
  // 打开时已有的最新版本；之后出现的新版本浅黄底闪一下
  const [base, setBase] = useState({ id: o.id, ver: list[0].ver });
  if (base.id !== o.id) { setBase({ id: o.id, ver: list[0].ver }); setShown(PAGE); setOpen(null); }
  return <div className="og-it-ver" style={ctx.height === 'auto' ? undefined : { height: '100%' }}>
    <ol>{list.slice(0, shown).map((v, i) => {
      const isOpen = open === v.ver; const long = v.text.length > 60;
      return <li key={v.ver} className={(i === 0 ? 'top' : '') + (v.ver > base.ver ? ' fresh' : '')}>
        <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : v.ver)}>
          <b>v{v.ver}</b><time title={v.at}>{verTime(v.at)}</time><span title={long ? v.text : undefined}>{long ? v.text.slice(0, 60) + '…' : v.text}</span>
        </button>
        {isOpen && <div className="og-it-verd">
          <ul>{details(o, v.text).map(d => <li key={d}>{d}</li>)}</ul>
          <small>版本时间 {v.at}</small>
        </div>}
      </li>;
    })}</ol>
    {list.length > shown && <button type="button" className="btn sm ghost og-it-more" onClick={() => setShown(shown + PAGE)}>查看更早的版本（还有 {list.length - shown} 个）</button>}
  </div>;
}
