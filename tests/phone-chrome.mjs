// 휴대폰 전체 화면(1.15.0~) 실기 검사. 격리 QA 보관함(/private/tmp/photo-field-qa-vault)에서만 돈다.
// 준비: node tests/setup-qa.mjs → QA용 Obsidian을 --remote-debugging-port=9338로 실행 → node tests/phone-chrome.mjs
// 결과는 docs/releases/<버전>/phone-chrome-results.json(QA_OUT으로 바꿀 수 있음), 스크린샷은 docs/screenshots/phone-chrome-*.png.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {copyFile,mkdir,readFile,writeFile} from 'node:fs/promises';
import {obsidianLabel} from './obsidian-version.mjs';
const vault='/private/tmp/photo-field-qa-vault',W=390,H=844;
const version=JSON.parse(await readFile('manifest.json','utf8')).version;
const out=process.env.QA_OUT??`docs/releases/${version}/phone-chrome-results.json`;
await mkdir(out.replace(/\/[^/]+$/,''),{recursive:true});await mkdir('docs/screenshots',{recursive:true});
for(const f of ['main.js','manifest.json','styles.css'])await copyFile(f,`${vault}/.obsidian/plugins/photo-field-mobile/${f}`);
const browser=await chromium.connectOverCDP('http://127.0.0.1:9338');
let page;for(const p of browser.contexts()[0].pages()){if(!p.url().startsWith('app://obsidian.md/index.html'))continue;try{if(await p.evaluate(()=>app.vault.adapter.basePath)===vault){page=p;break;}}catch{}}
assert.ok(page,'격리 QA 보관함이 열린 Obsidian이 필요합니다');
const cdp=await page.context().newCDPSession(page);
const errors=[],results=[];page.on('pageerror',e=>errors.push(String(e)));
const check=async(name,fn)=>{try{await closeMenus();await fn();results.push({name,passed:true});console.log('PASS '+name);}catch(e){results.push({name,passed:false,error:String(e?.message??e).split('\n')[0]});console.log('FAIL '+name+' :: '+String(e?.message??e).split('\n')[0]);}};
const shot=name=>page.screenshot({path:`docs/screenshots/phone-chrome-${name}.png`});
const render=()=>page.evaluate(()=>{for(const l of app.workspace.getLeavesOfType('photo-field-mobile'))l.view.render();});
const setNight=on=>page.evaluate(on=>{app.plugins.plugins['photo-field-mobile'].state.inputs.nightMode=on;for(const l of app.workspace.getLeavesOfType('photo-field-mobile'))l.view.render();},on);
const top=()=>page.locator('.pfm-container').evaluate(e=>{e.scrollTop=0;});
// 사이드바를 닫고 본문 탭을 하나로 줄인 뒤 플러그인 화면을 맨 앞에 연다.
const front=async()=>{await page.evaluate(async()=>{app.workspace.leftSplit.collapse();app.workspace.rightSplit.collapse();app.workspace.detachLeavesOfType('photo-field-mobile');
  const ls=[];app.workspace.iterateRootLeaves(l=>ls.push(l));for(const l of ls.slice(1))l.detach();await app.plugins.plugins['photo-field-mobile'].open();});
  await page.locator('.pfm-root').waitFor();await page.waitForTimeout(300);};
// 메뉴(휴대폰에서는 아래에서 올라오는 시트)가 다 올라온 뒤의 위치를 쓴다.
const openedMenu=async()=>{const m=page.locator('.menu').last();await m.waitFor({state:'visible',timeout:3000});
  let last;for(let n=0;n<20;n++){const r=JSON.stringify(await m.boundingBox());if(r===last)break;last=r;await page.waitForTimeout(100);}return m;};
// 앞 검사가 실패해 메뉴가 열린 채 남았으면 닫는다.
const closeMenus=async()=>{for(let n=0;n<3&&await page.locator('.menu').count();n++){await page.keyboard.press('Escape');await page.waitForTimeout(300);}};
// 터치로 누른다. 사이드바 서랍이 닫히는 애니메이션(배경막)은 2초까지 기다리고, 그래도 가려져 있으면 실패.
const tap=async loc=>{await loc.waitFor({state:'visible',timeout:3000});
  const hit=()=>loc.evaluate(e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));});
  for(let n=0;n<20&&!await hit();n++)await page.waitForTimeout(100);
  const r=await loc.boundingBox();assert.ok(r,'요소가 보이지 않음');const x=r.x+r.width/2,y=r.y+r.height/2;
  assert.ok(await hit(),'누를 곳이 가려짐');
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForTimeout(350);};
const chrome=()=>page.evaluate(()=>{const nav=document.querySelector('.mobile-navbar'),r=nav?.getBoundingClientRect();
  const leaf=app.workspace.getLeavesOfType('photo-field-mobile')[0],header=leaf?.view.containerEl.querySelector(':scope>.view-header');
  return {hidden:document.body.classList.contains('pfm-phone-navbar-hidden'),nav:nav?getComputedStyle(nav).display:null,navOnScreen:!!r&&r.width>0&&r.x>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1,
    header:header?getComputedStyle(header).display:null,mask:getComputedStyle(document.querySelector('.mod-root')).maskImage,front:app.workspace.getMostRecentLeaf(app.workspace.rootSplit)?.view?.getViewType()};});
const openNote=()=>page.evaluate(async()=>{const file=app.vault.getFileByPath('일반 노트.md')??await app.vault.create('일반 노트.md','# 일반 노트\n\n본문');return file.path;});
try{
  await page.evaluate(()=>{if(!app.isMobile)app.emulateMobile(true);});await page.waitForFunction(()=>app.isMobile&&app.workspace.layoutReady);
  // 방금 복사한 main.js·styles.css가 적용되도록 플러그인을 다시 불러온다(npm run qa는 플러그인을 끈 채로 끝나기도 한다).
  await page.evaluate(async()=>{app.setting?.close();await app.plugins.disablePlugin('photo-field-mobile');await app.plugins.loadManifests?.();await app.plugins.enablePlugin('photo-field-mobile');});
  assert.equal(await page.evaluate(()=>app.plugins.plugins['photo-field-mobile']?.manifest.version),version,'QA 보관함의 플러그인 버전이 다름');
  await cdp.send('Emulation.setDeviceMetricsOverride',{width:W,height:H,deviceScaleFactor:2,mobile:true});
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
  await page.evaluate(()=>{document.body.classList.remove('theme-light');document.body.classList.add('theme-dark');});
  await setNight(false);await front();await top();
  await check('휴대폰 본문 맨 앞: 상단 제목줄·하단 막대·아래쪽 흐림 마스크 모두 없음',async()=>{
    assert.ok(await page.evaluate(()=>document.body.classList.contains('is-phone')),'휴대폰으로 판정되지 않음');
    const s=await chrome();assert.equal(s.front,'photo-field-mobile');assert.equal(s.hidden,true);assert.equal(s.nav,'none');assert.equal(s.header,'none');assert.equal(s.mask,'none');});
  await shot('front');
  await check('버튼 줄(사이드바 열기·더 보기·메뉴)이 상태 표시줄 바로 아래, 44px 이상, 가려지지 않음',async()=>{
    const b=await page.locator('.pfm-host-bar .pfm-host-button').evaluateAll(es=>es.map(e=>{const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      return {label:e.getAttribute('aria-label'),w:r.width,h:r.height,left:r.left,right:r.right,hit:e.contains(document.elementFromPoint(x,y)),icon:!!e.querySelector('svg')};}));
    assert.deepEqual(b.map(v=>v.label),['사이드바 열기','더 보기','메뉴']);
    for(const v of b){assert.ok(v.w>=44&&v.h>=44&&v.left>=0&&v.right<=W&&v.hit&&v.icon,JSON.stringify(v));}
    const {barTop,inset}=await page.evaluate(()=>({barTop:document.querySelector('.pfm-host-bar').getBoundingClientRect().top,inset:parseFloat(getComputedStyle(document.body).getPropertyValue('--safe-area-inset-top'))||0}));
    assert.ok(barTop>=inset-1&&barTop<=inset+16,JSON.stringify({barTop,inset}));});
  await check('390px 가로 넘침 없음',async()=>{assert.ok(await page.locator('.pfm-root').evaluate(e=>e.scrollWidth<=e.clientWidth+1));assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));});
  await check('사이드바 열기 → 왼쪽 사이드바 열림',async()=>{
    await tap(page.locator('.pfm-host-sidebar'));assert.equal(await page.evaluate(()=>app.workspace.leftSplit.collapsed),false);
    await page.evaluate(()=>app.workspace.leftSplit.collapse());await page.waitForTimeout(300);});
  await check('더 보기 → ⋯ 메뉴가 화면 안에 열리고 Escape로 닫힘',async()=>{
    await tap(page.locator('.pfm-host-more'));const m=await openedMenu();
    const r=await m.boundingBox();assert.ok(r.x>=0&&r.x+r.width<=W+2&&r.y+r.height<=H+2,JSON.stringify(r));assert.ok(await m.locator('.menu-item').count()>0);
    await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.querySelector('.menu'),null,{timeout:2000});});
  await check('메뉴 → 하단 막대 ≡ 메뉴와 같은 리본 명령, 항목 실행 가능',async()=>{
    await tap(page.locator('.pfm-host-menu'));const m=await openedMenu();
    const r=await m.boundingBox();assert.ok(r.x>=0&&r.x+r.width<=W+2&&r.y+r.height<=H+2,JSON.stringify(r));await shot('ribbon-menu');
    const items=(await m.locator('.menu-item').allInnerTexts()).map(s=>s.trim());
    assert.deepEqual(items,await page.evaluate(()=>app.workspace.leftRibbon.items.filter(i=>!i.hidden).map(i=>i.title)));
    await tap(m.locator('.menu-item').filter({hasText:'사진 촬영 도우미 열기'}).first());
    assert.equal(await page.evaluate(()=>app.workspace.getLeavesOfType('photo-field-mobile').length),1);assert.equal((await chrome()).hidden,true);});
  await check('키보드(Enter)로 더 보기 → 버튼 바로 아래에 메뉴',async()=>{
    await page.locator('.pfm-host-more').focus();await page.keyboard.press('Enter');const m=await openedMenu();
    const r=await m.boundingBox(),b=await page.locator('.pfm-host-more').boundingBox();assert.ok(r.y>=b.y+b.height-2&&r.x>=0&&r.x+r.width<=W+1,JSON.stringify({r,b}));
    await page.keyboard.press('Escape');await page.waitForTimeout(300);});
  await check('사이드바 파일 목록에서 노트 열기 → 하단 막대·흐림 마스크·노트 제목줄 원래대로',async()=>{
    await openNote();await tap(page.locator('.pfm-host-sidebar'));
    const file=page.locator('.workspace-drawer.mod-left .nav-file-title').filter({hasText:'일반 노트'}).first();await file.waitFor({state:'visible',timeout:3000});
    await tap(file);await page.waitForTimeout(500);await page.evaluate(()=>app.workspace.leftSplit.collapse());await page.waitForTimeout(400);
    const s=await chrome();assert.equal(s.front,'markdown');assert.equal(s.hidden,false);assert.equal(s.nav,'flex');assert.ok(s.navOnScreen,'하단 막대가 화면 밖');
    if(await page.evaluate(()=>document.body.classList.contains('is-floating-nav')))assert.notEqual(s.mask,'none','일반 노트의 Obsidian 흐림 마스크가 사라짐');
    assert.notEqual(await page.evaluate(()=>{const h=app.workspace.getMostRecentLeaf(app.workspace.rootSplit).view.containerEl.querySelector(':scope>.view-header');return h&&getComputedStyle(h).display;}),'none');
    await shot('ordinary-note');});
  await check('플러그인 탭으로 돌아오면 다시 숨김',async()=>{
    await page.evaluate(async()=>{const l=app.workspace.getLeavesOfType('photo-field-mobile')[0];if(l)app.workspace.setActiveLeaf(l,{focus:true});else await app.plugins.plugins['photo-field-mobile'].open();});
    await page.waitForTimeout(400);const s=await chrome();assert.equal(s.front,'photo-field-mobile');assert.equal(s.hidden,true);assert.equal(s.nav,'none');assert.equal(s.mask,'none');});
  await check('오른쪽 사이드바에 연 화면: 버튼 줄 없음, 본문이 일반 노트면 막대 그대로',async()=>{
    const r=await page.evaluate(async()=>{app.workspace.detachLeavesOfType('photo-field-mobile');await app.workspace.getLeaf(false).openFile(app.vault.getFileByPath('일반 노트.md'));
      const leaf=app.workspace.getRightLeaf(false);await leaf.setViewState({type:'photo-field-mobile',active:false});await leaf.loadIfDeferred?.();await new Promise(r=>setTimeout(r,300));
      return {bar:!!leaf.view.containerEl.querySelector('.pfm-host-bar'),hidden:document.body.classList.contains('pfm-phone-navbar-hidden'),nav:getComputedStyle(document.querySelector('.mobile-navbar')).display};});
    assert.deepEqual(r,{bar:false,hidden:false,nav:'flex'});});
  await check('플러그인을 끄면 막대 복구, 다시 켜면 다시 숨김',async()=>{
    await front();assert.equal((await chrome()).hidden,true);
    await page.evaluate(()=>app.plugins.disablePlugin('photo-field-mobile'));await page.waitForTimeout(300);
    const off=await chrome();assert.equal(off.hidden,false);assert.equal(off.nav,'flex');
    await page.evaluate(()=>app.plugins.enablePlugin('photo-field-mobile'));await page.waitForTimeout(600);
    const on=await chrome();assert.equal(on.front,'photo-field-mobile');assert.equal(on.hidden,true);assert.equal(on.nav,'none');});
  await check('야간 모드: 화면 맨 아래까지 밝은 띠 없음',async()=>{
    await setNight(true);await top();await page.waitForTimeout(300);assert.equal((await chrome()).mask,'none');
    // 맨 아래 줄 픽셀이 야간 바탕처럼 어두운지 본다(마스크가 남으면 밝은 회색이 비친다).
    const png=await page.screenshot({clip:{x:0,y:H-6,width:W,height:4}});await shot('night');
    const bright=await page.evaluate(async b64=>{const img=new Image();img.src='data:image/png;base64,'+b64;await img.decode();const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const g=c.getContext('2d');g.drawImage(img,0,0);
      const d=g.getImageData(0,0,c.width,c.height).data;let max=0;for(let i=0;i<d.length;i+=4)max=Math.max(max,(d[i]+d[i+1]+d[i+2])/3);return max;},png.toString('base64'));
    // 마스크가 남았을 때 맨 아래는 회색(평균 130 안팎), 고친 뒤는 야간 바탕·빨간 글자라 100보다 훨씬 어둡다.
    assert.ok(bright<100,'맨 아래 밝기 '+bright);await setNight(false);});
  await check('앱을 다시 시작해도 복원된 화면에서 막대 숨김',async()=>{
    await front();await page.evaluate(()=>app.plugins.plugins['photo-field-mobile'].flush());await page.waitForTimeout(2500);
    await page.reload();await page.waitForFunction(()=>window.app?.workspace?.layoutReady&&app.plugins.plugins['photo-field-mobile'],null,{timeout:30000});await page.waitForTimeout(1500);
    const s=await chrome();assert.equal(s.front,'photo-field-mobile');assert.equal(s.hidden,true);assert.equal(s.nav,'none');assert.equal(s.mask,'none');});
  await check('검사 중 잡히지 않은 오류 없음',async()=>{assert.deepEqual(errors,[]);});
}finally{
  await page.evaluate(()=>{const p=app.plugins.plugins['photo-field-mobile'];if(p)p.state.inputs.nightMode=false;app.workspace.leftSplit.collapse();app.workspace.rightSplit.collapse();}).catch(()=>{});
  await render().catch(()=>{});
  const passed=results.filter(r=>r.passed).length;console.log(`RESULT ${passed}/${results.length}`);
  await writeFile(out,JSON.stringify({date:new Date().toISOString(),version,host:`macOS ${await obsidianLabel(page).catch(()=>'Obsidian ?')} mobile emulation, CDP ${W}x${H} touch`,actualIos:false,actualAndroid:false,results,errors},null,2));
  await browser.close();
  if(passed!==results.length)process.exitCode=1;
}
