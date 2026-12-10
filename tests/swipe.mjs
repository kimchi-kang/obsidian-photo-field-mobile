import {chromium} from 'playwright';
import {writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {obsidianLabel} from './obsidian-version.mjs';
const browser=await chromium.connectOverCDP('http://127.0.0.1:9338');
const page=browser.contexts()[0].pages().find(p=>p.url().startsWith('app://obsidian.md/index.html'));
const cdp=await page.context().newCDPSession(page);const results=[];
const run=f=>page.evaluate(f);const pass=name=>{results.push(name);console.log('PASS '+name);};
const closed=()=>run(()=>({left:app.workspace.leftSplit.collapsed,right:app.workspace.rightSplit.collapsed}));
// 서랍이 닫히는 애니메이션(약 0.4초)이 끝나기 전에 다음 스와이프를 보내면 서랍이 다시 열리므로, 배경막이 사라지고 서랍이 숨을 때까지 기다린다.
const collapse=async()=>{await run(()=>{app.workspace.leftSplit.collapse();app.workspace.rightSplit.collapse();});
 await page.waitForFunction(()=>!document.querySelector('.workspace-drawer-backdrop')&&[...document.querySelectorAll('.workspace-drawer')].every(e=>getComputedStyle(e).display==='none'),null,{timeout:3000});await page.waitForTimeout(100);};
async function swipe(x1,y1,x2,y2){await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x1,y:y1}]});for(let step=1;step<=12;step++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x1+(x2-x1)*step/12,y:y1+(y2-y1)*step/12}]});await page.waitForTimeout(20);}await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForTimeout(250);}
try{
 assert.equal(await run(()=>app.vault.adapter.basePath),'/private/tmp/photo-field-qa-vault');
 await run(()=>{if(!app.isMobile)app.emulateMobile(true);});await page.waitForFunction(()=>app.workspace.layoutReady);
 await run(async()=>{await app.plugins.disablePlugin('photo-field-mobile');await app.plugins.enablePlugin('photo-field-mobile');await app.plugins.plugins['photo-field-mobile'].open();});
 await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,mobile:true,deviceScaleFactor:1});await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
 await page.locator('.pfm-root').waitFor();await collapse();
 // Control: the unguarded same surface must actually reproduce the sidebar gesture.
 await page.locator('.workspace-leaf-content[data-type=photo-field-mobile]').evaluate(e=>delete e.dataset.ignoreSwipe);
 await swipe(50,400,330,400);const before=await closed();assert.equal(before.left,false,'control gesture should open the left sidebar');pass('unguarded control reproduces sidebar opening');
 await collapse();await page.locator('.workspace-leaf-content[data-type=photo-field-mobile]').evaluate(e=>e.dataset.ignoreSwipe='true');
 for(const [x1,x2] of [[50,330],[330,50],[3,330],[387,30]]){await swipe(x1,400,x2,400);assert.deepEqual(await closed(),{left:true,right:true});}
 pass('both horizontal directions and edge starts keep sidebars closed');
 const content=page.locator('.pfm-container');await content.evaluate(e=>{e.scrollTop=0;});await swipe(200,650,200,300);assert.ok(await content.evaluate(e=>e.scrollTop)>30);pass('native vertical touch scrolling remains functional');
 // 앞서 남은 조리개가 끌기 끝 위치(70%)와 같으면 값이 안 바뀐 것처럼 보이므로 가운데(f/4)에서 시작한다.
 await run(()=>{const p=app.plugins.plugins['photo-field-mobile'];p.update('aperture',4);for(const l of app.workspace.getLeavesOfType('photo-field-mobile'))l.view.render();});
 const slider=page.locator('[data-range=aperture]');await slider.scrollIntoViewIfNeeded();const box=await slider.boundingBox();const beforeValue=await slider.inputValue();await swipe(box.x+box.width*.3,box.y+box.height/2,box.x+box.width*.7,box.y+box.height/2);assert.notEqual(await slider.inputValue(),beforeValue);assert.deepEqual(await closed(),{left:true,right:true});pass('range dragging changes aperture without opening sidebars');
 await run(()=>{const p=app.plugins.plugins['photo-field-mobile'];p.update('aperture',4);});
 const cleanup=await run(async()=>{const leaf=app.workspace.getLeavesOfType('photo-field-mobile')[0],el=leaf.view.containerEl;leaf.detach();const cleared=!el.hasAttribute('data-ignore-swipe');await app.plugins.plugins['photo-field-mobile'].open();return {cleared,restored:app.workspace.getLeavesOfType('photo-field-mobile')[0].view.containerEl.dataset.ignoreSwipe==='true'};});assert.deepEqual(cleanup,{cleared:true,restored:true});pass('closing cleans attribute and reentry restores scoped guard');
 await run(async()=>{const p=app.plugins.plugins['photo-field-mobile'];const file=app.vault.getFileByPath('Swipe-control.md')??await app.vault.create('Swipe-control.md','# Control\n\nOrdinary note.');await app.workspace.getLeaf(false).openFile(file);});await collapse();await swipe(50,400,330,400);assert.equal((await closed()).left,false);pass('ordinary notes still retain standard sidebar gestures');
 await writeFile(process.env.QA_OUT??'docs/swipe-results.json',JSON.stringify({date:new Date().toISOString(),host:`macOS ${await obsidianLabel(page)} mobile emulation / CDP touch`,actualIos:false,actualAndroid:false,results},null,2));
}finally{
 // 마지막 검사는 왼쪽 사이드바를 연 채로 끝난다. 열어 두면 휴대폰 화면이 옆으로 밀려 다음 검사(mobile-entry.mjs)가 하단 막대를 못 누른다.
 await run(()=>{app.workspace.leftSplit.collapse();app.workspace.rightSplit.collapse();}).catch(()=>{});
 await browser.close();
}
