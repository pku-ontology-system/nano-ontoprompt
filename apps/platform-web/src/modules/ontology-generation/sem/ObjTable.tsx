/* 语义层页面里的对象表格：按映射建出的对象，带 ✎ 的值来自编辑记录。 */
import { useSem } from './use';
import type { Obj } from './model';

export function ObjTable({ t, rows, extra }: { t: string; rows: Obj[]; extra?: string[] }) {
  const { s, sem } = useSem(); const type = s.types.find(x => x.id === t); const m = sem.maps.find(x => x.t === t);
  if (!type) return null; const cols: [string, string][] = [...type.props.slice(0, 6).map(p => [p.id, p.name] as [string, string]), ...(m?.derived || []).map(d => [d.prop, d.name || d.prop] as [string, string]), ...(extra || []).map(x => [x, x] as [string, string])];
  return <div className="og-sem-scroll"><table className="og-om-table og-sem-objs"><thead><tr>{cols.map(([k, n]) => <th key={k}>{n}</th>)}</tr></thead>
    <tbody>{rows.map(r => <tr key={r.id} className="static">{cols.map(([k]) => <td key={k} className={r.edited[k] ? 'edited' : ''} title={r.edited[k] ? `${r.edited[k].who} ${r.edited[k].at} 通过「${r.edited[k].action}」改的；源数据是 ${r.edited[k].from || '空'}` : undefined}>{r.v[k] ?? ''}{r.edited[k] && ' ✎'}</td>)}</tr>)}
      {!rows.length && <tr className="static"><td colSpan={cols.length} className="sub">没有对象</td></tr>}</tbody></table></div>;
}

