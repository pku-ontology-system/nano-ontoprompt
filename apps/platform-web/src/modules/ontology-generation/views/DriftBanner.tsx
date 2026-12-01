/* 结构变化提示（PRD 4.3.7、8.5.5）：数据源表结构变了时提示更新本体或忽略。
   「更新本体」先播放三步进度（每步 0.6 秒），最后调用 actions.applyDrift 写入结果。 */
import { useEffect, useRef, useState } from 'react';
import { Check, LoaderCircle, TriangleAlert } from 'lucide-react';
import { useApp } from '../../../context';
import { allSources, type Onto } from '../api';
import { actions, useOg } from '../store';
import './views.css';

const STEPS = ['读取新字段', '识别属性', '写入本体'];

export function DriftBanner({ onto, quiet = false, onApplied }: {
  onto: Onto;
  /** 没有变化时是否显示一行灰字（演示页模块用）；本体总览页不显示 */
  quiet?: boolean;
  onApplied?: () => void;
}) {
  const { state, mutate } = useOg();
  const app = useApp();
  const [step, setStep] = useState(-1);
  const busy = step >= 0;
  // 开始更新时记下是哪个本体；中途切换本体，结果仍写回原来那个
  const target = useRef(onto.id);
  const ref = useRef({ id: onto.id, busy, onApplied, toast: app.toast }); ref.current = { id: onto.id, busy, onApplied, toast: app.toast };

  // 三步进度：每 0.6 秒前进一步，走完后写入
  useEffect(() => {
    if (step < 0) return;
    const t = setTimeout(() => {
      if (step < STEPS.length - 1) { setStep(step + 1); return; }
      setStep(-1);
      if (mutate(d => actions.applyDrift(d, target.current))) { ref.current.toast('「维保记录」新增属性「备注」'); ref.current.onApplied?.(); }
    }, 600);
    return () => clearTimeout(t);
  }, [step, mutate]);
  // 更新过程中离开页面：不中断，直接写入结果
  useEffect(() => () => { if (ref.current.busy) mutate(d => actions.applyDrift(d, target.current)); }, [mutate]);

  if (onto.drift !== 'open' && !busy) return quiet ? <div className="og-v-bnquiet">数据源结构没有变化。出现变化时，这里会提示是否更新本体。</div> : null;
  // 变化来自哪个数据源：本体用到的、含有 dwd_maintenance 的那个
  const src = allSources(state.extra).find(s => onto.src.includes(s.id) && s.tables.some(t => t.name === 'dwd_maintenance')) || allSources(state.extra).find(s => onto.src.includes(s.id));

  if (busy) return (
    <div className="og-v-banner busy" role="status">
      <div className="og-v-bnic spin"><LoaderCircle size={18} /></div>
      <div className="grow"><b>正在更新本体</b>
        <div className="og-v-bnsteps">{STEPS.map((s, j) => <span key={s}>{j > 0 && <i>→</i>}<span className={j < step ? 'done' : j === step ? 'run' : ''}>{j < step && <Check size={12} />}{s}</span></span>)}</div>
      </div>
    </div>
  );
  return (
    <div className="og-v-banner" role="alert">
      <div className="og-v-bnic"><TriangleAlert size={18} /></div>
      <div className="grow">
        <b>数据源结构有变化</b>
        <p>{src ? src.name : '数据源'} · <code>dwd_maintenance</code> 新增字段 <code>remark</code>（备注，2,311 行非空）。更新本体后，「维保记录」会增加属性「备注」。记录变化一直在自动写入，不受影响。</p>
      </div>
      <div className="og-v-bnbtns">
        <button type="button" className="btn ghost" onClick={() => { if (mutate(d => actions.ignoreDrift(d, onto.id))) app.toast('已忽略。以后需要时可以在数据源里重新生成'); }}>忽略</button>
        <button type="button" className="btn primary" onClick={() => { target.current = onto.id; setStep(0); }}>更新本体</button>
      </div>
    </div>
  );
}
