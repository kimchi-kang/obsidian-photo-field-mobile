import {Plugin,WorkspaceLeaf,Notice,normalizePath,TFolder,Platform} from 'obsidian';
import {Inputs,Saved} from './model';
import {restore,snapshot,verifiedWrite} from './storage';
import {LatestWriter} from './writer';
import {applyEquipment,selectedEquipment,setGnMode} from './presets';
import {PhotoView,VIEW} from './view';
import {cheatsheetNote,note,noteTimestamp,validateNote,modeNoteScope} from './note';
import {selectedPreset,updateShootingInput} from './shooting-presets';
import {infinityFocus} from './zone';
/** 휴대폰 본문 맨 앞이 이 화면일 때 body에 붙여 Obsidian 하단 막대를 숨기는 클래스(styles.css). */
const PHONE_NAVBAR_HIDDEN='pfm-phone-navbar-hidden';
// 테스트는 Platform 없이 obsidian을 흉내 내므로 없으면 휴대폰이 아닌 것으로 본다.
const isPhone=()=>(Platform as {isPhone?:boolean}|undefined)?.isPhone===true;
export default class PhotoPlugin extends Plugin {
  state!:Saved;
  private writer!:LatestWriter<()=>Saved>;
  private notes:Promise<unknown>=Promise.resolve();
  saveError='';private noteNotice?:Notice;
  private active=false;
  private stableInputs!:Inputs;
  private opening:Promise<void>|null=null;
  async onload():Promise<void> {
    const data:unknown=await this.loadData();
    this.state=restore(data);this.stableInputs={...this.state.inputs};this.active=true;
    this.writer=new LatestWriter(produce=>{const data=produce();return verifiedWrite(data,()=>this.saveData(data),()=>this.app.vault.adapter.read(normalizePath(`${this.manifest.dir??`${this.app.vault.configDir}/plugins/${this.manifest.id}`}/data.json`)));},()=>{if(this.writer.error&&!this.saveError)this.report(this.writer.error);this.saveError=this.writer.error?`설정 저장 실패: ${this.writer.error instanceof Error?this.writer.error.message:String(this.writer.error)} · 다시 저장하세요.`:'';for(const leaf of this.app.workspace.getLeavesOfType(VIEW))if(leaf.view instanceof PhotoView)leaf.view.updateSaveStatus();});
    const flush=()=>{void this.flush().catch(e=>this.reportSaveError(e));};
    this.registerDomEvent(document,'visibilitychange',()=>{if(document.visibilityState==='hidden')flush();});
    this.registerDomEvent(window,'pagehide',flush);
    this.registerView(VIEW,(leaf:WorkspaceLeaf)=>new PhotoView(leaf,this));
    this.watchPhoneNavbar();
    this.addCommand({id:'open',name:'촬영 계산 열기',icon:'camera',callback:()=>{void this.open().catch(e=>this.report(e));}});
    this.addCommand({id:'save-note',name:'노트로 저장',callback:()=>{void this.saveNote().catch(e=>this.report(e));}});
    this.addCommand({id:'save-cheatsheet',name:'현재 장비로 거리별 치트시트 저장',callback:()=>{void this.saveCheatsheet().catch(e=>this.report(e));}});
    this.addRibbonIcon('camera','사진 촬영 도우미 열기',()=>{void this.open().catch(e=>this.report(e));});
    const inputs=data&&typeof data==='object'&&'inputs' in data?data.inputs:undefined;
    if(inputs&&typeof inputs==='object'&&(
      !('flashOn' in inputs)||typeof inputs.flashOn!=='boolean'||!('zoneOn' in inputs)||typeof inputs.zoneOn!=='boolean'
    ))void this.persist().catch(e=>this.reportSaveError(e));
  }
  report(e:unknown):void {console.error('Photo Field Mobile',e);new Notice(`사진 촬영 도우미: ${e instanceof Error?e.message:String(e)}`);}
  open():Promise<void> {
    if(this.opening)return this.opening;
    this.opening=this.openView().finally(()=>{this.opening=null;});return this.opening;
  }
  private async openView():Promise<void> {
    // Obsidian이 마지막으로 분리한 리프를 교체할 때까지 한 턴 기다린다.
    await new Promise<void>(resolve=>window.setTimeout(resolve,0));
    if(!this.active)return;
    let leaf=this.app.workspace.getLeavesOfType(VIEW)[0];
    if(!leaf){leaf=this.app.workspace.getLeaf(false);await leaf.setViewState({type:VIEW,active:true});}
    if(this.active)await this.app.workspace.revealLeaf(leaf);
  }
  persist():Promise<void> {
    // 유한한 입력값은 즉시 stableInputs에 기록하고, 전체 상태의 깊은 복사는 실제 저장(flush) 직전에 한 번만 수행한다.
    for(const key of Object.keys(this.state.inputs) as (keyof Inputs)[]){
      const value=this.state.inputs[key];
      if(typeof value!=='number'||Number.isFinite(value))Object.assign(this.stableInputs,{[key]:value});
    }
    return this.writer.request(()=>snapshot(this.state,this.stableInputs));
  }
  async flush():Promise<void>{if(this.writer)await this.writer.flush();}
  reportSaveError(e:unknown):void {if(!this.saveError){this.saveError='설정 저장 실패 · 다시 저장하세요.';this.report(e);}for(const leaf of this.app.workspace.getLeavesOfType(VIEW))if(leaf.view instanceof PhotoView)leaf.view.updateSaveStatus();}
  refresh(source:PhotoView):void {for(const leaf of this.app.workspace.getLeavesOfType(VIEW))if(leaf.view instanceof PhotoView&&leaf.view!==source)leaf.view.render();}
  saveNote():Promise<string> {
    const i={...this.state.inputs},equipment=selectedEquipment(this.state),date=new Date();
    const scope=modeNoteScope(i);
    // 존 포커싱은 화면에 보이는 그대로 적는다. ∞까지 선명이면 안내한 거리링 위치에 초점을 둔 결과다.
    i.zoneFlow='current';
    try{
      if(i.zoneOn&&i.zoneGoal==='infinity')Object.assign(i,{cameraDistance:infinityFocus(i).ring,focusInfinity:false});
      validateNote(i,scope);
      return this.writeNote(note(i,date,{version:this.manifest.version,equipment,scope,...this.notePresets()}),date,'촬영 계산');
    }catch(e){return Promise.reject(e);}
  }
  async saveCheatsheet():Promise<string> {
    const i={...this.state.inputs},equipment=selectedEquipment(this.state),date=new Date();
    return this.writeNote(cheatsheetNote(i,date,{version:this.manifest.version,equipment,...this.notePresets()}),date,'거리별 치트시트');
  }
  private notePresets() {
    return {camera:selectedPreset(this.state,'cameras'),lens:selectedPreset(this.state,'lenses'),film:selectedPreset(this.state,'films')};
  }
  private writeNote(content:string,date:Date,title:string):Promise<string> {
    const task=this.notes.catch(()=>undefined).then(async()=>{
      const folder=normalizePath('사진 촬영 계산');
      if(!this.app.vault.getAbstractFileByPath(folder))try{await this.app.vault.createFolder(folder);}catch(e){if(!(this.app.vault.getAbstractFileByPath(folder) instanceof TFolder))throw e;}
      if(!(this.app.vault.getAbstractFileByPath(folder) instanceof TFolder))throw Error('저장 폴더 경로에 파일이 있습니다. 다른 이름으로 옮겨주세요.');
      const base=`${folder}/${title} ${noteTimestamp(date)}`;
      for(let n=0;n<1000;n++){
        const path=`${base}${n?'-'+n:''}.md`;if(this.app.vault.getAbstractFileByPath(path))continue;
        try{await this.app.vault.create(path,content);this.noteNotice?.hide();this.noteNotice=new Notice(`저장 완료: ${path}`,2500);return path;}catch(e){if(!this.app.vault.getAbstractFileByPath(path))throw e;}
      }throw Error('새 노트 이름을 확보하지 못했습니다. 다시 저장하세요.');
    });this.notes=task;return task;
  }
  update<K extends keyof Inputs>(key:K,value:Inputs[K]):void {if(key==='gnMode'){setGnMode(this.state,value as Inputs['gnMode']);return;}updateShootingInput(this.state,key,value);if(key==='zoom')applyEquipment(this.state);
    if(['gn','gnZoom','conditions','steps','minDenominator'].includes(key)&&this.state.inputs.gnMode==='equipment'){this.state.inputs.gnMode='manual';}}
  setFocusInfinity(on:boolean):void {this.state.inputs.focusInfinity=on;}
  /**
   * 휴대폰 본문에서 이 화면이 맨 앞에 있는 동안 Obsidian 하단 막대를 숨긴다.
   * 시작 때 복원된 탭은 아직 지연 뷰라 본문에서 마지막으로 쓴 탭의 뷰 종류로 판단하고, 열고 닫을 때마다 다시 맞춘다.
   */
  private watchPhoneNavbar():void {
    if(!isPhone()||typeof document==='undefined')return;
    const sync=()=>this.syncPhoneNavbar();
    this.registerEvent(this.app.workspace.on('active-leaf-change',sync));
    this.registerEvent(this.app.workspace.on('layout-change',sync));
    this.app.workspace.onLayoutReady(sync);
    this.register(()=>document.body.classList.remove(PHONE_NAVBAR_HIDDEN));
  }
  private syncPhoneNavbar():void {
    // 꺼진 뒤 늦게 도착한 onLayoutReady가 클래스를 다시 붙여 막대가 계속 숨는 일을 막는다.
    if(!this.active||!isPhone())return;
    const workspace=this.app.workspace;
    const leaf=workspace.getMostRecentLeaf(workspace.rootSplit);
    document.body.classList.toggle(PHONE_NAVBAR_HIDDEN,leaf?.view?.getViewType()===VIEW);
  }
  onunload():void {this.active=false;this.noteNotice?.hide();void this.flush().catch(e=>this.reportSaveError(e));
    for(const leaf of this.app.workspace.getLeavesOfType(VIEW))if(leaf.view instanceof PhotoView)leaf.view.dispose();
    // 업데이트나 재로드 후 Obsidian이 같은 위치에 화면을 복원하도록 리프를 보존한다.
  }
}
