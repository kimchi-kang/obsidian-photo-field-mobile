import {presetDefaults} from '../src/shooting-presets';
import {test} from 'node:test';import assert from 'node:assert/strict';
import {defaults as filmDefaults,Equipment,Saved} from '../src/model';import {digitalDefaults as defaults} from './digital-reference';import {flash,exposureEV} from '../src/engine';import {restore,snapshot} from '../src/storage';import {applyEquipment} from '../src/presets';import {LatestWriter} from '../src/writer';import {note,validateNote} from '../src/note';
const gear:Equipment={id:'fixture',name:'합성 장비',conditions:'ISO100 full direct',source:'test only',table:{'35':30,'50':40},minDenominator:16,steps:'1,2,4,8,16'};
test('unsupported power remains theoretical and recommendation has matching distance and EV',()=>{const f=flash({...defaults,denominator:3,steps:gear.steps,minDenominator:16,iso:400,loss:1,cameraDistance:7});assert.equal(f.supported,false);assert.match(f.powerLabel,/이론값/);assert.ok(Math.abs(exposureEV(f.nearestDistance,f.r)-f.residual)<1e-12);assert.ok(!flash({...defaults,denominator:512}).supported);});
test('v1 migration preserves gear content and old inputs without inferring a selected device',()=>{const {id,...legacy}=gear;const old={version:1,inputs:{...defaults,aperture:8},equipment:[legacy]};const s=restore(old);assert.equal(s.version,2);assert.equal(s.inputs.aperture,8);assert.equal(s.inputs.gnMode,'manual');assert.deepEqual(s.equipment[0],{...gear,id:'legacy-1'});assert.deepEqual(s.migrationBackup,old);assert.deepEqual(restore(s),s);assert.equal(JSON.stringify(old).includes('legacy-1'),false);});
test('duplicate or missing ids migrate once and remain stable',()=>{const s=restore({version:1,equipment:[gear,gear,{...gear,id:''}]});assert.equal(new Set(s.equipment.map(e=>e.id)).size,3);assert.deepEqual(restore(s).equipment,s.equipment);});
test('equipment restore applies exact zoom data and missing zoom blocks stale GN',()=>{const s:Saved={...presetDefaults(),version:2,inputs:{...defaults,gnMode:'equipment',equipmentId:gear.id},equipment:[gear]};applyEquipment(s);assert.equal(flash(s.inputs).d,5);s.inputs.zoom=105;applyEquipment(s);assert.equal(s.inputs.gn,0);assert.throws(()=>flash(s.inputs),/GN 자료 없음/);assert.throws(()=>flash(restore(s).inputs),/GN 자료 없음/);s.inputs.zoom=35;applyEquipment(s);assert.equal(s.inputs.gn,30);});
test('manual mode restores independently of retained equipment id',()=>{const s=restore({version:2,inputs:{...defaults,equipmentId:gear.id,gn:12},equipment:[gear]});assert.equal(s.inputs.gnMode,'manual');assert.equal(s.inputs.gn,12);});
test('future data versions refuse migration rather than overwriting',()=>assert.throws(()=>restore({version:99}),/더 새/));
test('draft and deletion undo survive snapshots including blank numeric edits',()=>{const s=restore({version:2,inputs:defaults,equipment:[],draft:{name:'half-written',table:'35,'},deletedEquipment:{equipment:gear,index:0}});s.inputs.aperture=NaN;const back=restore(snapshot(s,defaults));assert.equal(back.draft?.table,'35,');assert.equal(back.deletedEquipment?.equipment.id,gear.id);assert.equal(back.inputs.aperture,4);});
test('latest writer coalesces a burst and flush saves final value',async()=>{const writes:number[]=[];const w=new LatestWriter<number>(async n=>{writes.push(n);});const pending=Array.from({length:120},(_,n)=>w.request(n));await w.flush();await Promise.all(pending);assert.deepEqual(writes,[119]);});
test('latest value arriving during a write is flushed without stale overwrite',async()=>{const writes:number[]=[];let release!:()=>void;const gate=new Promise<void>(r=>{release=r;});const w=new LatestWriter<number>(async n=>{writes.push(n);if(n===1)await gate;});const a=w.request(1);const flushing=w.flush();await new Promise(r=>setTimeout(r,0));const b=w.request(2),c=w.request(3);release();await flushing;await Promise.all([a,b,c]);assert.deepEqual(writes,[1,3]);});
test('failed save retains dirty data and explicit retry recovers',async()=>{let fail=true;const writes:number[]=[];const w=new LatestWriter<number>(async n=>{if(fail)throw Error('disk test');writes.push(n);});const p=w.request(7);const failed=assert.rejects(p,/disk/);await assert.rejects(w.flush(),/disk/);await failed;assert.ok(w.error);fail=false;await w.flush();assert.deepEqual(writes,[7]);assert.equal(w.error,null);});
test('sustained edits are not postponed indefinitely',async()=>{const writes:number[]=[];const w=new LatestWriter<number>(async n=>{writes.push(n);});const p=w.request(1);await new Promise(r=>setTimeout(r,110));await p;assert.deepEqual(writes,[1]);});
test('쓰는 동안 들어온 값은 쓰기가 끝난 뒤 새 80ms 창에서 쓴다',async()=>{
  const starts:number[]=[],ends:number[]=[];
  const w=new LatestWriter<number>(async()=>{starts.push(Date.now());await new Promise(r=>setTimeout(r,20));ends.push(Date.now());});
  void w.request(1);
  await new Promise(r=>setTimeout(r,90)); // 첫 쓰기(80~100ms) 도중
  await w.request(2);
  assert.equal(starts.length,2);
  assert.ok(starts[1]-ends[0]>=70,`두 번째 쓰기가 첫 쓰기 끝난 뒤 ${starts[1]-ends[0]}ms 만에 시작`);
});
test('드래그처럼 매 프레임 바꿔도 쓰기는 80ms 창마다 한 번이고 flush는 마지막 값을 바로 쓴다',async()=>{
  const writes:number[]=[];
  const w=new LatestWriter<number>(async n=>{writes.push(n);await new Promise(r=>setTimeout(r,15));});
  const start=Date.now();
  for(let n=1;n<=40;n++){void w.request(n).catch(()=>{});await new Promise(r=>setTimeout(r,16));}
  // 실제로 흐른 시간 기준으로 80ms 창마다 많아야 한 번. 예전에는 쓰기가 끝나자마자 다음 쓰기가 붙어 이 서너 배를 썼다.
  const elapsed=Date.now()-start;
  assert.ok(writes.length<=Math.ceil(elapsed/80)+1,`${elapsed}ms 동안 ${writes.length}번 씀`);
  // flush는 다음 창을 기다리지 않는다: 진행 중인 쓰기 하나와 마지막 값 쓰기 하나(각 15ms)면 끝난다.
  const flushed=Date.now();await w.flush();
  assert.ok(Date.now()-flushed<70,`flush ${Date.now()-flushed}ms`);
  assert.equal(writes.at(-1),40);
});
test('겹쳐 부른 flush는 모두 마지막 값의 쓰기가 끝난 뒤에 돌아온다',async()=>{
  const done:number[]=[];
  const w=new LatestWriter<number>(async n=>{await new Promise(r=>setTimeout(r,20));done.push(n);});
  void w.request(1);await new Promise(r=>setTimeout(r,85)); // 타이머가 시작한 1 쓰기 도중
  void w.request(2);
  const first=w.flush(),second=w.flush();
  await second;assert.deepEqual(done,[1,2]);
  await first;assert.deepEqual(done,[1,2]);
});
test('쓰는 도중 들어온 새 값은 앞선 쓰기가 실패해도 새 창에서 쓰고, 실패한 값은 혼자 다시 쓰지 않는다',async()=>{
  const attempts:number[]=[],done:number[]=[];
  const w=new LatestWriter<number>(async n=>{attempts.push(n);await new Promise(r=>setTimeout(r,20));if(n===1)throw Error('disk test');done.push(n);});
  const one=w.request(1),oneFailed=assert.rejects(one,/disk/);
  await new Promise(r=>setTimeout(r,85));
  const two=w.request(2);
  await oneFailed;await two;
  assert.deepEqual(done,[2]);
  // 새 값이 없을 때 실패한 값은 다음 요청이나 flush까지 기다린다.
  const three=w.request(1),threeFailed=assert.rejects(three,/disk/);await threeFailed;
  await new Promise(r=>setTimeout(r,250));
  assert.deepEqual(attempts,[1,2,1]);
  await assert.rejects(w.flush(),/disk/);
});
test('note includes version, device attribution and theoretical power classification',()=>{const i={...defaults,gnMode:'equipment' as const,equipmentId:gear.id,denominator:3,steps:gear.steps,minDenominator:16};const md=note(i,new Date(),{version:'1.2.0',equipment:gear});for(const s of ['1.2.0',gear.name,gear.source,'이론값·장비 미지원 출력','GN 측정 줌 mm','해당 단계 예상 거리'])assert.ok(md.includes(s),s);});
test('inactive blanks allow valid note while active invalid input and HSS do not',()=>{validateNote({...defaults,flashDistance:NaN,coc:NaN,horizontal:NaN,vertical:NaN});assert.throws(()=>validateNote({...defaults,aperture:NaN}));assert.throws(()=>validateNote({...defaults,mode:'hss'}));assert.throws(()=>validateNote({...defaults,linked:false,flashDistance:NaN}));});
test('manual GN settings survive switching to equipment and back after restoration',async()=>{const {selectEquipment,setGnMode}=await import('../src/presets');const s=restore({version:2,inputs:{...defaults,gn:17,conditions:'manual measurement'},equipment:[gear]});selectEquipment(s,gear.id);assert.equal(s.inputs.gn,40);const back=restore(s);setGnMode(back,'manual');assert.equal(back.inputs.gn,17);assert.equal(back.inputs.conditions,'manual measurement');});
test('blank manual value before choosing device restores last finite manual snapshot',async()=>{const {selectEquipment,setGnMode}=await import('../src/presets');const previous={...defaults,gn:17};const s=restore({version:2,inputs:{...previous},equipment:[gear]});s.inputs.gn=NaN;selectEquipment(s,gear.id);const back=restore(snapshot(s,previous));setGnMode(back,'manual');assert.equal(back.inputs.gn,17);});
