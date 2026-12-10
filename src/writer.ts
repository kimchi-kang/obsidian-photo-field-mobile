/**
 * Bounded coalescing: first edit starts an 80ms window; later edits never extend it.
 * 창이 끝나 쓰는 동안 들어온 값은 그 쓰기가 끝난 뒤 새 창을 열어 쓴다. 바로 이어 쓰면 드래그하는 동안
 * 쓰기가 끝나자마자 다음 쓰기가 붙어(초당 수십 번) 창이 의미가 없어진다. flush()는 기다리지 않고 남은 값을 모두 쓴다.
 */
export class LatestWriter<T> {
  private pending?:T;private timer?:ReturnType<typeof setTimeout>;private running?:Promise<void>;
  private waiting?:{promise:Promise<void>;resolve:()=>void;reject:(e:unknown)=>void};
  error:unknown=null;
  constructor(private write:(data:T)=>Promise<void>,private status:()=>void=()=>{}){}
  request(data:T):Promise<void>{
    this.pending=data;
    if(!this.waiting){let resolve!:()=>void,reject!:(e:unknown)=>void;const promise=new Promise<void>((a,b)=>{resolve=a;reject=b;});this.waiting={promise,resolve,reject};}
    this.schedule();
    return this.waiting.promise;
  }
  /** 쓰는 중이 아니고 남은 값이 있으면 80ms 창을 연다. */
  private schedule():void{
    if(this.timer||this.running||this.pending===undefined)return;
    this.timer=setTimeout(()=>{
      this.timer=undefined;
      // 그사이 flush()가 쓰기 시작했으면 그 flush()가 남은 값까지 쓴다.
      if(this.running||this.pending===undefined)return;
      const data=this.pending;
      // 실패한 값은 다음 request()나 flush()까지 다시 쓰지 않는다(망가진 저장소를 계속 두드리지 않게).
      // 쓰는 도중 들어온 더 새 값은 앞선 쓰기의 성패와 상관없이 새 창에서 쓴다.
      void this.writeOnce().then(()=>this.schedule(),()=>{if(this.pending!==data)this.schedule();});
    },80);
  }
  /** 남은 값을 바로 모두 쓴다. 여러 곳에서 겹쳐 불러도 각자 마지막 쓰기와 검증이 끝날 때까지 기다린다. */
  async flush():Promise<void>{
    while(this.running||this.pending!==undefined){
      if(this.timer){clearTimeout(this.timer);this.timer=undefined;}
      if(this.running)await this.running;
      else await this.writeOnce();
    }
  }
  private async writeOnce():Promise<void>{
    const data=this.pending as T,waiting=this.waiting;this.pending=undefined;this.waiting=undefined;
    this.running=Promise.resolve().then(()=>this.write(data)).then(()=>{this.error=null;waiting?.resolve();},e=>{if(this.pending===undefined)this.pending=data;this.error=e;waiting?.reject(e);throw e;});
    try{await this.running;}finally{this.running=undefined;this.status();}
  }
}
