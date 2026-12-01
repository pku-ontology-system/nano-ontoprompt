/* 质量与来源：识别方式分布（PRD 8.6.1）、待确认关系（8.6.2）、本体健康检查（8.6.3）。 */
import { useMemo, useState } from 'react';
import { useApp } from '../../../../context';
import { Modal } from '../../../../ui';
import { allRels, clock, confidence, isPending, METHOD_CLS, METHOD_COLOR, methodGroup, ontoRels, relCount, relKey, typeAttrs, typeName, type Onto } from '../../api';
import { Pill, Quiet } from '../../bits';
import { EChart, type EOption } from '../../charts';
import { TODAY, type Attr, type Rel } from '../../data';
import { actions, useOg } from '../../store';
import type { ModCtx, ModuleDef, Opt, WidgetCfg } from '../types';
import { Box, esc, listNames, optVal, relLabel, thousands } from './quality-flow-shared';

// ================= 识别方式分布 =================
/** 细分 8 种，按可信度固定顺序 */
const FINE = ['声明主键', '声明外键', '码表', '画像规则', '时序识别', '码表 + 时序识别', '大模型补全', '推断'];
/** 归并 5 类 */
const COARSE = ['声明', '画像规则', '时序识别', '大模型补全', '推断'];
const COARSE_CLS: Record<string, string> = { '声明': 'm-decl', '画像规则': 'm-prof', '时序识别': 'm-ts', '大模型补全': 'm-llm', '推断': 'm-inf' };
/** 细分时同一类里用深浅区分，主色与 METHOD_COLOR 一致 */
const FINE_COLOR: Record<string, string> = { '声明主键': '#5F6D7A', '声明外键': METHOD_COLOR['m-decl'], '码表': '#B8C1CA', '画像规则': METHOD_COLOR['m-prof'], '时序识别': METHOD_COLOR['m-ts'], '码表 + 时序识别': '#79CDB9', '大模型补全': METHOD_COLOR['m-llm'], '推断': METHOD_COLOR['m-inf'] };
const methodColor = (key: string, fine: boolean) => fine ? FINE_COLOR[key] || METHOD_COLOR[METHOD_CLS[key] || 'm-prof'] : METHOD_COLOR[COARSE_CLS[key]] || METHOD_COLOR['m-prof'];

const M_SCOPE: Opt = { key: 'scope', label: '统计对象', def: () => 'split', choices: () => [['split', '属性、关系分开'], ['all', '属性和关系合计'], ['attr', '只看属性'], ['rel', '只看关系']] };
const M_GRAIN: Opt = { key: 'grain', label: '粒度', def: () => 'fine', choices: () => [['fine', '细分（8 种）'], ['coarse', '归并（5 类）']] };

interface Item { m: string; label: string; kind: 'attr' | 'rel' }
interface Bucket { key: string; color: string; attr: Item[]; rel: Item[] }

function buckets(o: Onto, fine: boolean): Bucket[] {
  const items: Item[] = [
    ...o.types.flatMap(k => typeAttrs(o, k).map(a => ({ m: a[4], label: typeName(o, k) + '.' + a[0], kind: 'attr' as const }))),
    // 被驳回的关系不在本体里，不计入；确认后仍计入「推断」
    ...ontoRels(o).map(r => ({ m: r[3], label: relLabel(o, r), kind: 'rel' as const })),
  ];
  const map = new Map<string, Bucket>();
  for (const it of items) {
    const key = fine ? it.m : methodGroup(it.m);
    let b = map.get(key); if (!b) { b = { key, color: methodColor(key, fine), attr: [], rel: [] }; map.set(key, b); }
    b[it.kind].push(it);
  }
  const order = fine ? FINE : COARSE; const rank = (k: string) => { const i = order.indexOf(k); return i < 0 ? 99 : i; };
  return [...map.values()].sort((a, b) => rank(a.key) - rank(b.key));
}

function Methods({ w, ctx }: { w: WidgetCfg; ctx: ModCtx }) {
  const o = ctx.onto;
  const scope = optVal(w, o, M_SCOPE); const fine = optVal(w, o, M_GRAIN) === 'fine';
  const [hidden, setHidden] = useState<string[]>([]);
  const all = buckets(o, fine);
  const pick = (b: Bucket) => scope === 'attr' ? b.attr : scope === 'rel' ? b.rel : b.attr.concat(b.rel);
  const shown = all.filter(b => pick(b).length > 0);
  // 只在识别方式的统计变化时重画；实例数据的变化不影响分布
  const sig = JSON.stringify([scope, fine, hidden, shown.map(b => [b.key, b.attr.map(i => i.label), b.rel.map(i => i.label)])]);
  const option = useMemo<EOption>(() => {
    const visible = shown.filter(b => !hidden.includes(b.key));
    const ring = (list: Item[][], cx: string, title: string, radius: [string, string]) => {
      const tot = list.reduce((a, l) => a + l.length, 0);
      const data = visible.map((b, i) => ({ name: b.key, value: list[i].length, itemStyle: { color: b.color }, names: list[i].map(x => x.label), tot })).filter(d => d.value > 0);
      return {
        series: { type: 'pie', radius, center: [cx, '50%'], minAngle: 2, avoidLabelOverlap: false, label: { show: false }, labelLine: { show: false }, emphasis: { scaleSize: 4 }, data },
        title: { text: String(tot), subtext: title, left: cx, top: 'middle', textAlign: 'center', itemGap: 2, textStyle: { fontSize: 20, fontWeight: 600, color: '#253342' }, subtextStyle: { fontSize: 11, color: '#7d8997' } },
      };
    };
    const rings = scope === 'split'
      ? [ring(visible.map(b => b.attr), '27%', '属性', ['36%', '58%']), ring(visible.map(b => b.rel), '73%', '关系', ['36%', '58%'])]
      : [ring(visible.map(b => pick(b)), '50%', scope === 'attr' ? '个属性' : scope === 'rel' ? '条关系' : '项', ['45%', '72%'])];
    return {
      tooltip: {
        confine: true,
        formatter: (p: { name: string; value: number; data: { names: string[]; tot: number } }) => {
          const pct = p.data.tot ? (p.value / p.data.tot * 100).toFixed(2) : '0.00';
          const names = p.data.names; const more = names.length > 5 ? `<br/>等 ${names.length} 项` : '';
          return `${esc(p.name)}：${p.value} 项（${pct}%）<br/><span style="color:#7d8997">${names.slice(0, 5).map(esc).join('、')}</span>${more}`;
        },
      },
      title: rings.map(r => r.title), series: rings.map(r => r.series),
    };
    // 依赖用签名代替对象引用
  }, [sig]);

  const total = all.reduce((a, b) => a + b.attr.length + b.rel.length, 0);
  if (!o.types.length || !total) return <Quiet title="这个本体还没有属性和关系" />;
  if (!shown.length) return <Quiet title={scope === 'rel' ? '这个本体没有关系' : '这个本体还没有属性'} />;
  const visTot = shown.filter(b => !hidden.includes(b.key)).reduce((a, b) => a + pick(b).length, 0);
  const toggle = (k: string) => setHidden(h => h.includes(k) ? h.filter(x => x !== k) : h.concat(k));
  return <div className="qf-methods">
    <div className="qf-methods-in">
      <div className="qf-methods-chart"><EChart option={option} label="识别方式分布环形图" /></div>
      <table className="qf-legend">
        <thead><tr><th>识别方式</th>{scope === 'split' ? <><th className="r">属性</th><th className="r">关系</th></> : <><th className="r">项数</th><th className="r">占比</th></>}</tr></thead>
        <tbody>{shown.map(b => {
          const off = hidden.includes(b.key); const n = pick(b).length;
          return <tr key={b.key} className={off ? 'off' : ''}>
            <td><button type="button" onClick={() => toggle(b.key)} aria-pressed={!off} title={off ? '点击恢复' : '点击隐藏'}><i style={{ background: b.color }} />{b.key}</button></td>
            {scope === 'split' ? <><td className="r num">{b.attr.length || '—'}</td><td className="r num">{b.rel.length || '—'}</td></>
              : <><td className="r num">{n}</td><td className="r num sub">{off || !visTot ? '—' : (n / visTot * 100).toFixed(1) + '%'}</td></>}
          </tr>;
        })}</tbody>
      </table>
    </div>
  </div>;
}

// ================= 待确认关系 =================
const P_RANGE: Opt = { key: 'range', label: '显示范围', def: () => 'all', choices: () => [['all', '全部'], ['open', '只看待确认']] };
const P_LOW: Opt = { key: 'low', label: '低置信提醒线', def: () => '90', choices: () => [['0', '不提醒'], ['80', '80%'], ['85', '85%'], ['90', '90%'], ['95', '95%']] };
const REASONS = ['字段含义不同', '值域重合是巧合', '与已有关系重复', '其他'];
const PAGE = 20; const BATCH_MAX = 50;
type Dlg = null | { kind: 'reject' | 'undo'; key: string } | { kind: 'batch'; keys: string[] };

/** 从变化流里找最近一次处理的时间（处理结果只记了状态） */
function decidedAt(o: Onto, label: string) {
  const hit = o.feed.find(f => /^(确认关系|驳回关系)：/.test(f[1]) && f[1].replace(/^(确认关系|驳回关系)：/, '').startsWith(label));
  return hit ? hit[0] : null;
}

function Pending({ w, ctx }: { w: WidgetCfg; ctx: ModCtx }) {
  const o = ctx.onto; const { mutate } = useOg(); const app = useApp();
  const range = optVal(w, o, P_RANGE); const low = Number(optVal(w, o, P_LOW));
  const [sel, setSel] = useState<string[]>([]);
  const [dlg, setDlg] = useState<Dlg>(null);
  const [page, setPage] = useState(0);
  const [reason, setReason] = useState(''); const [other, setOther] = useState('');
  // 换了本体：勾选、弹窗、页码都属于原来那个，全部清掉
  const [seen, setSeen] = useState(o.id);
  if (seen !== o.id) { setSeen(o.id); setSel([]); setDlg(null); setPage(0); setReason(''); setOther(''); }

  const inf = allRels(o).filter(r => r[3] === '推断');
  if (!o.types.length) return <Quiet title="这个本体还没有数据" />;
  if (!inf.length) return <Quiet title="没有待确认的推断关系。" />;
  const byKey = new Map(inf.map(r => [relKey(r), r]));
  const open = inf.filter(r => isPending(o, r));
  const conf = (r: Rel) => confidence(r) ?? 0;
  // 待确认在前，已处理在后；同一状态内置信度从低到高
  const rows = (range === 'open' ? open : inf).slice().sort((a, b) => Number(!isPending(o, a)) - Number(!isPending(o, b)) || conf(a) - conf(b));
  const pages = Math.max(1, Math.ceil(rows.length / PAGE)); const pg = Math.min(page, pages - 1);
  const list = rows.slice(pg * PAGE, pg * PAGE + PAGE);
  const selOpen = sel.filter(k => byKey.has(k) && !o.links[k]);

  const apply = (keys: string[], status: 'confirmed' | 'rejected' | null, why?: string) => {
    const ok = mutate(d => keys.forEach(k => actions.setLink(d, o.id, k, status, relLabel(o, byKey.get(k)!) + (why ? `（理由：${why}）` : ''))));
    if (!ok) { app.toast('操作没有成功，请重试'); return; }
    setSel(s => s.filter(k => !keys.includes(k)));
    app.toast(status === 'confirmed' ? (keys.length > 1 ? `已确认 ${keys.length} 条` : '已确认') : status === 'rejected' ? '已驳回' : '已撤回');
  };
  const closeDlg = () => { setDlg(null); setReason(''); setOther(''); };
  const why = reason === '其他' ? other.trim() : reason;

  return <Box ctx={ctx} className="qf-pend">
    <div className="qf-pend-bar">
      <span className="sub">{open.length ? <>还有 <b className="num">{open.length}</b> 条待确认，共 {inf.length} 条推断关系</> : <Pill kind="ok">全部已处理</Pill>}</span>
      {selOpen.length > 0 && <button type="button" className="btn primary sm" onClick={() => setDlg({ kind: 'batch', keys: selOpen.slice(0, BATCH_MAX) })}>批量确认（{selOpen.length}）</button>}
    </div>
    {!list.length && <Quiet title="没有待确认的关系">已处理的关系可在「全部」里查看和撤回。</Quiet>}
    {list.map(r => {
      const key = relKey(r); const st = o.links[key]; const c = confidence(r); const label = relLabel(o, r);
      const isLow = c !== null && c * 100 < low; const at = st ? decidedAt(o, label) : null;
      return <div key={key} className={'qf-pi' + (ctx.pick?.rel === key ? ' on' : '')}>
        {!st && <input type="checkbox" aria-label={'选择 ' + label} checked={sel.includes(key)} onChange={e => setSel(s => e.target.checked ? s.concat(key) : s.filter(x => x !== key))} />}
        <div className="grow">
          <button type="button" className="qf-pi-t" onClick={() => ctx.setPick({ rel: key })} title="在本页选中这条关系">{label}</button>
          <small className="qf-pi-ev">{r[5]}</small>
          <div className="qf-pi-meta">
            <span className="qf-conf" title={c === null ? '没有置信度' : `置信度 ${Math.round(c * 100)}%：源字段的非空值中 ${Math.round(c * 100)}% 能在目标主键里找到`}>
              <span className={'qf-conf-bar' + (isLow ? ' low' : '')}><i style={{ width: (c ?? 0) * 100 + '%' }} /></span>{c === null ? '—' : Math.round(c * 100) + '%'}
            </span>
            <span className="sub">关系实例 <span className="num">{thousands(relCount(o, r))}</span></span>
            {at && <span className="sub">{at} {st === 'confirmed' ? '确认' : '驳回'}</span>}
          </div>
        </div>
        <div className="qf-pi-act">
          {st ? <><Pill kind={st === 'confirmed' ? 'ok' : 'bad'}>{st === 'confirmed' ? '已确认' : '已驳回'}</Pill><button type="button" className="btn ghost sm" onClick={() => setDlg({ kind: 'undo', key })}>撤回</button></>
            : <><button type="button" className="btn sm" onClick={() => setDlg({ kind: 'reject', key })}>驳回</button><button type="button" className="btn primary sm" onClick={() => apply([key], 'confirmed')}>确认</button></>}
        </div>
      </div>;
    })}
    {pages > 1 && <div className="qf-pager"><button type="button" className="btn sm" disabled={pg === 0} onClick={() => setPage(pg - 1)}>上一页</button><span className="sub">{pg + 1} / {pages}</span><button type="button" className="btn sm" disabled={pg >= pages - 1} onClick={() => setPage(pg + 1)}>下一页</button></div>}

    {dlg?.kind === 'reject' && (() => { const r = byKey.get(dlg.key)!; return <Modal title="驳回推断关系" onClose={closeDlg}>
      <p>驳回「{relLabel(o, r)}」后，这条关系移出本体，类型图、关系清单等不再显示；它的 {thousands(relCount(o, r))} 个关系实例不再对下游返回。可以撤回。</p>
      <fieldset className="qf-reasons"><legend>驳回理由（必选）</legend>
        {REASONS.map(x => <label key={x} className="check"><input type="radio" name="qf-reason" checked={reason === x} onChange={() => setReason(x)} />{x}</label>)}
        {reason === '其他' && <textarea aria-label="说明" placeholder="写明驳回的原因" value={other} onChange={e => setOther(e.target.value)} />}
      </fieldset>
      <div className="actions"><button type="button" className="btn" onClick={closeDlg}>取消</button><button type="button" className="btn primary" disabled={!why} onClick={() => { apply([dlg.key], 'rejected', why); closeDlg(); }}>确认驳回</button></div>
    </Modal>; })()}
    {dlg?.kind === 'undo' && (() => { const r = byKey.get(dlg.key)!; const rej = o.links[dlg.key] === 'rejected'; return <Modal title="撤回处理" onClose={closeDlg}>
      <p>撤回后「{relLabel(o, r)}」回到待确认。{rej ? '关系恢复到本体，重新出现在类型图和关系清单里。' : ''}</p>
      <div className="actions"><button type="button" className="btn" onClick={closeDlg}>取消</button><button type="button" className="btn primary" onClick={() => { apply([dlg.key], null); closeDlg(); }}>撤回</button></div>
    </Modal>; })()}
    {dlg?.kind === 'batch' && (() => { const lowest = dlg.keys.map(k => byKey.get(k)!).sort((a, b) => conf(a) - conf(b))[0]; const lc = confidence(lowest); return <Modal title="批量确认" onClose={closeDlg}>
      <p>确认 {dlg.keys.length} 条推断关系。其中置信度最低的是「{relLabel(o, lowest)}」（{lc === null ? '没有置信度' : Math.round(lc * 100) + '%'}）。{selOpen.length > BATCH_MAX ? `一次最多 ${BATCH_MAX} 条，其余的请再次确认。` : ''}</p>
      <div className="actions"><button type="button" className="btn" onClick={closeDlg}>取消</button><button type="button" className="btn primary" onClick={() => { apply(dlg.keys, 'confirmed'); closeDlg(); }}>确认 {dlg.keys.length} 条</button></div>
    </Modal>; })()}
  </Box>;
}

// ================= 本体健康检查 =================
type Level = 'ok' | 'warn' | 'info';
interface Check { id: string; name: string; level: Level; detail: string; types?: string[]; fix?: { label: string; run: () => void } }

/** 主键属性：识别方式为「声明主键」，或由时序识别生成的编号（测点编号、事件编号）。普通的时序识别属性不算主键 */
const isPk = (a: Attr) => a[4] === '声明主键' || (a[4] === '时序识别' && /编号$/.test(a[0]) && /生成/.test(a[2]));

function healthChecks(o: Onto, go: (tab: string) => void, toast: (t: string) => void): Check[] {
  const tn = (k: string) => typeName(o, k);
  const noPk = o.types.filter(k => !typeAttrs(o, k).some(isPk));
  const multiPk = o.types.filter(k => typeAttrs(o, k).filter(isPk).length > 1);
  const rels = ontoRels(o); // 已驳回的关系不算
  const lonely = o.types.filter(k => !rels.some(r => r[0] === k || r[1] === k));
  const pend = allRels(o).filter(r => isPending(o, r)); // 已确认、已驳回都算已处理
  const llm = o.types.flatMap(k => typeAttrs(o, k).filter(a => a[4] === '大模型补全').map(a => tn(k) + '.' + a[0]));
  const drift = o.drift === 'open';
  const pkBad = noPk.length || multiPk.length;
  return [
    { id: 'H01', name: '每个类型都有主键', level: pkBad ? 'warn' : 'ok', types: noPk.length ? noPk : multiPk,
      detail: noPk.length ? (multiPk.length ? `主键不止一个：${listNames(multiPk.map(tn))}；缺主键：` : '缺主键：') : multiPk.length ? '主键不止一个：' : `${o.types.length} 个类型都有`, fix: pkBad ? { label: '去数据源', run: () => go('数据源') } : undefined },
    { id: 'H02', name: '没有孤立类型', level: lonely.length ? 'warn' : 'ok', types: lonely,
      detail: lonely.length ? '没有任何关系：' : '每个类型至少有一条关系', fix: lonely.length ? { label: '去本体总览', run: () => go('本体总览') } : undefined },
    { id: 'H03', name: '推断关系已确认', level: pend.length ? 'warn' : 'ok',
      detail: pend.length ? `${pend.length} 条待确认（见「待确认关系」）` : '全部已处理', fix: pend.length ? { label: '去处理', run: () => toast('在「待确认关系」里逐条确认或驳回') } : undefined },
    { id: 'H04', name: '结构变化已处理', level: drift ? 'warn' : 'ok',
      detail: drift ? 'dwd_maintenance 新增字段 remark 未处理' : '没有未处理的结构变化', fix: drift ? { label: '去处理', run: () => go('本体总览') } : undefined },
    { id: 'H05', name: '大模型补全已抽检', level: llm.length ? 'info' : 'ok',
      detail: llm.length ? `${llm.length} 个属性的中文名或含义由大模型补全，建议抽检：${listNames(llm)}` : '没有大模型补全的属性',
      fix: llm.length ? { label: '去处理', run: () => toast('在「字段映射表」里核对橙色「大模型补全」的属性') } : undefined },
  ];
}

function Health({ ctx }: { w: WidgetCfg; ctx: ModCtx }) {
  const o = ctx.onto; const app = useApp();
  const checks = healthChecks(o, ctx.goTab, app.toast);
  const sig = JSON.stringify(checks.map(c => [c.level, c.detail, c.types]));
  // 检查结果变化时记下检查时间
  const at = useMemo(() => clock(), [sig]);
  if (!o.types.length) return <Quiet title="本体还没有类型，生成后再检查" />;
  const warn = checks.filter(c => c.level === 'warn').length;
  const isType = ctx.pick?.k && !ctx.pick.inst ? ctx.pick.k : null;
  return <Box ctx={ctx} className={'qf-health' + (ctx.height === 'auto' ? ' row' : '')}>
    <div className={'qf-hs ' + (warn ? 'warn' : 'ok')}><b className="num">{checks.length - warn} / {checks.length}</b><small>项通过</small></div>
    <div className="grow">
      <ul className="qf-hl">{checks.map(c => <li key={c.id} className={c.level}>
        <i aria-hidden="true" />
        <div className="grow">
          <b>{c.name}</b>
          <small>{c.detail}{c.types?.length ? <>{c.types.slice(0, 5).map((k, i) => <span key={k}>{i > 0 && '、'}<button type="button" className={'qf-link' + (isType === k ? ' on' : '')} onClick={() => ctx.setPick({ k })}>{typeName(o, k)}</button></span>)}{c.types.length > 5 && ` 等 ${c.types.length} 个`}</> : null}</small>
        </div>
        {c.fix && <button type="button" className="btn ghost sm" onClick={c.fix.run}>{c.fix.label}</button>}
        <span className="sr">{c.id} {c.level === 'ok' ? '通过' : c.level === 'warn' ? '警告' : '提示'}</span>
      </li>)}</ul>
      <p className="qf-foot">检查于 {TODAY} {at} · v{o.ver}</p>
    </div>
  </Box>;
}

export const QUALITY: ModuleDef[] = [
  { k: 'methods', g: '质量与来源', name: '识别方式分布', desc: '属性和关系分别是怎么识别出来的：声明、规则、时序、大模型、推断', ref: '本项目生成过程、OpenMetadata 数据画像', foundry: '无直接对应（形态接近饼图部件）',
    h: 'm', chart: true, opts: [M_SCOPE, M_GRAIN], Component: Methods },
  { k: 'pending', g: '质量与来源', name: '待确认关系', desc: '平台推断出来的关系，专员逐条确认或驳回', ref: 'OpenMetadata 待审任务、Semantica 对齐审核', foundry: '无直接对应（提案审核）',
    h: 'm', opts: [P_RANGE, P_LOW], Component: Pending },
  { k: 'health', g: '质量与来源', name: '本体健康检查', desc: '自动检查：缺主键、孤立类型、待确认关系、未处理的结构变化、大模型补全待抽检', ref: 'Semantica 健康检查、SHACL 校验、WebProtégé 问题列表', foundry: 'Ontology cleanup + Health checks',
    h: 'm', Component: Health },
];
