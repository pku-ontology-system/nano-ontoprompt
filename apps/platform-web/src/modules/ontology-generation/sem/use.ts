/* 语义层的读写：useSem() 取当前本体的语义层状态（没有就按本体管理的主干建一份），edit() 修改并保存。 */
import { useCallback, useMemo } from 'react';
import type { Onto } from '../api';
import { useOg, type OgState } from '../store';
import { initSem, mainOf, syncMaps } from './model';
import type { SemState } from './types';

/** 取（必要时建立）某个本体的语义层；本体管理主干的版本变了，就补上新的映射 */
export function semOf(d: OgState, o: Onto): SemState {
  d.sem ||= {}; const main = mainOf(d, o); const ver = d.om?.[o.id]?.ver || 1;
  const s = d.sem[o.id] ||= initSem(o, main);
  if (s.ver !== ver) syncMaps(s, main, ver);
  return s;
}
export function useSem(ontoId?: string) {
  const { state, mutate, onto } = useOg();
  const o = onto(ontoId);
  const s = useMemo(() => mainOf(state, o), [state, o]);
  const stored = state.sem?.[o.id];
  const sem = useMemo(() => stored || initSem(o, s), [stored, o, s]);
  const edit = useCallback((fn: (sem: SemState, d: OgState) => void) => mutate(d => { const x = d.ontos.find(y => y.id === o.id); if (x) fn(semOf(d, x), d); }), [mutate, o.id]);
  return { o, s, sem, edit, state };
}
