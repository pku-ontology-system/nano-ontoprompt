/* 新建向导，步骤照 Foundry：
   对象类型：1 数据源 → 2 元数据 → 3 属性（主键、标题）→ 4 动作 → 5 保存位置
   链接类型：1 关系类型（外键 / 连接表 / 中间对象）→ 2 两端资源 → 3 名称和基数 → 4 保存位置
   动作类型：1 规则 → 2 参数 → 3 名称和权限
   用 AI 起草：选表 → 大模型起草类型和关系 → 自动开分支、发提案，等人审阅。 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useApp } from '../../../context';
import { Button, Modal } from '../../../ui';
import { Icon } from './icons';
import { useOm, ops } from './ops';
import { aiActions, aiLinks, aiType, allTables, apiOfTable, BASES, camel, clone, COLORS, findTable, ICONS, linkDesc, newId, now, tName, vocabOf, type AiNote, type Base, type Card, type LinkKind, type OProp, type OType, type RuleOp, type Snap, type TypeEv } from './model';
import { featText, run, voteText } from '../ai/pipeline';
import { SimpleForm } from './ResPages';
import type { Go } from './Manager';
import type { Table } from '../data';

export type NewKind = 'types' | 'links' | 'actions' | 'shared' | 'groups' | 'ifaces' | 'vtypes' | 'ai';

export function NewDialog({ kind, onClose, go }: { kind: NewKind; onClose: () => void; go: Go }) {
  if (kind === 'types') return <TypeWizard onClose={onClose} go={go} />;
  if (kind === 'links') return <LinkWizard onClose={onClose} go={go} />;
  if (kind === 'actions') return <ActionWizard onClose={onClose} go={go} />;
  if (kind === 'ai') return <AiDraft onClose={onClose} go={go} />;
  return <SimpleForm kind={kind} id={null} onClose={onClose} />;
}

/** 向导外框：左侧步骤，右侧内容，底部上一步 / 下一步 */
function Wizard({ title, steps, step, setStep, canNext, onDone, onClose, doneText = '创建', children }: { title: string; steps: string[]; step: number; setStep: (n: number) => void; canNext: boolean; onDone: () => void; onClose: () => void; doneText?: string; children: ReactNode }) {
  const last = step === steps.length - 1;
  return <Modal title={title} onClose={onClose} wide>
    <div className="og-om-wiz">
      <ol className="og-om-steps">{steps.map((x, i) => <li key={x} className={i === step ? 'on' : i < step ? 'done' : ''}><span>{i < step ? <Icon name="Check" size={13} /> : i + 1}</span>{x}</li>)}</ol>
      <div className="og-om-wbody"><div className="og-om-wstep">第 {step + 1} 步</div><h3>{steps[step]}</h3>{children}</div>
    </div>
    <div className="actions"><Button onClick={onClose}>取消</Button><span className="grow" />{step > 0 && <Button onClick={() => setStep(step - 1)}>上一步</Button>}
      {last ? <Button primary disabled={!canNext} onClick={onDone}>{doneText}</Button> : <Button primary disabled={!canNext} onClick={() => setStep(step + 1)}>下一步</Button>}</div>
  </Modal>;
}
function SaveTo({ ai = false }: { ai?: boolean }) {
  const { b } = useOm();
  if (b) return <div className="og-om-saveto"><Icon name="GitBranch" size={16} /><div><b>保存到分支「{b.name}」</b><p className="sub">创建后先是未保存的编辑。点底部的「保存」做检查，再发提案，审阅通过后合并进主干。</p></div></div>;
  return <div className="og-om-saveto"><Icon name="ShieldCheck" size={16} /><div><b>保存到主干</b><p className="sub">创建后先是未保存的编辑。点底部的「保存」做检查后生效。{ai ? <b>这次用了 AI 生成的结果，保存时会转成提案，审阅通过才进主干。</b> : '要别人审阅的话，可以先新建分支。'}</p></div></div>;
}

const baseOf = (dtype: string): Base => /int/.test(dtype) ? '整数' : /float|double|numeric|decimal/.test(dtype) ? '小数' : /timestamp/.test(dtype) ? '日期时间' : /date/.test(dtype) ? '日期' : /bool/.test(dtype) ? '布尔' : '文本';
const propsFromTable = (t: Table): OProp[] => t.cols.map((c, i) => ({ id: 'p' + (i + 1), name: c[2].replace(/（.*$/, '') || c[0], api: camel(c[0]), base: c[4] === 'code' ? '枚举' : baseOf(c[1]), col: c[0], status: '启用', vis: i === 0 ? '突出' : '普通', desc: '', unit: '', vt: null, shared: null, method: c[4] === 'pk' ? '声明主键' : '手动', sample: c[3] }));
const guessPk = (ps: OProp[], t?: Table) => (t && ps.find(p => t.cols.find(c => c[0] === p.col)?.[4] === 'pk')) || ps.find(p => /_id$/.test(p.col || '')) || ps[0];
const guessTitle = (ps: OProp[]) => ps.find(p => /名称|姓名/.test(p.name)) || ps.find(p => p.col === 'name');

// ---------- 对象类型 ----------
function TypeWizard({ onClose, go }: { onClose: () => void; go: Go }) {
  const { s, edit } = useOm(); const tables = allTables();
  const [step, setStep] = useState(0);
  const [useDs, setUseDs] = useState(true); const [ds, setDs] = useState('');
  const [name, setName] = useState(''); const [plural, setPlural] = useState(''); const [desc, setDesc] = useState(''); const [group, setGroup] = useState(''); const [icon, setIcon] = useState('Box');
  const [props, setProps] = useState<OProp[]>([]); const [pk, setPk] = useState(''); const [title, setTitle] = useState('');
  const [acts, setActs] = useState<RuleOp[]>(['修改']); const [who, setWho] = useState('本体编辑者');
  const tb = tables.find(x => x.t.name === ds)?.t; const usedBy = tb ? s.types.find(t => t.ds === tb.name) : undefined;
  // 选了数据集：元数据自动填，每一列自动变成属性（Foundry 也是这样，人只需要选主键和标题）
  const pickDs = (n: string) => { setDs(n); setAiEv(null); const t = tables.find(x => x.t.name === n)?.t; if (!t) return; const nm = t.cn.replace(/(台账|表|清单)$/, '');
    setName(nm); setPlural(nm); setDesc(t.cn + '（' + t.name + '）'); const ps = propsFromTable(t); setProps(ps); setPk(guessPk(ps, t)?.id || ''); setTitle(guessTitle(ps)?.id || ''); };
  useEffect(() => { if (!useDs && !props.length) { setProps([{ id: 'p1', name: '编号', api: 'id', base: '文本', col: null, status: '启用', vis: '突出', desc: '', unit: '', vt: null, shared: null, method: '手动', sample: '' }]); setPk('p1'); } }, [useDs, props.length]);
  // AI 一键填写：名称、描述、主键、标题、每个属性的中文名和类型。人可以接着改
  const [aiBusy, setAiBusy] = useState(false); const [usedAi, setUsedAi] = useState(false); const [aiEv, setAiEv] = useState<TypeEv | null>(null);
  const aiFill = () => { if (!tb) return; setAiBusy(true); setUsedAi(true); setTimeout(() => { const r = aiType(tb, s); setName(r.name); setPlural(r.name); setDesc(r.desc); setProps(r.props); setPk(r.pk); setTitle(r.title); setAiEv(r.ev); setAiBusy(false); }, 500); };
  const Twin = () => usedBy ? <p className="og-om-msg warn"><Icon name="TriangleAlert" size={13} />{tb!.name} 已经用于「{usedBy.name}」。再建一个类型会是同一批对象；要加属性或改名，直接去改「{usedBy.name}」。</p> : null;
  const AiBtn = () => tb ? <><Twin /><div className="og-om-aibar"><Icon name="Sparkles" size={14} /><span>可以自己填，也可以让 AI 按表名和列注释一键填好，再改。</span><Button onClick={aiFill} disabled={aiBusy}>{aiBusy ? 'AI 填写中…' : 'AI 一键填写'}</Button></div>{aiEv && <AiEvBox ev={aiEv} />}</> : null;
  const steps = ['数据源', '元数据', '属性', '动作', '保存位置'];
  const ok = [!useDs || !!ds, !!name.trim(), !!pk && !!title && props.every(p => p.name.trim()), true, true][step];
  const done = () => {
    let id = '';
    edit(x => { id = newId(x, 'types', 't'); ops.work(x, ss => {
      const t: OType = { id, name: name.trim(), plural: plural.trim() || name.trim(), api: (tb && apiOfTable(tb.name)) || camel(name) || 'Type' + id.toUpperCase(), desc, aliases: [], group: group || null, icon, color: COLORS[ss.types.length % COLORS.length], status: '试验', vis: '普通', ds: useDs ? ds : null, pk, title, props, edits: acts.length > 0, origin: '手动' };
      t.api = /^[A-Za-z]/.test(t.api) ? t.api.replace(/^\w/, c => c.toUpperCase()) : 'Type' + id; if (ss.types.some(y => y.api === t.api)) t.api += id.toUpperCase();
      ss.types.push(t); if (group) ss.groups.find(g => g.id === group)?.types.push(id);
      acts.forEach(op => { const aid = newId(x, 'actions', 'a'); ss.actions.push({ id: aid, name: op + t.name, api: (op === '新建' ? 'create' : op === '修改' ? 'edit' : 'delete') + t.api, desc: '向导生成的标准动作', rules: [{ op, type: id }], params: op === '新建' ? props.map(p => ({ name: p.name, base: p.base })) : [{ name: t.name, base: '文本' }], who, status: '试验' }); });
    }, usedAi ? ['types:' + id] : []); x.recent = [id, ...x.recent].slice(0, 6); });
    onClose(); go('t:' + id);
  };
  return <Wizard title="新建对象类型" steps={steps} step={step} setStep={setStep} canNext={ok} onDone={done} onClose={onClose}>
    {step === 0 && <div className="og-om-form">
      <div className="og-om-choice">
        <button type="button" className={useDs ? 'on' : ''} onClick={() => setUseDs(true)}><Icon name="Table2" size={18} /><b>用已有的数据集</b><small>选一张表，每一行是一个对象</small></button>
        <button type="button" className={!useDs ? 'on' : ''} onClick={() => { setUseDs(false); setDs(''); setProps([]); }}><Icon name="PenLine" size={18} /><b>先不选数据集</b><small>属性全部由用户或动作填写</small></button>
      </div>
      {useDs && <div className="og-om-tables" role="listbox" aria-label="选数据表">{tables.map(x => { const usedBy = s.types.find(t => t.ds === x.t.name); return <button key={x.src + x.t.name} type="button" role="option" aria-selected={ds === x.t.name} className={ds === x.t.name ? 'on' : ''} onClick={() => pickDs(x.t.name)}>
        <Icon name="Table2" size={14} /><code>{x.t.name}</code><span>{x.t.cn}</span><span className="grow" /><small>{x.src} · {x.t.cols.length} 列{usedBy ? ' · 已用于「' + usedBy.name + '」' : ''}</small></button>; })}</div>}
      {useDs && <Twin />}
    </div>}
    {step === 1 && <div className="og-om-form">
      <AiBtn />
      <div className="og-om-two"><label>名称<input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="如 设备" /></label><label>复数名<input value={plural} onChange={e => setPlural(e.target.value)} placeholder="如 设备" /></label></div>
      <label>描述<textarea rows={2} value={desc} onChange={e => setDesc(e.target.value)} /></label>
      <label>分组<select value={group} onChange={e => setGroup(e.target.value)}><option value="">（不分组）</option>{s.groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
      <div>图标<div className="og-om-icons">{ICONS.map(i => <button key={i} type="button" aria-label={i} aria-pressed={icon === i} className={icon === i ? 'on' : ''} onClick={() => setIcon(i)}><Icon name={i} size={15} /></button>)}</div></div>
    </div>}
    {step === 2 && <div className="og-om-form">
      <AiBtn />
      <div className="og-om-two"><label>主键<small>能唯一认出一个对象的列</small><select value={pk} onChange={e => setPk(e.target.value)}><option value="">（选一个）</option>{props.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label>标题<small>页面上显示对象用的名字</small><select value={title} onChange={e => setTitle(e.target.value)}><option value="">（选一个）</option>{props.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label></div>
      <table className="og-om-table og-om-wtable"><thead><tr><th>来源</th><th>属性</th><th>类型</th><th /></tr></thead><tbody>{props.map((p, i) => <tr key={p.id} className="static">
        <td>{p.col ? <code>{p.col}</code> : <span className="sub">用户或动作填写</span>}</td>
        <td><input aria-label="属性名称" value={p.name} onChange={e => setProps(props.map((q, j) => j === i ? { ...q, name: e.target.value } : q))} />{pk === p.id && <em className="og-om-tag pk">主键</em>}{title === p.id && <em className="og-om-tag tt">标题</em>}</td>
        <td><select aria-label="基础类型" value={p.base} onChange={e => setProps(props.map((q, j) => j === i ? { ...q, base: e.target.value as Base } : q))}>{BASES.map(b => <option key={b}>{b}</option>)}</select></td>
        <td><button type="button" className="og-om-x" aria-label={'去掉 ' + p.name} disabled={p.id === pk} onClick={() => setProps(props.filter(q => q.id !== p.id))}><Icon name="X" size={14} /></button></td></tr>)}</tbody></table>
      <button type="button" className="og-om-link" onClick={() => { let n = props.length + 1; while (props.some(p => p.id === 'p' + n)) n++; setProps([...props, { id: 'p' + n, name: '新属性', api: 'newProperty' + n, base: '文本', col: null, status: '试验', vis: '普通', desc: '', unit: '', vt: null, shared: null, method: '手动', sample: '' }]); }}>+ 加一个属性</button>
      {tb && <p className="sub">主键不要用行号或随机数，否则每次同步主键都会变。</p>}
    </div>}
    {step === 3 && <div className="og-om-form">
      <p className="sub">可以顺便生成一组标准动作，让用户直接新建、修改、删除这类对象。以后也能再加。</p>
      {(['新建', '修改', '删除'] as RuleOp[]).map(op => <label key={op} className="og-om-check"><input type="checkbox" checked={acts.includes(op)} onChange={e => setActs(e.target.checked ? [...acts, op] : acts.filter(a => a !== op))} />{op}「{name || '对象'}」</label>)}
      <label>谁能执行<input value={who} onChange={e => setWho(e.target.value)} /></label>
    </div>}
    {step === 4 && <SaveTo ai={usedAi} />}
  </Wizard>;
}

// ---------- 链接类型 ----------
function LinkWizard({ onClose, go }: { onClose: () => void; go: Go }) {
  const app = useApp(); const { s, edit } = useOm(); const pre = (app.params.get('om') || '').startsWith('t:') ? (app.params.get('om') || '').slice(2) : '';
  const [step, setStep] = useState(0); const [kind, setKind] = useState<LinkKind>('外键');
  const [a, setA] = useState(pre); const [b, setB] = useState(''); const [fk, setFk] = useState(''); const [join, setJoin] = useState(''); const [via, setVia] = useState('');
  const [aName, setAName] = useState(''); const [bName, setBName] = useState(''); const [card, setCard] = useState<Card>('多对一');
  const A = s.types.find(t => t.id === a); const B = s.types.find(t => t.id === b);
  const hints = aiLinks(s).filter(h => !pre || h.a === pre || h.b === pre);
  const steps = ['关系类型', '两端的对象类型', '名称', '保存位置'];
  const ok = [true, !!a && !!b && (kind !== '外键' || !!fk) && (kind !== '连接表' || !!join) && (kind !== '中间对象' || !!via), !!aName.trim() && !!bName.trim(), true][step];
  const KINDS: [LinkKind, string, string][] = [['外键', '外键', '一对一、多对一：一端的属性等于另一端的主键'], ['连接表', '连接表', '多对多：一张表里同时有两端的主键'], ['中间对象', '中间对象', '关系本身有属性，比如“分配”有开始时间']];
  const fromHint = hints.find(h => h.a === a && h.b === b && h.fk === fk);
  const done = () => { let id = ''; edit(x => { id = newId(x, 'links', 'l'); ops.work(x, ss => { ss.links.push({ id, kind, a, b, aName: aName.trim(), bName: bName.trim(), card: kind === '连接表' ? '多对多' : card, fk: kind === '外键' ? fk : null, join: kind === '连接表' ? join : null, via: kind === '中间对象' ? via : null, status: '试验', method: fromHint ? 'AI 推荐，人工确认' : '手动', conf: fromHint?.conf ?? null, desc: fromHint ? linkDesc(fromHint) : '' }); }, fromHint ? ['links:' + id] : []); }); onClose(); go('l:' + id); };
  return <Wizard title="新建链接类型" steps={steps} step={step} setStep={setStep} canNext={ok} onDone={done} onClose={onClose}>
    {step === 0 && <div className="og-om-form">
      <AiHints title="AI 推荐的关系" empty="AI 没有找到新的关系。可以在下面自己选。" items={hints.map(h => ({ key: h.a + h.b + h.fk, main: `${tName(s, h.a)} → ${h.aName} → ${tName(s, h.b)}`, sub: `${h.why} · 置信度 ${h.conf}`, flag: h.unsure, ev: [featText(h.ev), voteText(h.ev)], use: () => { setKind('外键'); setA(h.a); setB(h.b); setFk(h.fk); setAName(h.aName); setBName(h.bName); setStep(2); } }))}
        all={hints.length > 1 ? () => { edit(x => { const keys: string[] = []; ops.work(x, ss => { hints.forEach(h => { const id = newId(x, 'links', 'l'); keys.push('links:' + id); ss.links.push({ id, kind: '外键', a: h.a, b: h.b, aName: h.aName, bName: h.bName, card: '多对一', fk: h.fk, join: null, via: null, status: '试验', method: 'AI 推荐', conf: h.conf, desc: linkDesc(h) }); }); }, keys); }); onClose(); go('links'); } : undefined} />
      <div className="og-om-sub">或者自己选关系类型</div>
      <div className="og-om-choice col">{KINDS.map(([k, n, d]) => <button key={k} type="button" className={kind === k ? 'on' : ''} onClick={() => setKind(k)}><b>{n}</b><small>{d}</small></button>)}</div></div>}
    {step === 1 && <div className="og-om-form">
      <div className="og-om-two"><label>起点<select value={a} onChange={e => { setA(e.target.value); setFk(''); }}><option value="">（选）</option>{s.types.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
        <label>终点<select value={b} onChange={e => setB(e.target.value)}><option value="">（选）</option>{s.types.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label></div>
      {kind === '外键' && A && B && <label>{A.name} 上哪个属性等于「{B.name}」的主键（{B.props.find(p => p.id === B.pk)?.name}）<select value={fk} onChange={e => setFk(e.target.value)}><option value="">（选）</option>{A.props.map(p => <option key={p.id} value={p.id}>{p.name}{p.col ? ' · ' + p.col : ''}</option>)}</select></label>}
      {kind === '连接表' && <label>连接表<select value={join} onChange={e => setJoin(e.target.value)}><option value="">（选一张含两端主键的表）</option>{allTables().map(x => <option key={x.t.name} value={x.t.name}>{x.t.name} · {x.t.cn}</option>)}</select></label>}
      {kind === '中间对象' && <label>中间的对象类型<select value={via} onChange={e => setVia(e.target.value)}><option value="">（选）</option>{s.types.filter(t => t.id !== a && t.id !== b).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
    </div>}
    {step === 2 && <div className="og-om-form">
      <p className="sub">两个方向各起一个名字，比如「设备 → 属于 → 产线」和「产线 → 包含 → 设备」。</p>
      <div className="og-om-two"><label>{tName(s, a)} → {tName(s, b)}<input autoFocus value={aName} onChange={e => setAName(e.target.value)} placeholder="如 属于" /></label><label>{tName(s, b)} → {tName(s, a)}<input value={bName} onChange={e => setBName(e.target.value)} placeholder="如 包含" /></label></div>
      {kind === '外键' && <label>基数<select value={card} onChange={e => setCard(e.target.value as Card)}><option>多对一</option><option>一对一</option></select></label>}
    </div>}
    {step === 3 && <SaveTo ai={!!fromHint} />}
  </Wizard>;
}

// ---------- 动作类型 ----------
function ActionWizard({ onClose, go }: { onClose: () => void; go: Go }) {
  const app = useApp(); const { s, edit } = useOm(); const pre = (app.params.get('om') || '').startsWith('t:') ? (app.params.get('om') || '').slice(2) : (s.types[0]?.id || '');
  const [step, setStep] = useState(0); const [rules, setRules] = useState<{ op: RuleOp; type: string }[]>([{ op: '修改', type: pre }]);
  const [params, setParams] = useState<{ name: string; base: Base }[]>([]); const [name, setName] = useState(''); const [desc, setDesc] = useState(''); const [who, setWho] = useState('本体编辑者'); const [usedAi, setUsedAi] = useState(false);
  const autoParams = (rs: typeof rules) => rs.flatMap(r => { const t = s.types.find(x => x.id === r.type); if (!t) return []; return r.op === '新建' ? t.props.filter(p => p.id !== t.pk).map(p => ({ name: p.name, base: p.base })) : [{ name: t.name, base: '文本' as Base }]; });
  const steps = ['规则', '参数', '名称和权限'];
  const ok = [rules.length > 0 && rules.every(r => r.type), params.every(p => p.name.trim()), !!name.trim()][step];
  const next = (n: number) => { if (step === 0 && n === 1 && !params.length) setParams(autoParams(rules)); if (n === 2 && !name) { const r = rules[0]; setName(r.op + tName(s, r.type)); } setStep(n); };
  const done = () => { let id = ''; edit(x => { id = newId(x, 'actions', 'a'); ops.work(x, ss => { ss.actions.push({ id, name: name.trim(), api: 'action' + id.toUpperCase(), desc, rules, params, who, status: '试验' }); }, usedAi ? ['actions:' + id] : []); }); onClose(); go('a:' + id); };
  return <Wizard title="新建动作类型" steps={steps} step={step} setStep={next} canNext={ok} onDone={done} onClose={onClose}>
    {step === 0 && <div className="og-om-form">
      <AiHints title={'AI 推荐的动作' + (pre ? '（' + tName(s, pre) + '）' : '')} empty="AI 没有新的推荐。" items={aiActions(s, rules[0]?.type || pre).map(h => ({ key: h.name, main: h.name, sub: h.desc + ' · 参数：' + h.params.map(x => x.name).join('、'), use: () => { setRules(h.rules); setParams(h.params); setName(h.name); setDesc(h.desc); setUsedAi(true); setStep(2); } }))} />
      <div className="og-om-sub">或者自己写规则</div><p className="sub">规则说明这个动作会改哪些对象：修改、新建还是删除。</p>
      {rules.map((r, i) => <div key={i} className="og-om-row"><select aria-label="操作" value={r.op} onChange={e => setRules(rules.map((q, j) => j === i ? { ...q, op: e.target.value as RuleOp } : q))}>{['修改', '新建', '删除'].map(o => <option key={o}>{o}</option>)}</select>
        <select aria-label="对象类型" value={r.type} onChange={e => setRules(rules.map((q, j) => j === i ? { ...q, type: e.target.value } : q))}><option value="">（选）</option>{s.types.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
        <button type="button" className="og-om-x" aria-label="删除这条规则" onClick={() => setRules(rules.filter((_, j) => j !== i))}><Icon name="X" size={14} /></button></div>)}
      <button type="button" className="og-om-link" onClick={() => setRules([...rules, { op: '新建', type: '' }])}>+ 加一条规则</button></div>}
    {step === 1 && <div className="og-om-form"><p className="sub">执行动作时用户要填的东西，已按规则自动列出。</p>
      {params.map((p, i) => <div key={i} className="og-om-row"><input aria-label="参数名" value={p.name} onChange={e => setParams(params.map((q, j) => j === i ? { ...q, name: e.target.value } : q))} /><select aria-label="参数类型" value={p.base} onChange={e => setParams(params.map((q, j) => j === i ? { ...q, base: e.target.value as Base } : q))}>{BASES.map(b => <option key={b}>{b}</option>)}</select>
        <button type="button" className="og-om-x" aria-label="删除这个参数" onClick={() => setParams(params.filter((_, j) => j !== i))}><Icon name="X" size={14} /></button></div>)}
      <button type="button" className="og-om-link" onClick={() => setParams([...params, { name: '', base: '文本' }])}>+ 加一个参数</button></div>}
    {step === 2 && <div className="og-om-form"><label>名称<input autoFocus value={name} onChange={e => setName(e.target.value)} /></label><label>描述<textarea rows={2} value={desc} onChange={e => setDesc(e.target.value)} /></label><label>谁能执行<input value={who} onChange={e => setWho(e.target.value)} /></label><SaveTo ai={usedAi} /></div>}
  </Wizard>;
}

// ---------- 用 AI 起草 ----------
const AI_STEPS = ['读取表结构，做列画像', '识别主键和标题', '大模型起草中文名称（先沿用已有叫法）', '外键打分，过 0.4 的问大模型 3 次', '按外键顺序逐表起草，再校验', '开分支并发提案'];
function AiDraft({ onClose, go }: { onClose: () => void; go: Go }) {
  const { s, edit } = useOm(); const tables = allTables();
  // 默认只选还没有对应类型的表：表已经建成类型（或对应的业务概念已经有类型）的不重复起草
  const unused = tables.filter(x => !s.types.some(t => t.ds === x.t.name));
  const fresh = unused.filter(x => !x.t.to.some(k => s.types.some(t => t.id === k)));
  const free = fresh.length ? fresh : unused.slice(0, 2);
  const [sel, setSel] = useState<string[]>(free.slice(0, 3).map(x => x.t.name)); const [run0, setRun] = useState(-1);
  // 已有类型背后的表也放进流水线：新表才能连到已有类型。主键用本体里选的列；只有选中的表起草新类型和外键
  const R = useMemo(() => {
    const known = new Map(s.types.flatMap(t => { const tb = findTable(t.ds); const col = t.props.find(p => p.id === t.pk)?.col; return tb && col ? [[tb.name, col] as const] : []; }));
    const ts = [...new Map([...allTables().filter(y => sel.includes(y.t.name)).map(y => y.t), ...s.types.flatMap(t => findTable(t.ds) || [])].map(t => [t.name, t])).values()];
    const r = run(ts, { kindOf: () => 'basic', from: t => sel.includes(t.name), pkOf: t => known.get(t.name), vocab: vocabOf(s) });
    return { ...r, order: r.order.filter(n => sel.includes(n)) };
  }, [sel, s]);
  useEffect(() => { if (run0 < 0 || run0 >= AI_STEPS.length) return; const t = setTimeout(() => setRun(run0 + 1), 450); return () => clearTimeout(t); }, [run0]);
  useEffect(() => {
    if (run0 !== AI_STEPS.length) return;
    let bid = '';
    edit(x => {
      const b = ops.branch(x, 'AI 起草 · ' + now().slice(6), true); bid = b.id;
      const ids: Record<string, string> = {}; const note: AiNote = { order: R.order, ev: {}, issues: R.issues.filter(i => i.level !== 'info').map(i => i.text) };
      const add = (ss: Snap) => {
        // 按外键顺序逐表起草：被引用的表先起，后面的表指向的类型已经在了
        R.order.forEach((n, i) => { const t = findTable(n)!; const id = newId(x, 'types', 't'); ids[n] = id; const a = aiType(t, ss);
          let api = (apiOfTable(t.name) || 'Type' + id).replace(/^\w/, c => c.toUpperCase()); while (ss.types.some(y => y.api === api)) api += '2';
          // 故意保留 AI 的判断，要人在审阅时核对主键、标题和名称
          ss.types.push({ id, name: a.name, plural: a.name, api, desc: `大模型根据表名、列注释和样本起草：${t.cn}`, aliases: [t.name], group: null, icon: ICONS[0], color: COLORS[(ss.types.length + 3) % COLORS.length], status: '试验', vis: '普通', ds: t.name, pk: a.pk, title: a.title, props: a.props, edits: false, origin: 'AI 起草', checked: false });
          note.ev['types:' + id] = [`第 ${i + 1} 个起草（${t.name}）`, '名称：' + a.ev.name, '主键：' + a.ev.pk, '标题候选：' + a.ev.title.join('；'), '属性名来源：' + a.ev.props, ...a.ev.warn]; });
        R.links.forEach(c => {
          const A = ss.types.find(y => y.id === ids[c.from]); const B = ids[c.to] ? ss.types.find(y => y.id === ids[c.to]) : ss.types.find(y => y.ds === c.to);
          const fk = A?.props.find(p => p.col === c.col)?.id || null; if (!A || !B || A.id === B.id || ss.links.some(l => l.a === A.id && l.b === B.id && l.fk === fk)) return;
          const id = newId(x, 'links', 'l'); const nm = A.props.find(p => p.id === fk)?.name.replace(/(编号|编码)$/, '') || '关联';
          ss.links.push({ id, kind: '外键', a: A.id, b: B.id, aName: nm, bName: A.name, card: '多对一', fk, join: null, via: null, status: '试验', method: c.declared ? '声明外键' : '推断', conf: c.declared ? null : c.conf, desc: `${c.from}.${c.col} → ${c.to}.${c.toCol}；${featText(c)}；${voteText(c)}` });
          note.ev['links:' + id] = [featText(c), voteText(c), ...(c.votes?.notes || []), ...(c.verdict === '不确定' ? ['3 次判断不一致：需要人看'] : [])];
        });
      };
      // 起草结果直接算作已保存的内容，进入提案等人审阅
      add(b.work); b.snap = clone(b.work);
      ops.propose(x, 'AI 起草：' + R.order.map(n => findTable(n)?.cn || n).join('、'), `大模型起草的对象类型和关系，按外键顺序逐表起草：${R.order.join(' → ')}。请逐个核对主键、标题和名称，确认后再批准。`, ['卢悦阳', '张捷']);
      if (b.prop) b.prop.ai = note;
    });
    onClose(); go('p:' + bid);
  }, [run0]);
  return <Modal title="用 AI 起草本体" onClose={onClose} wide>
    {run0 < 0 ? <div className="og-om-form">
      <p className="sub">选几张表，大模型起草对象类型、属性和关系。起草结果放在一个新分支上并自动发提案，<b>人逐个核对主键、标题、名称并批准后，才会合并进主干</b>。</p>
      <div className="og-om-tables" role="listbox" aria-label="选表" aria-multiselectable="true">{tables.map(x => { const used = s.types.find(t => t.ds === x.t.name); const on = sel.includes(x.t.name); return <button key={x.src + x.t.name} type="button" role="option" aria-selected={on} className={on ? 'on' : ''} disabled={!!used} onClick={() => setSel(on ? sel.filter(y => y !== x.t.name) : [...sel, x.t.name])}>
        <Icon name={on ? 'SquareCheck' : 'Square'} size={15} /><code>{x.t.name}</code><span>{x.t.cn}</span><span className="grow" /><small>{x.src}{used ? ' · 已是「' + used.name + '」' : ''}</small></button>; })}</div>
      {R.order.length > 0 && <p className="og-om-order"><Icon name="ArrowRight" size={13} />起草顺序（按外键，被引用的表先起草）：{R.order.join(' → ')}</p>}
    </div> : <><ol className="og-om-run">{AI_STEPS.map((x, i) => <li key={x} className={i < run0 ? 'done' : i === run0 ? 'on' : ''}><Icon name={i < run0 ? 'CircleCheck' : i === run0 ? 'LoaderCircle' : 'Circle'} size={15} />{x}</li>)}</ol>
      <p className="og-om-order"><Icon name="ArrowRight" size={13} />起草顺序：{R.order.join(' → ')}</p></>}
    <div className="actions"><Button onClick={onClose} disabled={run0 >= 0}>取消</Button><span className="grow" /><Button primary disabled={!sel.length || run0 >= 0} onClick={() => setRun(0)}>开始起草（{sel.length} 张表）</Button></div>
  </Modal>;
}

/** AI 一键填写的依据：主键为什么是它、标题候选、名称从哪来 */
function AiEvBox({ ev }: { ev: TypeEv }) {
  return <div className="og-om-aiev" role="note" aria-label="AI 填写的依据"><b><Icon name="ListChecks" size={13} />AI 的依据</b>
    <dl><dt>名称</dt><dd>{ev.name}</dd><dt>主键</dt><dd>{ev.pk}</dd><dt>标题候选</dt><dd>{ev.title.join('；')}</dd><dt>属性名</dt><dd>{ev.props}</dd></dl>
    {ev.warn.map(w => <p key={w} className="og-om-msg warn"><Icon name="TriangleAlert" size={13} />{w}</p>)}</div>;
}

/** AI 推荐列表：每条可以“采用后修改”，也可以全部采用 */
function AiHints({ title, empty, items, all }: { title: string; empty: string; items: { key: string; main: string; sub: string; flag?: boolean; ev?: string[]; use: () => void }[]; all?: () => void }) {
  return <div className="og-om-hints"><div className="og-om-hints-h"><Icon name="Sparkles" size={14} /><b>{title}</b><em>{items.length}</em><span className="grow" />{all && <Button onClick={all}>全部采用（试验状态）</Button>}</div>
    {items.length ? <ul>{items.map(h => <li key={h.key} className={h.flag ? 'unsure' : ''}><div><b>{h.main}{h.flag && <em className="og-om-flag">需要人看</em>}</b><small>{h.sub}</small>{h.ev?.map(e => <small key={e} className="og-om-evl">{e}</small>)}</div><Button onClick={h.use}>采用后修改</Button></li>)}</ul> : <p className="sub">{empty}</p>}</div>;
}
