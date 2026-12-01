/* 变化流（PRD 8.5.7）：本体最近的变化，最新在上。新到的条目浅黄底闪一下。
   类别用左侧细色条区分：数据变化、结构变化、审核、生成。点审核条目发出选中该关系。 */
import { useEffect, useRef } from 'react';
import { allRels, relKey, type FeedItem, type Onto } from '../api';
import { Quiet } from '../bits';
import { relLabel, type Pick } from './shared';
import './views.css';

export type FeedFilter = 'all' | 'data' | 'schema';
type Cat = 'data' | 'schema' | 'review' | 'gen';
const CAT_CN: Record<Cat, string> = { data: '数据变化', schema: '结构变化', review: '审核', gen: '生成' };
function category(f: FeedItem): Cat {
  if (/^(确认关系|驳回关系|撤回处理|已确认|已驳回)/.test(f[1])) return 'review';
  if (/首次生成|^生成|合并生成|^合并 \d+ 张表/.test(f[1])) return 'gen';
  return f[2] === 'schema' ? 'schema' : 'data';
}

export function ChangeFeed({ onto, limit = 12, filter = 'all', onPick, className = '' }: {
  onto: Onto; limit?: number; filter?: FeedFilter; onPick?: (p: Pick) => void; className?: string;
}) {
  const seen = useRef<Set<string> | null>(null);
  // 每条的键：时间 + 内容 + 同样内容出现的次序（从旧到新数），已有条目的键不随新条目插入而改变
  const count = new Map<string, number>();
  const keyed = onto.feed.slice().reverse().map(f => { const b = f[0] + '|' + f[1]; const n = (count.get(b) || 0) + 1; count.set(b, n); return { f, key: b + '|' + n }; }).reverse();
  // 画完后记下已经显示过的条目；第一次显示的全部不闪
  useEffect(() => { const s = seen.current || new Set<string>(); keyed.forEach(x => s.add(x.key)); seen.current = s; });
  if (!onto.dynamic) return <Quiet>这个本体没有开启持续更新。</Quiet>;
  const items = keyed.filter(({ f }) => { const c = category(f); return filter === 'all' || (filter === 'data' ? c === 'data' : c !== 'data'); }).slice(0, limit);
  const fresh = new Set(seen.current ? items.filter(x => !seen.current!.has(x.key)).map(x => x.key) : []);
  if (!items.length) return <Quiet>{onto.feed.length ? '没有这一类的变化' : '还没有变化'}</Quiet>;
  // 审核条目对应的关系：文字里含「起点 关系 终点」
  const relFor = (text: string) => allRels(onto).find(r => text.includes(relLabel(onto, r)));
  return (
    <ul className={'og-v-feed ' + className}>
      {items.map(({ f, key }) => {
        const c = category(f); const r = c === 'review' && onPick ? relFor(f[1]) : undefined;
        return (
          <li key={key} className={'c-' + c + (fresh.has(key) ? ' fresh' : '')} title={CAT_CN[c]}>
            <time className="num">{f[0]}</time>
            {r ? <button type="button" className="og-v-feedlink" onClick={() => onPick!({ rel: relKey(r) })} title="查看这条关系">{f[1]}</button> : <span>{f[1]}</span>}
          </li>
        );
      })}
    </ul>
  );
}
