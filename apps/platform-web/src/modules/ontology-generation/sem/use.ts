/* 语义层的读写：useSem() 取当前本体的语义层状态（没有就按本体管理的主干建一份），edit() 修改并保存。 */
import { useCallback, useMemo } from 'react';
import type { Onto } from '../api';
import { useOg, type OgState } from '../store';
import { breakingSteps, initSem, mainOf, stamp, syncMaps } from './model';
import { appsOf, countByKind, downstream, impactGraph, recordVersion, semverOf } from './innov';
import type { SemState } from './types';

/** 取（必要时建立）某个本体的语义层；本体管理主干的版本变了，就补上新的映射 */
export function semOf(d: OgState, o: Onto): SemState {
  d.sem ||= {}; const main = mainOf(d, o); const ver = d.om?.[o.id]?.ver || 1;
  const s = d.sem[o.id] ||= { ...initSem(o, main), ver, last: structuredClone(main) };
  if (s.ver !== ver) {
    // 本体管理保存或合并了：破坏性改动生成迁移单（照 Foundry：先出新版本，选好怎么处理编辑再切换）
    const steps = s.last ? breakingSteps(s.last, main, s) : [];
    // 版本号按改动自动定（主 / 次 / 修订），波及面从影响图上算
    const rec = s.last ? recordVersion(s, s.last, main, ver) : null;
    const hit = s.last ? countByKind(downstream(impactGraph(s.last, s, appsOf(d.ws.apps, o.id)), semverOf(s.last, main).starts)).map(([k, n]) => `${n} 个${k}`) : [];
    if (steps.length) s.migs.unshift({ id: 'm' + s.seq++, at: stamp(), table: main.types.find(t => steps[0].target.startsWith(t.name))?.ds || '', title: `本体 v${ver} 的破坏性改动：${steps.map(x => x.op + ' ' + x.target).join('，')}`, steps, state: '待试运行',
      log: [`${stamp()} 本体管理主干升到 v${ver}${rec ? `（${rec.semver}，${rec.level}）` : ''}，发现 ${steps.length} 处破坏性改动${hit.length ? '；波及 ' + hit.join('、') : ''}`], from: 'ontology',
      prev: structuredClone(s.last), semver: rec?.semver, impact: hit });
    syncMaps(s, main, ver); s.last = structuredClone(main);
  }
  return s;
}
export function useSem(ontoId?: string) {
  const { state, mutate, onto } = useOg();
  const o = onto(ontoId);
  const s = useMemo(() => mainOf(state, o), [state, o]);
  const stored = state.sem?.[o.id];
  const ver = state.om?.[o.id]?.ver || 1;
  const sem = useMemo(() => stored || { ...initSem(o, s), ver }, [stored, o, s, ver]);
  const edit = useCallback((fn: (sem: SemState, d: OgState) => void) => mutate(d => { const x = d.ontos.find(y => y.id === o.id); if (x) fn(semOf(d, x), d); }), [mutate, o.id]);
  return { o, s, sem, edit, state };
}
