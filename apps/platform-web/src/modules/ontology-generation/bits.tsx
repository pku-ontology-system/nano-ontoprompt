/* 本模块共用的小部件。样式在 og.css。 */
import type { ReactNode } from 'react';
import { METHOD_CLS } from './api';

/** 识别方式标签，颜色按 PRD 8.1.8 */
export const MethodChip = ({ m }: { m: string }) => <span className={'og-mchip ' + (METHOD_CLS[m] || 'm-prof')}>{m}</span>;
/** 类型色点 */
export const Dot = ({ c }: { c: string }) => <i className="og-dot" style={{ background: c }} aria-hidden="true" />;
/** 状态标签：ok 绿、bad 红、warn 橙、live 蓝（带呼吸点）、gray 灰 */
export const Pill = ({ kind = 'gray', children }: { kind?: 'ok' | 'bad' | 'warn' | 'live' | 'gray' | 'info'; children: ReactNode }) => <span className={'og-pill ' + kind}>{kind === 'live' && <i />}{children}</span>;
/** 模块里的空数据、未配置等安静提示 */
export const Quiet = ({ title, children }: { title?: string; children?: ReactNode }) => <div className="og-quiet">{title && <b>{title}</b>}{children && <p>{children}</p>}</div>;
/** 分段按钮 */
export function Seg<T extends string>({ value, options, onChange, label, dark = false }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string; dark?: boolean }) {
  return <div className={'og-seg' + (dark ? ' dark' : '')} role="group" aria-label={label}>{options.map(([k, n]) => <button key={k} type="button" className={value === k ? 'on' : ''} aria-pressed={value === k} onClick={() => onChange(k)}>{n}</button>)}</div>;
}
/** 键值列表 */
export const KV = ({ rows }: { rows: [string, ReactNode][] }) => <dl className="og-kv">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
