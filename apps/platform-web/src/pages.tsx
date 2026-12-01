import { useEffect, useState } from 'react';
import { Link, useApp } from './context';
import { announcements, categories, DEFAULT_HOME_TITLE, match, notices, resourceHref, resourceIcon, toolHref, tools, type Resource, type Tool } from './model';
import { Button, Empty, Icon, Preview, Search } from './ui';
export { Workbench, Templates, Settings, Admin, ToolPage } from './special';
export function Star({ id, name }: {
    id: string;
    name: string;
}) { const a = useApp(), yes = a.state.favorites.includes(id); return <button className={'star ' + (yes ? 'selected' : '')} aria-label={(yes ? '取消收藏' : '收藏') + name} aria-pressed={yes} onClick={() => a.favorite(id)}>
<Icon name="Star"/>
</button>; }
export function ToolCard({ tool }: {
    tool: Tool;
}) { return <article className="tool-card">
<Link to={toolHref(tool)} source className="tool-link">
<Icon name={tool.icon} tile size={25}/>
<div>
<b>{tool.name}</b>
<p>{tool.description}</p>
</div>
</Link>
<Star id={tool.id} name={tool.name}/>
</article>; }
export function ResourceList({ items, columns = false, actions = false }: {
    items: Resource[];
    columns?: boolean;
    actions?: boolean;
}) { const a = useApp(); return <table className="resource-table">
<thead>
<tr>
<th>名称</th>{columns && <>
<th>最后修改时间</th>
<th>标签</th>
<th>项目组合</th>
</>}<th className="end">{actions ? '操作' : ''}</th>
</tr>
</thead>
<tbody>{items.map(r => <tr key={r.id}>
<td>{r.state ? <span className="muted">无法访问的资源</span> : <Link to={resourceHref(r)} source className="resource-name">
<Icon name={resourceIcon(r)}/>
<span>{r.name}<small>{r.type} · {r.project}</small>
</span>
</Link>}</td>{columns && <>
<td>{a.time(r.modified)}</td>
<td>{r.tags.join('、') || '—'}</td>
<td>{r.portfolio || '未归组'}</td>
</>}<td>
<div className="row-actions">
<Star id={r.id} name={r.state ? '失效资源' : r.name}/>{actions && <button className="iconbtn" aria-label={r.name + '的更多操作'} onClick={() => a.dialog(r.name, <ResourceActions resource={r}/>)}>
<Icon name="Ellipsis"/>
</button>}</div>
</td>
</tr>)}</tbody>
</table>; }
const boardOrder = ['数据集成与治理', '本体与语义', '分析与推演', '应用开发', '实施与交付'];
export function Home() { const a = useApp(); const recent = a.state.recent.map(x => ({ record: x, resource: a.state.resources.find(r => r.id === x.id) })).filter(x => x.resource && !x.resource.state).slice(0, 4); const pending = notices.filter(n => n.kind === '待审核' && !a.state.read.includes(n.id)).length; const results = notices.filter(n => n.kind === '任务结果' && !a.state.read.includes(n.id)).length; const zone = a.state.timezone === 'browser' ? 'America/Chicago' : a.state.timezone; const hour = Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: false, timeZone: zone }).format(new Date())); const greeting = hour < 11 ? '早上好' : hour < 18 ? '下午好' : '晚上好'; const heading = a.state.home.title === DEFAULT_HOME_TITLE ? `${greeting}，${a.state.profile.name}` : a.state.home.title; return <div className="home-v03">
<header className="home-v03-head">
<div>
<h1>{heading}</h1>
<p>运营分析项目 · 从上次停下的地方继续</p>
</div>
<div className="home-summary">
<Link to="/notifications?filter=待审核">
<i className="summary-dot review"/>
<b>{pending}</b>项待审核</Link>
<Link to="/notifications?filter=任务结果">
<i className="summary-dot result"/>
<b>{results}</b>个任务已完成</Link>
<Link to="/updates">
<Icon name="Sparkles" size={14}/>产品更新：情景对比视图</Link>
</div>
</header>{a.state.home.announcement && <div className="home-announcement">
<Icon name="Megaphone"/>
<button onClick={() => a.dialog('组织公告', <p>{a.state.home.announcement}</p>)}>{a.state.home.announcement}</button>
</div>}<section className="home-continue">
<div className="section-heading">
<h2>继续工作</h2>
<Link to="/recent">全部最近使用 <Icon name="ChevronRight" size={14}/>
</Link>
</div>{recent.length ? <div className="continue-grid">{recent.map(({ record, resource: r }) => <Link key={record.id} to={resourceHref(r!)} source className={'continue-card board-' + Math.max(0, categories.indexOf(tools.find(t => t.id === r!.tool)?.category || ''))}>
<Icon name={resourceIcon(r!)} tile/>
<span>
<b>{r!.name}</b>
<small>{r!.type} · {a.time(record.at)}</small>{r!.tags[0] && <em>{r!.tags[0]}</em>}</span>
</Link>)}</div> : <div className="continue-empty">
<span>最近打开的本体、分析和业务应用会显示在这里</span>
<Link to="/portal">浏览应用门户 <Icon name="ChevronRight" size={14}/>
</Link>
</div>}</section>
<section className="home-catalog">
<div className="section-heading">
<div>
<h2>平台板块</h2>
<span>编号为推荐的使用顺序</span>
</div>
<Link to="/portal">打开应用门户 <Icon name="ChevronRight" size={14}/>
</Link>
</div>
<div className="home-boards">{boardOrder.map((c, i) => { const ts = tools.filter(t => t.category === c && (a.state.admin || c !== '平台管理')).slice(0, 3); return <article className={'home-board board-' + i} key={c}>
<header>
<span className="board-icon">
<Icon name={ts[0]?.icon || 'Grid2X2'}/>
</span>
<span>
<b>
<i>{String(i + 1).padStart(2, '0')}</i>{c}</b>
<small>{ts.length} 个工具</small>
</span>
</header>
<div>{ts.map(t => <article className="tool-card home-tool" key={t.id}>
<Link to={toolHref(t)} source className="tool-link">
<Icon name={t.icon}/>
<b>{t.name}</b>
</Link>
<Star id={t.id} name={t.name}/>
</article>)}</div>
<Link className="board-more" to={'/portal?category=' + encodeURIComponent(c)}>在门户中查看 <Icon name="ChevronRight" size={13}/>
</Link>
</article>; })}</div>
</section>
<section className="home-ai">
<span className="ai-title">
<span className="board-icon">
<Icon name="Bot"/>
</span>
<b>AI</b>
<small>各板块都可直接调用</small>
</span>{tools.filter(t => t.category === 'AI').map(t => <article className="tool-card home-ai-tool" key={t.id}>
<Link to={toolHref(t)} source className="tool-link">
<Icon name={t.icon}/>
<b>{t.name}</b>
</Link>
<Star id={t.id} name={t.name}/>
</article>)}</section>
<footer className="home-footer">
<span>
<Link to="/admin">
<Icon name="Activity" size={14}/>运行与审计</Link>
<Link to="/admin">
<Icon name="SlidersHorizontal" size={14}/>平台设置</Link>
</span>
<small>工具按收藏和常用排序，每个板块最多显示 3 个</small>
</footer>
</div>; }
export function Portal() { const a = useApp(); const scope = a.params.get('scope') || '全部', cat = a.params.get('category') || '', q = a.params.get('q') || ''; const favoriteOnly = scope === '我的收藏'; const visible = tools.filter(t => (a.state.admin || t.category !== '平台管理') && (!cat || t.category === cat) && (!favoriteOnly || a.state.favorites.includes(t.id)) && match(t.name + ' ' + t.description, q)); const apps = a.state.resources.filter(r => a.state.promotions.includes(r.id) && !r.state && (!favoriteOnly || a.state.favorites.includes(r.id)) && match(r.name, q)); const scopes = [['全部', 'Grid2X2', visible.length + apps.length], ['平台工具', 'SlidersHorizontal', visible.length], ['业务应用', 'PanelsTopLeft', apps.length], ['我的收藏', 'Star', a.state.favorites.length]] as const; return <div className="split portal-v03">
<nav className="local" aria-label="应用目录">{scopes.map(([n, icon, count]) => <button key={n} aria-label={n} className={scope === n ? 'selected' : ''} onClick={() => a.query({ scope: n, category: '' })}>
<Icon name={icon}/>{n}<small>{count}</small>
</button>)}<h3>板块</h3>{categories.filter(c => a.state.admin || c !== '平台管理').map(c => <button key={c} className={cat === c ? 'selected' : ''} onClick={() => a.query({ category: cat === c ? '' : c })}>
<span className={'category-dot category-' + categories.indexOf(c)}/>{c}<small>{tools.filter(t => t.category === c).length}</small>
</button>)}{a.state.admin && <Button className="portal-promote" onClick={() => a.dialog('推广应用', <Promote />)}>
<Icon name="ArrowRightToLine"/>推广应用</Button>}</nav>
<div className="page flexfill portal-main">
<h1 className="sr-only">应用门户</h1>
<Search value={q} onChange={v => a.query({ q: v })} placeholder="按名称或用途查找应用" label="搜索应用"/>{!a.state.dismissed.includes('portal') && <div className="hint">
<Icon name="Grid2X2"/>
<span>查找平台工具与业务应用；收藏常用入口，便于下次直接打开。</span>
<button aria-label="关闭用途说明" onClick={() => a.update(s => ({ ...s, dismissed: [...s.dismissed, 'portal'] }))}>
<Icon name="X" size={15}/>
</button>
</div>}{scope !== '平台工具' && !cat && apps.length > 0 && <section className="portal-business">
<div className="section-heading">
<div>
<h2>业务应用</h2>
<span>已发布并推广给你的应用</span>
</div>
<Link to="/portal?scope=业务应用">全部 {apps.length} 个 <Icon name="ChevronRight" size={14}/>
</Link>
</div>
<div className="business-grid">{apps.map((r, i) => <article className={'business-card business-' + i} key={r.id}>
<Link to={resourceHref(r)} source>
<Preview kind={i % 2 ? 'graph' : 'trend'}/>
<span>
<b>{r.name}</b>
<small>{tools.find(t => t.id === r.tool)?.category || '应用开发'} · {r.organization}</small>
</span>
</Link>
<Star id={r.id} name={r.name}/>
</article>)}</div>
</section>}{scope !== '业务应用' && <section className="portal-tools">
<div className="section-heading">
<div>
<h2>平台工具</h2>
<span>每个板块显示一行，可展开</span>
</div>
</div>
<div className="portal-board-list">{categories.filter(c => (a.state.admin || c !== '平台管理') && (!cat || c === cat)).map(c => { const ts = visible.filter(t => t.category === c); return ts.length ? <article className={'portal-board category-bg-' + categories.indexOf(c)} key={c}>
<header>
<span className={'category-dot category-' + categories.indexOf(c)}/>
<b>{c}</b>
<small>{ts.length}</small>
</header>
<div>{ts.map(t => <article className="tool-card portal-tool" key={t.id}>
<Link to={toolHref(t)} source className="tool-link">
<Icon name={t.icon}/>
<b>{t.name}</b>
</Link>
<Star id={t.id} name={t.name}/>
</article>)}</div>
</article> : null; })}</div>
</section>}{((scope === '业务应用' ? apps.length : visible.length + (scope === '全部' && !cat ? apps.length : 0)) === 0) && <Empty>
<Button onClick={() => a.query({ q: '', category: '', scope: '全部' })}>清除条件</Button>
</Empty>}</div>
</div>; }
function Promote() { const a = useApp(); const [id, setId] = useState(a.state.resources.find(r => r.type === '应用' && !r.state)?.id || ''); const [scope, setScope] = useState('当前组织'); return <>
<label>已发布应用<select value={id} onChange={e => setId(e.target.value)}>{a.state.resources.filter(r => r.type === '应用' && !r.state).map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
</label>
<label>可见范围<select value={scope} onChange={e => setScope(e.target.value)}>
<option>当前组织</option>
<option>当前项目</option>
</select>
</label>
<p className="muted">推广只增加入口，资源访问权限保持不变。</p>
<div className="actions">
<Button onClick={a.close}>取消</Button>
<Button onClick={() => { if (a.update(s => ({ ...s, promotions: s.promotions.filter(x => x !== id) }))) {
    a.close();
    a.toast('已撤下门户入口');
} }} disabled={!a.state.promotions.includes(id)}>撤下</Button>
<Button primary disabled={!id || a.state.promotions.includes(id)} onClick={() => { if (a.update(s => ({ ...s, promotions: [...new Set([...s.promotions, id])] }))) {
    a.close();
    a.toast('已推广至' + scope);
} }}>确认推广</Button>
</div>
</>; }
export function Files() { const a = useApp(); const tab = a.params.get('view') || '项目', project = a.params.get('project') || '', section = a.params.get('section') || '文件', folder = a.params.get('folder') || '', q = a.params.get('q') || ''; const types = (a.params.get('types') || '').split(',').filter(Boolean); const f = (k: string) => a.params.get(k) || ''; const visible = a.state.resources.filter(r => !r.state && (folder ? r.parent === folder : !r.parent) && (section === '回收站' ? false : true) && (!project || r.project === project && r.type !== '项目') && (tab !== '我的文件' || r.creator === a.state.profile.name) && (tab !== '与我共享' || r.shared) && match(r.name, q) && (!types.length || types.includes(r.type)) && (!f('portfolio') || r.portfolio === f('portfolio')) && (!f('organization') || r.organization === f('organization')) && (!f('tag') || r.tags.includes(f('tag'))) && (!f('promoted') || r.promoted)); const clear = () => a.query({ q: '', types: '', portfolio: '', organization: '', tag: '', promoted: '' }); const portfolios = [...new Set(a.state.resources.filter(r => !r.state).map(r => r.portfolio))]; return <>{!project && <div className="filetabs">{[['项目组合', 'LibraryBig'], ['项目', 'FolderKanban'], ['我的文件', 'UserRound'], ['与我共享', 'FolderSync']].map(([n, i]) => <button className={tab === n ? 'selected' : ''} key={n} onClick={() => a.query({ view: n, types: '', portfolio: '', organization: '', tag: '', promoted: '', q: '' })}>
<Icon name={i}/>{n}</button>)}</div>}<div className="split">{project && <nav className="local" aria-label="项目导航">
<h3>{project}</h3>{['文件', '自动保存', '引用', '回收站'].map((n, i) => <button key={n} className={section === n ? 'selected' : ''} onClick={() => a.query({ section: n })}>
<Icon name={['Folder', 'History', 'Link2', 'Trash2'][i]}/>{n}</button>)}<Link to="/files">返回文件</Link>
</nav>}<div className="page flexfill">
<div className="page-title">
<h1>{folder ? (a.state.resources.find(r => r.id === folder)?.name || '文件夹不存在') : project || '文件'}</h1>
<Button onClick={() => a.dialog('新建', <CreateResource />)}>
<Icon name="Plus"/>新建</Button>
</div>{project ? <div className="muted">{folder && <Link to={'/files?project=' + encodeURIComponent(project)}>返回项目 · </Link>}项目组合：{a.state.resources.find(r => r.name === project)?.portfolio || '未归组'}</div> : <div className="quickcards">{[['项目组合', 'LibraryBig', '按业务方向找到相关项目'], ['项目', 'FolderKanban', '直接查找协作项目'], ['已推广', 'BadgeCheck', '查看常用资源']].map(([n, i, d]) => <button key={n} className={n === '已推广' && f('promoted') ? 'selected' : ''} onClick={() => n === '已推广' ? a.query({ promoted: f('promoted') ? '' : '1' }) : a.dialog('选择' + n, <ChooseFilter kind={n}/>)}>
<Icon name={i} tile size={27}/>
<span>
<b>{n}</b>
<small>{d}</small>
</span>
</button>)}</div>}{section === '自动保存' || section === '引用' || section === '回收站' ? <Empty title={section === '自动保存' ? '暂无自动保存记录' : section === '引用' ? '暂无外部引用' : '回收站为空'}>
<p>当前项目没有{section}记录。</p>
</Empty> : <>
<Search value={q} onChange={v => a.query({ q: v })} placeholder="搜索文件与项目"/>
<div className="file-layout">{!project && <aside className="filters">
<div className="page-title">
<h3>
<Icon name="Filter"/>筛选</h3>
<button onClick={clear}>清除</button>
</div>
<fieldset>
<legend>类型</legend>{['项目', '数据集', '本体', '分析', '情景', '应用', '智能体', '对象', '文件夹'].map(t => <label className="check" key={t}>
<input type="checkbox" aria-label={t} checked={types.includes(t)} onChange={() => a.query({ types: types.includes(t) ? types.filter(x => x !== t).join(',') : [...types, t].join(',') })}/>{t}<small>{a.state.resources.filter(r => !r.state && r.type === t).length}</small>
</label>)}</fieldset>{[['portfolio', '项目组合', portfolios], ['project', '项目', [...new Set(a.state.resources.map(r => r.project))]], ['organization', '组织', [...new Set(a.state.resources.map(r => r.organization))]], ['tag', '标签', [...new Set(a.state.resources.flatMap(r => r.tags))]]].map(([key, label, values]) => <label key={key as string}>{label}<select aria-label={label as string} value={f(key as string)} onChange={e => a.query({ [key as string]: e.target.value })}>
<option value="">全部</option>{(values as string[]).map(v => <option key={v}>{v}</option>)}</select>
</label>)}<label>状态<select aria-label="推广状态" value={f('promoted')} onChange={e => a.query({ promoted: e.target.value })}>
<option value="">全部</option>
<option value="1">已推广</option>
</select>
</label>
</aside>}<div className="flexfill">{tab === '项目组合' && !project ? <div className="portfolio-grid">{portfolios.filter(p => match(p, q)).map(p => <button key={p} onClick={() => a.query({ view: '项目', portfolio: p, q: '' })}>
<Icon name="LibraryBig" tile/>
<b>{p}</b>
<small>{a.state.resources.filter(r => r.type === '项目' && r.portfolio === p).length}个项目</small>
</button>)}</div> : visible.length ? <>
<ResourceList items={visible} columns actions/>
<p className="count">{visible.length}项</p>
</> : <Empty>
<Button onClick={clear}>清除条件</Button>
</Empty>}</div>
</div>
</>}</div>
</div>
</>; }
function ChooseFilter({ kind }: {
    kind: string;
}) { const a = useApp(); const [q, setQ] = useState(''); const values = [...new Set(a.state.resources.filter(r => !r.state).map(r => kind === '项目' ? r.project : r.portfolio))]; return <>
<Search value={q} onChange={setQ} placeholder={'搜索' + kind}/>
<div className="menu-list">{values.filter(v => match(v, q)).map(v => <button key={v} onClick={() => { a.query({ [kind === '项目' ? 'project' : 'portfolio']: v, view: '项目' }); a.close(); }}>
<Icon name={kind === '项目' ? 'Folder' : 'LibraryBig'}/>{v}</button>)}</div>
</>; }
function CreateResource() { const a = useApp(); const [name, setName] = useState(''); const [type, setType] = useState('文件夹'); const [project, setProject] = useState(a.params.get('project') || '运营分析项目'); const [error, setError] = useState(''); const map: Record<string, string> = { '数据连接': 't00', '数据管道': 't01', '本体草稿': 't10', '分析': 't20', '情景': 't22', '应用': 't40', '智能体': 't30', '实施包': 't50' }; return <form onSubmit={e => { e.preventDefault(); if (type !== '文件夹') {
    a.dialog('新建' + type, <>
<p>此操作需要连接对应的业务模块。</p>
<Link to={toolHref(tools.find(t => t.id === map[type])!)} source>前往对应工具</Link>
</>);
    return;
} if (!name.trim()) {
    setError('请输入名称');
    return;
} if (a.state.resources.some(r => r.name === name.trim() && r.project === project)) {
    setError('当前项目已有同名资源，请使用其他名称。');
    return;
} const r: Resource = { id: 'folder-' + crypto.randomUUID(), name: name.trim(), type, tool: 'files', project, portfolio: a.state.resources.find(r => r.project === project)?.portfolio || '', organization: '业务团队', tags: [], modified: new Date().toISOString(), creator: a.state.profile.name, shared: false, promoted: false, version: '1', parent: a.params.get('folder') || undefined }; if (a.update(s => ({ ...s, resources: [...s.resources, r] }))) {
    a.close();
    a.toast('已创建文件夹');
} }}>
<label>类型<select value={type} onChange={e => setType(e.target.value)}>{['文件夹', ...Object.keys(map)].map(t => <option key={t}>{t}</option>)}</select>
</label>
<label hidden={type !== '文件夹'}>名称<input value={name} maxLength={80} required={type === '文件夹'} onChange={e => setName(e.target.value)}/>
</label>
<label hidden={type !== '文件夹'}>项目<select value={project} onChange={e => setProject(e.target.value)}>{a.state.resources.filter(r => r.type === '项目').map(r => <option key={r.id}>{r.name}</option>)}</select>
</label>{error && <p className="error" role="alert">{error}</p>}<div className="actions">
<Button onClick={a.close}>取消</Button>
<Button primary type="submit">{type === '文件夹' ? '创建文件夹' : '进入创建流程'}</Button>
</div>
</form>; }
function ResourceActions({ resource: r }: {
    resource: Resource;
}) { const a = useApp(); const [mode, setMode] = useState(''); const [value, setValue] = useState(r.name); const [error, setError] = useState(''); if (!mode)
    return <div className="menu-list">{['打开', '重命名', '移动', '删除资源', a.state.favorites.includes(r.id) ? '移除快捷方式' : '加入收藏'].map(n => <button key={n} onClick={() => { if (n === '打开') {
        a.close();
        a.openResource(r);
    }
    else if (n === '移除快捷方式' || n === '加入收藏') {
        a.favorite(r.id);
        a.close();
    }
    else if (n === '删除资源') {
        a.unavailable('删除资源');
    }
    else {
        setMode(n);
        setValue(n === '移动' ? r.project : r.name);
    } }}>{n}</button>)}</div>; return <form onSubmit={e => { e.preventDefault(); if (!value.trim()) {
    setError('请输入名称');
    return;
} if (mode === '重命名' && a.state.resources.some(x => x.id !== r.id && x.project === r.project && x.name === value.trim())) {
    setError('已有同名资源');
    return;
} if (mode === '移动' && a.state.resources.some(x => x.dependencies?.includes(r.id))) {
    setError('该资源存在依赖，需由业务模块确认移动影响。');
    return;
} if (a.update(s => ({ ...s, resources: s.resources.map(x => x.id !== r.id ? x : mode === '重命名' ? { ...x, name: value.trim() } : { ...x, project: value, portfolio: s.resources.find(p => p.type === '项目' && p.name === value)?.portfolio || '' }) }))) {
    a.close();
    a.toast('已' + mode);
} }}>
<h3>{mode}</h3>
<label>{mode === '移动' ? '目标项目' : '名称'}{mode === '移动' ? <select value={value} onChange={e => setValue(e.target.value)}>{a.state.resources.filter(x => x.type === '项目').map(x => <option key={x.id}>{x.name}</option>)}</select> : <input required value={value} maxLength={80} onChange={e => setValue(e.target.value)}/>}</label>{error && <p className="error" role="alert">{error}</p>}<div className="actions">
<Button onClick={a.close}>取消</Button>
<Button primary type="submit">确认{mode}</Button>
</div>
</form>; }
export function GlobalSearch() { const a = useApp(); const q = a.params.get('q') || '', type = a.params.get('type') || '全部', full = a.params.get('full') === '1', projects = (a.params.get('projects') || '').split(',').filter(Boolean); const [selected, setSelected] = useState(-1); const options = ['全部', '应用', '对象', '数据集', '文件']; const results = [...tools.filter(t => a.state.admin || t.category !== '平台管理').map(t => ({ id: t.id, name: t.name, type: '应用', project: '平台工具', to: toolHref(t), icon: t.icon })), ...a.state.resources.filter(r => !r.state).map(r => ({ id: r.id, name: r.name, type: r.type === '对象' ? '对象' : r.type === '数据集' ? '数据集' : r.type === '应用' ? '应用' : '文件', project: r.project, to: resourceHref(r), icon: resourceIcon(r) }))].filter(r => match(r.name, q) && (type === '全部' || r.type === type) && (!projects.length || projects.includes(r.project))); const suggestions = results.slice(0, 7); useEffect(() => setSelected(-1), [q, type]); return <div className={'search-page ' + (!full ? 'quick-search' : '')}>
<h1>{full ? '搜索结果' : '搜索'}</h1>
<Search value={q} autoFocus onChange={v => a.query({ q: v })} placeholder="搜索应用、对象、数据集或文件" onKeyDown={e => { if (e.key === 'ArrowDown') {
    e.preventDefault();
    setSelected(i => Math.min(i + 1, suggestions.length - 1));
} if (e.key === 'ArrowUp') {
    e.preventDefault();
    setSelected(i => Math.max(-1, i - 1));
} if (e.key === 'Enter') {
    e.preventDefault();
    if (selected >= 0 && suggestions[selected])
        a.go(a.source(suggestions[selected].to));
    else if (q.trim())
        a.query({ full: '1' });
} if (e.key === 'Escape')
    a.go(a.params.get('from') || '/home'); }}/>
<div className="tabs">{options.map(n => <button key={n} className={type === n ? 'selected' : ''} onClick={() => a.query({ type: n })}>{n}</button>)}</div>{full && <aside className="searchfilters">
<h3>
<Icon name="Filter"/>筛选</h3>
<fieldset>
<legend>项目</legend>{[...new Set(a.state.resources.filter(r => !r.state).map(r => r.project))].map(p => <label className="check" key={p}>
<input type="checkbox" aria-label={'检索项目：' + p} checked={projects.includes(p)} onChange={() => a.query({ projects: projects.includes(p) ? projects.filter(x => x !== p).join(',') : [...projects, p].join(',') })}/>{p}</label>)}</fieldset>
<Button onClick={() => a.query({ projects: '', type: '全部' })}>清除筛选</Button>
</aside>}<div className={full ? 'full-results-body' : ''}>{!q && !full ? <>
<h3>最近搜索</h3>{a.state.recent.length ? <ResourceList items={a.state.recent.map(x => a.state.resources.find(r => r.id === x.id)).filter((x): x is Resource => !!x && !x.state).slice(0, 5)}/> : <Empty title="输入名称开始查找">
<p>可以搜索工具、项目和资源。</p>
</Empty>}</> : results.length ? <>
<div className="list-heading">{full ? results.length + '项结果' : '快速跳转'}</div>
<div className="search-results" role="listbox" aria-label="搜索结果">{(full ? results : suggestions).map((r, i) => <Link key={r.id} to={r.to} source role="option" aria-selected={selected === i} className={'search-result ' + (selected === i ? 'selected' : '')}>
<Icon name={r.icon}/>
<span>
<b>{r.name}</b>
<small>{r.project}</small>
</span>
<span className="muted">{r.type}</span>
<Icon name="CornerDownLeft" size={14}/>
</Link>)}</div>{!full && <Button onClick={() => a.query({ full: '1' })}>查看全部结果</Button>}</> : <Empty>
<p>请尝试其他名称或清除筛选条件。</p>
<Button onClick={() => a.query({ q: '', type: '全部', projects: '' })}>清除条件</Button>
</Empty>}</div>
<div className="key-guide">
<kbd>↑</kbd>
<kbd>↓</kbd>选择建议 <kbd>Enter</kbd>打开或查看全部 <kbd>Esc</kbd>返回</div>
</div>; }
export function Recent() { const a = useApp(); const filter = a.params.get('filter') || '全部'; const items = a.state.recent.map(x => ({ record: x, resource: a.state.resources.find(r => r.id === x.id) })).filter(({ resource: r }) => filter === '全部' || filter === '应用' && r?.type === '应用' || filter === '文件' && r?.type !== '应用'); const bucket = (at: string) => { const d = new Date(at), now = new Date(); if (d.toDateString() === now.toDateString())
    return '今天'; const y = new Date(now); y.setDate(now.getDate() - 1); return d.toDateString() === y.toDateString() ? '昨天' : '更早'; }; const groups = ['今天', '昨天', '更早']; return <div className="recent-stage">
<div className="recent-home" aria-hidden="true">
<Home />
</div>
<div className="overlay-dim"/>
<section className="recent-panel">
<header>
<span>
<b>最近使用</b>
<small>最多 20 个</small>
</span>
<div className="pill-tabs">{['全部', '应用', '文件'].map(n => <button key={n} className={filter === n ? 'selected' : ''} onClick={() => a.query({ filter: n })}>{n}</button>)}</div>
</header>{!items.length ? <Empty title="还没有最近使用记录">
<Link to="/portal">查找应用</Link>
</Empty> : groups.map(g => { const rows = items.filter(x => bucket(x.record.at) === g); return rows.length ? <section className="recent-group" key={g}>
<h2>{g}</h2>{rows.map(({ record, resource: r }) => <div className="recent-row" key={record.id}>{r && !r.state ? <>
<Link to={resourceHref(r)} source className="resource-name">
<Icon name={resourceIcon(r)} tile/>
<span>
<b>{r.name}</b>
<small>{r.type} · {r.project}</small>
</span>
</Link>
<time>{a.time(record.at)}</time>
<Star id={r.id} name={r.name}/>
</> : <>
<Icon name="FileWarning"/>
<span className="unavailable-resource">无法打开：访问权限已变更<small>名称已隐藏</small>
</span>
<Button onClick={() => a.update(s => ({ ...s, recent: s.recent.filter(x => x.id !== record.id) }))}>移除</Button>
</>}</div>)}</section> : null; })}<footer>点星标加入侧栏收藏，取消只移除快捷入口</footer>
</section>
</div>; }
export function Notifications({ compact = false }: {
    compact?: boolean;
}) { const a = useApp(); const filter = a.params.get('filter') || '全部'; const visible = notices.filter(n => filter === '全部' || filter === '未读' && !a.state.read.includes(n.id) || n.kind === filter); const unread = notices.filter(n => !a.state.read.includes(n.id)).length; const read = (ids: string[]) => a.update(s => ({ ...s, read: [...new Set([...s.read, ...ids])] })); const open = (n: typeof notices[number]) => { const r = a.state.resources.find(r => r.id === n.resource); if (!r || r.state) {
    a.dialog('无法打开通知', <p>关联资源已移除或无法访问。</p>);
    return;
} if (read([n.id]))
    a.openResource(r); }; return <div className={compact ? 'notification-compact' : 'page narrow notifications-page'}>{compact ? <>
<header className="notification-panel-head">
<span>
<b>通知</b>
<small>{unread} 条未读</small>
</span>
<button onClick={() => read(notices.map(n => n.id))}>全部标为已读</button>
<Link to="/settings?tab=notifications" source aria-label="通知偏好">
<Icon name="SlidersHorizontal" size={16}/>
</Link>
</header>
</> : <div className="page-title">
<h1>通知</h1>
<Button onClick={() => read(visible.map(n => n.id))}>当前列表标为已读</Button>
</div>}<div className={compact ? 'pill-tabs' : 'tabs'}>{['全部', '未读', '待审核', '任务结果'].map(n => <button key={n} className={filter === n ? 'selected' : ''} onClick={() => a.query({ filter: n })}>{n}{compact && n === '未读' && unread > 0 ? <small>{unread}</small> : null}</button>)}</div>{!visible.length && <Empty title="没有通知"/>}{visible.slice(0, compact ? 4 : visible.length).map(n => { const r = a.state.resources.find(r => r.id === n.resource); const isUnread = !a.state.read.includes(n.id); const category = tools.find(t => t.id === r?.tool)?.category || ''; return <article className={'notice ' + (isUnread ? 'unread ' : '') + (n.kind === '待审核' ? 'review' : 'result')} key={n.id}>
<span className={'notice-icon category-bg-' + Math.max(0, categories.indexOf(category))}>
<Icon name={n.kind === '待审核' ? 'GitBranch' : n.title.includes('失败') ? 'Activity' : 'CircleCheck'}/>
</span>
<div className="notice-copy">
<button className="notice-title" onClick={() => open(n)}>{n.title}</button>
<span>
<em>{n.kind}</em>{r?.type || '任务'} · {a.time(n.at)}</span>
</div>{isUnread && <i className="unread-dot"/>}{n.kind === '待审核' && <button className="open-review" onClick={() => open(n)}>打开审核</button>}</article>; })}<div className="notification-footer">{compact ? <>
<Link to="/notifications">查看全部通知 <Icon name="ChevronRight" size={13}/>
</Link>
<Link to="/settings?tab=notifications" source>通知偏好 <Icon name="ChevronRight" size={13}/>
</Link>
</> : <Link to="/settings?tab=notifications" source>通知偏好</Link>}</div>
</div>; }
export function Updates() { const a = useApp(); return <div className="page narrow">
<h1>产品更新</h1>{announcements.map(n => <article key={n.id} className="release">
<Icon name="Gift" tile/>
<div>
<small>{n.date}</small>
<h2>{n.title}</h2>
<p>{n.text}</p>
<Button onClick={() => a.dialog(n.title, <>
<p>{n.text}</p>
<Link to={n.id === 'release-templates' ? '/templates' : '/portal'}>前往相关功能</Link>
</>)}>阅读详情</Button>
</div>
</article>)}</div>; }
export function ResourceError({ title, retry = false }: {
    title: string;
    retry?: boolean;
}) { const a = useApp(); return <div className="page">
<Empty title={title}>
<p>可以返回来源或从应用门户重新查找。</p>
<div className="actions">{retry && <Button onClick={() => a.toast('资源仍不可用，请稍后重试。')}>重试</Button>}<Link to="/portal" className="btn primary">前往应用门户</Link>
</div>
</Empty>
</div>; }
