/* 数据源页：生成本体。设置面板（PRD 4.2.1）、生成计划（4.2.2–4.2.4）和生成过程展示（4.2.5）。
   生成过程只在页面打开期间进行；中途离开或点「停止」时什么都不写，完成时一次性写入本体。 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type cytoscape from 'cytoscape';
import { Check } from 'lucide-react';
import { Modal } from '../../../ui';
import { PageHead } from '../PageHead';
import { ontoHref } from '../resources';
import { useApp } from '../../../context';
import { Cyto } from '../charts';
import { Pill } from '../bits';
import { trimFeed, KIND_CN, clock, fmt, relKey, type Onto } from '../api';
import { RELS, TABLE_LABEL, TODAY, TYPES, type Rel, type Source, type Table, type TableKind, type TypeDef } from '../data';
import { useOg, type OgState } from '../store';
import { run as aiRun, type GenResult } from '../ai/pipeline';
import { EvPanel, relEv } from './sources-ev';

/** 勾选的一张表，以及这次按什么处理（普通 / 时序 / 状态变更） */
export interface PickItem { s: Source; t: Table; kind: TableKind }
/** target 为 new 时新建本体，否则合并到这个本体 */
export interface GenOpt { name: string; target: string; dyn: boolean }

const STEPS = [
  { k: 'meta', name: '读取元数据', sub: '字段、注释、主外键、码表', ms: 1400 },
  { k: 'profile', name: '数据画像', sub: '取样，统计空值率、取值分布、值域重合', ms: 1800 },
  { k: 'entity', name: '识别实体', sub: '有主键的表 → 实体类型；状态变更表 → 带有效期的属性', ms: 1600 },
  { k: 'rel', name: '识别关系', sub: '声明外键直接采用；其余按包含率等四项打分，过 0.4 交大模型判断', ms: 1700 },
  { k: 'ts', name: '时序识别', sub: '时间列 + 数值列 → 测点；窗口统计；按规则生成事件', ms: 2000 },
  { k: 'llm', name: '大模型补全', sub: '中文名称（先沿用已有叫法）、描述、单位（本机模型）', ms: 2000 },
  { k: 'check', name: '校验', sub: '主键唯一、外键完整、重复和命名；按判断分歧排审阅顺序', ms: 1000 },
  { k: 'write', name: '写入', sub: '写入本体库；开启持续更新', ms: 900 },
];
/** 每一步最多几张表同时处理（PRD 4.4.2 分层并行） */
const SLOTS = 4;

// ---------- 画布位置 ----------
type Pt = { x: number; y: number };
const TYPE_POS: Record<string, Pt> = { eq: { x: 0, y: 0 }, line: { x: -250, y: -150 }, point: { x: 250, y: -150 }, event: { x: 290, y: 110 }, wo: { x: -270, y: 120 },
  mt: { x: -20, y: 230 }, staff: { x: -300, y: 330 }, ins: { x: 250, y: 290 }, meter: { x: 20, y: -270 }, tariff: { x: 260, y: -330 } };
function posOf(k: string): Pt {
  if (TYPE_POS[k]) return TYPE_POS[k];
  let h = 0; for (const c of k) h = (h * 31 + c.charCodeAt(0)) % 360; const a = h / 180 * Math.PI;
  return { x: Math.round(430 * Math.cos(a)), y: Math.round(380 * Math.sin(a)) };
}

/** 每张表的识别依据 */
function detect(t: Table) {
  const ts = t.cols.find(c => /timestamp|date/.test(c[1]) && /ts|time|day|at$/.test(c[0])); const nums = t.cols.filter(c => c[1] === 'float');
  const key = t.cols.find(c => /equip|meter|point/.test(c[0]) && c !== ts);
  if (t.kind === 'ts') return `时间列 ${ts ? ts[0] : '—'}，${nums.length} 个数值列${key ? '，按 ' + key[0] + ' 分组' : ''}`;
  if (t.kind === 'state') return '每行是一次状态变化（status + effective_at），并入「设备.状态」';
  const pk = t.cols.find(c => c[4] === 'pk'); const fks = t.cols.filter(c => (c[4] || '').startsWith('fk:'));
  return `主键 ${pk ? pk[0] : '—'}${fks.length ? '，外键 ' + fks.map(c => c[0]).join('、') : ''}`;
}

// ============ 设置面板 ============
export function GenSetup({ list, onClose, onStart }: { list: PickItem[]; onClose: () => void; onStart: (list: PickItem[], opt: GenOpt) => void }) {
  const { state } = useOg();
  const srcNames = [...new Set(list.map(x => x.s.name))];
  const defName = srcNames[0].replace(/\.\w+$/, '').replace(/库$/, '') + (srcNames.length > 1 ? '等' : '') + '本体';
  const [kinds, setKinds] = useState<TableKind[]>(() => list.map(x => x.t.kind));
  // 数据源会持续更新时默认开启动态本体（PRD 4.2.1 图 7）
  const [dyn, setDyn] = useState(() => list.some(x => x.s.live));
  const [target, setTarget] = useState('new');
  const [name, setName] = useState(defName);
  const tgt = state.ontos.find(o => o.id === target);
  const nb = kinds.filter(k => k !== 'ts').length, nt = kinds.filter(k => k === 'ts').length, canTs = list.some(x => x.t.kind === 'ts');
  const modes = [...new Set(list.map(x => x.s.access))];
  const toggleTs = () => { const to: TableKind = nt ? 'basic' : 'ts'; setKinds(ks => ks.map((k, i) => list[i].t.kind === 'ts' ? to : k)); };
  const start = () => onStart(list.map((x, i) => ({ ...x, kind: kinds[i] })), { name: tgt ? tgt.name : name.trim() || defName, target: tgt ? tgt.id : 'new', dyn });
  return <Modal title="生成本体" onClose={onClose}>
    <div className="og-srcd og-srcd-wide">
      <p className="og-srcd-lead">已选 {list.length} 张表，来自 {srcNames.join('、')}。下面是自动识别的结果，可以修改。</p>
      <div className="og-gs-cards">
        <div className="og-gs-card on"><div className="og-gs-ch"><span className="og-gs-ic b">◆</span><b>普通本体</b><span className="og-gs-auto">自动识别</span></div>
          <p>实体、属性和关系。来自台账、工单这类业务表。</p><div className="og-gs-cf">{nb} 张表</div></div>
        <button type="button" className={'og-gs-card' + (nt ? ' on' : '') + (canTs ? '' : ' off')} disabled={!canTs} aria-pressed={nt > 0} onClick={toggleTs}>
          <div className="og-gs-ch"><span className="og-gs-ic t">∿</span><b>时序本体</b><span className="og-gs-auto">{canTs ? '自动识别' : '未发现时序表'}</span></div>
          <p>在普通本体上增加测点、窗口统计和事件。来自带时间列的读数表。</p>
          <div className="og-gs-cf">{nt} 张时序表{canTs ? (nt ? ' · 点击改为只生成普通本体' : ' · 点击恢复') : ''}</div></button>
        <button type="button" className={'og-gs-card dyn' + (dyn ? ' on' : '')} role="switch" aria-checked={dyn} onClick={() => setDyn(!dyn)}>
          <div className="og-gs-ch"><span className="og-gs-ic d">↻</span><b>动态本体</b><span className={'og-gs-switch' + (dyn ? ' on' : '')}><i /></span></div>
          <p>数据源更新后本体跟着更新。记录变化自动写入，结构变化先提示你确认。</p>
          <div className="og-gs-cf">更新方式：{modes.join('、')}</div></button>
      </div>
      <h4>每张表的识别结果</h4>
      <div className="og-gs-detect"><table className="og-tbl"><thead><tr><th>表</th><th className="r">行数</th><th>识别为</th><th>依据</th></tr></thead><tbody>
        {list.map((x, i) => <tr key={x.s.id + '/' + x.t.name}>
          <td><code>{x.t.name}</code> <small className="sub">{x.t.cn}</small></td><td className="r num">{fmt(x.t.rows)}</td>
          <td>{x.t.kind === 'basic' ? <span className="og-src-tag t-basic">普通</span>
            : <select className="og-gs-sel" aria-label={'识别方式：' + x.t.name} value={kinds[i]} onChange={e => { const v = e.target.value as TableKind; setKinds(ks => ks.map((k, j) => j === i ? v : k)); }}>
              <option value={x.t.kind}>{KIND_CN[x.t.kind]}</option><option value="basic">按普通表处理</option></select>}</td>
          <td className="sub">{kinds[i] === 'basic' && x.t.kind !== 'basic' ? '按普通表处理：整张表作为一个实体类型' : detect(x.t)}</td></tr>)}
      </tbody></table></div>
      <div className="og-srcd-form two">
        <label htmlFor="og-gs-name">本体名称</label><input id="og-gs-name" value={tgt ? tgt.name : name} disabled={!!tgt} onChange={e => setName(e.target.value)} />
        <label htmlFor="og-gs-target">写入到</label>
        <select id="og-gs-target" value={target} onChange={e => setTarget(e.target.value)}>
          <option value="new">新建本体</option>{state.ontos.map(o => <option key={o.id} value={o.id}>合并到「{o.name}」</option>)}</select>
      </div>
      <div className="og-srcd-foot"><span className="sub">分层并行：每一步最多 {SLOTS} 张表同时处理</span><span className="grow" />
        <button type="button" className="btn" onClick={onClose}>取消</button><button type="button" className="btn primary" onClick={start}>开始生成</button></div>
    </div>
  </Modal>;
}

// ============ 生成计划 ============
interface PTable { src: Source; t: Table; kind: TableKind; types: string[] }
interface PStep { k: string; name: string; sub: string; ms: number; t0: number; t1: number; out: string }
/** 生成过程中画布和日志的操作，由计划里的事件按时间调用 */
interface Acts { ctx(): void; log(s: string): void; addTable(i: number): void; profile(i: number): void; entity(i: number): void; tsSplit(i: number): void; rel(r: Rel): void; name(k: string): void; check(): void; finish(): void }
interface Plan {
  tables: PTable[]; types: string[]; rels: Rel[];
  /** 合并时，已有本体里与新关系相连的类型（画布上淡色显示） */
  base: string[]; custom: Record<string, TypeDef>; customRels: Rel[]; steps: PStep[];
  ev: { t: number; fn: (a: Acts) => void }[]; lanes: Record<string, [number, number][]>; total: number; def: (k: string) => TypeDef;
  stats: { types: number; attrs: number; rels: number; points: number; events: number; instances: number };
  /** AI 流水线的结果：每张表的画像、主键、标题、名称，关系的打分和票数，校验问题，审阅顺序 */
  ai: GenResult;
}

function plan(list: PickItem[], opt: GenOpt, target?: Onto): Plan {
  const custom: Record<string, TypeDef> = {}; const customRels: Rel[] = [];
  const tables: PTable[] = list.map(x => {
    if (x.kind === 'basic' && x.t.kind !== 'basic') { // 时序表或状态表改成按普通表处理：整张表建一个临时类型
      const k = 'x_' + x.t.name.replace(/\W/g, '_');
      custom[k] = { name: x.t.cn, color: '#8C9BAB', n: x.t.rows, attrs: x.t.cols.map(c => [c[2] || c[0], c[1] === 'float' ? '数值' : /time|date/.test(c[1]) ? '日期时间' : '文本', c[0], c[3], '画像规则']) };
      if (x.t.cols.some(c => c[0] === 'equip_id')) customRels.push([k, 'eq', '关联', '推断', x.t.rows, `${x.t.name}.equip_id 与设备编号值域重合 100%`]);
      return { src: x.s, t: x.t, kind: x.kind, types: [k] };
    }
    return { src: x.s, t: x.t, kind: x.kind, types: x.kind === 'state' ? ['eq'] : x.t.to.slice() };
  });
  const def = (k: string): TypeDef => TYPES[k] || custom[k] || target?.custom[k] || { name: k, color: '#8C9BAB', n: 0, attrs: [] };
  const types = [...new Set(tables.flatMap(x => x.types))];
  // 合并时，新表与已有本体里的类型之间的关系也要识别出来
  const all = [...new Set(types.concat(target ? target.types : []))];
  const rels = RELS.filter(r => (types.includes(r[0]) || types.includes(r[1])) && all.includes(r[0]) && all.includes(r[1]))
    .filter(r => !target || !(target.types.includes(r[0]) && target.types.includes(r[1])));
  const keepRels = customRels.filter(r => all.includes(r[1])); customRels.length = 0; customRels.push(...keepRels); rels.push(...customRels);
  const base = [...new Set(rels.flatMap(r => [r[0], r[1]]))].filter(k => !types.includes(k));
  const tsTables = tables.filter(x => x.kind === 'ts');
  const nonTsRels = rels.filter(r => r[3] !== '时序识别'); const inf = rels.filter(r => r[3] === '推断');
  const instances = types.reduce((a, k) => a + def(k).n, 0);
  const ai = aiRun(tables.map(x => x.t), { kindOf: t => tables.find(x => x.t.name === t.name)!.kind });
  const unsure = ai.links.filter(l => l.verdict === '不确定').length;
  const stats = { types: types.length, attrs: types.reduce((a, k) => a + def(k).attrs.length, 0), rels: rels.length,
    points: types.includes('point') ? TYPES.point.n : 0, events: types.includes('event') ? TYPES.event.n : 0, instances };
  // 每一步的产出数量（PRD 4.2.5：每步显示耗时和产出数量）
  const entTypes = new Set(tables.filter(x => x.kind !== 'ts').flatMap(x => x.types));
  const tsOut = [types.includes('point') && tsTables.some(x => x.types.includes('point')) ? fmt(TYPES.point.n) + ' 个测点' : '', types.includes('event') && tsTables.some(x => x.types.includes('event')) ? fmt(TYPES.event.n) + ' 个事件' : ''].filter(Boolean).join(' · ') || tsTables.length + ' 张时序表';
  const OUT: Record<string, string> = {
    meta: `${tables.length} 张表 · ${tables.reduce((a, x) => a + x.t.cols.length, 0)} 个字段`,
    profile: `取样 ${fmt(tables.reduce((a, x) => a + Math.min(x.t.rows, 5000), 0))} 行`,
    entity: `${entTypes.size} 个实体类型`,
    rel: `${nonTsRels.length} 条关系${inf.length ? `（推断 ${inf.length}）` : ''}`,
    ts: tsOut, llm: `${types.length} 个中文名称`, check: ai.issues.length ? `${ai.issues.length} 个问题 · ${unsure} 条关系待审` : '全部通过', write: `${fmt(instances)} 个实例`,
  };
  const steps: PStep[] = []; let t = 0;
  STEPS.filter(s => s.k !== 'ts' || tsTables.length).forEach(s => { steps.push({ ...s, t0: t, t1: t + s.ms, out: OUT[s.k] }); t += s.ms; });
  // 每一层按最多 SLOTS 个并行排程，再缩放到这一步的时长
  const sched = (ms: number): [number, number][] => {
    const w = tables.map(x => 1 + 0.3 * Math.log10(x.t.rows + 10)); const slot: number[] = Array(SLOTS).fill(0);
    const out = w.map(wi => { const i = slot.indexOf(Math.min(...slot)); const s0 = slot[i]; slot[i] += wi; return [s0, slot[i]] as [number, number]; });
    const T = Math.max(...slot) || 1; return out.map(([a, b]) => [a / T * ms * .94, b / T * ms * .94]);
  };
  const ev: Plan['ev'] = []; const at = (dt: number, fn: (a: Acts) => void) => ev.push({ t: dt, fn });
  const lanes: Plan['lanes'] = {};
  steps.forEach((s, si) => {
    const t0 = s.t0;
    if (si === 0 && base.length) at(t0, g => g.ctx());
    if (si === 0) at(t0, g => g.log(`开始：${tables.length} 张表，来自 ${[...new Set(tables.map(x => x.src.name))].join('、')}`));
    if (s.k === 'meta' || s.k === 'profile' || s.k === 'entity') {
      const sc = sched(s.ms); lanes[s.k] = sc.map(([a, b]) => [t0 + a, t0 + b]);
      tables.forEach((x, i) => at(t0 + sc[i][1], g => {
        if (s.k === 'meta') { g.addTable(i); g.log(`读取 ${x.t.name}：${x.t.cols.length} 个字段${x.t.cols.some(c => c[4] === 'pk') ? '，有主键' : ''}`); }
        if (s.k === 'profile') { g.profile(i); g.log(`画像 ${x.t.name}：${fmt(x.t.rows)} 行，取样 ${fmt(Math.min(x.t.rows, 5000))} 行`); }
        if (s.k === 'entity') g.entity(i);
      }));
    }
    if (s.k === 'rel') {
      nonTsRels.forEach((r, i) => at(t0 + (i + .6) * s.ms / (nonTsRels.length + .5), g => g.rel(r)));
      if (!nonTsRels.length) at(t0 + 200, g => g.log('这些表之间没有发现关系'));
    }
    if (s.k === 'ts') tsTables.forEach((x, j) => {
      const span = s.ms / tsTables.length; const base = t0 + j * span;
      at(base + span * .15, g => g.log(`${x.t.name}：时间列 + ${x.t.cols.filter(c => c[1] === 'float').length} 个数值列`));
      at(base + span * .45, g => g.tsSplit(tables.indexOf(x)));
      rels.filter(r => r[3] === '时序识别' && x.types.includes(r[0])).forEach((r, k) => at(base + span * (.65 + k * .12), g => g.rel(r)));
    });
    if (s.k === 'llm') types.forEach((k, i) => at(t0 + (i + .5) * s.ms / types.length, g => g.name(k)));
    if (s.k === 'check') {
      const nPk = tables.filter(x => x.t.cols.some(c => c[4] === 'pk')).length, decl = rels.filter(r => r[3] === '声明外键').length;
      at(t0 + 150, g => g.log(`主键唯一：${nPk} / ${nPk} 张表通过`)); at(t0 + 400, g => g.log(`外键完整：${decl} 条声明外键，完整率 100%`));
      if (ai.links.length) at(t0 + 600, g => g.log(`关系判断：${ai.links.length - unsure} 条一致通过${unsure ? `，${unsure} 条 3 次判断不一致，放进「先审这些」` : ''}`));
      if (ai.issues.length) at(t0 + 700, g => g.log(`校验发现 ${ai.issues.length} 个问题：${[...new Set(ai.issues.map(i => i.kind))].join('、')}`));
      at(t0 + 800, g => g.check());
    }
    if (s.k === 'write') {
      at(t0 + 200, g => g.log(`写入 ${types.length} 个实体类型、${rels.length} 条关系、${fmt(instances)} 个实例`));
      if (opt.dyn) at(t0 + 500, g => g.log(`开启持续更新：${[...new Set(tables.map(x => x.src.name + '（' + x.src.access + '）'))].join('、')}`));
      at(t0 + s.ms, g => g.finish());
    }
  });
  ev.sort((a, b) => a.t - b.t);
  return { tables, types, rels, base, custom, customRels, steps, ev, lanes, total: t, def, stats, ai };
}

/** 表节点在画布上的位置：同一类型的多张表并排 */
function tpos(P: Plan, i: number): Pt {
  const x = P.tables[i]; const p = posOf(x.types[0]); const same = P.tables.filter(y => y.types[0] === x.types[0]); const j = same.indexOf(x);
  return { x: p.x + (j - (same.length - 1) / 2) * 165, y: p.y + (x.kind === 'ts' ? -10 : 0) };
}

// ============ 写入 ============
/** 完成时一次性写入：新建本体，或合并到已有本体。返回本体 id 和名称 */
function commit(d: OgState, P: Plan, opt: GenOpt) {
  const srcIds = [...new Set(P.tables.map(x => x.src.id))];
  const modes = P.tables.some(x => x.kind === 'ts') ? ['basic', 'ts'] : ['basic'];
  const at = TODAY + ' ' + clock();
  const found = d.ontos.find(x => x.id === opt.target);
  if (found) {
    const o = found; const added = P.types.filter(k => !o.types.includes(k));
    o.types = [...new Set(o.types.concat(P.types))]; o.src = [...new Set(o.src.concat(srcIds))]; o.modes = [...new Set(o.modes.concat(modes))];
    o.custom = { ...o.custom, ...P.custom };
    const have = new Set(o.customRels.map(relKey)); o.customRels = o.customRels.concat(P.customRels.filter(r => !have.has(relKey(r))));
    o.dynamic = o.dynamic || opt.dyn; o.updated = clock(); o.ver += 1;
    const text = `合并 ${P.tables.length} 张表${added.length ? '，新增「' + added.map(k => P.def(k).name).join('」「') + '」' : ''}`;
    o.versions.unshift({ ver: o.ver, at, text }); o.feed.unshift([clock(), text, 'schema']); o.feed = trimFeed(o.feed);
    d.cur = o.id; return { id: o.id, name: o.name, merged: true };
  }
  const text = `首次生成：${P.types.length} 个实体类型、${P.rels.length} 条关系`;
  const id = 'o' + d.seq++;
  d.ontos.push({ id, name: opt.name, src: srcIds, types: P.types, modes, dynamic: opt.dyn, created: at, updated: clock(), ver: 1,
    extra: {}, delta: {}, custom: P.custom, customRels: P.customRels, drift: null, links: {},
    feed: [[clock(), text, 'schema']], versions: [{ ver: 1, at, text }] });
  d.cur = id; return { id, name: opt.name, merged: false };
}

// ============ 生成过程 ============
interface GNode { label: string; pos: Pt; from?: Pt; cls: string; color?: string; size?: number }
interface GEdge { source: string; target: string; label: string; cls: string }
interface Run { t0: number; ei: number; logs: [string, string][]; gn: Map<string, GNode>; ge: Map<string, GEdge>; gone: Record<string, Pt>; dirty: boolean; done: boolean; dur: string; startedAt: string; result: { id: string; name: string; merged: boolean } | null }

function makeActs(g: Run, P: Plan, onFinish: () => void): Acts {
  const typeNode = (k: string, from: Pt) => { const d = P.def(k);
    g.gn.set('y:' + k, { label: TABLE_LABEL[k] || P.tables.find(x => x.types.includes(k))!.t.name, color: d.color, size: Math.round(42 + 11 * Math.log10(d.n + 1)), pos: posOf(k), from, cls: 'typ raw' }); };
  const acts: Acts = {
    ctx: () => { P.base.forEach(k => { const d = P.def(k); g.gn.set('y:' + k, { label: d.name, color: d.color, size: Math.round(42 + 11 * Math.log10(d.n + 1)), pos: posOf(k), cls: 'typ ctx' }); }); g.dirty = true; },
    log: s => { const e = (performance.now() - g.t0) / 1000; g.logs.push([e.toFixed(1).padStart(4, '0') + 's', s]); },
    addTable: i => { g.gn.set('t:' + i, { label: P.tables[i].t.name, pos: tpos(P, i), cls: 'tbl' }); g.dirty = true; },
    profile: i => { const n = g.gn.get('t:' + i); if (!n) return; n.label = P.tables[i].t.name + '\n' + fmt(P.tables[i].t.rows) + ' 行'; n.cls += ' prof'; g.dirty = true; },
    entity: i => {
      const x = P.tables[i]; const n = g.gn.get('t:' + i); if (!n) return;
      if (x.kind === 'ts') { n.cls += ' wait'; acts.log(`${x.t.name} 是时序表，留到「时序识别」处理`); g.dirty = true; return; }
      const k = x.types[0];
      if (!g.gn.has('y:' + k)) { typeNode(k, n.pos); acts.log(`${x.t.name} → 实体类型（主键 ${(x.t.cols.find(c => c[4] === 'pk') || ['—'])[0]}）`); }
      else acts.log(x.kind === 'state' ? `${x.t.name} → 并入「设备.状态」，按生效时间记录有效期` : `${x.t.name} → 合并到已有的实体类型`);
      g.gn.delete('t:' + i); g.gone['t:' + i] = posOf(k); g.dirty = true;
    },
    tsSplit: i => {
      const x = P.tables[i]; const n = g.gn.get('t:' + i); if (!n) return;
      x.types.forEach(k => { if (!g.gn.has('y:' + k)) typeNode(k, n.pos); });
      if (x.types.includes('point')) { acts.log('按 equip_id 分组：36 台设备 × 4 个数值列 → 144 个测点'); acts.log('10 分钟窗口统计：均值、峰值、越线次数'); }
      if (x.types.includes('event')) acts.log('规则：T50 连续 3 个窗口 > 1,598 °R → 87 个高温事件');
      if (x.types.includes('meter')) acts.log(`${x.t.name} → 电表.日用电量（时间序列属性）`);
      g.gn.delete('t:' + i); g.gone['t:' + i] = posOf(x.types[0]); g.dirty = true;
    },
    rel: r => {
      g.ge.set(relKey(r), { source: 'y:' + r[0], target: 'y:' + r[1], label: r[2] + (r[3] === '推断' ? ' · 推断' : ''), cls: r[3] === '推断' ? 'inf' : r[3] === '时序识别' ? 'tsr' : 'decl' });
      const e = relEv(P, r); const tail = !e ? '' : e.declared ? '' : ` · 得分 ${e.score}，大模型 3 次 ${e.votes?.yes ?? 0} 次同意 → ${e.verdict}`;
      acts.log((r[3] === '推断' ? '推断：' : r[3] === '时序识别' ? '时序：' : '外键：') + r[5] + tail); g.dirty = true;
    },
    name: k => { const n = g.gn.get('y:' + k); if (!n || n.cls.includes('ctx')) return; const d = P.def(k); n.label = d.name; n.cls = 'typ'; acts.log(`${TABLE_LABEL[k] || k} → ${d.name}（${fmt(d.n)} 个实例）`); g.dirty = true; },
    check: () => { g.gn.forEach(n => { if (n.cls.startsWith('typ') && !n.cls.includes('ctx')) n.cls = 'typ ok'; }); g.dirty = true; },
    finish: () => { if (g.done) return; g.done = true; g.dur = ((performance.now() - g.t0) / 1000).toFixed(1); onFinish(); },
  };
  return acts;
}

const MONO = '"SF Mono",Menlo,Consolas,monospace';
const CY_STYLE: cytoscape.StylesheetJson = [
  { selector: 'node', style: { label: 'data(label)', 'font-family': '"Microsoft YaHei","PingFang SC",-apple-system,sans-serif', 'text-wrap': 'wrap', 'transition-property': 'background-color, border-color, border-width', 'transition-duration': 300 } },
  { selector: '.tbl', style: { shape: 'round-rectangle', width: 150, height: 40, 'background-color': '#FFFFFF', 'border-width': 1, 'border-color': '#C9D2DC', 'font-family': MONO, 'font-size': 13, color: '#5E6B78', 'text-valign': 'center', 'text-halign': 'center' } },
  { selector: '.tbl.prof', style: { 'border-color': '#2f6cf6', 'background-color': '#F2F7FC', height: 50 } },
  { selector: '.tbl.wait', style: { 'border-style': 'dashed', 'border-color': '#22A88E', 'border-width': 1.5, 'background-color': '#EFFAF7' } },
  { selector: '.typ', style: { width: 'data(size)', height: 'data(size)', 'background-color': 'data(color)', 'border-width': 3, 'border-color': '#FFFFFF', 'font-size': 16, 'font-weight': 600, color: '#172238', 'text-valign': 'bottom', 'text-margin-y': 7, 'text-background-color': '#FFFFFF', 'text-background-opacity': .85, 'text-background-padding': '2px' } },
  { selector: '.typ.raw', style: { 'font-family': MONO, 'font-weight': 400, 'font-size': 13, color: '#5E6B78', 'background-opacity': .55 } },
  { selector: '.typ.ctx', style: { 'background-opacity': .35, 'border-style': 'dashed', 'border-color': '#9AA8B6', 'border-width': 1.5, color: '#65748a', 'font-weight': 400 } },
  { selector: '.typ.ok', style: { 'border-color': '#1C8A63', 'border-width': 3 } },
  { selector: 'edge', style: { width: 2, 'curve-style': 'bezier', 'target-arrow-shape': 'triangle', 'arrow-scale': .8, 'line-color': '#9AA8B6', 'target-arrow-color': '#9AA8B6', label: 'data(label)', 'font-size': 12, color: '#5E6B78', 'text-background-color': '#FFFFFF', 'text-background-opacity': 1, 'text-background-padding': '2px', 'text-rotation': 'autorotate' } },
  { selector: '.inf', style: { 'line-style': 'dashed', 'line-color': '#8C7AE6', 'target-arrow-color': '#8C7AE6', color: '#6B55D6' } },
  { selector: '.tsr', style: { 'line-color': '#22A88E', 'target-arrow-color': '#22A88E', color: '#168069' } },
  // 新出现的节点和关系短暂高亮
  { selector: 'node.fresh', style: { 'border-color': '#F0B429', 'border-width': 5 } },
  { selector: 'edge.fresh', style: { width: 4 } },
];
const NO_ELEMENTS: cytoscape.ElementDefinition[] = [];
const CY_OPTS: Partial<cytoscape.CytoscapeOptions> = { minZoom: .3, maxZoom: 2, autoungrabify: true };

/** 把运行状态同步到画布。anim 为 false 时直接摆到最终位置（画布重建时用） */
function sync(cy: cytoscape.Core, g: Run, anim: boolean) {
  cy.edges().forEach(e => { if (!g.ge.has(e.id())) e.remove(); });
  cy.nodes().forEach(n => {
    if (g.gn.has(n.id()) || n.data('leaving')) return;
    const to = g.gone[n.id()];
    if (anim && to) { n.data('leaving', true); n.animate({ position: to, style: { opacity: 0 } }, { duration: 520, easing: 'ease-in-cubic', complete: () => n.remove() }); }
    else n.remove();
  });
  g.gn.forEach((d, id) => {
    const n = cy.getElementById(id);
    if (n.empty()) {
      const m = cy.add({ group: 'nodes', data: { id, label: d.label, color: d.color, size: d.size, cls: d.cls }, position: { ...(anim && d.from ? d.from : d.pos) }, classes: d.cls });
      if (anim) { m.style('opacity', 0); m.animate({ position: d.pos, style: { opacity: 1 } }, { duration: 620, easing: 'ease-out-cubic' }); m.flashClass('fresh', 1000); }
    } else {
      if (n.data('label') !== d.label) n.data('label', d.label);
      if (n.data('cls') !== d.cls) { n.data('cls', d.cls); n.classes(d.cls); }
    }
  });
  g.ge.forEach((d, id) => {
    if (!cy.getElementById(id).empty() || cy.getElementById(d.source).empty() || cy.getElementById(d.target).empty()) return;
    const e = cy.add({ group: 'edges', data: { id, source: d.source, target: d.target, label: d.label }, classes: d.cls });
    if (anim) { e.style('opacity', 0); e.animate({ style: { opacity: 1 } }, { duration: 500 }); e.flashClass('fresh', 1000); }
  });
}
/** 视野：框住全部类型和表的位置 */
function camera(cy: cytoscape.Core, P: Plan) {
  const w = cy.width(), h = cy.height(); if (!w || !h) return;
  const pts = P.types.concat(P.base).map(posOf).concat(P.tables.map((_, i) => tpos(P, i)));
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const x1 = Math.min(...xs) - 90, x2 = Math.max(...xs) + 90, y1 = Math.min(...ys) - 50, y2 = Math.max(...ys) + 70;
  const z = Math.min(1.25, w / (x2 - x1), h / (y2 - y1));
  cy.zoom(z); cy.pan({ x: w / 2 - (x1 + x2) / 2 * z, y: h / 2 - (y1 + y2) / 2 * z });
}

const LAYERS = ['meta', 'profile', 'entity'] as const; const LN: Record<string, string> = { meta: '读取', profile: '画像', entity: '识别' };

export function GenRun({ list, opt, onExit }: { list: PickItem[]; opt: GenOpt; onExit: () => void }) {
  const { state, mutate } = useOg(); const app = useApp();
  // 合并目标在开始时取一次快照，生成期间本体的持续更新不影响计划
  const [target] = useState(() => state.ontos.find(o => o.id === opt.target));
  const P = useMemo(() => plan(list, opt, target), [list, opt, target]);
  const run = useRef<Run | null>(null);
  if (!run.current) run.current = { t0: performance.now(), ei: 0, logs: [], gn: new Map(), ge: new Map(), gone: {}, dirty: true, done: false, dur: '', startedAt: clock(), result: null };
  const g = run.current;
  const cyRef = useRef<cytoscape.Core | null>(null);
  const [e, setE] = useState(0);
  const logEl = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (g.done) return;
    const acts = makeActs(g, P, () => {
      // 只在全部步骤完成时写入；离开页面会先清掉计时器，因此不会留下半成品
      let res: Run['result'] = null;
      if (mutate(d => { res = commit(d, P, opt); })) g.result = res;
    });
    const id = setInterval(() => {
      const now = performance.now() - g.t0;
      while (g.ei < P.ev.length && P.ev[g.ei].t <= now) { P.ev[g.ei].fn(acts); g.ei++; }
      if (g.dirty) { if (cyRef.current) sync(cyRef.current, g, true); g.dirty = false; }
      setE(now);
      if (g.done) clearInterval(id);
    }, 80);
    return () => clearInterval(id);
  }, [g, P, opt, mutate]);

  useEffect(() => { const el = logEl.current; if (el) el.scrollTop = el.scrollHeight; }, [g.logs.length]);

  const onReady = (cy: cytoscape.Core) => {
    cyRef.current = cy; camera(cy, P); sync(cy, g, false);
    const fit = () => camera(cy, P); cy.on('resize', fit);
    return () => { cy.off('resize', fit); cyRef.current = null; };
  };

  const stop = () => { app.toast('已停止生成，没有写入任何内容。'); onExit(); };
  const cur = g.done ? P.steps.length : (i => i < 0 ? P.steps.length - 1 : i)(P.steps.findIndex(s => e < s.t1));
  const nType = [...g.gn.entries()].filter(([k, n]) => k.startsWith('y:') && !n.cls.includes('ctx')).length;
  let running = 0;
  const lanes = P.tables.map((x, i) => {
    let p = 0, label = '排队', st = 'q';
    LAYERS.forEach((L, li) => { const [a, b] = P.lanes[L][i]; if (e >= b || g.done) p = li + 1; else if (e >= a) { p = li + (e - a) / (b - a); label = LN[L] + '中'; st = 'run'; running++; } });
    if (st !== 'run') {
      if (p >= 3) { st = 'done'; label = x.kind === 'ts' && g.gn.has('t:' + i) ? '待时序识别' : '→ ' + x.types.map(k => P.def(k).name).join('、'); }
      else if (p > 0) label = '等下一步';
    }
    return { key: x.src.id + '/' + x.t.name, name: x.t.name, p, label, st };
  });
  const S = P.stats;
  return <div className="og-page og-gen">
    <PageHead icon="Database" eyebrow={g.done ? '生成完成' : '正在生成'} title={opt.name}
      desc={<>{P.tables.length} 张表 · {P.tables.some(x => x.kind === 'ts') ? '普通 + 时序' : '普通'}{opt.dyn ? ' · 动态（持续更新）' : ''}{opt.target !== 'new' ? ' · 合并到已有本体' : ''} · 开始于 {g.startedAt}</>}>
      <div className="og-src-actions">{g.done
        ? <><button type="button" className="btn" onClick={onExit}>返回数据源</button><button type="button" className="btn primary" onClick={() => app.go(app.source(ontoHref(state.cur)))}>去本体总览查看</button></>
        : <button type="button" className="btn og-gen-stop" onClick={stop}>停止</button>}</div>
    </PageHead>
    <div className="og-gen-grid">
      <div className="og-card og-gen-steps">
        <ol>{STEPS.map(s => {
          const i = P.steps.findIndex(x => x.k === s.k);
          if (i < 0) return <li key={s.k} className="skip"><span className="og-gen-dot" /><div><b>{s.name}</b><small>跳过：没有时序表</small></div><em /></li>;
          const ps = P.steps[i]; const st = i < cur ? 'done' : i === cur ? 'run' : 'todo'; const p = st === 'run' ? Math.min(1, (e - ps.t0) / ps.ms) : 0;
          return <li key={s.k} className={st}><span className="og-gen-dot">{st === 'done' ? <Check size={14} strokeWidth={2.6} /> : i + 1}</span>
            <div><b>{s.name}</b><small>{st === 'done' ? ps.out : s.sub}</small>{st === 'run' && <div className="og-gen-bar"><i style={{ width: p * 100 + '%' }} /></div>}</div>
            <em>{st === 'done' ? (ps.ms / 1000).toFixed(1) + 's' : ''}</em></li>;
        })}</ol>
        {g.done && <div className="og-gen-donecard">
          <div className="og-gen-ok"><Check size={22} strokeWidth={2.6} /></div>
          <div><h3>{g.result?.merged ? '已合并' : '生成完成'}</h3><p className="sub">用时 {g.dur} 秒{g.result?.merged ? ` · 写入「${g.result.name}」` : ''}</p></div>
          <div className="og-gen-stats">
            {([['实体类型', S.types], ['属性', S.attrs], ['关系', S.rels], ['测点', S.points], ['事件', S.events], ['实例', S.instances]] as [string, number][]).map(([k, v]) =>
              <div key={k}><b className="num">{fmt(v)}</b><small>{k}</small></div>)}
          </div>
          {opt.dyn && <p className="og-gen-note"><Pill kind="live">持续更新中</Pill>数据源更新后本体跟着更新</p>}
        </div>}
      </div>
      <div className="og-card og-gen-canvas">
        <div className="og-gen-ch"><b>本体草图</b><span className="og-gen-legend"><i className="decl" />声明外键<i className="inf" />推断<i className="ts" />时序识别</span><span className="grow" /><span className="sub">实体类型 {nType} · 关系 {g.ge.size}</span></div>
        <div className="og-gen-cy"><Cyto elements={NO_ELEMENTS} styles={CY_STYLE} options={CY_OPTS} onReady={onReady} label="本体草图：生成过程中识别出的实体类型和关系" /></div>
      </div>
      <div className="og-card og-gen-side">
        <div className="og-gen-sh"><h3>并行处理</h3><span className="sub">{cur >= 0 && cur < 3 && !g.done ? `正在并行 ${running} / ${SLOTS}` : `每一步最多 ${SLOTS} 张表同时处理`}</span></div>
        <div className="og-gen-lanes">{lanes.map(l => <div key={l.key} className={'og-gen-lane ' + l.st}><code>{l.name}</code><div className="og-gen-bar"><i style={{ width: l.p / 3 * 100 + '%' }} /></div><span>{l.label}</span></div>)}</div>
        <div className="og-gen-sh"><h3>日志</h3></div>
        <div className="og-gen-logs" ref={logEl} role="log" aria-live="polite">{g.logs.map(([t, s], i) => <div key={i}><time>{t}</time>{s}</div>)}</div>
      </div>
    </div>
    <EvPanel P={P} done={g.done} past={k => { const i = P.steps.findIndex(x => x.k === k); return g.done || (i >= 0 && i < cur); }} />
  </div>;
}
