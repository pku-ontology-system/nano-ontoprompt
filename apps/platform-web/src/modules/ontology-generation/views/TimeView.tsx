/* 时间视图（PRD 4.3.6、8.5.6）：三张卡片——每天的变化量（新增、修改分开）、双时间回看、测点 T50 走势。
   回看对象默认 EQ003；设为跟随时，跟随当前选中的设备实例。内容超过模块高度时在内部滚动。 */
import { useState } from 'react';
import { DAILY, DAILY_DAYS, DAYS, FACTS, FIRST_LOAD, RISK_FROM, T50, T50_EVENTS, T50_TIMES, THRESH, TODAY, type Fact } from '../data';
import { fmt, instById, total, type Onto } from '../api';
import { Pill, Quiet } from '../bits';
import { AX, EChart, echarts, type EOption } from '../charts';
import type { Pick } from './shared';
import './views.css';

export type TimeTarget = 'fixed' | 'pick';
export type TimeCards = 'all' | 'bt' | 'bt-ts';
export type TimeRange = '7' | '30' | 'all';
interface P { dataIndex: number; seriesIndex?: number }

/** 一台设备的状态事实。EQ003 用演示数据里的三条；其他高风险设备按状态变更表的生效日补一条 */
function factsOf(id: string, d: string): Fact[] {
  if (id === 'EQ003') return FACTS;
  const first: Fact = { n: 0, st: '正常', v0: d, v1: null, r0: d, r1: null, note: '首次生成' };
  const rf = RISK_FROM[id];
  return rf ? [first, { n: 1, st: '高风险', v0: rf, v1: null, r0: rf, r1: null, note: `状态变更表：${rf} 起为高风险` }] : [first];
}
/** 双时间取值：记录区间含系统所知日期、有效区间含业务日期（都左闭右开），取有效起最晚的一条，相同时取记录起最晚的 */
function lookup(facts: Fact[], vd: string, rd: string) {
  return facts.filter(f => f.r0 <= rd && (!f.r1 || rd < f.r1) && f.v0 <= vd && (!f.v1 || vd < f.v1))
    .sort((a, b) => a.v0 !== b.v0 ? (b.v0 > a.v0 ? 1 : -1) : (b.r0 > a.r0 ? 1 : -1))[0];
}

export function TimeView({ onto, pick, target = 'fixed', cards = 'all', range = 'all' }: { onto: Onto; pick?: Pick; target?: TimeTarget; cards?: TimeCards; range?: TimeRange }) {
  const [V, setV] = useState(DAYS.indexOf('11-02'));
  const [R, setR] = useState(DAYS.indexOf('11-04'));
  if (!onto.types.length) return <div className="og-v-tv og-scroll"><Quiet title="这个本体还没有数据">还没有变化记录。</Quiet></div>;

  // 回看对象：固定 EQ003，或跟随选中的设备实例
  const picked = target === 'pick' && pick?.inst && pick.k === 'eq' ? instById(onto, pick.inst) : undefined;
  const inst = picked || instById(onto, 'EQ003');
  const hasEq = onto.types.includes('eq'); const hasPt = onto.types.includes('point');

  // ---------- 每天的变化量 ----------
  const demo = onto.created.slice(0, 5) === FIRST_LOAD;
  const span = range === '7' ? 7 : range === '30' ? 30 : DAILY_DAYS.length;
  const days = DAILY_DAYS.slice(-span);
  const live = Object.values(onto.delta).reduce((a, b) => a + b, 0);
  const first = demo ? FIRST_LOAD : onto.created.slice(0, 5);
  const rows = days.map(day => {
    if (demo) { const x = DAILY.find(d => d.day === day)!; return { day, added: x.added + (day === TODAY ? live : 0), changed: x.changed }; }
    return { day, added: day === first ? total(onto) : 0, changed: 0 };
  });
  const before = (day: string) => day < first;
  const daily: EOption = {
    grid: { left: 52, right: 20, top: 30, bottom: 26 },
    legend: { right: 0, top: 0, itemWidth: 10, itemHeight: 10, textStyle: { color: '#65748a', fontSize: 12 }, data: ['新增', '修改'] },
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: (ps: P[]) => { const r = rows[ps[0].dataIndex]; return before(r.day) ? `${r.day}：尚未生成` : `${r.day}<br/>新增 ${fmt(r.added)} 条<br/>修改 ${fmt(r.changed)} 条`; } },
    xAxis: { ...AX, type: 'category', data: days, axisLabel: { ...AX.axisLabel, interval: span > 10 ? 6 : 0 } },
    yAxis: { ...AX, type: 'log', min: 1, logBase: 10, axisLabel: { ...AX.axisLabel, formatter: (v: number) => fmt(v) } },
    series: [
      { name: '新增', type: 'bar', itemStyle: { color: '#5BAFC9' }, barMaxWidth: 10, barGap: '10%', data: rows.map(r => ({ value: before(r.day) || !r.added ? null : r.added, itemStyle: { color: r.day === first ? '#0F6E8C' : '#5BAFC9', borderRadius: [2, 2, 0, 0] } })),
        markPoint: days.includes(first) ? { symbol: 'rect', symbolSize: 0, label: { show: true, color: '#0F6E8C', fontWeight: 600, formatter: '首次生成', offset: [0, -10] }, data: [{ coord: [first, rows.find(r => r.day === first)!.added || 1] }] } : undefined },
      { name: '修改', type: 'bar', itemStyle: { color: '#E8A54B' }, barMaxWidth: 10, data: rows.map(r => ({ value: before(r.day) || !r.changed ? null : r.changed, itemStyle: { color: '#E8A54B', borderRadius: [2, 2, 0, 0] } })) },
    ],
  };

  // ---------- 双时间回看 ----------
  const facts = inst ? factsOf(inst.id, inst.d) : [];
  const vd = DAYS[V], rd = DAYS[R]; const hit = lookup(facts, vd, rd);
  const pos = (d: string | null, end: boolean) => { const i = d ? DAYS.indexOf(d) : end ? DAYS.length - 1 : 0; return Math.max(0, i) / (DAYS.length - 1) * 100; };
  const bar = (a: string, b: string | null) => { const l = pos(a, false), r = pos(b, true); return { left: l + '%', width: Math.max(1.5, r - l) + '%' }; };
  const quick: [string, string, string][] = [['11-04 那天看 11-02', '11-02', '11-04'], ['今天看 11-02', '11-02', TODAY], ['今天看 10-28', '10-28', TODAY]];

  // ---------- T50 ----------
  const lo = Math.floor((Math.min(...T50, THRESH) - 10) / 10) * 10, hi = Math.ceil((Math.max(...T50, THRESH) + 10) / 10) * 10;
  const t50: EOption = {
    grid: { left: 50, right: 86, top: 26, bottom: 28 },
    tooltip: { trigger: 'axis', formatter: (ps: P[]) => `${T50_TIMES[ps[0].dataIndex]}<br/>${T50[ps[0].dataIndex].toLocaleString('en-US')} °R` },
    xAxis: { ...AX, type: 'category', data: T50_TIMES, boundaryGap: false, axisLabel: { ...AX.axisLabel, interval: 19, formatter: (v: string) => v.slice(0, 5) } },
    yAxis: { ...AX, type: 'value', min: lo, max: hi, axisLabel: { ...AX.axisLabel, formatter: (v: number) => v.toLocaleString('en-US') } },
    series: [{ type: 'line', data: T50, showSymbol: false, smooth: .3, lineStyle: { color: '#22A88E', width: 2 },
      areaStyle: { color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [{ offset: 0, color: 'rgba(34,168,142,.22)' }, { offset: 1, color: 'rgba(34,168,142,0)' }]) },
      markLine: { symbol: 'none', silent: true, lineStyle: { color: '#D9443A', type: 'dashed' }, label: { formatter: '阈值 ' + THRESH.toLocaleString('en-US'), color: '#D9443A', position: 'end', distance: 4 }, data: [{ yAxis: THRESH }] },
      markArea: { silent: true, itemStyle: { color: 'rgba(217,68,58,.12)' }, label: { color: '#D9443A', fontSize: 11 }, data: T50_EVENTS.map(e => [{ name: '高温事件', xAxis: T50_TIMES[e.start] }, { xAxis: T50_TIMES[e.end] }]) } }],
  };
  const isT50 = inst?.id === 'EQ003';

  return (
    <div className="og-v-tv og-scroll">
      <div className="og-v-tvgrid">
        {cards === 'all' && <section className="og-v-tvcard wide">
          <div className="og-v-tvh"><h3>每天的变化量</h3><small>新增和修改的事实条数（对数刻度），按记录时间归日。{first} 是首次生成，之后每天随数据源增量更新。点柱子可把下方的「系统所知日期」设为这一天。</small></div>
          <EChart option={daily} label="每天的变化量" className="og-v-tvchart" onEvents={{ click: p => { const i = DAYS.indexOf(days[p.dataIndex]); if (i >= 0) setR(i); } }} />
        </section>}
        <section className="og-v-tvcard">
          <div className="og-v-tvh"><h3>站在哪天回看 · {inst ? inst.label : '设备'} 的状态</h3><small>每条事实有两套时间：<b>有效时间</b>是事情在现实里从哪天起成立，<b>记录时间</b>是系统从哪天起知道。改错不覆盖旧记录，而是关掉旧的、写一条新的。</small></div>
          {!hasEq || !inst ? <Quiet>这个本体没有设备实例，还没有改过的事实。</Quiet> : <>
            <div className="og-v-btctl">
              <label><span>业务日期<small>事情发生在哪天</small></span><input type="range" min={0} max={DAYS.length - 1} value={V} onChange={e => setV(+e.target.value)} /><b className="num">{vd}</b></label>
              <label><span>系统所知日期<small>站在哪天回看</small></span><input type="range" min={0} max={DAYS.length - 1} value={R} onChange={e => setR(+e.target.value)} /><b className="num">{rd}</b></label>
            </div>
            <div className="og-v-btquick">{quick.map(([n, a, c]) => <button type="button" key={n} onClick={() => { setV(DAYS.indexOf(a)); setR(DAYS.indexOf(c)); }}>{n}</button>)}</div>
            <div className={'og-v-btans ' + (hit ? (hit.st === '高风险' ? 'bad' : 'ok') : '')}>
              <small>按 {rd} 时系统所知，{inst.label} 在 {vd} 的状态</small><b>{hit ? hit.st : '还不知道'}</b>
              <span>{hit ? `依据记录 #${hit.n}：${hit.note}` : '那天系统里还没有这台设备的记录'}</span>
            </div>
            {facts.length < 2 && <p className="sub og-v-small">这个实例还没有改过的事实。</p>}
            <div className="og-v-facts">
              <div className="og-v-faxis"><span>{DAYS[0]}</span><span className="at" style={{ left: pos('11-02', false) + '%' }}>11-02</span><span>{DAYS[DAYS.length - 1]}</span></div>
              {facts.map(f => (
                <div key={f.n} className={'og-v-fact' + (hit && hit.n === f.n ? ' on' : '')}>
                  <div className="og-v-fl"><b>#{f.n}</b><Pill kind={f.st === '高风险' ? 'bad' : 'ok'}>{f.st}</Pill></div>
                  <div className="og-v-fbars">
                    <div className="og-v-frow"><em>有效</em><div className="og-v-ftrack"><i className="vb" style={bar(f.v0, f.v1)} /></div></div>
                    <div className="og-v-frow"><em>记录</em><div className="og-v-ftrack"><i className={'rb' + (f.r1 ? ' closed' : '')} style={bar(f.r0, f.r1)} /></div></div>
                  </div>
                  <div className="og-v-fn">{f.note}{f.r1 && <small>记录于 {f.r1} 关闭</small>}</div>
                </div>))}
              <div className="og-v-fcursor" style={{ left: `calc(118px + (100% - 118px) * ${R / (DAYS.length - 1)})` }} title="系统所知日期" />
            </div>
          </>}
        </section>
        {cards !== 'bt' && <section className="og-v-tvcard">
          <div className="og-v-tvh"><h3>{inst ? inst.label : 'EQ003'} · T50 测点</h3><small>低压涡轮出口温度，10 分钟窗口均值（图中每 6 小时取一个点）。红色区域是识别出的高温事件。</small></div>
          {!hasPt ? <Quiet title="这个本体没有时序数据">生成时选上带时间列的读数表，就会有测点和窗口统计。</Quiet>
            : !isT50 ? <Quiet title="暂时没有这个测点的读数">换一台设备，或回看 EQ003。</Quiet>
            : <EChart option={t50} label="T50 测点走势" className="og-v-tvchart tall" />}
        </section>}
      </div>
    </div>
  );
}
