/* 布局与说明：页面标题（8.8.1）、文字说明（8.8.2）。文字说明支持简单 Markdown，全部按 React 元素输出，不拼 HTML。 */
import type { ReactNode } from 'react';
import type { ModCtx, WidgetCfg } from '../types';

type Props = { w: WidgetCfg; ctx: ModCtx };

// ---------- 页面标题 ----------
export function Title({ w, ctx }: Props) {
  const text = typeof w.text === 'string' ? w.text : ''; const sub = typeof w.sub === 'string' ? w.sub : '';
  if (ctx.editing) {
    // 失去焦点时写入；配置被撤销等外部改动时用 key 重新取值
    return <div className="og-os-titlebox editing">
      <input key={'t:' + text} className="og-os-in-t" defaultValue={text} maxLength={30} placeholder="标题" aria-label="标题"
        onBlur={e => { if (e.target.value !== text) ctx.setCfg({ text: e.target.value }); }} />
      <input key={'s:' + sub} className="og-os-in-s" defaultValue={sub} maxLength={80} placeholder="一句说明" aria-label="一句说明"
        onBlur={e => { if (e.target.value !== sub) ctx.setCfg({ sub: e.target.value }); }} />
    </div>;
  }
  if (!text && !sub) return null;
  return <div className="og-os-titlebox">{text && <h1>{text}</h1>}{sub && <p>{sub}</p>}</div>;
}

// ---------- 文字说明 ----------
export const TEXT_DEFAULT = '这个页面给设备部看：\n• 点任何图里的一个类型，详情面板显示它的属性和来源字段\n• 虚线和「推断」标记的关系是平台推断出来的，需要人工确认';

/** 行内：**加粗**、`代码` */
function inline(s: string): ReactNode[] {
  return s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4 ? <b key={i}>{part.slice(2, -2)}</b>
      : part.startsWith('`') && part.endsWith('`') && part.length > 2 ? <code key={i}>{part.slice(1, -1)}</code>
        : part);
}

/** 块：# 标题、- / * / • 列表、1. 有序列表、空行分段，段内保留换行 */
export function Markdown({ text }: { text: string }) {
  const out: ReactNode[] = []; const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let para: string[] = []; let list: { ordered: boolean; items: string[] } | null = null;
  const flushPara = () => { if (para.length) { const p = para; out.push(<p key={out.length}>{p.map((l, i) => <span key={i}>{i > 0 && <br />}{inline(l)}</span>)}</p>); para = []; } };
  const flushList = () => { if (list) { const l = list; const items = l.items.map((it, i) => <li key={i}>{inline(it)}</li>); out.push(l.ordered ? <ol key={out.length}>{items}</ol> : <ul key={out.length}>{items}</ul>); list = null; } };
  for (const raw of lines) {
    const line = raw.trimEnd();
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    const ul = /^\s*(?:[-*•])\s+(.*)$/.exec(line);
    const ol = /^\s*\d+[.、]\s+(.*)$/.exec(line);
    if (!line.trim()) { flushPara(); flushList(); }
    else if (h) { flushPara(); flushList(); const lv = h[1].length; const body = inline(h[2]); out.push(lv === 1 ? <h3 key={out.length}>{body}</h3> : lv === 2 ? <h4 key={out.length}>{body}</h4> : <h5 key={out.length}>{body}</h5>); }
    else if (ul || ol) { flushPara(); const ordered = !ul; if (list && list.ordered !== ordered) flushList(); if (!list) list = { ordered, items: [] }; list.items.push((ul || ol)![1]); }
    else { flushList(); para.push(line); }
  }
  flushPara(); flushList();
  return <>{out}</>;
}

export function Text({ w, ctx }: Props) {
  // 只有从没写过（未设置）时用默认文字；清空后保持为空
  const text = typeof w.text === 'string' ? w.text : TEXT_DEFAULT;
  const fill = ctx.height === 'auto' ? undefined : { height: '100%' };
  if (ctx.editing) {
    return <div className="og-os-textbox editing" style={fill}>
      <textarea key={text} className="og-os-ta" defaultValue={text} maxLength={2000} aria-label="文字说明"
        placeholder={'写给企业人员的说明。支持 # 标题、**加粗**、- 列表'}
        onBlur={e => { if (e.target.value !== w.text) ctx.setCfg({ text: e.target.value }); }} />
    </div>;
  }
  return <div className="og-os-textbox og-os-md" style={fill}><Markdown text={text} /></div>;
}
