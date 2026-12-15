/* 本模块的状态：本体、新增数据源、演示页配置。存在当前浏览器里（键 onto-gen-v4），与平台公共状态分开。
   页面和模块通过 useOg() 读写；所有修改走 mutate()，它复制一份状态、执行修改、保存并刷新界面。
   持续更新由这里统一推进（每 4.5 秒一批），不依赖页面上放了哪些模块。 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useApp } from '../../context';
import { INITIAL, KEY, syncOntoResources } from './resources';
import { clock, trimFeed, typeName, type ExtraSource, type Onto } from './api';
import type { WsState } from './workshop/types';
import type { OmOnto } from './om/model';
import type { SemState } from './sem/types';

/** om：本体管理的内容（主干、分支、提案），按本体编号。第一次打开本体管理时才建立 */
/** sem：语义层（映射、对象存储的同步、编辑记录、迁移、词典、指标、权限），按本体编号。第一次用到时建立 */
export interface OgState { v: 4; ontos: Onto[]; cur: string; extra: ExtraSource[]; seq: number; ws: WsState; om?: Record<string, OmOnto>; sem?: Record<string, SemState> }

export function initialOnto(): Onto {
  return { id: INITIAL.id, name: INITIAL.name, src: ['dp'], types: ['line', 'eq', 'point', 'wo', 'mt', 'staff', 'event'], modes: ['basic', 'ts'], dynamic: true,
    created: '10-20 09:30', updated: '02:05', ver: INITIAL.ver, extra: {}, delta: {}, custom: {}, customRels: [], drift: 'open', links: {},
    feed: [['02:05', '工单 +3、维保记录 +2（主题库 2026-11-17 分区）', 'data'], ['02:05', '工厂主题库：dwd_maintenance 新增字段 remark，等待确认', 'schema'],
      ['11-16', '测点窗口统计 +20,736（10 分钟窗口）', 'data'], ['11-05', 'EQ003 状态改为「高风险」，按 11-02 生效（迟到的 T50 数据）', 'data'], ['10-20', '首次生成：7 个实体类型、7 条关系', 'schema']],
    versions: [
      { ver: 12, at: '11-12 02:00', text: '「工单」新增属性「创建时间」（dwd_work_order.created_at）' },
      { ver: 11, at: '11-05 02:00', text: '「设备」的「状态」改为带有效期的枚举（接入 dwd_equip_status）' },
      { ver: 8, at: '10-28 02:00', text: '新增关系「维保记录 负责人 人员」（推断，待确认）' },
      { ver: 4, at: '10-23 02:00', text: '「测点」增加窗口统计（10 分钟窗口）' },
      { ver: 1, at: '10-20 09:30', text: '首次生成：7 个实体类型、7 条关系' },
    ] };
}
const fresh = (): OgState => ({ v: 4, ontos: [initialOnto()], cur: 'o1', extra: [], seq: 2, ws: { ent: 'hd', apps: {} } });
function read(): OgState {
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && s.v === 4 && Array.isArray(s.ontos) && s.ontos.length) return s; } catch { /* 读不到就用初始数据 */ }
  return fresh();
}

/** 一批演示增量：工单、维保记录增加，设备状态变化，测点窗口统计 */
function liveBatch(o: Onto) {
  const r = Math.random(); let msg: string;
  if (r < .55 && o.types.includes('wo')) { const k = 1 + Math.floor(Math.random() * 3); o.delta.wo = (o.delta.wo || 0) + k; msg = `工单 +${k}（dwd_work_order 增量）`; if (o.types.includes('mt') && Math.random() < .5) { o.delta.mt = (o.delta.mt || 0) + 1; msg = `工单 +${k}、维保记录 +1`; } }
  else if (r < .8 && o.types.includes('eq')) { const e = 'EQ0' + (10 + Math.floor(Math.random() * 26)); const st = ['关注', '正常'][Math.floor(Math.random() * 2)]; msg = `${e} 状态 → ${st}（dwd_equip_status，旧记录已关闭）`; }
  else if (o.types.includes('point')) msg = '测点窗口统计 +144（新的 10 分钟窗口）';
  else { const k = o.types[0]; o.delta[k] = (o.delta[k] || 0) + 1; msg = `${typeName(o, k)} +1`; }
  o.updated = clock(); o.feed.unshift([clock(), msg, 'data']);
  o.feed = trimFeed(o.feed);
}

interface OgCtx {
  state: OgState;
  /** 复制一份状态交给 fn 修改，然后保存。返回是否保存成功 */
  mutate: (fn: (d: OgState) => void) => boolean;
  /** 按 id 取本体；不传 id 时取本体总览当前选中的 */
  onto: (id?: string) => Onto;
  /** 让某个本体在页面打开期间持续更新；返回的函数取消登记 */
  watch: (id: string) => () => void;
  reset: () => void;
}
const Ctx = createContext<OgCtx>(null!);
export const useOg = () => useContext(Ctx);

export function OgProvider({ children }: { children: ReactNode }) {
  const app = useApp();
  const [state, setState] = useState(read);
  const ref = useRef(state); ref.current = state;
  const toastRef = useRef(app.toast); toastRef.current = app.toast;
  const mutate = useCallback((fn: (d: OgState) => void) => {
    const next = structuredClone(ref.current); fn(next);
    // 先存住再换上：没存住就什么都不变，不让界面显示一个刷新后会消失的结果
    try { localStorage.setItem(KEY, JSON.stringify(next)); ref.current = next; setState(next); return true; } catch { toastRef.current('无法保存本体数据。请检查浏览器存储空间后重试。'); return false; }
  }, []);
  // 新生成、重置或版本变化后，同步平台的资源列表
  const refs = state.ontos.map(o => o.id + '|' + o.name + '|' + o.ver).join();
  const update = useRef(app.update); update.current = app.update;
  const platform = useRef(app.state); platform.current = app.state;
  useEffect(() => { const list = ref.current.ontos; if (syncOntoResources(platform.current, list) !== platform.current) update.current(s => syncOntoResources(s, list)); }, [refs]);
  const watched = useRef(new Map<string, number>());
  const watch = useCallback((id: string) => { const m = watched.current; m.set(id, (m.get(id) || 0) + 1); return () => { const n = (m.get(id) || 1) - 1; if (n) m.set(id, n); else m.delete(id); }; }, []);
  useEffect(() => {
    const t = setInterval(() => {
      const ids = [...watched.current.keys()].filter(id => ref.current.ontos.some(o => o.id === id && o.dynamic));
      if (ids.length) mutate(d => d.ontos.filter(o => ids.includes(o.id)).forEach(liveBatch));
    }, 4500);
    return () => clearInterval(t);
  }, [mutate]);
  useEffect(() => { const sync = (e: StorageEvent) => { if (e.key === KEY) { const s = read(); ref.current = s; setState(s); } }; window.addEventListener('storage', sync); return () => window.removeEventListener('storage', sync); }, []);
  const value = useMemo<OgCtx>(() => ({
    state, mutate, watch,
    onto: id => state.ontos.find(o => o.id === (id || state.cur)) || state.ontos.find(o => o.id === state.cur) || state.ontos[0],
    reset: () => mutate(d => Object.assign(d, fresh())),
  }), [state, mutate, watch]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** 页面打开期间让这个本体持续更新 */
export function useLive(id: string | undefined) {
  const { watch } = useOg();
  useEffect(() => id ? watch(id) : undefined, [id, watch]);
}

// ---------- 常用修改 ----------
const findOnto = (d: OgState, id: string) => d.ontos.find(o => o.id === id)!;
export const actions = {
  /** 结构变化：更新本体（PRD 4.3.7）。界面上的三步动画由调用方负责，这里只写结果 */
  applyDrift: (d: OgState, id: string) => { const o = findOnto(d, id); if (o?.drift !== 'open') return; // 别的标签页已经处理过，不重复写
    o.extra.mt = (o.extra.mt || []).concat([['备注', '文本', 'remark', '更换后试运行 2 小时', '画像规则']]); o.drift = 'applied'; o.ver++; o.updated = clock();
    o.versions.unshift({ ver: o.ver, at: '11-17 ' + clock(), text: '「维保记录」新增属性「备注」（dwd_maintenance.remark）' }); o.feed.unshift([clock(), '结构更新：「维保记录」新增属性「备注」（dwd_maintenance.remark）', 'schema']); },
  ignoreDrift: (d: OgState, id: string) => { const o = findOnto(d, id); o.drift = 'ignored'; o.feed.unshift([clock(), '忽略结构变化：dwd_maintenance.remark', 'schema']); },
  /** 推断关系：确认、驳回、撤回（PRD 4.5.7） */
  setLink: (d: OgState, id: string, key: string, status: 'confirmed' | 'rejected' | null, label: string) => { const o = findOnto(d, id);
    const prior = o.links[key];
    if (status) o.links[key] = status; else delete o.links[key];
    // 驳回会让关系从本体里去掉，撤回驳回会把它加回来：两种情况都改变了结构，版本号加 1（PRD 4.5.7）
    if (status === 'rejected' || prior === 'rejected') { o.ver++; o.versions.unshift({ ver: o.ver, at: '11-17 ' + clock(), text: (status === 'rejected' ? '驳回推断关系：' : '撤回驳回，恢复关系：') + label }); }
    o.feed.unshift([clock(), (status === 'confirmed' ? '确认关系：' : status === 'rejected' ? '驳回关系：' : '撤回处理：') + label, 'schema']); },
};
