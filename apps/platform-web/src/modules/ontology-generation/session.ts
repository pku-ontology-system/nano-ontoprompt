/* 当前标签页内记住的界面状态：筛选条件、勾选、选中项。
   从别的工具「返回来源」或刷新后恢复；关闭标签页就清掉。只放界面状态，不放业务数据。 */
import { useCallback, useState } from 'react';

const read = <T,>(key: string, init: T): T => { try { const v = sessionStorage.getItem(key); return v === null ? init : JSON.parse(v) as T; } catch { return init; } };
const write = (key: string, v: unknown) => { try { sessionStorage.setItem(key, JSON.stringify(v)); } catch { /* 记不住也不影响使用 */ } };

/** 用法同 useState。key 变化时换成新键里记住的值 */
export function useSession<T>(name: string, init: T): [T, (v: T | ((p: T) => T)) => void] {
  const key = 'og:' + name;
  const [box, setBox] = useState(() => ({ key, v: read(key, init) }));
  let cur = box;
  if (box.key !== key) { cur = { key, v: read(key, init) }; setBox(cur); }
  const set = useCallback((v: T | ((p: T) => T)) => setBox(b => {
    const prev = b.key === key ? b.v : read(key, init);
    const next = typeof v === 'function' ? (v as (p: T) => T)(prev) : v;
    write(key, next); return { key, v: next };
  }), [key]);
  return [cur.v, set];
}
