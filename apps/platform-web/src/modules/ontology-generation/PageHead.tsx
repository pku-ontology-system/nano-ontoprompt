/* 页头：沿用平台的 page-title、module-title 样式，三个页面统一。 */
import type { ReactNode } from 'react';
import { Icon } from '../../ui';

export function PageHead({ icon, title, desc, eyebrow, children }: { icon: string; title: string; desc?: ReactNode; eyebrow?: string; children?: ReactNode }) {
  return <div className="page-title og-ph">
    <div className="module-title"><Icon name={icon} tile size={27} /><div>{eyebrow && <div className="og-ph-eyebrow">{eyebrow}</div>}<h1>{title}</h1>{desc && <p>{desc}</p>}</div></div>
    {children && <div className="og-ph-act">{children}</div>}
  </div>;
}
