/* 把本模块的本体登记成平台资源，供平台的文件、搜索、收藏、最近使用和直达链接使用。
   这个文件在平台启动时就会载入，只能引用类型，不能引用图表等重的代码。
   资源编号 = 'onto-' + 本体编号，创建后不变。 */
import type { Resource, State } from '../../model';

/** 本模块在浏览器里的存储键。store.tsx 也用它 */
export const KEY = 'onto-gen-v4';
/** 没有存过数据时的初始本体，内容见 store.tsx 的 initialOnto() */
export const INITIAL = { id: 'o1', name: '工厂设备本体', ver: 12 };
const PREFIX = 'onto-';
const PROJECT = { project: '运营分析项目', portfolio: '运营决策', organization: '业务团队' };
export interface OntoRef { id: string; name: string; ver: number }

export const resourceIdOf = (ontoId: string) => PREFIX + ontoId;
export const ontoIdOf = (resourceId: string | null) => resourceId?.startsWith(PREFIX) ? resourceId.slice(PREFIX.length) : null;
/** 打开某个本体的地址；不带页签时进入资源概览 */
export const ontoHref = (ontoId: string, tab = '本体总览') => `/tool/t10?resource=${encodeURIComponent(resourceIdOf(ontoId))}&tab=${encodeURIComponent(tab)}`;

function stored(): OntoRef[] {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s?.v === 4 && Array.isArray(s.ontos) && s.ontos.length) return s.ontos.filter((o: OntoRef) => o && typeof o.id === 'string' && typeof o.name === 'string');
  } catch { /* 读不到就用初始本体 */ }
  return [INITIAL];
}

/** 让平台资源和本体一致：新增的登记，已不存在的移除，版本变了更新。
    用户在文件里改过的名称、项目和标签不覆盖。没有变化时原样返回 */
export function syncOntoResources(s: State, ontos: OntoRef[] = stored()): State {
  const want = new Map(ontos.map(o => [resourceIdOf(o.id), o])); let changed = false;
  const kept = s.resources.filter(r => { const gone = r.tool === 't10' && r.id.startsWith(PREFIX) && !want.has(r.id); if (gone) changed = true; return !gone; })
    .map(r => {
      const o = want.get(r.id); if (!o) return r;
      want.delete(r.id); const version = 'v' + o.ver;
      if (r.version === version) return r;
      changed = true; return { ...r, version, modified: new Date().toISOString() };
    });
  const added: Resource[] = [...want].map(([id, o]) => ({ id, name: o.name, type: '本体', tool: 't10', ...PROJECT, tags: ['自动生成'],
    modified: o.id === INITIAL.id ? '2026-11-12T02:00:00+08:00' : new Date().toISOString(), creator: s.profile.name, shared: true, promoted: false, version: 'v' + o.ver, dependencies: [] }));
  return changed || added.length ? { ...s, resources: [...kept, ...added] } : s;
}
