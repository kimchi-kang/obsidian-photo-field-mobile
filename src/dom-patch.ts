/**
 * 매번 같은 순서로 요소를 그리는 코드(장면 그림)를 위한 제자리 갱신.
 * 부모마다 지난번 자식을 앞에서부터 차례로 짝지어, 태그가 같으면 그 요소를 그대로 쓰고 달라진 속성·글자만 바꾼다.
 * 결과는 빈 부모에 새로 그린 DOM과 같다(속성 순서만 다를 수 있다). 다 그린 뒤 finish()로 이번에 안 쓴 자식을 지운다.
 */
export const HTML_NS='http://www.w3.org/1999/xhtml';
export const SVG_NS='http://www.w3.org/2000/svg';
export type Attrs=Record<string,string|number>;
// 짝이 안 맞으면 이만큼 뒤까지 같은 태그를 찾는다. 조건부 요소 몇 개가 빠져도 뒤 요소를 다시 쓰기 위한 것.
const LOOKAHEAD=6;
const own=Object.prototype.hasOwnProperty;

export class DomPatch {
  // 부모별로 다음에 짝지을 지난번 자식. null이면 더 쓸 자식이 없다.
  private readonly cursor=new Map<Node,ChildNode|null>();
  constructor(root:Node){this.cursor.set(root,root.firstChild);}

  el(ns:string,tag:string,attrs:Attrs,text:string|undefined,parent:Node):Element {
    const start=this.cursor.has(parent)?this.cursor.get(parent)??null:parent.firstChild;
    let match:Element|null=null;
    for(let node=start,k=0;node&&k<=LOOKAHEAD;node=node.nextSibling,k++){
      if(node.nodeType===1&&(node as Element).localName===tag&&(node as Element).namespaceURI===ns){match=node as Element;break;}
    }
    if(match){
      // 건너뛴 자식은 이번 그림에 없는 요소다.
      for(let node=start;node&&node!==match;){const after:ChildNode|null=node.nextSibling;parent.removeChild(node);node=after;}
      this.cursor.set(parent,match.nextSibling);
    }
    // 새 요소는 속성·글자를 다 넣은 뒤 문서에 붙인다.
    const n=match??document.createElementNS(ns,tag);
    let count=0;
    for(const key in attrs){
      const value=String(attrs[key]);count++;
      if(n.getAttribute(key)!==value)n.setAttribute(key,value);
    }
    // 위에서 새 속성은 모두 들어갔으므로, 개수가 같으면 지난번에만 있던 속성은 없다.
    if(n.attributes.length!==count){
      for(const {name} of Array.from(n.attributes))if(!own.call(attrs,name))n.removeAttribute(name);
    }
    if(text!==undefined){
      // 새로 만든 요소와 같게: 빈 글자는 자식 없음, 아니면 글자 노드 하나. 글자 노드가 하나면 값만 바꾼다.
      const first=n.firstChild;
      if(text===''){if(first)n.textContent='';}
      else if(first&&first.nodeType===3&&first.nextSibling===null){if(first.nodeValue!==text)first.nodeValue=text;}
      else n.textContent=text;
      this.cursor.set(n,null);
    }else this.cursor.set(n,n.firstChild);
    if(!match){parent.insertBefore(n,start);this.cursor.set(parent,start);}
    return n;
  }

  /** 이번에 짝을 찾지 못한 지난번 자식을 모두 지운다. */
  finish():void {
    for(const [parent,start] of this.cursor){
      for(let node=start;node;){const after:ChildNode|null=node.nextSibling;parent.removeChild(node);node=after;}
    }
    this.cursor.clear();
  }
}
