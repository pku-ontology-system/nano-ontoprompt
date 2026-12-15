/* AI 生成流水线（调研三 B 部分）：规则是主干，大模型只负责命名、裁决和补全。
   顺序：列画像 → 主键 → 标题 → 中文名（先沿用已有叫法）→ 外键打分 → 大模型裁决（问 3 次）→ 全局一致 → 校验 → 审阅顺序 → 对照金标集评估。
   现在没有接大模型：标了「模拟大模型」的地方用确定的规则代替，输出结构和真实流水线一样——
   每个结论都带证据（画像数字、命中的规则、3 次判断的票数），界面把证据放在建议旁边给人看。
   全是纯函数：同样的表永远得到同样的结果，方便测试，也方便和金标集比较。 */
import { CATALOG, SOURCES, TYPES, type Col, type Table, type TableKind } from '../data';

// ---------- 基础 ----------
/** 演示里所有的表（数据源 + 中台目录里可接入的），画像时用来找“值长得一样”的主键 */
const ALL: Table[] = [...SOURCES.flatMap(s => s.tables), ...CATALOG.flatMap(c => c.tablesDef || [])];
const SRC: Record<string, string> = Object.fromEntries([...SOURCES.flatMap(s => s.tables.map(t => [t.name, s.id])), ...CATALOG.flatMap(c => (c.tablesDef || []).map(t => [t.name, c.name]))]);
const byName = (n: string) => ALL.find(t => t.name === n);
/** 稳定的伪随机数（0–1），按字符串算。演示画像用它代替真的取样统计，刷新后不变 */
const h01 = (s: string) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 9973; return h / 9973; };
const r2 = (x: number) => Math.round(x * 100) / 100;
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const num = (x: number) => x.toLocaleString('en-US');
export const pct = (x: number) => Math.round(x * 100) + '%';
const isTime = (c: Col) => /timestamp|date/.test(c[1]);
const isNum = (c: Col) => /float|double|int|numeric|decimal/.test(c[1]);
const strip = (s: string) => s.replace(/（.*?）|\(.*?\)/g, '').trim();
/** 清洗样本：去掉连字符和空格、统一大写，再把数字换成 #，得到值的“形状”。EQ-003 和 EQ003 形状相同 */
const clean = (s: string) => s.replace(/[-_\s]/g, '').toUpperCase();
const shape = (s: string) => clean(s).replace(/\d/g, '#');
const declPk = (t: Table) => t.cols.find(c => c[4] === 'pk');
/** 值和哪张表的主键长得一样（只看带数字的编号类样本） */
const domain = (c: Col, self: Table) => /\d/.test(c[3]) ? ALL.find(t => t.name !== self.name && declPk(t) && shape(declPk(t)![3]) === shape(c[3])) : undefined;
const tokens = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(w => w && !/^(dwd|ods|dim|dws|ads|mes|plant)$/.test(w));

// ---------- 1 列画像 ----------
export type Tag = '键' | '数值' | '类别' | '日期' | '文本';
/** 一列的画像：去重数、去重率（去重数 / 行数）、空值率、前几个样本、样本长度 */
export interface ColProfile { col: string; tag: Tag; distinct: number; ratio: number; nulls: number; top: string[]; len: number }
const vary = (s: string, k: number) => k ? s.replace(/(\d+)(?!.*\d)/, d => String(+d + k * 14).padStart(d.length, '0')) : s;

/** 演示画像：按行数、主外键标记、码表、注释和样本推出合理的统计。接真数据后换成取样 SQL，结构不变 */
export function profile(t: Table): ColProfile[] {
  const rows = Math.max(1, t.rows); const grouped = t.kind !== 'basic';
  // 时序表、状态表：第一个既不是时间也不是数值的列是分组列（设备、测点），时间列只在组内唯一
  const g = grouped ? t.cols.find(c => !isTime(c) && !isNum(c)) : undefined;
  const gN = g ? (domain(g, t)?.rows ?? Math.max(4, Math.round(Math.sqrt(rows) / 40))) : 1;
  return t.cols.map(c => {
    const h = h01(t.name + '.' + c[0]); const fk = c[4]?.startsWith('fk:') ? byName(c[4].slice(3)) : undefined; const ref = fk || domain(c, t);
    let n: number, nulls = 0, tag: Tag;
    if (c[4] === 'pk') { n = rows; tag = '键'; }
    else if (c === g) { n = gN; tag = ref ? '键' : '类别'; }
    else if (isTime(c)) { n = grouped ? Math.ceil(rows / gN) : Math.round(rows * (0.9 + 0.09 * h)); tag = '日期'; }
    else if (isNum(c)) { n = Math.round(rows * (0.55 + 0.4 * h)); tag = '数值'; nulls = r3(0.01 * h); }
    else if (ref) { n = Math.round(ref.rows * (fk ? 1 : 0.85 + 0.15 * h)); tag = '键'; nulls = fk ? 0 : r3(0.02 * h); }
    else if (c[4] === 'code') { n = 3 + Math.floor(h * 4); tag = '类别'; }
    else if (/name|title|名称|姓名/i.test(c[0] + c[2])) { n = Math.round(rows * (0.9 + 0.1 * h)); tag = '文本'; }
    else if (/remark|备注|说明/i.test(c[0] + c[2])) { n = Math.round(rows * 0.7); tag = '文本'; nulls = 0.35; }
    else { n = Math.max(2, Math.round(rows * (0.02 + 0.3 * h))); tag = n <= 20 ? '类别' : '文本'; nulls = r3(0.03 * h); }
    n = Math.max(1, Math.min(rows, n));
    return { col: c[0], tag, distinct: n, ratio: n / rows, nulls, top: tag === '键' ? [0, 1, 2].map(k => vary(c[3], k)) : [c[3]], len: [...c[3]].length };
  });
}

// ---------- 投票 ----------
/** 大模型同一个问题问 n 次，yes 次说“是”。notes 是每次的理由 */
export interface Vote { yes: number; n: number; notes: string[] }
export type Verdict = '同意' | '不确定' | '否决' | '未过阈值';
const vote = (yes: number, notes: string[]): Vote => ({ yes, n: 3, notes });
/** 投票熵（比特）：3/3 或 0/3 是 0，2/3 是 0.92。越大越该先给人看 */
export const entropy = (v: Vote | null) => { if (!v) return 0; const p = v.yes / v.n; return p <= 0 || p >= 1 ? 0 : r2(-(p * Math.log2(p) + (1 - p) * Math.log2(1 - p))); };
export const verdictOf = (v: Vote): Verdict => v.yes === v.n ? '同意' : v.yes === 0 ? '否决' : '不确定';

// ---------- 2 主键 ----------
export interface PkPick { cols: string[]; how: '声明主键' | '唯一列' | '组合键' | '没找到'; why: string; votes: Vote }
/** 主键：声明的直接用（也核对唯一）；否则找去重数在行数 0.95–1.05 倍、没有空值的列；再不行试“时间列 + 分组列”组合 */
export function detectPk(t: Table, prof = profile(t)): PkPick {
  const P = (c: string) => prof.find(p => p.col === c)!; const d = declPk(t);
  if (d) { const p = P(d[0]); return { cols: [d[0]], how: '声明主键', why: `声明了主键；去重率 ${pct(p.ratio)}，空值 ${pct(p.nulls)}`, votes: vote(3, ['声明主键，直接采用']) }; }
  const uniq = prof.filter(p => p.ratio >= 0.95 && p.ratio <= 1.05 && !p.nulls && (p.tag === '键' || p.tag === '文本'))
    .sort((a, b) => +/id$|编号|code$/i.test(b.col) - +/id$|编号|code$/i.test(a.col));
  if (uniq.length) return { cols: [uniq[0].col], how: '唯一列', why: `去重数是行数的 ${pct(uniq[0].ratio)}，没有空值${uniq.length > 1 ? `；另有 ${uniq.length - 1} 列也唯一，选了名字像编号的` : ''}`,
    votes: uniq.length > 1 ? vote(2, [`选 ${uniq[0].col}`, `选 ${uniq[0].col}`, `选 ${uniq[1].col}`]) : vote(3, [`选 ${uniq[0].col}`]) };
  const tm = prof.find(p => p.tag === '日期'); const gp = prof.find(p => p.tag === '键' || p.tag === '类别');
  if (tm && gp && Math.abs(tm.distinct * gp.distinct / Math.max(1, t.rows) - 1) <= 0.05) {
    const cols = t.cols.map(c => c[0]).filter(c => c === tm.col || c === gp.col);
    return { cols, how: '组合键', why: `没有单列唯一；${gp.col} + ${tm.col} 组合唯一（${num(gp.distinct)} × ${num(tm.distinct)} ≈ ${num(t.rows)} 行）`,
      votes: vote(2, ['组合键可用', '组合键可用', '对象类型要单列主键：建议加一列把两列拼起来']) };
  }
  return { cols: [], how: '没找到', why: '没有去重率接近 100% 的列，也没有能组合唯一的列', votes: vote(0, ['没有可用的主键']) };
}

// ---------- 3 标题 ----------
export interface TitleCand { col: string; score: number; why: string }
export interface TitlePick { col: string; cands: TitleCand[]; why: string; votes: Vote }
/** 标题：文字列里挑“列名含名称、去重率高、文字短”的，前 3 个候选交大模型选（模拟：取最高分；前两名差不到 0.15 时 3 次里有 1 次选第二名） */
export function detectTitle(t: Table, prof = profile(t), pk = detectPk(t, prof)): TitlePick {
  const cands = t.cols.flatMap((c, i): TitleCand[] => {
    const p = prof[i]; const isPk = pk.cols.includes(c[0]);
    if (!(p.tag === '文本' || (isPk && p.tag !== '日期' && p.tag !== '数值'))) return [];
    const hit = /name|title|名称|姓名|标题/i.test(c[0] + c[2]); const hi = !isPk && p.ratio >= 0.5; const short = p.len <= 8;
    const score = r2((hit ? 0.4 : 0) + (hi ? 0.3 * Math.min(1, p.ratio) : isPk ? 0.3 : 0) + (short ? 0.2 : 0) + (isPk ? 0.15 : 0.1));
    const why = [hit && '列名或注释含“名称”', `去重率 ${pct(p.ratio)}`, short ? '短文本' : '文字偏长', isPk && '主键：认得出，但不好读'].filter(Boolean).join('，');
    return [{ col: c[0], score, why }];
  }).sort((a, b) => b.score - a.score).slice(0, 3);
  if (!cands.length) { const c = pk.cols[0] || t.cols[0][0]; return { col: c, cands: [{ col: c, score: 0.3, why: '没有合适的文字列，只能用主键' }], why: '没有合适的文字列，只能用主键', votes: vote(2, ['用主键', '用主键', '都不合适']) }; }
  const [a, b] = cands; const close = !!b && a.score - b.score < 0.15;
  return { col: a.col, cands, why: a.why, votes: close ? vote(2, [`选 ${a.col}`, `选 ${a.col}`, `选 ${b.col}`]) : vote(3, [`选 ${a.col}`]) };
}

// ---------- 4 中文名 ----------
export type NameFrom = '列注释' | '表注释' | '术语复用' | '列名' | '样本推断' | '术语表';
export interface NamePick { name: string; from: NameFrom; why: string }
/** 已有的叫法：类型名，以及“类型.列 → 属性名”。生成时优先沿用，保持一个本体里叫法一致 */
export interface Vocab { types: string[]; attrs: { type: string; field: string; name: string }[] }
export const VOCAB: Vocab = { types: Object.values(TYPES).map(d => d.name),
  attrs: Object.values(TYPES).flatMap(d => d.attrs.filter(a => /^[a-z][a-z0-9_]*$/.test(a[2])).map(a => ({ type: d.name, field: a[2], name: a[0] }))) };
export const withVocab = (v: Vocab, types: string[], attrs: Vocab['attrs']): Vocab => ({ types: [...new Set([...v.types, ...types])], attrs: [...attrs, ...v.attrs] });
/** 缩写术语表：没有注释时把英文列名还原成中文 */
const GLOSS: Record<string, string> = { equip: '设备', equipment: '设备', eq: '设备', line: '产线', wo: '工单', work: '工', order: '单', staff: '人员', meter: '电表', tariff: '电价', price: '单价', kwh: '用电量', ins: '巡检', inspection: '巡检',
  ts: '时间', day: '日期', id: '编号', code: '编码', name: '名称', state: '状态', status: '状态', type: '类型', kind: '类型', model: '型号', team: '班组', owner: '负责人', assignee: '处理人', remark: '备注', unit: '单位', value: '值', point: '测点' };
const gloss = (s: string) => { const w = tokens(s); const g = w.map(x => GLOSS[x]); return w.length && g.every(Boolean) ? g.join('') : ''; };

/** 中文名。表：表注释 → 已有类型沿用；列：已有属性沿用 → 列注释 → 中文列名 → 术语表 → 看样本像谁的编号 */
export function nameOf(x: Table | Col, t?: Table, v: Vocab = VOCAB): NamePick {
  if (!Array.isArray(x)) {
    // 先拿原注释比已有类型（「电表」不能去掉“表”字），再去掉台账、清单这类后缀
    const tb = x as Table; const c0 = strip(tb.cn); const cn = v.types.includes(c0) ? c0 : c0.replace(/(台账|清单|信息表|明细表|表)$/, '');
    if (cn && v.types.includes(cn)) return { name: cn, from: '术语复用', why: `表注释「${tb.cn}」；已有叫法「${cn}」，沿用` };
    if (cn) return { name: cn, from: '表注释', why: `表注释「${tb.cn}」` };
    const g = gloss(tb.name); return g ? { name: g, from: '术语表', why: `表名 ${tb.name} 按术语表还原` } : { name: tb.name, from: '列名', why: '没有注释，需要人起名' };
  }
  const c = x as Col; const desc = strip(c[2]); const ty = t ? nameOf(t, undefined, v).name : '';
  const same = v.attrs.find(a => a.type === ty && a.field === c[0]);
  if (same) return { name: same.name, from: '术语复用', why: desc === same.name ? `列注释「${desc}」，和已有「${ty}.${same.name}」一致` : `列注释「${desc || '无'}」；已有「${ty}.${same.name}」，沿用` };
  const known = desc && v.attrs.find(a => a.name === desc);
  if (known) return { name: desc, from: '术语复用', why: `列注释「${desc}」，和已有「${known.type}.${known.name}」一致` };
  if (desc) return { name: desc, from: '列注释', why: `列注释「${c[2]}」` };
  if (/[一-龥]/.test(c[0])) return { name: c[0], from: '列名', why: '列名本身是中文' };
  const g = gloss(c[0]); if (g) return { name: g, from: '术语表', why: `列名 ${c[0]} 按术语表还原` };
  const d = t && domain(c, t); if (d) { const n = nameOf(d, undefined, v).name + '编号'; return { name: n, from: '样本推断', why: `样本 ${c[3]} 和「${d.cn}」的主键长得一样` }; }
  return { name: c[0], from: '列名', why: '没有注释，也认不出来，需要人起名' };
}

// ---------- 5 两步法：先定实体，再在受限的类型表里给列定类型 ----------
export type ColBase = '文本' | '整数' | '小数' | '日期' | '日期时间' | '枚举';
export interface Entity { kind: '实体' | '时序' | '状态变更'; why: string }
export function entityOf(t: Table, kind: TableKind = t.kind, pk = detectPk(t)): Entity {
  if (kind === 'ts') return { kind: '时序', why: `时间列 + ${t.cols.filter(isNum).length} 个数值列：读数，生成测点和事件` };
  if (kind === 'state') return { kind: '状态变更', why: '每行是一次状态变化：并入已有类型，记成带有效期的属性' };
  return { kind: '实体', why: pk.cols.length ? `有主键 ${pk.cols.join(' + ')}，每一行是一个「${nameOf(t).name}」` : '没有主键：先当实体，需要人补主键' };
}
const baseOf = (c: Col, p: ColProfile): ColBase => p.tag === '类别' || c[4] === 'code' ? '枚举' : p.tag === '数值' ? (/int/.test(c[1]) ? '整数' : '小数') : p.tag === '日期' ? (/timestamp/.test(c[1]) ? '日期时间' : '日期') : '文本';

export interface ColResult { col: string; name: NamePick; base: ColBase; prof: ColProfile }
export interface TableResult { t: Table; kind: TableKind; entity: Entity; prof: ColProfile[]; pk: PkPick; title: TitlePick; name: NamePick; cols: ColResult[] }
/** 一张表走完画像、主键、标题、命名、定类型 */
export function analyze(t: Table, kind: TableKind = t.kind, v: Vocab = VOCAB): TableResult {
  const prof = profile(t); const pk = detectPk(t, prof);
  return { t, kind, entity: entityOf(t, kind, pk), prof, pk, title: detectTitle(t, prof, pk), name: nameOf(t, undefined, v),
    cols: t.cols.map((c, i) => ({ col: c[0], name: nameOf(c, t, v), base: baseOf(c, prof[i]), prof: prof[i] })) };
}

// ---------- 6 外键候选 ----------
/** 四项特征等权相加（包含率先做过滤）：基数比、被引用次数、列名相似度、id/key 后缀 */
export interface FkFeat { incl: number; card: number; refs: number; sim: number; suffix: number }
export interface FkCand { key: string; from: string; col: string; to: string; toCol: string; declared: boolean; feat: FkFeat; score: number; votes: Vote | null; verdict: Verdict; conf: number; dropped?: string }
export const FK_MIN = 0.4;
const NORM: Record<string, string> = { eq: 'equip', equipment: 'equip', code: 'id', key: 'id', no: 'id' };
const toks = (s: string) => tokens(s).map(w => NORM[w] || w);
/** 列名相似度：英文词重合（eq = equipment，code = id），或中文注释的字重合，取大的 */
function nameSim(c: Col, b: Table, k: Col) {
  const A = new Set(toks(c[0])); const B = new Set([...toks(k[0]), ...toks(b.name)]);
  const tok = A.size ? [...A].filter(w => B.has(w)).length / A.size : 0;
  const ca = [...new Set(strip(c[2]))]; const cb = new Set(strip(k[2]) + strip(b.cn));
  return r2(Math.max(tok, ca.length ? ca.filter(ch => cb.has(ch)).length / ca.length : 0));
}
/** 模拟大模型裁决：同一个问题问 3 次。真实模型每次侧重的线索不同，这里用名称、数据、含义三条规则代替三次回答 */
function adjudicate(c: Col, b: Table, k: Col, f: FkFeat): Vote {
  const a1 = f.sim >= 0.5;
  const a2 = f.incl >= 0.95 && f.card >= 0.3 && !/^#+$/.test(shape(c[3])); // 纯数字的自增序号碰巧重叠不算
  const a3 = f.sim > 0;
  return vote([a1, a2, a3].filter(Boolean).length, [
    `第 1 次（看名称）：${a1 ? '是' : '不是'}，${c[0]} 和 ${k[0]} 相似度 ${f.sim}`,
    `第 2 次（看数据）：${a2 ? '是' : '不是'}，包含率 ${pct(f.incl)}，基数比 ${f.card}`,
    `第 3 次（看含义）：${a3 ? '是' : '不是'}，注释「${strip(c[2]) || '无'}」${a3 ? '和' : '对不上'}「${strip(b.cn) || b.name}」${a3 ? '说的是同一类东西' : ''}`]);
}
export interface FkOpt { pkOf?: (t: Table) => string | null | undefined; from?: (t: Table) => boolean }
const defaultPk = (t: Table) => { const p = detectPk(t); return p.cols.length === 1 ? p.cols[0] : null; };

/** 外键候选：类型兼容（值的形状一样）→ 包含率 ≥ 0.9 → 四项打分 → 过 0.4 交大模型问 3 次。声明外键直接采用。
   from：哪些表的列可以当外键（默认普通表；时序表、状态表走时序识别）。pkOf：每张表的主键列，返回 undefined 用自动识别的 */
export function fkCandidates(tables: Table[], opt: FkOpt = {}): FkCand[] {
  const pkOf = (t: Table) => { const o = opt.pkOf?.(t); return o === undefined ? defaultPk(t) : o; };
  const from = opt.from || ((t: Table) => t.kind === 'basic');
  const ends = tables.flatMap(t => { const k = pkOf(t); const c = k ? t.cols.find(x => x[0] === k) : undefined; return c ? [{ b: t, k: c }] : []; });
  const srcs = tables.filter(from);
  // 被引用次数：有多少列（不算主键自己）的值和这个主键长得一样，2 列以上记满分
  const refsOf = (k: Col) => Math.min(1, srcs.flatMap(t => t.cols.filter(c => c !== k && /\d/.test(c[3]) && shape(c[3]) === shape(k[3]))).length / 2);
  const out: FkCand[] = [];
  srcs.forEach(a => { const prof = profile(a); const apk = pkOf(a);
    a.cols.forEach((c, i) => { if (c[0] === apk || isTime(c) || isNum(c)) return;
      ends.forEach(({ b, k }) => { if (b.name === a.name) return;
        const declared = c[4] === 'fk:' + b.name;
        if (!declared && !(/\d/.test(c[3]) && shape(c[3]) === shape(k[3]))) return;
        // 包含率：演示数据按样本形状估；要先清洗（去连字符）才对得上的略低
        const incl = declared ? 1 : c[3].replace(/\d/g, '#') === k[3].replace(/\d/g, '#') ? 0.98 : 0.97;
        const dA = prof[i].distinct, dB = Math.max(1, b.rows);
        const feat: FkFeat = { incl, card: r2(dA <= dB ? dA / dB : dB / dA), refs: r2(refsOf(k)), sim: nameSim(c, b, k), suffix: /(_id|_key|_code|_no|id)$/i.test(c[0]) ? 1 : 0 };
        const score = r2((feat.card + feat.refs + feat.sim + feat.suffix) / 4);
        const votes = declared || score < FK_MIN ? null : adjudicate(c, b, k, feat);
        out.push({ key: `${a.name}.${c[0]}>${b.name}`, from: a.name, col: c[0], to: b.name, toCol: k[0], declared, feat, score, votes,
          verdict: declared ? '同意' : votes ? verdictOf(votes) : '未过阈值', conf: declared ? 1 : votes ? r2(score * votes.yes / votes.n) : 0 });
      }); }); });
  return out;
}

// ---------- 7 全局一致 ----------
const live = (c: FkCand) => !c.dropped && (c.verdict === '同意' || c.verdict === '不确定');
function findCycle(es: FkCand[]): FkCand[] | null {
  const adj = new Map<string, FkCand[]>(); es.forEach(e => adj.set(e.from, [...(adj.get(e.from) || []), e]));
  const st = new Map<string, number>(); const path: FkCand[] = [];
  const dfs = (n: string): FkCand[] | null => {
    st.set(n, 1);
    for (const e of adj.get(n) || []) {
      path.push(e);
      if (st.get(e.to) === 1) return path.slice(path.findIndex(p => p.from === e.to));
      if (!st.get(e.to)) { const r = dfs(e.to); if (r) return r; }
      path.pop();
    }
    st.set(n, 2); return null;
  };
  for (const n of adj.keys()) if (!st.get(n)) { const r = dfs(n); if (r) return r; }
  return null;
}
/** 每个源列只留一个目标（声明外键 > 置信度 > 同一数据源 > 得分）；表之间成环时去掉环里最不可信的一条 */
export function globalConsistency(cands: FkCand[]): FkCand[] {
  const out = cands.map(c => ({ ...c, dropped: undefined as string | undefined }));
  const rank = (x: FkCand) => [x.declared ? 1 : 0, x.conf, SRC[x.from] && SRC[x.from] === SRC[x.to] ? 1 : 0, x.score];
  const cmp = (x: FkCand, y: FkCand) => { const a = rank(x), b = rank(y); for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return b[i] - a[i]; return 0; };
  const groups = new Map<string, FkCand[]>(); out.filter(live).forEach(c => { const k = c.from + '.' + c.col; groups.set(k, [...(groups.get(k) || []), c]); });
  groups.forEach(g => { g.sort(cmp); g.slice(1).forEach(c => { c.dropped = `${c.from}.${c.col} 只留一个目标：${g[0].to}`; }); });
  for (let cyc = findCycle(out.filter(live)); cyc; cyc = findCycle(out.filter(live))) {
    const w = cyc.slice().sort((a, b) => a.conf - b.conf)[0]; w.dropped = `${cyc.map(e => e.from).join(' → ')} 成环，去掉环里最不可信的一条`;
  }
  return out;
}

/** 按外键排生成顺序：被引用的表先生成（产线 → 设备 → 工单），每张表生成时它指向的类型已经在了 */
export function fkOrder(tables: Table[], links: FkCand[]): string[] {
  const names = tables.map(t => t.name); const out: string[] = [];
  const deps = new Map(names.map(n => [n, links.filter(l => l.from === n && l.to !== n && names.includes(l.to)).map(l => l.to)]));
  while (out.length < names.length) out.push(names.find(n => !out.includes(n) && deps.get(n)!.every(d => out.includes(d))) || names.find(n => !out.includes(n))!);
  return out;
}

// ---------- 8 校验 ----------
export interface Issue { level: 'err' | 'warn' | 'info'; kind: '主键' | '重复' | '多定义域' | '命名' | '关系'; text: string }
type Core = { tables: TableResult[]; cands: FkCand[]; links: FkCand[] };
const tname = (r: Core, n: string) => r.tables.find(x => x.t.name === n)?.name.name || n;
/** 校验：主键、多余元素（同名类型、重复关系）、多定义域（同名属性落在几个类型里）、命名、关系的不确定 */
export function validate(r: Core): Issue[] {
  const out: Issue[] = []; const ent = r.tables.filter(x => x.kind === 'basic');
  ent.forEach(x => { if (x.pk.how === '没找到') out.push({ level: 'err', kind: '主键', text: `${x.t.name} 没有找到主键` });
    if (x.pk.how === '组合键') out.push({ level: 'warn', kind: '主键', text: `${x.t.name} 要用组合键 ${x.pk.cols.join(' + ')}：对象类型只能有一列主键，建议加一列拼接` }); });
  const byType = new Map<string, string[]>(); ent.forEach(x => byType.set(x.name.name, [...(byType.get(x.name.name) || []), x.t.name]));
  byType.forEach((ts, n) => { if (ts.length > 1) out.push({ level: 'warn', kind: '重复', text: `「${n}」由 ${ts.join('、')} ${ts.length} 张表生成：会并成一个类型，先确认它们说的是同一批对象` }); });
  const rel = new Map<string, FkCand[]>(); r.links.forEach(l => { const k = tname(r, l.from) + ' → ' + tname(r, l.to); rel.set(k, [...(rel.get(k) || []), l]); });
  rel.forEach((ls, k) => { if (ls.length < 2) return; const one = new Set(ls.map(l => l.from)).size === 1;
    out.push(one ? { level: 'warn', kind: '重复', text: `「${k}」在 ${ls[0].from} 里有 ${ls.map(l => l.col).join('、')} 两列：分别起关系名，否则分不清` }
      : { level: 'info', kind: '重复', text: `「${k}」有 ${ls.length} 条来源（${ls.map(l => l.from + '.' + l.col).join('、')}）：合并成一条关系` }); });
  const used = new Set(r.links.map(l => l.from + '.' + l.col)); const dom = new Map<string, Set<string>>();
  ent.forEach(x => x.cols.forEach(c => { if (x.pk.cols.includes(c.col) || used.has(x.t.name + '.' + c.col)) return; dom.set(c.name.name, (dom.get(c.name.name) || new Set()).add(x.name.name)); }));
  dom.forEach((ts, n) => { if (ts.size > 1) out.push({ level: 'warn', kind: '多定义域', text: `属性「${n}」出现在 ${[...ts].join('、')} 里：含义不同就分别起名（如「${[...ts][0]}${n}」），相同就做成共享属性` }); });
  ent.forEach(x => { if (/^[\x20-\x7e]+$/.test(x.name.name)) out.push({ level: 'warn', kind: '命名', text: `类型「${x.name.name}」还是英文表名，需要人起中文名` });
    x.cols.forEach(c => { if (/^[\x20-\x7e]+$/.test(c.name.name)) out.push({ level: 'warn', kind: '命名', text: `${x.t.name}.${c.col} 没有注释，名称还是英文列名` }); }); });
  const unsure = r.links.filter(l => l.verdict === '不确定');
  if (unsure.length) out.push({ level: 'warn', kind: '关系', text: `${unsure.length} 条关系 3 次判断不一致（${unsure.map(l => l.from + '.' + l.col).join('、')}），放在「先审这些」最前面` });
  r.cands.filter(c => c.dropped && /成环/.test(c.dropped)).forEach(c => out.push({ level: 'info', kind: '关系', text: c.dropped! }));
  const lv = { err: 0, warn: 1, info: 2 }; return out.sort((a, b) => lv[a.level] - lv[b.level]);
}

// ---------- 9 审阅顺序 ----------
export interface ReviewItem { key: string; kind: '关系' | '主键' | '标题' | '名称'; text: string; why: string; votes: Vote | null; conf: number; entropy: number }
/** 按投票熵从高到低送审（判断越分裂越先看），熵相同时置信度低的在前 */
export function reviewQueue(items: Omit<ReviewItem, 'entropy'>[]): ReviewItem[] {
  return items.map(i => ({ ...i, entropy: entropy(i.votes) })).sort((a, b) => b.entropy - a.entropy || a.conf - b.conf);
}
export const featText = (c: FkCand) => `包含率 ${pct(c.feat.incl)} · 基数比 ${c.feat.card} · 被引用 ${c.feat.refs} · 列名相似度 ${c.feat.sim} · 后缀 ${c.feat.suffix ? '有' : '无'} → 得分 ${c.score}`;
export const voteText = (c: FkCand) => c.declared ? '声明外键，直接采用' : !c.votes ? `得分低于 ${FK_MIN}，没有交给大模型` : `大模型判断 3 次：${c.votes.yes}/3 同意 → ${c.verdict} · 置信度 ${c.conf}`;
function toReview(r: Core): Omit<ReviewItem, 'entropy'>[] {
  const out: Omit<ReviewItem, 'entropy'>[] = [];
  r.links.filter(l => !l.declared).forEach(l => out.push({ key: 'rel:' + l.key, kind: '关系', text: `${tname(r, l.from)}.${l.col} → ${tname(r, l.to)}`, why: featText(l), votes: l.votes, conf: l.conf }));
  r.tables.filter(x => x.kind === 'basic').forEach(x => {
    if (x.pk.how !== '声明主键') out.push({ key: 'pk:' + x.t.name, kind: '主键', text: `${x.name.name}：主键 ${x.pk.cols.join(' + ') || '—'}`, why: x.pk.why, votes: x.pk.votes, conf: r2(x.pk.votes.yes / x.pk.votes.n) });
    out.push({ key: 'title:' + x.t.name, kind: '标题', text: `${x.name.name}：标题 ${x.title.col}`, why: x.title.cands.map(c => `${c.col} ${c.score}`).join(' · '), votes: x.title.votes, conf: x.title.cands[0]?.score ?? 0 });
    x.cols.filter(c => c.name.from === '列名' && !/[一-龥]/.test(c.name.name)).forEach(c => out.push({ key: 'name:' + x.t.name + '.' + c.col, kind: '名称', text: `${x.t.name}.${c.col}`, why: c.name.why, votes: null, conf: 0.2 }));
  });
  return out;
}

// ---------- 整条流水线 ----------
export interface GenResult extends Core { order: string[]; issues: Issue[]; queue: ReviewItem[] }
export interface RunOpt extends FkOpt { kindOf?: (t: Table) => TableKind; vocab?: Vocab }
export function run(tables: Table[], opt: RunOpt = {}): GenResult {
  const rs = tables.map(t => analyze(t, opt.kindOf?.(t) ?? t.kind, opt.vocab));
  const R = (t: Table) => rs.find(x => x.t.name === t.name);
  const pkOf = (t: Table) => { const o = opt.pkOf?.(t); if (o !== undefined) return o; const p = R(t)?.pk; return p && p.cols.length === 1 ? p.cols[0] : null; };
  const cands = globalConsistency(fkCandidates(tables, { pkOf, from: opt.from || (t => R(t)?.kind === 'basic') }));
  const core: Core = { tables: rs, cands, links: cands.filter(live) };
  return { ...core, order: fkOrder(tables, core.links), issues: validate(core), queue: reviewQueue(toReview(core)) };
}

// ---------- 10 金标集评估 ----------
/** 演示表的手工标注（不是真实业务数据）：表 → 类型名、表 → 主键（组合键用 + 连接）、外键 “表.列>目标类型名” */
export interface Gold { types: Record<string, string>; pks: Record<string, string>; links: string[] }
export const GOLD: Gold = {
  types: { dwd_equipment: '设备', dwd_line: '产线', dwd_work_order: '工单', dwd_maintenance: '维保记录', dwd_staff: '人员', 'mes.equipment': '设备', 'mes.work_order': '工单', 'mes.inspection': '巡检', 设备清单: '设备', dwd_meter: '电表', dim_tariff: '电价' },
  pks: { dwd_equipment: 'equip_id', dwd_line: 'line_id', dwd_work_order: 'wo_id', dwd_maintenance: 'mt_id', dwd_staff: 'staff_id', ods_sensor_reading: 'ts+equip_id', dwd_equip_status: 'equip_id+effective_at',
    'mes.equipment': 'id', 'mes.work_order': 'id', 'mes.inspection': 'ins_id', 'plant.metrics': 'ts+point', 设备清单: '设备编号', dwd_meter: 'meter_id', dwd_energy_daily: 'day+meter_id', dim_tariff: 'tariff_id' },
  links: ['dwd_equipment.line_id>产线', 'dwd_work_order.equip_id>设备', 'dwd_work_order.assignee>人员', 'dwd_maintenance.equip_id>设备', 'dwd_maintenance.owner>人员',
    'mes.equipment.line>产线', 'mes.work_order.eq_id>设备', 'mes.inspection.equip_code>设备', 'dwd_meter.equip_id>设备'],
};
export interface Score { k: string; tp: number; pred: number; gold: number; p: number; r: number; f1: number }
const score = (k: string, pred: string[], gl: string[]): Score => {
  const g = new Set(gl); const tp = pred.filter(x => g.has(x)).length; const p = pred.length ? tp / pred.length : 0, r = gl.length ? tp / gl.length : 0;
  return { k, tp, pred: pred.length, gold: gl.length, p: r2(p), r: r2(r), f1: r2(p + r ? 2 * p * r / (p + r) : 0) };
};
/** 精确率 / 召回率 / F1。只比金标集里有的表；关系只算 3 次都同意的（「不确定」的等人审，不算预测） */
export function evaluate(r: Pick<GenResult, 'tables' | 'links'>, gold: Gold = GOLD): { rows: Score[]; tables: number } {
  const ent = r.tables.filter(x => x.kind === 'basic' && x.t.name in gold.types); const pk = r.tables.filter(x => x.t.name in gold.pks);
  const nm = (n: string) => r.tables.find(x => x.t.name === n)?.name.name;
  const here = new Set(ent.map(x => x.t.name)); const goldTypes = new Set(ent.map(x => gold.types[x.t.name]));
  const gl = gold.links.filter(l => { const [lhs, to] = l.split('>'); return here.has(lhs.slice(0, lhs.lastIndexOf('.'))) && goldTypes.has(to); });
  return { tables: new Set([...ent, ...pk].map(x => x.t.name)).size, rows: [
    score('类型名称', ent.map(x => x.t.name + '=' + x.name.name), ent.map(x => x.t.name + '=' + gold.types[x.t.name])),
    score('主键', pk.filter(x => x.pk.cols.length).map(x => x.t.name + '=' + x.pk.cols.join('+')), pk.map(x => x.t.name + '=' + gold.pks[x.t.name])),
    score('关系', r.links.filter(l => l.verdict === '同意' && here.has(l.from)).map(l => `${l.from}.${l.col}>${nm(l.to)}`), gl),
  ] };
}
