import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {buildSync} from 'esbuild';

const require=createRequire(import.meta.url);
const {JSDOM}=require('jsdom') as {JSDOM:new (html:string,options:{runScripts:'outside-only'})=>{window:Window&typeof globalThis}};
const css=readFileSync('styles.css','utf8');

function bundle(entry:string):string {
  return buildSync({stdin:{contents:entry,resolveDir:process.cwd()},bundle:true,format:'cjs',external:['obsidian'],write:false}).outputFiles[0].text;
}

/** 휴대폰 여부와 리본 항목을 바꿔 가며 화면을 그린다. */
function renderView({isPhone,ribbon,inRoot=true}:{isPhone:boolean;ribbon:unknown[]|undefined;inRoot?:boolean}){
  const source=bundle(`export {PhotoView} from './src/view'; export {restore} from './src/storage'; export {updateShootingInput} from './src/shooting-presets';`);
  const {window}=new JSDOM('<div id="host"></div>',{runScripts:'outside-only'});
  const {document}=window;
  const host=document.getElementById('host')!;
  const calls:string[]=[];
  const rootSplit={};
  const app={workspace:{rootSplit,leftSplit:{toggle:()=>calls.push('sidebar')},leftRibbon:ribbon===undefined?undefined:{items:ribbon},trigger:(name:string)=>calls.push(`trigger:${name}`)}};
  class ItemView {
    containerEl=host;
    contentEl=host.appendChild(document.createElement('main'));
    app=app;
    leaf={getRoot:()=>inRoot?rootSplit:{}};
    onPaneMenu(){calls.push('pane-menu');}
  }
  class Menu {
    items:string[]=[];
    addItem(fn:(entry:unknown)=>void){const entry={setTitle:(t:string)=>{this.items.push(t);return entry;},setIcon:()=>entry,onClick:()=>entry};fn(entry);return this;}
    showAtMouseEvent(){calls.push(`menu:${this.items.join(',')}`);}
    showAtPosition(){calls.push(`menu:${this.items.join(',')}`);}
  }
  Object.assign(window.HTMLElement.prototype,{addClass(this:HTMLElement,name:string){this.classList.add(name);}});
  const out={exports:{}};
  new window.Function('module','require',source)(out,()=>({ItemView,Notice:class{},Menu,Platform:{isPhone},setIcon:(el:HTMLElement,icon:string)=>{el.dataset.icon=icon;}}));
  const {PhotoView,restore,updateShootingInput}=out.exports as {
    PhotoView:new (leaf:object,plugin:object)=>{render():void};
    restore:typeof import('../src/storage').restore;
    updateShootingInput:typeof import('../src/shooting-presets').updateShootingInput;
  };
  const state=restore(null);
  const plugin={state,saveError:'',persist:async()=>{},flush:async()=>{},refresh:()=>{},
    update:(key:keyof typeof state.inputs,value:typeof state.inputs[typeof key])=>updateShootingInput(state,key,value),
    saveNote:async()=>'',saveCheatsheet:async()=>'',setFocusInfinity:()=>{},report:(e:unknown)=>{throw e;},reportSaveError:(e:unknown)=>{throw e;}};
  new PhotoView({},plugin).render();
  return {window,host,calls};
}

test('휴대폰 화면 맨 위에 사이드바·더 보기·메뉴 버튼 줄을 두고 각각 Obsidian 기능을 연다',()=>{
  const {window,host,calls}=renderView({isPhone:true,ribbon:[{title:'오늘 노트',icon:'calendar',callback:()=>{}},{title:'숨김',icon:'x',hidden:true,callback:()=>{}}]});
  try{
    const root=host.querySelector('.pfm-root')!;
    assert.equal(root.firstElementChild?.className,'pfm-host-bar');
    assert.equal(root.children[1]?.className,'pfm-gear-bar');
    const buttons=[...host.querySelectorAll<HTMLButtonElement>('.pfm-host-bar button')];
    assert.deepEqual(buttons.map(b=>b.getAttribute('aria-label')),['사이드바 열기','더 보기','메뉴']);
    assert.deepEqual(buttons.map(b=>b.dataset.icon),['sidebar-toggle-button-icon','lucide-more-horizontal','lucide-menu']);
    for(const b of buttons)assert.equal(b.type,'button');
    for(const b of buttons)b.dispatchEvent(new window.MouseEvent('click',{bubbles:true,detail:1}));
    assert.deepEqual(calls,['sidebar','pane-menu','trigger:leaf-menu','menu:','menu:오늘 노트']);
  }finally{window.close();}
});

test('쓸 리본 항목이 없으면 메뉴 버튼을 만들지 않는다',()=>{
  const {window,host}=renderView({isPhone:true,ribbon:[]});
  try{assert.deepEqual([...host.querySelectorAll('.pfm-host-bar button')].map(b=>b.getAttribute('aria-label')),['사이드바 열기','더 보기']);}
  finally{window.close();}
});

test('휴대폰이 아니거나 사이드바에 열린 화면에는 버튼 줄이 없다',()=>{
  for(const options of [{isPhone:false,ribbon:[]},{isPhone:true,ribbon:[],inRoot:false}]){
    const {window,host}=renderView(options);
    try{
      assert.equal(host.querySelector('.pfm-host-bar'),null);
      assert.equal(host.querySelector('.pfm-root')!.firstElementChild?.className,'pfm-gear-bar');
    }finally{window.close();}
  }
});

test('본문 맨 앞이 이 화면일 때만 body 클래스를 붙이고, 끄면 지운다',()=>{
  const source=bundle(`export {default} from './src/main';`);
  const {window}=new JSDOM('<div></div>',{runScripts:'outside-only'});
  const g=globalThis as {document?:Document};
  const previous=g.document;
  g.document=window.document;
  try{
    const handlers:Record<string,()=>void>={};
    const cleanups:(()=>void)[]=[];
    let recent:{view?:{getViewType():string}}|null=null;
    class Plugin {
      app={workspace:{rootSplit:{},on:(name:string,fn:()=>void)=>{handlers[name]=fn;return name;},onLayoutReady:(fn:()=>void)=>fn(),getMostRecentLeaf:()=>recent}};
      registerEvent(){}
      register(fn:()=>void){cleanups.push(fn);}
    }
    const out={exports:{} as {default?:new ()=>object}};
    new window.Function('module','require',source)(out,()=>({Plugin,ItemView:class{},Notice:class{},Menu:class{},Platform:{isPhone:true},setIcon(){},normalizePath:(p:string)=>p,TFolder:class{}}));
    const plugin=new out.exports.default!() as {active:boolean;watchPhoneNavbar():void};
    plugin.active=true;
    const body=window.document.body.classList;
    plugin.watchPhoneNavbar();
    assert.equal(body.contains('pfm-phone-navbar-hidden'),false);
    const VIEW=bundle(`export {VIEW} from './src/view';`).match(/VIEW\s*=\s*"([^"]+)"/)?.[1];
    recent={view:{getViewType:()=>VIEW!}};
    handlers['active-leaf-change']();
    assert.equal(body.contains('pfm-phone-navbar-hidden'),true);
    recent={view:{getViewType:()=>'markdown'}};
    handlers['layout-change']();
    assert.equal(body.contains('pfm-phone-navbar-hidden'),false);
    recent={view:{getViewType:()=>VIEW!}};
    handlers['layout-change']();
    plugin.active=false;
    for(const fn of cleanups)fn();
    assert.equal(body.contains('pfm-phone-navbar-hidden'),false);
    // 끈 뒤 늦게 온 이벤트가 다시 숨기지 않는다.
    handlers['active-leaf-change']();
    assert.equal(body.contains('pfm-phone-navbar-hidden'),false);
  }finally{g.document=previous;window.close();}
});

test('휴대폰 본문에서만 상단 막대를 숨기고, 하단 막대는 body 클래스가 있을 때만 숨긴다',()=>{
  assert.ok(css.includes('.is-phone .mod-root .workspace-leaf-content:has(>.pfm-container)>.view-header{display:none;}'));
  assert.ok(css.includes('body.is-phone.pfm-phone-navbar-hidden:has(.pfm-container) .mobile-navbar{display:none;}'));
  assert.ok(css.includes('body.is-phone.pfm-phone-navbar-hidden:has(.pfm-container){--view-bottom-spacing:0px;}'));
  // 하단 막대를 숨기면 Obsidian이 그 뒤에 거는 아래쪽 흐림 마스크도 끈다(1.15.1).
  assert.ok(css.includes('body.is-phone.pfm-phone-navbar-hidden:has(.pfm-container) .mod-root{-webkit-mask-image:none;mask-image:none;}'));
  // 버튼은 44px 누름 영역을 지킨다.
  assert.match(css,/\.pfm-root \.pfm-host-button\{[^}]*min-width:44px;[^}]*min-height:44px;/);
});
