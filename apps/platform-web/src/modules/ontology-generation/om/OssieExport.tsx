/* 本体管理顶栏的「导出」：把主干导出成 Apache Ossie 的三份 YAML，可以直接导入 NVIDIA Auto Ontology 等支持 Ossie 的工具 */
import { useMemo, useState } from 'react';
import { Button, Modal } from '../../../ui';
import { Icon } from './icons';
import { useOm } from './ops';
import { ossieFiles } from './ossie';

const save = (name: string, text: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/yaml' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
const TAB = ['语义模型', '本体', '映射'];
const ROLE = ['数据中台的表和字段', '对象类型、属性、关系', '每个概念取自哪张表的哪一列'];

export function OssieExport() {
  const { o, m } = useOm(); const [open, setOpen] = useState(false); const [i, setI] = useState(0);
  const files = useMemo(() => open ? ossieFiles(o, m.main) : [], [open, o, m.main]);
  return <>
    <button type="button" className="og-om-tbtn" onClick={() => setOpen(true)}><Icon name="ExternalLink" size={15} />导出</button>
    {open && <Modal title="导出为 Apache Ossie" onClose={() => setOpen(false)} wide>
      <p className="sub">导出主干（v{m.ver || 1}）的三份 YAML。Ossie 是开放的语义模型交换格式，NVIDIA Auto Ontology 等工具都能导入。</p>
      <div className="og-om-ttabs" role="tablist" aria-label="Ossie 文件">{files.map(([n], k) => <button key={n} type="button" role="tab" aria-selected={i === k} className={i === k ? 'on' : ''} onClick={() => setI(k)}>{TAB[k]}</button>)}</div>
      {files[i] && <><p className="sub"><code>{files[i][0]}</code> · {ROLE[i]}</p><pre className="og-om-yaml" aria-label="YAML 内容">{files[i][1]}</pre></>}
      <div className="actions"><Button onClick={() => files[i] && save(files[i][0], files[i][1])}>下载这一份</Button><span className="grow" /><Button primary onClick={() => files.forEach(([n, t], k) => setTimeout(() => save(n, t), k * 300))}>全部下载（3 份）</Button></div>
    </Modal>}
  </>;
}
