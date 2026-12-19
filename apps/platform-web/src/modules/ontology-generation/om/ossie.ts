/* 导出为 Apache Ossie 的三份 YAML：语义模型（数据集和字段）、本体（概念和关系）、映射（概念 ← 字段表达式）。
   NVIDIA Auto Ontology 用 Ossie YAML 导入导出模型定义，所以导出的文件可以直接拿去给它用；别的支持 Ossie 的工具也能读。
   格式照 apache/ossie 的 examples（people.semantic_model.yaml、people.ontology.yaml、people.mapping.yaml，版本 0.3.0.dev0）。 */
import type { Onto } from '../api';
import { tableByName } from '../sem/model';
import type { Base, OLink, OProp, OType, Snap } from './model';

const VER = '0.3.0.dev0';
const DT: Record<Base, string> = { 文本: 'String', 整数: 'Integer', 小数: 'Decimal', 布尔: 'Boolean', 日期: 'Date', 日期时间: 'DateTime', 枚举: 'String', 时间序列: 'String', 时长: 'String' };
const q = (s: string) => JSON.stringify(s);
const up = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const ident = (s: string) => s.replace(/[^A-Za-z0-9_]/g, '_').replace(/^(\d)/, '_$1') || 'x';
const slug0 = (s: string) => ident(s.replace(/\s+/g, '_')).toLowerCase();
/** 文件和模型名要用英文：本体名没有英文字母时用编号 */
const nameOf = (o: Onto) => /[a-z]/.test(slug0(o.name)) ? slug0(o.name).replace(/_+/g, '_') : 'ontology_' + slug0(o.id);
/** 表名去掉库名前缀，作数据集名 */
const ds = (table: string) => ident(table.split('.').pop() || table).toUpperCase();
const pkProp = (t: OType) => t.props.find(p => p.id === t.pk);
const valueType = (t: OType, p: OProp) => up(t.api) + up(ident(p.api));
const mapped = (t: OType) => !!t.ds && !!pkProp(t)?.col;

/** 链接在起点类型上的关系名：英文、在类型内不重名 */
function linkNames(s: Snap): Map<string, string> {
  const out = new Map<string, string>(); const used = new Map<string, Set<string>>();
  s.links.forEach(l => { const A = s.types.find(t => t.id === l.a), B = s.types.find(t => t.id === l.b); if (!A || !B) return;
    const set = used.get(A.id) || new Set(A.props.map(p => ident(p.api))); let n = 'to' + up(ident(B.api)); let i = 2; while (set.has(n)) n = 'to' + up(ident(B.api)) + i++;
    set.add(n); used.set(A.id, set); out.set(l.id, n); });
  return out;
}

export function semanticModel(o: Onto, s: Snap): string {
  const L = [`version: ${q(VER)}`, `name: ${nameOf(o)}_datahub`, `description: ${q(o.name + ' 用到的数据中台表')}`, 'datasets:'];
  const tables = [...new Set(s.types.filter(mapped).map(t => t.ds!))];
  tables.forEach(name => { const tb = tableByName(name); const ts = s.types.filter(t => t.ds === name);
    const pk = pkProp(ts[0])?.col || tb?.cols.find(c => c[4] === 'pk')?.[0] || '';
    const cols = tb ? tb.cols.map(c => ({ name: c[0], desc: c[2], dt: /int/.test(c[1]) ? 'Integer' : /decimal|double|float|numeric/.test(c[1]) ? 'Decimal' : /timestamp|datetime/.test(c[1]) ? 'DateTime' : /date/.test(c[1]) ? 'Date' : /bool/.test(c[1]) ? 'Boolean' : 'String' }))
      : ts.flatMap(t => t.props.filter(p => p.col).map(p => ({ name: p.col!, desc: p.name, dt: DT[p.base] })));
    L.push(`  - name: ${ds(name)}`, `    description: ${q(tb?.cn || ts.map(t => t.name).join('、'))}`, `    source: ${q(name)}`, `    primary_key: [ ${pk.toUpperCase()} ]`, '    fields:');
    cols.forEach(c => L.push(`      - name: ${c.name.toUpperCase()}`, `        description: ${q(c.desc)}`, '        expression:', `          sql: ${c.name}`, `        datatype: ${c.dt}`)); });
  return L.join('\n') + '\n';
}

export function ontology(o: Onto, s: Snap): string {
  const ln = linkNames(s);
  const L = [`version: ${q(VER)}`, `name: ${nameOf(o)}`, `description: ${q(o.name)}`, '', 'concepts:', '', '  # ---- 值类型：每个属性一个 ----'];
  s.types.forEach(t => t.props.forEach(p => { L.push(`  - name: ${valueType(t, p)}`, '    type: ValueType', `    description: ${q(t.name + '.' + p.name + (p.desc ? '：' + p.desc : ''))}`, `    extends: [ ${DT[p.base]} ]`);
    const opts = p.base === '枚举' ? (p.sample || '').split(/\s*\/\s*/).filter(Boolean) : [];
    if (opts.length > 1) L.push('    requires:', `      - ${q(opts.map(x => `${valueType(t, p)} == '${x}'`).join(' OR '))}`); }));
  L.push('', '  # ---- 实体类型 ----');
  s.types.forEach(t => { const pk = pkProp(t); if (!pk) return;
    L.push(`  - name: ${up(ident(t.api))}`, '    type: EntityType', `    description: ${q(t.name + (t.desc ? '：' + t.desc : ''))}`, `    identify_by: [ ${ident(pk.api)} ]`, '    relationships:');
    t.props.forEach(p => L.push(`      - name: ${ident(p.api)}`, `        description: ${q(p.name)}`, '        roles:', `          - concept: ${valueType(t, p)}`, `        multiplicity: ${p.id === t.pk ? 'OneToOne' : 'ManyToOne'}`, '        verbalizes:', `          - ${q(`{${up(ident(t.api))}} ${p.id === t.pk ? 'is identified by' : 'has'} {${valueType(t, p)}}`)}`));
    s.links.filter(l => l.a === t.id).forEach((l: OLink) => { const B = s.types.find(x => x.id === l.b); if (!B) return;
      L.push(`      - name: ${ln.get(l.id)}`, `        description: ${q(`${t.name} ${l.aName} ${B.name}`)}`, '        roles:', `          - concept: ${up(ident(B.api))}`, `        multiplicity: ${l.card === '多对多' ? 'ManyToMany' : l.card === '一对一' ? 'OneToOne' : 'ManyToOne'}`,
        '        verbalizes:', `          - ${q(`{${up(ident(t.api))}} ${l.aName} {${up(ident(B.api))}}`)}`, `          - ${q(`{${up(ident(B.api))}} ${l.bName} {${up(ident(t.api))}}`)}`); }); });
  return L.join('\n') + '\n';
}

export function mapping(o: Onto, s: Snap): string {
  const ln = linkNames(s); const name = nameOf(o);
  const L = [`version: ${q(VER)}`, `name: ${name}_mapping`, `description: ${q('把数据中台的表映射到「' + o.name + '」')}`, 'ontology_ref:', `  name: ${name}`, `  iri: ./${name}.ontology.yaml`, 'semantic_model_ref:', `  name: ${name}_datahub`, `  iri: ./${name}.semantic_model.yaml`, 'concept_mappings:'];
  s.types.filter(mapped).forEach(t => { const pk = pkProp(t)!; const D = ds(t.ds!); const ref = (pad: string, expr: string) => [`${pad}referent_mappings:`, `${pad}  - relationship: ${ident(pk.api)}`, `${pad}    expression: ${q(expr)}`];
    L.push('', `  - concept: ${up(ident(t.api))}`, '    object_mappings:', '      - ' + ref('', `${D}.${pk.col!.toUpperCase()}`).join('\n        ').trimStart());
    const kids: string[] = [];
    t.props.filter(p => p.col && p.id !== t.pk && tableByName(t.ds!)?.cols.some(c => c[0] === p.col)).forEach(p => kids.push(`          - relationship: ${ident(p.api)}`, '            object_mapping:', `              concept: ${valueType(t, p)}`, `              expression: ${q(`${D}.${p.col!.toUpperCase()}`)}`));
    s.links.filter(l => l.a === t.id).forEach(l => { const B = s.types.find(x => x.id === l.b); const bpk = B && pkProp(B); if (!B || !bpk) return;
      // 外键列：属性上记的列，或表里标了指向对方表的外键，或和对方主键同名的列（和语义层建链接映射的规则一样）
      const tb = tableByName(t.ds!); const col = t.props.find(p => p.id === l.fk)?.col || tb?.cols.find(c => c[4] === 'fk:' + B.ds)?.[0] || (tb?.cols.some(c => c[0] === bpk.col) ? bpk.col : null);
      const fk = col ? { col } : null; if (!fk) return;
      kids.push(`          - relationship: ${ln.get(l.id)}`, '            object_mapping:', `              concept: ${up(ident(B.api))}`, '              referent_mappings:', `                - relationship: ${ident(bpk.api)}`, `                  expression: ${q(`${D}.${fk.col.toUpperCase()}`)}`); });
    if (kids.length) L.push('    link_mappings:', '      - object_mapping:', ...ref('          ', `${D}.${pk.col!.toUpperCase()}`), '        children:', ...kids); });
  return L.join('\n') + '\n';
}

/** 三份文件：文件名 → 内容 */
export function ossieFiles(o: Onto, s: Snap): [string, string][] {
  const n = nameOf(o);
  return [[`${n}.semantic_model.yaml`, semanticModel(o, s)], [`${n}.ontology.yaml`, ontology(o, s)], [`${n}.mapping.yaml`, mapping(o, s)]];
}
