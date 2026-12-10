import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {diagram,sceneUpperLimit} from '../src/diagram';
import {DomPatch,HTML_NS,SVG_NS} from '../src/dom-patch';
import {defaults} from '../src/model';
import type {Inputs} from '../src/model';
import {flash,optics} from '../src/engine';
import {safeShootingRange} from '../src/flash-tools';
import type {SafeRange} from '../src/flash-tools';

const require=createRequire(import.meta.url);
const {JSDOM}=require('jsdom') as {JSDOM:new (html:string)=>{window:Window&typeof globalThis}};
type Args=[Inputs,number,ReturnType<typeof optics>|undefined,ReturnType<typeof flash>|undefined,SafeRange|undefined];

/** diagram()은 전역 document를 쓰므로 jsdom 문서를 잠시 전역에 둔다. */
function withDom(run:(window:Window&typeof globalThis)=>void):void {
  const {window}=new JSDOM('<div></div>');
  const g=globalThis as {document?:Document};
  const previous=g.document;g.document=window.document;
  try{run(window);}finally{g.document=previous;window.close();}
}

/** 속성 순서와 그림마다 붙는 id 번호를 빼고 DOM을 글로 바꾼다. */
function serialize(node:Node):string {
  if(node.nodeType===3)return JSON.stringify(node.nodeValue);
  const element=node as Element;
  const attrs=Array.from(element.attributes).map(a=>`${a.name}=${JSON.stringify(a.value.replace(/pfm-scene-\d+/g,'pfm-scene-#'))}`).sort().join(' ');
  return `<${element.namespaceURI===SVG_NS?'svg:':''}${element.localName} ${attrs}>${Array.from(element.childNodes).map(serialize).join('')}</>`;
}
const serializeHost=(host:Element)=>Array.from(host.childNodes).map(serialize).join('\n');

function scene(overrides:Partial<Inputs>,max?:number,edit?:{depth?:Partial<ReturnType<typeof optics>>|null;light?:Partial<ReturnType<typeof flash>>|null;safe?:SafeRange}):Args {
  const i:Inputs={...defaults,...overrides};
  let depth:ReturnType<typeof optics>|undefined,light:ReturnType<typeof flash>|undefined;
  try{depth=optics(i);}catch{/* 입력 오류 그림 */}
  if(i.flashOn){try{light=flash(i);}catch{/* 플래시 계산 불가 그림 */}}
  if(edit?.depth===null)depth=undefined;else if(edit?.depth&&depth)depth={...depth,...edit.depth};
  if(edit?.light===null)light=undefined;else if(edit?.light&&light)light={...light,...edit.light};
  const safe=edit&&'safe' in edit?edit.safe:i.flashOn&&i.linked?safeShootingRange(true,depth,light):undefined;
  return [i,max??sceneUpperLimit(i,depth?.far),depth,light,safe];
}

// 그림의 분기를 하나씩 건드리는 장면들. 어떤 순서로 바뀌어도 새로 그린 것과 같아야 한다.
const cases:Args[]=[
  scene({cameraDistance:3}),
  scene({cameraDistance:3,aperture:0}),
  scene({cameraDistance:3,focusInfinity:true}),
  scene({cameraDistance:25},10),
  scene({cameraDistance:3,flashOn:true,linked:true}),
  scene({cameraDistance:3,flashOn:true,linked:true},10,{safe:{kind:'range',near:10,far:14}}),
  scene({cameraDistance:3,flashOn:true,linked:true},10,{light:null}),
  scene({cameraDistance:3,flashOn:true,linked:false,flashDistance:6}),
  scene({cameraDistance:3,zoneOn:true,zoneGoal:'range'}),
  scene({cameraDistance:3,zoneOn:true,zoneGoal:'range'},5,{depth:{near:7,far:9}}),
  scene({cameraDistance:3,zoneOn:true,zoneGoal:'infinity',flashOn:true,linked:true}),
  scene({cameraDistance:3,zoneOn:true,zoneGoal:'range',aperture:0}),
];

test('DomPatch는 같은 태그를 다시 쓰고, 바뀐 속성·글자만 고치고, 안 쓴 자식을 지운다',()=>withDom(window=>{
  const host=window.document.createElement('div');
  const draw=(items:[string,Record<string,string|number>,string?][])=>{
    const patch=new DomPatch(host);
    const made=items.map(([tag,attrs,text])=>patch.el(SVG_NS,tag,attrs,text,host));
    patch.finish();return made;
  };
  const [rect,line,label]=draw([['rect',{x:1,class:'a'}],['line',{x1:2}],['text',{x:3},'하나']]);
  const textNode=label.firstChild;
  // 앞의 rect가 빠지면 뒤의 line·text를 그대로 쓴다. 글자는 글자 노드의 값만 바꾼다.
  const [line2,label2]=draw([['line',{x1:5}],['text',{y:4},'둘']]);
  assert.equal(line2,line);assert.equal(label2,label);assert.equal(rect.parentNode,null);
  assert.equal(label2.getAttribute('x'),null);assert.equal(label2.getAttribute('y'),'4');assert.equal(label2.textContent,'둘');
  assert.equal(label2.firstChild,textNode);
  // 앞에 새 요소가 생기면 끼워 넣고 뒤 요소는 그대로 쓴다.
  const [circle,line3,label3]=draw([['circle',{r:1}],['line',{x1:5}],['text',{y:4},'']]);
  assert.equal(line3,line);assert.equal(label3,label);assert.equal(host.firstChild,circle);
  assert.equal(label3.childNodes.length,0);
  // 같은 이름이라도 이름공간이 다르면 다른 요소다(svg의 a와 HTML의 a).
  const [svgLink]=draw([['a',{href:'#'}]]);
  const patch=new DomPatch(host);
  const link=patch.el(HTML_NS,'a',{href:'#'},'글',host);patch.finish();
  assert.notEqual(link,svgLink);assert.equal(link.namespaceURI,HTML_NS);assert.deepEqual(Array.from(host.childNodes),[link]);
}));

test('장면 그림을 어떤 순서로 바꿔 그려도 빈 곳에 새로 그린 것과 같다',()=>withDom(window=>{
  const fresh=(args:Args)=>{const host=window.document.createElement('figure');diagram(host,...args);return serializeHost(host);};
  for(const before of cases)for(const after of cases){
    const host=window.document.createElement('figure');
    diagram(host,...before);diagram(host,...after);
    assert.equal(serializeHost(host),fresh(after));
  }
  // 실제 계산값으로 만든 무작위 장면을 한 그림에 이어서 그린다.
  let seed=20261211;
  const random=()=>{seed=(seed*1103515245+12345)%2147483648;return seed/2147483648;};
  const pick=<T,>(items:T[])=>items[Math.floor(random()*items.length)];
  const host=window.document.createElement('figure');
  for(let k=0;k<400;k++){
    const args=scene({
      zoneOn:random()<.4,zoneGoal:pick(['infinity','range'] as const),flashOn:random()<.5,linked:random()<.7,focusInfinity:random()<.15,
      focal:pick([14,35,50,135,NaN]),aperture:pick([1.4,2.8,5.6,8,16,22,0]),cameraDistance:pick([.25,.5,1.7,3,4.4,7.5,12,30,45,NaN,0]),
      flashDistance:pick([.5,2,6,25]),gn:pick([11,36,60]),denominator:pick([1,4,16,128]),iso:pick([100,1600]),
    },random()<.8?undefined:pick([5,10,15,30]));
    diagram(host,...args);
    assert.equal(serializeHost(host),fresh(args),`장면 ${k}`);
  }
}));

test('거리만 바뀌면 요소를 새로 만들지 않고, 같은 값이면 DOM을 건드리지 않으며 id 참조와 포커스가 유지된다',()=>withDom(window=>{
  const {document}=window;
  const realCreate=document.createElementNS.bind(document);let created=0;
  document.createElementNS=((ns:string,tag:string)=>{created++;return realCreate(ns,tag);}) as typeof document.createElementNS;
  for(const mode of [{},{flashOn:true,linked:true},{zoneOn:true,zoneGoal:'range' as const},{zoneOn:true,zoneGoal:'range' as const,flashOn:true,linked:true}]){
    const host=document.createElement('figure');document.body.append(host);
    diagram(host,...scene({...mode,cameraDistance:2},10));
    const svg=host.firstChild as SVGSVGElement,subject=host.querySelector<SVGElement>('[data-pfm-subject]');
    const id=svg.getAttribute('aria-labelledby');
    assert.ok(subject,JSON.stringify(mode));
    subject.focus();
    const focused=document.activeElement;
    assert.equal(focused,subject);
    created=0;
    for(let d=1.5;d<4.5;d+=.05)diagram(host,...scene({...mode,cameraDistance:d},10));
    assert.equal(created,0,JSON.stringify(mode));
    assert.equal(host.firstChild,svg);
    assert.equal(host.querySelector('[data-pfm-subject]'),subject);
    assert.equal(document.activeElement,focused);
    assert.equal(svg.getAttribute('aria-labelledby'),id);
    // 그림 안의 모든 id 참조가 그림 안에서 풀린다.
    const refs=Array.from(svg.querySelectorAll('*')).flatMap(e=>Array.from(e.attributes).flatMap(a=>[...a.value.matchAll(/url\(#([^)]+)\)/g)].map(m=>m[1])));
    for(const ref of [...refs,id!.replace(/^#/,'')])assert.ok(svg.querySelector(`[id="${ref}"]`),ref);
    // 같은 값으로 다시 그리면 바뀌는 것이 없다.
    const observer=new window.MutationObserver(()=>{});
    observer.observe(host,{subtree:true,childList:true,attributes:true,characterData:true});
    diagram(host,...scene({...mode,cameraDistance:4.45},10));
    observer.takeRecords();
    diagram(host,...scene({...mode,cameraDistance:4.45},10));
    assert.deepEqual(observer.takeRecords().map(r=>`${r.type}:${(r.target as Element).localName}:${r.attributeName}`),[]);
    observer.disconnect();host.remove();
  }
}));
