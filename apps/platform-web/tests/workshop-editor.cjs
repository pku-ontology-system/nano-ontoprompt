// 演示搭建的 Workshop 式编辑器：三栏、多页面、变量、应用部件（对象表格、属性列表、按钮组）、动作写编辑记录、显示条件、版本和发布、旧格式迁移
let activeBrowser;
const {chromium,expect}=require('@playwright/test');
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const OUT=path.resolve(__dirname,'../.cache/evidence');fs.mkdirSync(OUT,{recursive:true});
const BASE=process.env.DEMO_URL||'http://127.0.0.1:4317';const KEY='onto-gen-v4';
const tab=t=>'/tool/t10?tab='+encodeURIComponent(t);
(async()=>{const browser=activeBrowser=await chromium.launch({headless:true});const ctx=await browser.newContext({viewport:{width:1440,height:900}});const p=await ctx.newPage();const errors=[],checks=[];p.setDefaultTimeout(8000);
p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
const go=async route=>{await p.goto(BASE+'/#'+route);await p.locator('main').waitFor();};
const seed=async(fn,arg)=>{await p.evaluate(fn,arg);await p.reload();await p.locator('main').waitFor();};
const store=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),KEY);
const test=async(name,fn)=>{const before=errors.length;try{await fn();assert.deepEqual(errors.slice(before),[],'页面报错');checks.push({name,status:'PASS'});console.log('PASS',name);}catch(e){const file='workshop-editor-failure-'+checks.length+'.png';await p.screenshot({path:path.join(OUT,file)}).catch(()=>{});checks.push({name,status:'FAIL',error:String(e).slice(0,500),screenshot:file});console.log('FAIL',name,String(e).slice(0,350));}};
const lab=()=>store().then(s=>s.ws.apps.lab);
const sec=n=>p.locator(`section[aria-label="${n}"]`);
const edit=()=>p.getByRole('button',{name:'编辑',exact:true}).click();
const view=()=>p.getByRole('button',{name:'查看',exact:true}).click();
await p.goto(BASE);await p.evaluate(()=>{localStorage.clear();sessionStorage.clear();});
await go(tab('演示搭建'));await expect(p.locator('.og-ws-cell').first()).toBeVisible();

await test('旧格式（lv 4 单页）打开时转成多页面，模块和标题都保留',async()=>{await seed(k=>{const s=JSON.parse(localStorage.getItem(k));s.ws.ent='lab';s.ws.apps.lab={lv:4,tpl:'blank',ver:3,saved:'11-17 09:00',ontology_id:'o1',title:'旧的演示',sub:'旧说明',rows:2,cols:2,widgets:[{id:'a',kind:'stats',r:0,c:0,rs:1,cs:1},{id:'b',kind:'rels',r:1,c:0,rs:1,cs:2}]};localStorage.setItem(k,JSON.stringify(s));},KEY);
  await expect(p.locator('.og-ws-cell')).toHaveCount(2);await expect(p.locator('.og-ws-head h1')).toHaveText('旧的演示');
  const a=await lab();assert.equal(a.lv,5);assert.equal(a.ver,3);assert.equal(a.pages.length,1);assert.equal(a.pages[0].rows,2);assert.deepEqual(a.pages[0].widgets.map(w=>w.id+':'+w.cs),['a:1','b:2']);assert.deepEqual(a.vars,[]);assert.equal(a.widgets,undefined);});

await test('编辑时三栏：左侧布局/模块库/变量，右侧配置；点模块后配置面板显示它',async()=>{await edit();await expect(p.locator('.og-ws-left')).toBeVisible();await expect(p.locator('.og-ws-cfg')).toBeVisible();await expect(p.locator('.og-ws-grid')).toBeVisible();
  for(const n of ['布局','模块库','变量'])await expect(p.locator('.og-ws-left').getByRole('tab',{name:new RegExp('^'+n)})).toBeVisible();
  await expect(p.locator('.og-ws-cfg')).toContainText('页面设置');
  await sec('本体指标卡').locator('.og-ws-cell-h b').click();await expect(sec('本体指标卡')).toHaveClass(/sel/);
  const cfg=p.locator('.og-ws-cfg');await expect(cfg.locator('.og-ws-cfg-h')).toContainText('本体指标卡');await cfg.getByRole('tab',{name:'显示'}).click();await cfg.getByLabel('模块标题').fill('指标');await expect(sec('指标')).toBeVisible();
  await cfg.getByRole('button',{name:'查看 JSON'}).click();await expect(cfg.getByLabel('模块配置 JSON')).toContainText('"title": "指标"');
  await p.locator('.og-ws-left').getByRole('tab',{name:'布局'}).click();await p.locator('.og-ws-tree-w').filter({hasText:'关系清单'}).click();await expect(cfg.locator('.og-ws-cfg-h')).toContainText('关系清单');});

await test('多页面：新建、改名、切换页面，每页有自己的网格',async()=>{await p.locator('.og-ws-pages').getByRole('button',{name:'新建页面'}).click();await expect(p.locator('.og-ws-cell')).toHaveCount(0);
  await p.locator('.og-ws-cfg').getByLabel('页面名称').fill('工单页');await expect(p.locator('.og-ws-pages')).toContainText('工单页');
  let a=await lab();assert.equal(a.pages.length,2);assert.equal(a.pages[1].name,'工单页');assert.equal(a.pages[1].widgets.length,0);
  await p.locator('.og-ws-left').getByRole('tab',{name:'模块库'}).click();await p.locator('.og-ws-lib-it').filter({hasText:'指标卡'}).first().click();await expect(p.locator('.og-ws-cell')).toHaveCount(1);
  await p.locator('.og-ws-pages').getByRole('button',{name:'首页'}).click();await expect(p.locator('.og-ws-cell')).toHaveCount(2);await expect(sec('关系清单')).toBeVisible();
  await view();await expect(p.locator('.og-ws-pages')).toBeVisible();await p.locator('.og-ws-pages').getByRole('button',{name:'工单页'}).click();await expect(p.locator('.og-ws-cell')).toHaveCount(1);
  a=await lab();assert.equal(a.pages[1].widgets[0].kind,'wmetric');});

await test('套用「设备运维应用」：两个页面，变量和按钮里的属性、动作换成了编号',async()=>{await edit();await p.getByRole('button',{name:'换模板'}).click();await p.locator('dialog[open] .og-ws-tpl').filter({hasText:'设备运维应用'}).click();
  await expect(p.locator('.og-ws-pages button').filter({hasText:/^设备列表$/})).toBeVisible();await expect(p.locator('.og-ws-pages button').filter({hasText:/^工单$/})).toBeVisible();
  const a=await lab();assert.equal(a.tpl,'ops');assert.equal(a.pages.length,2);const doing=a.vars.find(v=>v.name==='处理中工单');assert.match(doing.filters[0].prop,/^p\d+$/);
  const btns=a.pages[0].widgets.find(w=>w.kind==='wbuttons').buttons;assert.equal(btns[0].evs[0].action,'a1');assert.equal(btns[1].evs[0].action,'a2');});

await test('新建对象集变量，变量面板显示实时的值',async()=>{await p.locator('.og-ws-left').getByRole('tab',{name:/^变量/}).click();await p.getByRole('button',{name:'新建变量'}).click();const d=p.locator('dialog[open]');
  await d.getByLabel('变量名称').fill('高风险设备');await d.getByLabel('变量的对象类型').selectOption('eq');await d.getByRole('button',{name:'加筛选条件'}).click();await d.getByLabel('筛选属性').selectOption({label:'状态'});await d.getByLabel('筛选值').selectOption('高风险');
  await expect(d).toContainText('现在有 3 个对象');await d.getByRole('button',{name:'保存变量'}).click();
  await expect(p.getByLabel('高风险设备的当前值')).toContainText('设备 3 个（状态 = 高风险）');await expect(p.locator('.og-ws-var[data-var="高风险设备"]')).toContainText('对象集定义');
  const a=await lab();assert.ok(a.vars.some(v=>v.name==='高风险设备'&&v.type==='set'&&v.t==='eq'));});

await test('对象表格点一行，属性列表跟着显示这个对象；变量面板里的值也变',async()=>{await sec('设备').locator('tbody tr').filter({hasText:'EQ005'}).click();await expect(sec('设备属性')).toContainText('EQ005');await expect(p.getByLabel('选中设备的当前值')).toContainText('EQ005');
  await view();await sec('设备').locator('tbody tr').filter({hasText:'EQ007'}).click();await expect(sec('设备属性')).toContainText('EQ007');});

await test('按钮执行「修改设备状态」，表格显示新值并带编辑标记，编辑记录写进语义层',async()=>{await sec('操作').getByRole('button',{name:'修改设备状态'}).click();const d=p.locator('dialog[open]');await expect(d.getByLabel('设备')).toHaveValue(/EQ007/);
  await d.getByLabel('新状态').selectOption('停机');await d.getByLabel('原因').fill('测试');await d.getByRole('button',{name:'提交'}).click();await expect(p.locator('.toast')).toContainText('写了 1 条编辑');
  const row=sec('设备').locator('tbody tr').filter({hasText:'EQ007'});await expect(row).toContainText('停机');await expect(row.locator('.og-wa-edited')).toHaveCount(1);await expect(sec('设备属性').locator('.og-wa-edited')).toHaveCount(1);
  const s=await store();const e=s.sem.o1.edits[0];assert.equal(e.obj,'EQ007');assert.equal(e.to,'停机');assert.equal(e.action,'修改设备状态');
  await row.click({button:'right'});await expect(p.getByRole('menu')).toContainText('派发工单');await p.keyboard.press('Escape');await p.locator('.og-wa-menu-mask').click();});

await test('按钮的事件按顺序执行：派发工单提交后切到工单页；打开抽屉',async()=>{await sec('操作').getByRole('button',{name:'设备详情'}).click();await expect(p.locator('.og-ws-drawer')).toContainText('EQ007');await p.getByRole('button',{name:'关闭抽屉'}).click();
  await sec('操作').getByRole('button',{name:'派发工单'}).click();const d=p.locator('dialog[open]');await d.getByLabel('类型').selectOption('检修');await d.getByRole('button',{name:'提交'}).click();
  await expect(p.locator('.og-ws-pages button.on')).toHaveText('工单');await expect(sec('工单总数')).toContainText('105');
  await p.locator('.og-ws-pages').getByRole('button',{name:'设备列表'}).click();});

await test('筛选列表改对象集变量的筛选，指标卡跟着变',async()=>{await sec('按属性筛选').getByRole('button',{name:/^高风险/}).click();await expect(sec('设备数')).toContainText('3');await expect(sec('设备').locator('tbody tr')).toHaveCount(3);
  await sec('按属性筛选').getByRole('button',{name:/清除筛选/}).click();await expect(sec('设备数')).toContainText('36');});

await test('对象表格允许直接改值：双击单元格改，写一条「表格直接改」的编辑',async()=>{await edit();await sec('设备').locator('.og-ws-cell-h b').click();const cfg=p.locator('.og-ws-cfg');await cfg.getByRole('tab',{name:'数据设置'}).click();await cfg.getByLabel('直接改值').selectOption('on');await view();
  const row=sec('设备').locator('tbody tr').filter({hasText:'EQ010'});await row.locator('td').nth(1).dblclick();await sec('设备').getByLabel('改值').fill('X-200');await p.keyboard.press('Enter');
  await expect(row).toContainText('X-200');await expect(row.locator('.og-wa-edited')).toHaveCount(1);const e=(await store()).sem.o1.edits[0];assert.equal(e.src,'表格直接改');assert.equal(e.to,'X-200');});

await test('显示条件：变量不满足时查看模式隐藏模块，满足时出现；编辑时半透明',async()=>{await edit();await sec('设备属性').locator('.og-ws-cell-h b').click();const cfg=p.locator('.og-ws-cfg');await cfg.getByRole('tab',{name:'显示'}).click();
  await cfg.getByLabel('显示条件').selectOption('eq');await cfg.getByLabel('条件变量').selectOption({label:'筛选后设备数（数字）'});await cfg.getByLabel('条件值').fill('3');
  await expect(sec('设备属性')).toHaveClass(/off/);await expect(sec('设备属性')).toContainText('条件不满足');
  await view();await expect(sec('设备属性')).toHaveCount(0);await sec('按属性筛选').getByRole('button',{name:/^高风险/}).click();await expect(sec('设备属性')).toBeVisible();
  await sec('按属性筛选').getByRole('button',{name:/清除筛选/}).click();await expect(sec('设备属性')).toHaveCount(0);
  const a=await lab();assert.deepEqual(a.pages[0].widgets.find(w=>w.kind==='wprops').show,{mode:'eq',v:'v_neq',val:'3'});});

await test('保存记版本并发布；草稿的改动不影响查看模式；恢复旧版本另存为新版本，可以撤销',async()=>{await edit();await p.getByRole('button',{name:'保存',exact:true}).click();let d=p.locator('dialog[open]');await d.getByLabel('版本说明').fill('设备页加显示条件');await d.getByRole('button',{name:'确定保存'}).click();
  await expect(p.locator('.toast')).toContainText('并发布');let a=await lab();const v=a.ver;assert.equal(a.versions.length,1);assert.equal(a.pub.ver,v);assert.equal(a.versions[0].note,'设备页加显示条件');
  await edit();await p.getByRole('button',{name:'删除设备数'}).click();await expect(sec('设备数')).toHaveCount(0);
  await p.getByRole('button',{name:'保存',exact:true}).click();d=p.locator('dialog[open]');await d.getByText('保存后发布').click();await d.getByRole('button',{name:'确定保存'}).click();
  a=await lab();assert.equal(a.versions.length,2);assert.equal(a.pub.ver,v);await view();await expect(sec('设备数')).toBeVisible();await expect(p.locator('.og-ws-meta')).toContainText('已发布 v'+v);
  await edit();await expect(sec('设备数')).toHaveCount(0);await p.getByRole('button',{name:'版本'}).click();d=p.locator('dialog[open]');await expect(d.locator(`.og-ws-ver[data-ver="${v+1}"]`)).toContainText('删除模块「设备数」');
  await d.locator(`.og-ws-ver[data-ver="${v}"]`).getByRole('button',{name:'看页面'}).click();await expect(d.locator('.og-ws-ver-pages')).toContainText('设备列表');
  await d.locator(`.og-ws-ver[data-ver="${v}"]`).getByRole('button',{name:'恢复这个版本'}).click();await expect(sec('设备数')).toBeVisible();
  a=await lab();assert.equal(a.versions.length,3);assert.equal(a.versions[0].note,'恢复 v'+v);assert.equal(a.pages[0].widgets.some(w=>w.title==='设备数'),true);
  await p.getByRole('button',{name:'撤销'}).click();await expect(sec('设备数')).toHaveCount(0);
  await p.getByRole('button',{name:'版本'}).click();d=p.locator('dialog[open]');await d.locator(`.og-ws-ver[data-ver="${v+1}"]`).getByRole('button',{name:'发布这个版本'}).click();await d.getByRole('button',{name:'关闭'}).last().click();
  await view();await expect(sec('设备数')).toHaveCount(0);a=await lab();assert.equal(a.pub.ver,v+1);});

await test('页面不出现上下滚动，模块库列出 33 个模块和 5 个应用部件',async()=>{await p.getByLabel('企业').selectOption('hd');await expect(p.locator('.og-ws-cell')).toHaveCount(5);assert.equal(await p.evaluate(()=>document.scrollingElement.scrollHeight<=window.innerHeight+1),true);
  await edit();await p.locator('.og-ws-left').getByRole('tab',{name:'模块库'}).click();await expect(p.locator('.og-ws-lib')).toContainText('33 个模块 · 5 个应用部件');assert.equal(await p.evaluate(()=>document.scrollingElement.scrollHeight<=window.innerHeight+1),true,'编辑时页面出现上下滚动');await view();});

fs.writeFileSync(path.join(OUT,'workshop-editor.json'),JSON.stringify({at:new Date().toISOString(),checks,errors},null,2));
await browser.close();const failed=checks.filter(c=>c.status==='FAIL');console.log(`${checks.length-failed.length}/${checks.length} 通过`);if(failed.length)process.exitCode=1;})().catch(async e=>{console.error(e);process.exitCode=1;await activeBrowser?.close();});
