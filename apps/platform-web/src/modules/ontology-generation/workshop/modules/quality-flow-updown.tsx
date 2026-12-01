/* 上下游：上游 · 中台同步（PRD 8.7.1）、下游 · 对外接口（8.7.2）。 */
import { useState } from 'react';
import { Copy } from 'lucide-react';
import { useApp } from '../../../../context';
import { allSources, clock, ontoRels, sample, typeName } from '../../api';
import { KV, Pill, Quiet } from '../../bits';
import { TODAY, type Source } from '../../data';
import { useOg } from '../../store';
import type { ModCtx, ModuleDef, WidgetCfg } from '../types';
import { Box } from './quality-flow-shared';

// ================= 上游 · 中台同步 =================
const YEAR = 2026;
const MDAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
/** 'MM-DD HH:mm' 换成当年的分钟数。只按日历计算，不经过时区换算 */
function toMin(s: string): number | null {
  const m = /^(\d{2})-(\d{2})(?: (\d{2}):(\d{2}))?$/.exec(s.trim()); if (!m) return null;
  const mon = +m[1]; const day = +m[2];
  const days = MDAYS.slice(0, mon - 1).reduce((a, b) => a + b, 0) + day - 1;
  return days * 1440 + (m[3] ? +m[3] * 60 + +m[4] : 0);
}
const ago = (min: number) => min < 60 ? `${Math.max(0, Math.round(min))} 分钟前` : min < 2880 ? `${Math.round(min / 60)} 小时前` : `${Math.round(min / 1440)} 天前`;

type Sync = { kind: 'ok' | 'warn' | 'gray'; text: string; why: string };
/** 同步状态：一次性 = 不持续同步；同步正常 = 距最近同步未超过「调度周期 + 2 小时」；同步延迟 = 超过。实时源周期按 10 分钟计 */
function syncState(s: Source, now: number): Sync {
  if (!s.live) return { kind: 'gray', text: '一次性', why: '不持续同步，只在接入时读取一次' };
  const realtime = /实时|持续/.test(s.meta.job) || /变更捕获|订阅/.test(s.access);
  const period = realtime ? 10 : /每小时/.test(s.meta.job) ? 60 : 1440;
  const plan = realtime ? '实时同步（按 10 分钟计）' : period === 60 ? '调度每小时' : '调度' + (/每日[^）)]*/.exec(s.meta.job)?.[0] || '每日');
  const last = toMin(s.updated);
  if (last === null) return { kind: 'warn', text: '同步延迟', why: '没有最近同步时间' };
  const age = now - last; const limit = period + 120;
  return age > limit
    ? { kind: 'warn', text: '同步延迟', why: `${plan}，已超过 ${limit >= 120 ? Math.round(limit / 60) + ' 小时' : limit + ' 分钟'}未同步（最近同步 ${ago(age)}）` }
    : { kind: 'ok', text: '同步正常', why: `${plan}，最近同步 ${ago(age)}` };
}

const MANY = 6; const FOLD = 20;

function Upstream({ ctx }: { w: WidgetCfg; ctx: ModCtx }) {
  const o = ctx.onto; const { state } = useOg();
  const [unfold, setUnfold] = useState(false);
  const all = allSources(state.extra);
  // 按本体登记的顺序
  const srcs = o.src.map(id => all.find(s => s.id === id)).filter((s): s is Source => !!s);
  const go = <button type="button" className="btn sm" onClick={() => ctx.goTab('数据源')}>去数据源管理</button>;
  if (!srcs.length) return <Quiet title="这个本体没有登记数据源">{go}</Quiet>;
  const now = toMin(TODAY + ' ' + clock()) ?? 0;
  const rows = srcs.map(s => ({ s, st: syncState(s, now) }));
  // 超过 20 个时先列出延迟的，同步正常的折叠
  const folded = rows.length > FOLD && !unfold ? rows.filter(r => r.st.kind === 'ok') : [];
  const shown = rows.length > FOLD && !unfold ? rows.filter(r => r.st.kind !== 'ok') : rows;
  return <Box ctx={ctx} className={'qf-up' + (srcs.length > MANY ? ' many' : '')}>
    <div className="qf-up-grid">{shown.map(({ s, st }) => <div key={s.id} className="og-card qf-upi">
      <div className="qf-upi-h"><b>{s.name}</b><span className="qf-tag">{s.kind}</span><span title={st.why}><Pill kind={st.kind}>{st.text}</Pill></span></div>
      <KV rows={[
        ['接入方式', s.access || '—'],
        ['最近同步', <span key="t" title={`${YEAR}-${s.updated}（${ago(now - (toMin(s.updated) ?? now))}）`}>{s.updated || '—'}</span>],
        ['调度', s.meta.job || '—'], ['血缘', s.meta.lineage || '—'], ['质量分', s.meta.quality || '—'], ['负责人', s.meta.owner || '—'],
      ]} />
    </div>)}</div>
    {folded.length > 0 && <button type="button" className="qf-link qf-fold" onClick={() => setUnfold(true)}>另有 {folded.length} 个同步正常</button>}
    <div className="qf-up-foot">{go}</div>
  </Box>;
}

// ================= 下游 · 对外接口 =================
/** 已登记的下游（登记信息）。接后台后改为 GET /ontologies/{id}/consumers */
interface Consumer { name: string; owner: string; mode: string; since: string }
const CONSUMERS: Record<string, Consumer[]> = {
  o1: [
    { name: '团队的 Workshop 应用', owner: '平台实施组', mode: '跟随最新', since: '11-15' },
    { name: '告警与派单', owner: '设备部', mode: '固定版本 v12', since: '11-12' },
    { name: '本体问答助手', owner: '信息中心', mode: '跟随最新', since: '11-06' },
    { name: '设备运维应用', owner: '设备部数据组', mode: '固定版本 v11', since: '10-28' },
  ],
};
const SHOW_CONSUMERS = 12;

function Downstream({ ctx }: { w: WidgetCfg; ctx: ModCtx }) {
  const o = ctx.onto; const app = useApp();
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const empty = !o.types.length;
  // 示例对象固定用 EQ003；本体里没有时改用第一个实例
  const nodes = sample(o).nodes; const inst = nodes.find(n => n.id === 'EQ003') || nodes[0];
  const oid = empty || !inst ? '{oid}' : inst.id;
  const tk = empty ? '{type}' : o.types.includes('eq') ? 'eq' : o.types[0];
  const rel = inst ? ontoRels(o).find(r => r[1] === inst.t || r[0] === inst.t) : undefined;
  const id = o.id;
  const api: [string, string, string?][] = [
    ['查询对象', `GET /ontologies/${id}/objects?type=${tk}` + (tk === 'eq' ? '&filter=' + encodeURIComponent('状态:高风险') : ''), empty ? undefined : `${tk} = ${typeName(o, tk)}`],
    ['查询关系', `GET /ontologies/${id}/objects/${oid}/links` + (rel ? `?rel=${encodeURIComponent(rel[2])}` : '')],
    ['本体结构', `GET /ontologies/${id}/schema?version=${o.ver}`],
    ['时点查询', `GET /ontologies/${id}/objects/${oid}?valid_at=2026-11-02&known_at=2026-11-04`],
    ['变更订阅', `Webhook / 消息主题 ontology.${id}.changes`],
    ['导出', 'JSON-LD · OWL · CSV · 图数据库（Neo4j）'],
    ['嵌入本演示页', '只读链接 / iframe，带企业与版本参数'],
  ];
  const copy = (text: string) => {
    try { navigator.clipboard.writeText(text).then(() => app.toast('已复制'), () => app.toast('复制失败，请手动选择')); }
    catch { app.toast('复制失败，请手动选择'); }
  };
  const list = (CONSUMERS[o.id] || []).slice().sort((a, b) => b.since.localeCompare(a.since));
  const chips = all ? list : list.slice(0, SHOW_CONSUMERS);
  const cur = list.find(c => c.name === open);
  return <Box ctx={ctx} className="qf-down">
    <table className="og-tbl qf-api"><tbody>{api.map(([n, v, note]) => <tr key={n}>
      <td className="nw"><b>{n}</b></td>
      <td><code className="qf-addr">{v}</code>{note && <small className="qf-note">{note}</small>}</td>
      <td className="r"><button type="button" className="ic-btn" title="复制" aria-label={'复制' + n} onClick={() => copy(v)}><Copy size={13} /></button></td>
    </tr>)}</tbody></table>
    <h4 className="qf-sec">已登记的下游（登记信息）</h4>
    {list.length ? <div className="qf-chips">
      {chips.map(c => <button type="button" key={c.name} className={open === c.name ? 'on' : ''} aria-expanded={open === c.name} onClick={() => setOpen(open === c.name ? null : c.name)}>{c.name}</button>)}
      {!all && list.length > SHOW_CONSUMERS && <button type="button" className="more" onClick={() => setAll(true)}>等 {list.length - SHOW_CONSUMERS} 个</button>}
    </div> : <p className="sub qf-foot">还没有登记的下游</p>}
    {cur && <div className="qf-consumer"><KV rows={[['负责人', cur.owner], ['订阅方式', cur.mode], ['登记时间', cur.since]]} /></div>}
    <p className="sub qf-foot">接口按本体版本发布；结构变化发版前先通知订阅方。地址省略了接口基础地址，基础地址由部署决定。</p>
  </Box>;
}

export const UPDOWN: ModuleDef[] = [
  { k: 'upstream', g: '上下游', name: '上游 · 中台同步', desc: '本体用到的数据中台资产：接入方式、最近同步、质量分、负责人', ref: '数据中台（上游）', foundry: 'Data Connection + 同步检查',
    h: 'm', Component: Upstream },
  { k: 'downstream', g: '上下游', name: '下游 · 对外接口', desc: '给下游应用用的接口：查询、变更订阅、导出、嵌入；以及已登记的下游', ref: '本项目约定（第五章 5.3 接口 B）', foundry: 'OSDK + Developer Console',
    h: 'l', Component: Downstream },
];
