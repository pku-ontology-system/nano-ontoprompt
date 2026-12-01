import { useCallback, useEffect, useRef, useState } from 'react';
import { Context, Link, type AppContext } from './context';
import { date, notices, PLATFORM_NAME, readState, resourceHref, resourceIcon, storageKey, toolHref, tools, type Resource, type State } from './model';
import { withModuleResources } from './modules';
import { Icon, Modal, Button } from './ui';
import { Home, Portal, Files, GlobalSearch, Recent, Notifications, Updates, Workbench, Templates, Settings, Admin, ToolPage, ResourceError } from './pages';
export default function App() {
    const [initial] = useState(readState);
    const [state, setState] = useState(() => withModuleResources(initial.state));
    const stateRef = useRef(state);
    stateRef.current = state;
    const [path, setPath] = useState(() => location.hash.slice(1) || '/home');
    const [message, setMessage] = useState(initial.warning);
    const [storageIssue, setStorageIssue] = useState(!!initial.warning);
    const [popup, setPopup] = useState<{
        title: string;
        body: React.ReactNode;
    } | null>(null);
    const [account, setAccount] = useState(false);
    const [notifying, setNotifying] = useState(false);
    const dirtyRef = useRef(false);
    const pathRef = useRef(path);
    pathRef.current = path;
    const url = new URL(path, 'https://local.invalid');
    const pathname = url.pathname, params = url.searchParams;
    const toast = useCallback((text: string) => setMessage(text), []);
    const update = useCallback((fn: (s: State) => State) => { const next = fn(stateRef.current); try {
        localStorage.setItem(storageKey, JSON.stringify(next));
        stateRef.current = next;
        setState(next);
        setStorageIssue(false);
        return true;
    }
    catch {
        setStorageIssue(true);
        setMessage('无法保存更改。请检查浏览器存储空间或设置后重试。');
        return false;
    } }, []);
    const go = useCallback((p: string) => { if (!p.startsWith('/') || p.startsWith('//'))
        p = '/home'; if (dirtyRef.current && new URL(p, 'http://local').pathname !== new URL(pathRef.current, 'http://local').pathname) {
        if (!window.confirm('有未保存的修改。放弃修改并离开？'))
            return;
        dirtyRef.current = false;
    } location.hash = p; setPath(location.hash.slice(1) || '/home'); setAccount(false); setNotifying(false); }, []);
    const source = (p: string) => { const u = new URL(p, 'https://local.invalid'); const prior = path.length < 3500 ? path : pathname; u.searchParams.set('from', prior); return u.pathname + u.search; };
    const query = (values: Record<string, string>) => { const q = new URLSearchParams(params); Object.entries(values).forEach(([k, v]) => v ? q.set(k, v) : q.delete(k)); go(pathname + (q.size ? '?' + q.toString() : '')); };
    const dialog = (title: string, body: React.ReactNode) => setPopup({ title, body });
    const close = () => setPopup(null);
    const unavailable = (name: string) => dialog(name, <>
<p>此操作需要连接对应的业务模块。</p>
<div className="actions">
<Button onClick={close}>返回当前页面</Button>
</div>
</>);
    const favorite = (id: string) => update(s => ({ ...s, favorites: s.favorites.includes(id) ? s.favorites.filter(x => x !== id) : [...s.favorites, id] }));
    const openResource = (r: Resource) => go(source(resourceHref(r)));
    const a: AppContext = { state, update, path, pathname, params, go, query, source, toast, unavailable, dialog, close, openResource, favorite, time: v => date(v, state.timezone) };
    useEffect(() => { if (!location.hash)
        location.replace('#/home'); const change = () => { const next = location.hash.slice(1) || '/home'; if (dirtyRef.current && new URL(next, 'http://local').pathname !== new URL(pathRef.current, 'http://local').pathname) {
        if (!window.confirm('有未保存的修改。放弃修改并离开？')) {
            history.replaceState(null, '', '#' + pathRef.current);
            return;
        }
        dirtyRef.current = false;
    } setPath(next); }; const dirty = (e: Event) => { dirtyRef.current = (e as CustomEvent<boolean>).detail; }; window.addEventListener('navigation-dirty', dirty); window.addEventListener('hashchange', change); return () => { window.removeEventListener('hashchange', change); window.removeEventListener('navigation-dirty', dirty); }; }, []);
    useEffect(() => { setPopup(null); setAccount(false); setNotifying(false); const key = 'scroll:' + path; try {
        window.scrollTo(0, Number(sessionStorage.getItem(key) || 0));
    }
    catch {
        window.scrollTo(0, 0);
    } return () => { try {
        sessionStorage.setItem(key, String(window.scrollY));
    }
    catch { /* scroll recovery is optional */ } }; }, [path]);
    useEffect(() => { if (!message || storageIssue)
        return; const timer = setTimeout(() => setMessage(''), 5000); return () => clearTimeout(timer); }, [message, storageIssue]);
    useEffect(() => { const key = (e: KeyboardEvent) => { if (e.ctrlKey && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        go('/search?from=' + encodeURIComponent(path));
    } if (e.ctrlKey && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        update(s => ({ ...s, collapsed: !s.collapsed }));
    } if (e.key === 'Escape') {
        setAccount(false);
        setNotifying(false);
    } }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, [path, go, update]);
    useEffect(() => { const sync = (e: StorageEvent) => { if (e.key === storageKey) {
        const next = readState();
        stateRef.current = withModuleResources(next.state);
        setState(stateRef.current);
        if (next.warning) {
            setStorageIssue(true);
            setMessage(next.warning);
        }
    } }; window.addEventListener('storage', sync); return () => window.removeEventListener('storage', sync); }, []);
    const resourceId = params.get('resource');
    const currentResource = state.resources.find(x => x.id === resourceId);
    const tool = tools.find(x => pathname === '/tool/' + x.id);
    const from = params.get('from');
    useEffect(() => { if (!resourceId || !currentResource || currentResource.state || !state.signedIn)
        return; const prior = stateRef.current.recent[0]; if (prior?.id === resourceId)
        return; update(s => ({ ...s, recent: [{ id: resourceId, at: new Date().toISOString() }, ...s.recent.filter(x => x.id !== resourceId)].slice(0, 20) })); }, [resourceId, currentResource?.state, state.signedIn, update]);
    const labels: Record<string, string> = { '/home': '首页', '/search': '搜索', '/recent': '最近使用', '/files': '文件', '/portal': '应用门户', '/notifications': '通知', '/updates': '产品更新', '/workbench': '应用搭建工作台', '/templates': '模板与实施包', '/settings': '个人设置', '/admin': '平台管理' };
    const contextTool = tool || tools.find(t => t.id === ({ '/workbench': 't40', '/templates': 't50', '/admin': 't60' } as Record<string, string>)[pathname]);
    const title = tool?.name || labels[pathname] || '找不到页面';
    const displayTitle = pathname === '/recent' ? '首页' : title;
    useEffect(() => { document.title = title + ' · ' + PLATFORM_NAME; }, [title]);
    let body: React.ReactNode;
    if (pathname.startsWith('/tool/'))
        body = !tool ? <ResourceError title="找不到工具"/> : resourceId && (!currentResource || currentResource.state) ? <ResourceError title={currentResource?.state === 'denied' ? '无法访问此资源' : currentResource?.state === 'offline' ? '资源暂时不可用' : '资源不存在或已移除'} retry={currentResource?.state === 'offline'}/> : <ToolPage tool={tool} resource={currentResource}/>;
    else
        body = ({ '/home': <Home />, '/portal': <Portal />, '/files': <Files />, '/search': <GlobalSearch />, '/recent': <Recent />, '/notifications': <Notifications />, '/updates': <Updates />, '/workbench': <Workbench />, '/templates': <Templates />, '/settings': <Settings />, '/admin': state.admin ? <Admin /> : <ResourceError title="无法访问平台管理"/> } as Record<string, React.ReactNode>)[pathname] || <ResourceError title="找不到页面"/>;
    const unread = notices.filter(n => !state.read.includes(n.id)).length;
    return <Context.Provider value={a}>{!state.signedIn ? <div className="signin">
<Icon name="Layers3" size={42}/>
<h1>{PLATFORM_NAME}</h1>
<p>继续当前工作</p>
<Button primary onClick={() => update(s => ({ ...s, signedIn: true }))}>进入平台</Button>
</div> : <div className={'shell ' + (state.collapsed ? 'collapsed' : '')}>
<aside className="global" aria-label="全局导航" inert={account || notifying}>
<div className="brand">
<span className="brand-mark"/>
<b>{PLATFORM_NAME}</b>
<button aria-label={state.collapsed ? '展开侧栏' : '收起侧栏'} aria-expanded={!state.collapsed} title="切换侧栏 Ctrl+O" onClick={() => update(s => ({ ...s, collapsed: !s.collapsed }))}>
<Icon name="PanelLeftClose"/>
</button>
</div>
<nav>{[['/home', 'Home', '首页'], ['/search', 'Search', '搜索']].map(([p, i, n]) => <Link key={p} to={p === '/search' ? source(p) : p} className={pathname === p ? 'active' : ''} title={n}>
<Icon name={i}/>
<span>{n}</span>{p === '/search' && <kbd>Ctrl J</kbd>}</Link>)}<button className={notifying ? 'active navbutton' : 'navbutton'} title="通知" aria-label="通知" onClick={() => setNotifying(!notifying)}>
<Icon name="Bell"/>
<span>通知</span>{unread > 0 && <em className="nav-count" aria-label={unread + '条未读通知'}>{unread > 99 ? '99+' : unread}</em>}</button>
<Link to="/updates" title="产品更新" className={pathname === '/updates' ? 'active' : ''}>
<Icon name="Sparkles"/>
<span>产品更新</span>
<em className="new-badge">新</em>
</Link>
<hr />{[['/recent', 'History', '最近使用'], ['/files', 'Folder', '文件'], ['/portal', 'Grid2X2', '应用']].map(([p, i, n]) => <Link key={p} to={p} title={n} className={pathname === p || (p === '/portal' && !!contextTool) ? 'active' : ''}>
<Icon name={i}/>
<span>{n}</span>
</Link>)}</nav>
<hr />
<div className="section-label">
<span>收藏的应用</span>
<Link to="/portal">查看全部</Link>
</div>
<div className="favorites">{state.favorites.filter(id => tools.some(t => t.id === id)).map(id => { const t = tools.find(t => t.id === id)!; return <Link key={id} to={toolHref(t)} title={t.name}>
<Icon name={t.icon}/>
<span>{t.name}</span>
</Link>; })}{!state.favorites.some(id => tools.some(t => t.id === id)) && <p className="fav-hint">收藏常用应用，便于快速打开。</p>}</div>
<hr />
<div className="section-label">
<span>收藏的文件</span>
</div>
<div className="favorites">{state.favorites.filter(id => !tools.some(t => t.id === id)).map(id => { const r = state.resources.find(r => r.id === id); return !r || r.state ? <button key={id} className="navbutton" title="移除失效快捷方式" onClick={() => dialog('失效的快捷方式', <>
<p>资源已移除或无法访问。</p>
<Button onClick={() => { favorite(id); close(); }}>移除快捷方式</Button>
</>)}>
<Icon name="FileWarning"/>
<span>无法访问的资源</span>
</button> : <Link key={id} to={resourceHref(r)} source title={r.name}>
<Icon name={resourceIcon(r)}/>
<span>{r.name}</span>
</Link>; })}</div>
<div className="bottom">
<button className="navbutton" title="平台帮助助手" onClick={() => dialog('帮助与教程', <>
<p>从首页或应用门户找到工具，从文件按项目浏览资源。</p>
<p>Ctrl+J 打开搜索，Ctrl+O 收放侧栏。进入其他工具后，使用顶部“返回来源”继续原任务。</p>
<Link to="/workbench?tutorial=1">工作台入门</Link>
</>)}>
<Icon name="Bot"/>
<span>平台帮助助手</span>
</button>
<button className="navbutton profile-button" title={state.profile.name} aria-label="账户" aria-expanded={account} onClick={() => setAccount(!account)}>
<span className="avatar">{state.profile.name.slice(-1)}</span>
<span className="profile-copy"><b>{state.profile.name}</b><small>项目成员</small></span>
</button>
</div>
</aside>
<div className="workspace" inert={account || notifying}>
<header className="topbar">
<nav aria-label="当前位置">{contextTool && <>
<Link to="/portal">
<Icon name="Grid2X2"/>应用门户</Link>
<Icon name="ChevronRight" size={14}/>
<Link to={'/portal?category=' + encodeURIComponent(contextTool.category)}>{contextTool.category}</Link>
<Icon name="ChevronRight" size={14}/>
</>}<span className="current">{displayTitle}</span>{params.get('project') && <>
<Icon name="ChevronRight" size={14}/>
<span>{params.get('project')}</span>
</>}{currentResource && !currentResource.state && <>
<Icon name="ChevronRight" size={14}/>
<span>{currentResource.project}</span>
<Icon name="ChevronRight" size={14}/>
<span>{currentResource.name}</span>
</>}</nav>
<Link className="top-search" to={source('/search')}><Icon name="Search" size={15}/><span>搜索工具、文件和对象</span><kbd>Ctrl J</kbd></Link>
</header>{from && <div className="returnbar">
<button onClick={() => { if (from.startsWith('/') && !from.startsWith('//'))
        go(from);
    else {
        toast('来源链接不可用，已返回应用门户。');
        go('/portal');
    } }}>
<Icon name="ArrowLeft" size={15}/>返回来源</button>
</div>}<main key={pathname} id="main-content" data-route={path}>{body}</main>
</div>{account && <>
<button className="scrim" aria-label="关闭账户菜单" onClick={() => setAccount(false)}/>
<div className="account-menu" role="menu">
<div className="account-info">
<b>{state.profile.name}</b>
<small>{state.profile.email}</small>
</div>{[['/settings?tab=profile', 'UserRound', '个人资料'], ['/settings', 'Settings', '设置'], ['/settings?tab=preferences', 'Languages', '语言'], ...(state.admin ? [['/admin', 'ShieldCheck', '平台管理']] : [])].map(([p, i, n]) => <Link key={n} to={source(p)}>
<Icon name={i}/>{n}</Link>)}<hr />
<button onClick={() => { setAccount(false); dialog('退出登录', <>
<p>确认退出当前会话？</p>
<div className="actions">
<Button onClick={close}>取消</Button>
<Button primary onClick={() => { if (update(s => ({ ...s, signedIn: false })))
        close(); }}>退出登录</Button>
</div>
</>); }}>
<Icon name="LogOut"/>退出登录</button>
</div>
</>}{notifying && <>
<button className="scrim notification-scrim" aria-label="关闭通知面板" onClick={() => setNotifying(false)}/>
<section className="notification-pop">
<Notifications compact/>
</section>
</>}</div>}{message && <div className={'toast ' + (storageIssue ? 'warning' : '')} role="status">{message}<button aria-label="关闭提示" onClick={() => setMessage('')}>
<Icon name="X" size={16}/>
</button>
</div>}{popup && <Modal title={popup.title} onClose={close}>{popup.body}</Modal>}</Context.Provider>;
}
