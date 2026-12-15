/* 生成过程下方的 AI 证据面板：每张表的主键、标题、名称依据，每条关系的打分和 3 次判断，
   「先审这些」按判断分歧排序，校验问题，以及对照演示金标集的生成质量。证据随步骤完成逐步出现。 */
import { useMemo, useState } from 'react';
import { Pill } from '../bits';
import { evaluate, FK_MIN, pct, type FkCand, type GenResult } from '../ai/pipeline';
import type { Rel, Table, TableKind } from '../data';

interface PlanLike { tables: { t: Table; kind: TableKind; types: string[] }[]; ai: GenResult; def: (k: string) => { name: string } }
/** 一条关系对应的外键证据：起点表生成了 r[0]、终点表生成了 r[1] */
export const relEv = (P: Pick<PlanLike, 'tables' | 'ai'>, r: Rel): FkCand | undefined =>
  P.ai.links.find(l => P.tables.some(x => x.t.name === l.from && x.types.includes(r[0])) && P.tables.some(x => x.t.name === l.to && x.types.includes(r[1])));

type Tab = 'ev' | 'queue' | 'issues' | 'quality';
const VERDICT: Record<string, ['ok' | 'warn' | 'bad' | 'gray', string]> = { 同意: ['ok', '同意'], 不确定: ['warn', '需要人看'], 否决: ['bad', '否决'], 未过阈值: ['gray', '未过阈值'] };
const LEVEL: Record<string, ['bad' | 'warn' | 'info', string]> = { err: ['bad', '错误'], warn: ['warn', '警告'], info: ['info', '提示'] };

export function EvPanel({ P, done, past }: { P: PlanLike; done: boolean; past: (step: string) => boolean }) {
  const [tab, setTab] = useState<Tab>('ev');
  const R = P.ai; const chk = past('check');
  const q = useMemo(() => evaluate(R), [R]);
  const nm = (n: string) => R.tables.find(x => x.t.name === n)?.name.name || n;
  const cands = R.cands.filter(c => c.verdict !== '未过阈值'); const low = R.cands.length - cands.length;
  const unsure = R.queue.filter(x => x.entropy > 0).length;
  const tabs: [Tab, string, boolean][] = [['ev', '证据', true], ['queue', `先审这些（${unsure}）`, chk], ['issues', `校验问题（${R.issues.length}）`, chk], ['quality', '生成质量', done]];
  return <section className="og-card og-gen-ev" aria-label="AI 证据">
    <div className="og-gen-evh"><h3>AI 的依据</h3><span className="sub">规则打底，大模型只做命名和裁决；每个结论旁边给出证据</span><span className="grow" />
      <div className="og-seg" role="tablist" aria-label="AI 证据">{tabs.map(([k, n, ok]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} disabled={!ok} title={ok ? '' : '生成到这一步后可看'} onClick={() => setTab(k)}>{n}</button>)}</div></div>

    {tab === 'ev' && <div className="og-gen-evb">
      <h4>每张表</h4>
      {past('entity') ? <table className="og-tbl"><thead><tr><th>表</th><th>识别为</th><th>名称 · 来源</th><th>主键 · 依据</th><th>标题候选（前 3）</th></tr></thead><tbody>
        {R.tables.map(x => { const ty = P.tables.find(y => y.t.name === x.t.name); return <tr key={x.t.name}>
          <td><code>{x.t.name}</code></td><td>{x.entity.kind}{x.kind !== 'basic' && ty ? ' → ' + ty.types.map(k => P.def(k).name).join('、') : ''}</td>
          <td><b>{x.name.name}</b> <Pill kind={x.name.from === '术语复用' ? 'info' : 'gray'}>{x.name.from}</Pill><small className="og-gen-evs">{x.name.why}</small></td>
          <td><b>{x.pk.cols.join(' + ') || '—'}</b> <Pill kind={x.pk.how === '声明主键' ? 'ok' : x.pk.how === '没找到' ? 'bad' : 'warn'}>{x.pk.how}</Pill><small className="og-gen-evs">{x.pk.why}</small></td>
          <td>{x.kind === 'basic' ? x.title.cands.map((c, i) => <small key={c.col} className={'og-gen-evs' + (i === 0 ? ' top' : '')}>{c.col} · {c.score}（{c.why}）</small>) : <span className="sub">时序或状态表，没有标题</span>}</td></tr>; })}
      </tbody></table> : <p className="sub">「识别实体」完成后显示每张表的主键、标题和名称依据。</p>}
      <h4>关系（外键候选）</h4>
      {past('rel') ? cands.length ? <table className="og-tbl"><thead><tr><th>关系</th><th>四项打分（包含率先过滤）</th><th>大模型判断 3 次</th><th className="r">置信度</th><th>结论</th></tr></thead><tbody>
        {cands.map(c => <tr key={c.key} className={c.dropped ? 'off' : ''}>
          <td><b>{nm(c.from)} → {nm(c.to)}</b><small className="og-gen-evs"><code>{c.from}.{c.col}</code> → <code>{c.to}.{c.toCol}</code></small></td>
          <td><small className="og-gen-evs">包含率 {pct(c.feat.incl)} · 基数比 {c.feat.card} · 被引用 {c.feat.refs} · 列名相似度 {c.feat.sim} · 后缀 {c.feat.suffix ? '有' : '无'}</small><b className="num">得分 {c.score}</b></td>
          <td>{c.declared ? <span className="sub">声明外键，直接采用</span> : c.votes ? <><b className="num">{c.votes.yes}/3 同意</b>{c.votes.notes.map(n => <small key={n} className="og-gen-evs">{n}</small>)}</> : '—'}</td>
          <td className="r num">{c.conf}</td>
          <td>{c.dropped ? <><Pill kind="gray">去掉</Pill><small className="og-gen-evs">{c.dropped}</small></> : <Pill kind={VERDICT[c.verdict][0]}>{VERDICT[c.verdict][1]}</Pill>}</td></tr>)}
      </tbody></table> : <p className="sub">这些表之间没有外键候选。</p> : <p className="sub">「识别关系」完成后显示每条关系的打分和投票。</p>}
      {past('rel') && <p className="sub og-gen-evnote">置信度 = 得分 × 同意票比例。另有 {low} 个候选得分低于 {FK_MIN}，没有交给大模型。每列只留一个目标；表之间成环时去掉最不可信的一条。</p>}
    </div>}

    {tab === 'queue' && <div className="og-gen-evb">
      <p className="sub">按 3 次判断的分歧（投票熵）从高到低排，分歧一样时置信度低的在前。声明的主键和外键不用审。</p>
      <ol className="og-gen-queue">{R.queue.slice(0, 12).map(x => <li key={x.key} className={x.entropy > 0 ? 'hot' : ''}>
        <Pill kind={x.entropy > 0 ? 'warn' : 'gray'}>{x.kind}</Pill><div className="grow"><b>{x.text}</b><small className="og-gen-evs">{x.why}</small></div>
        <span className="num">{x.votes ? `${x.votes.yes}/3 同意` : '—'}</span><span className="og-gen-ent" title={'投票熵 ' + x.entropy}><i style={{ width: x.entropy * 100 + '%' }} /></span><span className="num sub">熵 {x.entropy}</span></li>)}</ol>
    </div>}

    {tab === 'issues' && <div className="og-gen-evb">
      {R.issues.length ? <ul className="og-gen-issues">{R.issues.map(x => <li key={x.text}><Pill kind={LEVEL[x.level][0]}>{LEVEL[x.level][1]}</Pill><span className="sub">{x.kind}</span>{x.text}</li>)}</ul> : <p className="sub">没有发现问题。</p>}
    </div>}

    {tab === 'quality' && <div className="og-gen-evb">
      <table className="og-tbl og-gen-q"><thead><tr><th>项目</th><th className="r">精确率</th><th className="r">召回率</th><th className="r">F1</th><th className="r">命中 / 预测 / 金标</th></tr></thead><tbody>
        {q.rows.map(r => <tr key={r.k}><td>{r.k}</td><td className="r num">{r.p}</td><td className="r num">{r.r}</td><td className="r num"><b>{r.f1}</b></td><td className="r num sub">{r.tp} / {r.pred} / {r.gold}</td></tr>)}
      </tbody></table>
      <p className="sub og-gen-evnote">对照的是手工标注的演示金标集（这次涉及 {q.tables} 张表），不是真实业务数据。关系只算 3 次都同意的，「需要人看」的等人审过才算。</p>
    </div>}
  </section>;
}
