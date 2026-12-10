// QA 기록에 남길 Obsidian 버전. 브라우저 식별 문자열의 obsidian/x.y.z는 설치 프로그램(껍데기) 버전이라,
// 앱이 자체 업데이트한 뒤에는 실제로 돈 앱 버전과 다르다(예: 설치 프로그램 1.12.7, 앱 1.15.1).
// 실제 앱 버전은 Obsidian 정보 화면과 같은 ipcRenderer 'version'으로 읽는다.
export const obsidianLabel=page=>page.evaluate(()=>{
  const installer=navigator.userAgent.match(/obsidian\/([\d.]+)/i)?.[1]??'?';
  let app='?';try{app=window.require('electron').ipcRenderer.sendSync('version')||'?';}catch{}
  return `Obsidian ${app} (installer ${installer})`;
});
