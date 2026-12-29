import {EditorState,Compartment} from '@codemirror/state';
import {EditorView,keymap,lineNumbers,highlightActiveLine,drawSelection,highlightSpecialChars} from '@codemirror/view';
import {defaultKeymap,history,historyKeymap,indentWithTab,undo,redo} from '@codemirror/commands';
import {html} from '@codemirror/lang-html';
import {javascript} from '@codemirror/lang-javascript';
import {searchKeymap,openSearchPanel,highlightSelectionMatches} from '@codemirror/search';
import {syntaxHighlighting,HighlightStyle,bracketMatching,foldGutter,indentOnInput} from '@codemirror/language';
import {tags as t} from '@lezer/highlight';
const $=id=>document.getElementById(id), KEY='forge5-document', HIST='forge5-history', MAX=1000000;
const demo=`<!doctype html>\n<html lang="de">\n<style>\nbody { background: #101923; color: #e3edf7; font: 18px system-ui; padding: 3rem; }\nbutton { padding: .8rem 1.3rem; cursor: pointer; }\n</style>\n<h1>Hallo, FORGE.</h1>\n<p>Dein Code. Dein Arbeitsraum.</p>\n<button id="counter">0 Klicks</button>\n<script>\nlet count = 0;\ndocument.querySelector('#counter').onclick = event => {\n  event.target.textContent = ++count + ' Klicks';\n  console.log('Zähler:', count);\n};\n<\/script>\n</html>`;
const get=k=>{try{return localStorage.getItem(k)}catch{return null}};
const put=(k,v)=>{try{localStorage.setItem(k,v);return true}catch{return false}};
let known=get(KEY),dirty=false; // known: Stand, den dieser Tab zuletzt gelesen oder geschrieben hat
let mode='static',frame=null,timer=null,saveTimer=null,runId='',messages=0,windowStart=0,fs=false,granted=false,lastSnapshot=0;
const language=new Compartment(),wrap=new Compartment();
const theme=EditorView.theme({'&':{height:'100%',fontSize:'14px',backgroundColor:'#101720',color:'#dce7f5'},'.cm-scroller':{overflow:'auto',fontFamily:'ui-monospace,monospace',lineHeight:'1.65'},'.cm-content':{caretColor:'#83ebbd'},'.cm-gutters':{backgroundColor:'#101720',color:'#8293a9',border:'none'},'.cm-activeLine':{backgroundColor:'#1d2937'},'.cm-activeLineGutter':{backgroundColor:'#1d2937'},'.cm-selectionBackground, &.cm-focused .cm-selectionBackground':{backgroundColor:'#31566c'},'.cm-cursor':{borderLeftColor:'#83ebbd'},'.cm-panels':{backgroundColor:'#202e3e',color:'#fff'}},{dark:true});
// Farben für dunklen Hintergrund (WCAG AA auf #101720 und der aktiven Zeile #1d2937; test.mjs misst nach).
const colors=HighlightStyle.define([
  {tag:[t.keyword,t.modifier,t.operatorKeyword],color:'#cfa8ff'},
  {tag:[t.string,t.special(t.string),t.attributeValue],color:'#b5e08a'},
  {tag:[t.number,t.bool,t.null,t.atom,t.unit,t.color],color:'#ffb27a'},
  {tag:[t.regexp,t.escape],color:'#ff9fb0'},
  {tag:[t.comment,t.meta,t.documentMeta,t.processingInstruction],color:'#93a5ba',fontStyle:'italic'},
  {tag:[t.tagName,t.typeName,t.className,t.namespace],color:'#7fe0c0'},
  {tag:[t.attributeName,t.propertyName,t.labelName],color:'#8ecbff'},
  {tag:[t.definition(t.variableName),t.function(t.variableName),t.definition(t.propertyName)],color:'#ffe08a'},
  {tag:t.invalid,color:'#ff9f9f'},{tag:t.heading,fontWeight:'bold'},{tag:t.link,textDecoration:'underline'}]);
// Die DOM-Freigabe gilt dem Code, der bei der Bestätigung im Editor stand. Kommen 20 oder mehr Zeichen am Stück dazu, ist das kein Tippen mehr, und sie
// verfällt. Gemessen wird die Menge, nicht das Ereignis: Handytastatur, Ersetzen, Wiederholen und verzögert gelesene Dateien lösen kein „paste“ aus.
// Zeilen zu verschieben oder zu verdoppeln bringt nichts Neues. Eine offene Rückfrage galt dem alten Code und schließt sich.
const revoke=()=>{granted=false;$('consent').close()};
const arrived=tr=>{if(!tr.docChanged||tr.isUserEvent('move')||tr.isUserEvent('input.copyline'))return false;let big=false;tr.changes.iterChanges((a,b,c,d,text)=>{big||=text.length>=20&&text.toString().trim().length>=20});return big};
const editor=new EditorView({parent:$('editor'),state:EditorState.create({doc:get(KEY)??demo,extensions:[lineNumbers(),history(),drawSelection(),highlightSpecialChars(),highlightActiveLine(),highlightSelectionMatches(),bracketMatching(),foldGutter(),indentOnInput(),syntaxHighlighting(colors),theme,language.of(html()),wrap.of([]),EditorView.contentAttributes.of({'aria-label':'Code-Editor',spellcheck:'false'}),keymap.of([{key:'Mod-Enter',run:()=>{run();return true}},...searchKeymap,...defaultKeymap,...historyKeymap,indentWithTab]),EditorView.updateListener.of(u=>{if(u.transactions.some(arrived))revoke();if(u.docChanged){dirty=true;clearTimeout(saveTimer);saveTimer=setTimeout(save,350);$('save').textContent='Ungespeichert'}if(u.docChanged||u.selectionSet)status()})]})});
function status(){let p=editor.state.selection.main.head,l=editor.state.doc.lineAt(p);$('position').textContent=`Zeile ${l.number} · Spalte ${p-l.from+1} · ${editor.state.doc.length.toLocaleString('de-DE')} Zeichen`}
function historyList(){try{const a=JSON.parse(get(HIST)||'[]');return Array.isArray(a)?a.filter(x=>typeof x.code==='string'&&Number.isFinite(x.t)):[]}catch{return []}}
// Ausdünnen statt den Ältesten zu löschen: Es geht der Eintrag, dessen Lücke gemessen an seinem Alter am kleinsten ist. So bleiben jüngere
// Stände dicht und ältere weiter auseinander. Vor einem Überschreiben gesicherte Stände (keep) gehen erst, wenn sonst nichts übrig ist.
function thin(a){const now=Date.now();let best=-1,least=Infinity;for(let i=1;i<a.length-1;i++){if(a[i].keep)continue;const gap=(a[i+1].t-a[i-1].t)/(now-a[i].t+60000);if(gap<least){least=gap;best=i}}a.splice(best<0?0:best,1)}
function remember(code,force){if(code.length>MAX)return false;const a=historyList(),last=a.at(-1);if(last?.code===code){if(force&&!last.keep){last.keep=1;put(HIST,JSON.stringify(a))}return true}if(!force&&Date.now()-lastSnapshot<60000)return true;a.push({t:Date.now(),code,...(force?{keep:1}:{})});while(a.length>20||a.reduce((n,x)=>n+x.code.length,0)>3000000&&a.length>1)thin(a);
  // Speicher voll: Vor einem Überschreiben ist der aktuelle Stand wichtiger als alte Fassungen, beim automatischen Sichern nicht.
  while(!put(HIST,JSON.stringify(a))){if(!force||a.length<=1)return false;thin(a)}lastSnapshot=Date.now();return true}
const snapshot=(force=false)=>remember(editor.state.doc.toString(),force);
// Vor dem Ersetzen: gesichert im Verlauf oder unverändert seit dem letzten Export.
let exported=null;const secured=()=>snapshot(true)||exported===editor.state.doc.toString();
// Ohne eigene Änderung wird nichts geschrieben: Sonst überschreibt ein alter Tab beim Schließen den neueren Stand eines anderen.
function save(){clearTimeout(saveTimer);if(!dirty)return;const code=editor.state.doc.toString(),other=get(KEY);
  if(other!==null&&other!==known&&other!==code){if(!remember(other,true)){$('save').textContent='Nicht gespeichert: anderer Tab hat einen eigenen Stand – bitte exportieren';return}log('warn','Ein anderer Tab hatte einen anderen Stand gespeichert. Er liegt jetzt im Verlauf.')}
  const ok=code.length<=MAX&&put(KEY,code);if(ok){known=code;dirty=false}$('save').textContent=ok?'Lokal gespeichert':'Speichern fehlgeschlagen – bitte exportieren';if(ok&&!snapshot())$('save').textContent='Code gespeichert; Verlauf voll'}
addEventListener('storage',e=>{if(e.key===KEY&&e.newValue!==known)$('save').textContent='In einem anderen Tab geändert'});
function replace(code){editor.dispatch({changes:{from:0,to:editor.state.doc.length,insert:code}});editor.focus()}
function log(level,msg){const row=document.createElement('div');row.className=level;row.textContent=String(msg).slice(0,4000);$('logs').append(row);while($('logs').children.length>200)$('logs').firstChild.remove();$('logs').scrollTop=$('logs').scrollHeight}
// Statusanzeige. Der Punkt pulsiert nur, solange die Vorschau wirklich antwortet bzw. der Worker arbeitet.
let phase={},pinger=null,pingAt=0,lost=0,lostTimer=null;
function state(kind,text){for(const el of document.querySelectorAll('.state')){el.dataset.kind=kind;if(el.lastElementChild.textContent!==text)el.lastElementChild.textContent=text}$('stop').classList.toggle('hint',kind==='hang')}
function panel(title,text){const b=document.createElement('b');b.textContent=title;$('empty').replaceChildren(b,text);$('empty').hidden=false}
function show(){if(!frame)return;const p=phase,n=p.blocked.size,extra=n?` · ${n} ${n===1?'Ressource':'Ressourcen'} blockiert`:'',fail=p.failed?' · Fehler, siehe Konsole':'';
  if(p.left)state('warn','Link nach außen blockiert · Start lädt neu');
  else if(p.hang)state('hang','Reagiert nicht · Stop drücken');
  else if(!p.alive)p.slow?state('warn','Lädt ungewöhnlich lange · Stop möglich'):state('run','Startet …');
  else if(mode==='worker')p.busy?state('run','Läuft · endet nach höchstens 5 Sekunden'+fail):state(p.failed?'error':'done',p.failed?'Beendet · Fehler, siehe Konsole':'Fertig · Ausgabe in der Konsole');
  else if(mode==='dom')state(p.failed?'error':'run','Läuft'+fail+extra);
  else state(n||p.js?'warn':'done','Angezeigt'+(p.js?' · JavaScript ist aus':'')+extra)}
function block(what){const set=phase.blocked;if(set.has(what)||set.size>=500)return;set.add(what);if(set.size<=10)log('warn','Blockiert (externe Inhalte sind gesperrt): '+what.slice(0,200));else if(set.size===11)log('info','Weitere blockierte Ressourcen werden nur noch gezählt.');show()}
function flushLost(){clearTimeout(lostTimer);lostTimer=null;if(lost)log('warn',`${lost.toLocaleString('de-DE')} weitere Meldungen ausgelassen (Limit: 50 pro Sekunde).`);lost=0}
function miss(n){lost+=n;lostTimer??=setTimeout(flushLost,1000)}
// Statischer Modus: Dort läuft kein Skript, das melden könnte. Bewusst kein DOMParser: Der Code läuft im Editor-Tab, darum sucht
// dieser Scanner nur in linearer Zeit nach Verweisen. Er darf etwas übersehen (z. B. bei < oder > in Attributen), aber nie hängen;
// test.mjs misst das mit Eingaben, die Regex-Rückschritte provozieren.
const cut=(text,open,close)=>text.split(open).map((part,i)=>{if(!i)return part;const k=part.indexOf(close);return k<0?'':part.slice(k+close.length)}).join(' ');
const attr=(text,name)=>{const m=text.match(new RegExp('(?:^|\\s)'+name+'\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s"\']+))','i'));return m&&(m[1]??m[2]??m[3])};
function inspect(code){const text=cut(code,'<!--','-->'),urls=new Set(),css=[],add=u=>{u=(u||'').trim();if(u&&!/^(data:|blob:|about:|#)/i.test(u))urls.add(u)};let js=false,raw='',from=0;
  for(const m of text.matchAll(/<(\/?)([a-z][a-z0-9-]*)(?![a-z0-9-])([^<>]*)>/gi)){const tag=m[2].toLowerCase(),a=m[3].slice(0,4000);
    if(raw){if(m[1]&&tag===raw){if(raw==='style')css.push(text.slice(from,m.index));raw=''}continue}
    if(m[1])continue;if(tag==='script'||tag==='style'){raw=tag;from=m.index+m[0].length}
    if(tag==='script'){if(/^$|javascript|ecmascript|module/i.test(attr(a,'type')||''))js=true;continue}if(!a.trim())continue;if(/\son[a-z]+\s*=/i.test(a))js=true;
    if(tag==='iframe'&&attr(a,'srcdoc')!=null)add('eingebetteter iframe (srcdoc)');if(/^(img|iframe|frame|embed|video|audio|source)$/.test(tag))add(attr(a,'src'));else if(tag==='object')add(attr(a,'data'));else if(tag==='link'&&/\bstylesheet\b/i.test(attr(a,'rel')||''))add(attr(a,'href'));const style=attr(a,'style');if(style)css.push(style)}
  if(raw==='style')css.push(text.slice(from));
  for(const m of cut(css.join('\n'),'/*','*/').matchAll(/url\(\s{0,9}(?:"([^"\n]{0,500})"|'([^'\n]{0,500})'|([^)("'\s]{1,500}))\s{0,9}\)|@import\s{1,9}(?:"([^"\n]{0,500})"|'([^'\n]{0,500})')/gi))add(m[1]??m[2]??m[3]??m[4]??m[5]);
  return {urls,js}}
// Statischer Modus: Chromium löst für gesperrte Rahmen schon vor der CSP-Prüfung den Namen auf und verbindet sich; <link rel=prerender>
// umgeht die CSP ganz. Darum kommen diese Tags hier gar nicht erst in die Vorschau. Reine Textersetzung genügt: Ohne Skripte kann ein
// Element nur aus einem wörtlichen „<iframe“ entstehen, auch in Templates, SVG oder noscript. Das erste srcdoc gewinnt gegen src und srcdoc.
const quiet=code=>code.replace(/<(?:link|frame)(?=[\s\/>])/gi,'<meta data-gesperrt=""').replace(/<iframe(?=[\s\/>])/gi,'<iframe srcdoc=""');
// Steht "use strict" am Anfang, muss es auch vor dem vorangestellten Hilfscode stehen, sonst gilt es nicht.
function strictStart(code){let s=code.slice(0,5000).trimStart(),m;while((m=/^(?:\/\/[^\n]*|\/\*[\s\S]*?\*\/)/.exec(s)))s=s.slice(m[0].length).trimStart();return /^(["'])use strict\1/.test(s)}
function clearRun(){clearTimeout(timer);clearInterval(pinger);timer=pinger=null;pingAt=0;flushLost();if(frame){frame.contentWindow?.postMessage({type:'stop',id:runId},'*');frame.remove();frame=null}runId=''}
function stop(){const had=!!frame;clearRun();state('idle',had?'Gestoppt':'Bereit · nichts ausgeführt');panel(had?'Gestoppt.':'Es läuft gerade nichts.','Start führt den Code neu aus.');if(had)log('info','Ausführung beendet.')}
// Antwortet die DOM-Vorschau 2 s lang nicht auf Pings, hängt sie. Teilt sie sich den Prozess mit dem Editor, hängt auch diese Anzeige.
function ping(){if(!frame||phase.left)return;if(document.hidden){pingAt=0;return}const now=Date.now();pingAt||=now;frame.contentWindow.postMessage({type:'ping',id:runId},'*');if(now-pingAt>2000&&!phase.hang){phase.hang=true;show()}}
function bridge(id,workerMode,base,lines){
  // Fehlerstelle in Zeilen des Nutzercodes. Zuerst der Stacktrace: Bei JSON.parse meint event.lineno eine Zeile im JSON-Text. Zählt eine Stelle nicht
  // zum Nutzercode (Vorspann, eingefügtes Skript, fremde Datei), bleibt die Angabe weg. Bei onclick="…" zählt Chromium ab dem Ende des Tags,
  // darum dort nur „bei Zeile“; Funktionen wie once() sind keine Handler. Wird per toString() auch im Worker benutzt.
  // Die eigene Adresse wird beim Start über self gelesen: location.hash ändert sie später, und „let location“ im Nutzercode verdeckt location im Worker.
  const locator=(base,lines)=>{const page=self.location.href,here=page+':',handler=name=>name&&self.HTMLBodyElement&&name in HTMLBodyElement.prototype;return (error,line,col,file)=>{const spots=[];let s='';try{s=String(error?.stack??'').slice(0,8000);for(let i=s.indexOf(here);i>=0;i=s.indexOf(here,i+1)){const m=/^(\d+):(\d+)/.exec(s.slice(i+here.length,i+here.length+20));if(m)spots.push([m[1]-base,+m[2],/at (?:(?:HTML|SVG)\w*Element\.)?(on[a-z]+) \($/.exec(s.slice(Math.max(0,i-60),i))?.[1]])}}catch{}if(file?.split('#')[0]===page&&!/<anonymous>:\d+:\d+/.test(s))spots.push([line-base,col]);
    for(const [l,c,on] of spots){if(handler(on))return ' (in '+on+(l>=1&&l<=lines?', bei Zeile '+l:'')+')';if(l>=1&&l<=lines)return ' (Zeile '+l+', Spalte '+c+')';if(l===lines+1)return ' (Zeile '+lines+')'}return ''}};
  const show=where=>args=>args.map(x=>{try{return typeof x==='string'?x:x instanceof Error?x+where(x):JSON.stringify(x)}catch{return '[Nicht serialisierbar]'}}).join(' ');
  const send=parent.postMessage.bind(parent),later=setTimeout.bind(window),post=(type,extra)=>send({type,id,...extra},'*');let n=0,start=Date.now(),lost=0,failed=false,worker;
  function emit(level,msg,fail){if(fail&&!failed){failed=true;post('fail')}if(Date.now()-start>1000){n=0;start=Date.now()}if(++n>50){if(!lost++)later(()=>{post('dropped',{n:lost});lost=0},1000);return}post('log',{level,msg:String(msg).slice(0,4000)})}
  const where=locator(base,lines),report=show(where);
  if(workerMode){addEventListener('message',e=>{if(e.source!==parent||e.data?.id!==id)return;if(e.data.type==='stop'){worker?.terminate();return}if(e.data.type!=='start'||worker)return;
    // Meldet neben der Konsole, ob noch etwas aussteht (Hauptteil, Timer), damit "Fertig" stimmt. Um wie viele Zeilen das den Nutzercode verschiebt, wird gezählt.
    const build=shift=>'(()=>{const where=('+locator+')('+shift+','+lines+'),report=('+show+')(where),send=postMessage.bind(self),open=new Set();let main=true,last;const tell=()=>{const busy=main||open.size>0;if(busy!==last)send({busy:last=busy})};for(const level of ["log","info","warn","error"]){console[level]=(...args)=>send({level,msg:report(args).slice(0,4000)})}const {setTimeout:st,setInterval:si,clearTimeout:ct,clearInterval:ci}=self;self.setTimeout=(f,ms,...a)=>{if(typeof f!=="function")return st(f,ms);const i=st(()=>{try{f(...a)}finally{open.delete(i);tell()}},ms);open.add(i);tell();return i};self.setInterval=(f,ms,...a)=>{const i=si(f,ms,...a);open.add(i);tell();return i};self.clearTimeout=self.clearInterval=i=>{ct(i);ci(i);open.delete(i);tell()};const end=()=>{main=false;tell()};addEventListener("error",e=>{send({level:"error",msg:String(e.message).slice(0,3900)+where(e.error,e.lineno,e.colno,e.filename),fail:true});end()});addEventListener("unhandledrejection",e=>send({level:"error",msg:"Unhandled rejection: "+String(e.reason).slice(0,3900)+where(e.reason),fail:true}));self.__forgeEnd=end;tell()})();\n',shift=build(0).split('\n').length-1,pre=build(shift);
    const url=URL.createObjectURL(new Blob([e.data.strict?'"use strict";':'',pre,e.data.code,'\n;__forgeEnd();'],{type:'text/javascript'}));let up=false;
    try{worker=new Worker(url);worker.onmessage=e=>{const d=e.data;if(!d)return;if(typeof d.busy==='boolean'){up=true;post('busy',{busy:d.busy})}else if(typeof d.msg==='string')emit(d.level,d.msg,d.fail===true)};worker.onerror=e=>{if(up)return;const l=e.lineno-shift;emit('error',e.message+(l>=1&&l<=lines?' (Zeile '+l+', Spalte '+e.colno+')':l>lines?' (Zeile '+lines+')':''),true);post('busy',{busy:false})}}catch(e){emit('error',e.message,true);post('busy',{busy:false})}finally{URL.revokeObjectURL(url)}
  });send({type:'ready',id},'*');
  }else{for(const level of ['log','info','warn','error'])console[level]=(...args)=>emit(level,report(args));
    addEventListener('message',e=>{if(e.source!==parent||e.data?.id!==id)return;e.stopImmediatePropagation();if(e.data.type==='ping')post('pong')});
    addEventListener('error',e=>emit('error',e.message+where(e.error,e.lineno,e.colno,e.filename),true));addEventListener('unhandledrejection',e=>emit('error',String(e.reason)+where(e.reason),true));
    addEventListener('securitypolicyviolation',e=>post('blocked',{what:e.blockedURI}));
    for(const [kind,answer] of [['alert'],['confirm',false],['prompt',null]])window[kind]=msg=>{emit('warn',kind+'() ist in der Vorschau gesperrt'+(msg===undefined?'':': '+msg));return answer}}
}
const phone=matchMedia('(max-width:760px)');
function setView(v){$('view').value=v;document.body.dataset.view=v;editor.requestMeasure()}
function run(){if(mode==='dom'&&!granted){$('consent').showModal();return}save();$('run').classList.remove('hint');const code=editor.state.doc.toString();if(code.length>MAX){log('error','Maximal 1.000.000 Zeichen pro Lauf.');return}clearRun();if(phone.matches&&$('view').value==='editor')setView('preview');runId=crypto.randomUUID();messages=0;windowStart=Date.now();phase={blocked:new Set(),alive:false,busy:true,hang:false,failed:false,left:false,js:false,code};const active=mode!=='static';frame=document.createElement('iframe');frame.id='preview';frame.title='Isolierte Vorschau';frame.setAttribute('sandbox',active?'allow-scripts':'');frame.setAttribute('referrerpolicy','no-referrer');frame.setAttribute('allow',"camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'; payment 'none'; usb 'none'");
 const policy=`default-src 'none'; script-src ${active?"'unsafe-inline' blob:":"'none'"}; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; worker-src ${mode==='worker'?'blob:':"'none'"};`;
 const prefix='<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+policy+'">';
 // Leerzeilen hinter der Bridge: Zur Laufzeit eingefügte Skripte zählen ab 1 und heißen auch about:srcdoc. So fallen ihre Zeilen in den Vorspann statt in den Nutzercode.
 const lead=base=>'<script>('+bridge+')('+[JSON.stringify(runId),mode==='worker',base,editor.state.doc.lines]+');'+'\n'.repeat(1000)+'<'+'/script>\n';
 const script=active?lead((prefix+lead(0)).split('\n').length-1):'';
 frame.srcdoc=prefix+script+(mode==='worker'?'<p style="font:16px system-ui;padding:24px">Reines JavaScript hat keine Seite. Die Ausgabe erscheint in der Konsole.</p>':mode==='static'?quiet(code):code);if(mode==='static'){timer=setTimeout(()=>{phase.slow=true;show()},3000);frame.onload=()=>{clearTimeout(timer);if(phase.alive||phase.left)return;phase.alive=true;const found=inspect(code);phase.js=found.js;for(const u of found.urls)block(u);if(found.js)log('info','Diese Seite enthält JavaScript, das in diesem Modus nicht läuft. Für eigene interaktive Seiten den Modus „HTML + JavaScript“ wählen.');show()}}
 $('previewHost').append(frame);$('empty').hidden=true;show();if(mode==='dom'){pingAt=Date.now();pinger=setInterval(ping,500);ping()}
 if(mode==='worker'){const id=runId;timer=setTimeout(()=>{if(runId!==id)return;const {busy,failed}=phase;clearRun();if(!busy){panel(failed?'Mit Fehler beendet.':'Fertig.','Die Ausgabe steht in der Konsole.');return}state('warn','Nach 5 Sekunden beendet');panel('Nach 5 Sekunden beendet.','Das ist das feste Laufzeitlimit im Worker-Modus.');log('warn','Worker nach 5 Sekunden beendet (festes Laufzeitlimit).')},5000)}
}
addEventListener('message',e=>{if(!frame||e.source!==frame.contentWindow||!e.data||e.data.id!==runId)return;const d=e.data;if(d.type==='ready'&&mode==='worker'){phase.alive=true;show();frame.contentWindow.postMessage({type:'start',id:runId,code:phase.code,strict:strictStart(phase.code)},'*');return}
 if(d.type==='pong'){pingAt=0;if(phase.hang||!phase.alive){phase.hang=false;phase.alive=true;show()}return}if(d.type==='fail'){phase.failed=true;show();return}if(d.type==='busy'){phase.busy=d.busy===true;show();return}if(d.type==='dropped'){miss(Number.isSafeInteger(d.n)&&d.n>0?Math.min(d.n,1e9):1);return}if(d.type==='blocked'&&typeof d.what==='string'){if(!/^(wasm-)?eval$/.test(d.what))block(d.what);return}
 if(d.type!=='log'||!['log','info','warn','error'].includes(d.level)||typeof d.msg!=='string')return;if(Date.now()-windowStart>1000){windowStart=Date.now();messages=0}if(++messages<=50)log(d.level,d.msg);else miss(1)});
// Folgt die Vorschau einem Link nach außen, sperrt die CSP und der Browser zeigt dort eine Fehlerseite.
document.addEventListener('securitypolicyviolation',e=>{if(!frame||e.effectiveDirective!=='frame-src'||phase.left)return;phase.left=true;log('warn','Link nach außen blockiert: '+e.blockedURI.slice(0,200));show()});
$('run').onclick=run;$('stop').onclick=$('hangStop').onclick=stop;$('clear').onclick=()=>$('logs').replaceChildren();$('search').onclick=()=>openSearchPanel(editor);$('undo').onclick=()=>undo(editor);$('redo').onclick=()=>redo(editor);
function setMode(m){$('mode').value=m;clearRun();mode=m;state('idle','Bereit · nichts ausgeführt');panel('Erst ansehen. Dann ausführen.','Drücke Start. Gespeicherter Code startet niemals automatisch.');revoke();editor.dispatch({effects:language.reconfigure(mode==='worker'?javascript():html())});$('modeNote').textContent=mode==='static'?'HTML/CSS ansehen. JavaScript bleibt aus.':mode==='worker'?'Reines JavaScript, ohne DOM und dauerhaften Speicher. Abbruch nach 5 Sekunden.':'Für eigene HTML/JS-Seiten. Endlosschleifen können den Tab blockieren. Externe Ressourcen und eval sind gesperrt.'}
$('mode').onchange=()=>setMode($('mode').value);
$('consentYes').onclick=()=>{$('consent').close();granted=true;run()};$('consentNo').onclick=()=>$('consent').close();
$('wrap').onchange=()=>editor.dispatch({effects:wrap.reconfigure($('wrap').checked?EditorView.lineWrapping:[])});
$('font').onchange=()=>{$('editor').style.setProperty('--font',$('font').value+'px')};
$('full').onclick=()=>{fs=!fs;document.body.classList.toggle('fullscreen',fs);$('full').textContent=fs?'Verkleinern':'Vollbild'};
addEventListener('keydown',e=>{if(e.key==='Escape'&&fs)$('full').click()});
$('export').onclick=()=>{const code=editor.state.doc.toString();const url=URL.createObjectURL(new Blob([code],{type:mode==='worker'?'text/javascript':'text/html'}));const a=document.createElement('a');a.href=url;a.download=mode==='worker'?'forge-code.js':'forge-code.html';a.click();exported=code;setTimeout(()=>URL.revokeObjectURL(url),1000)};
// Neuer Inhalt im Editor: alte Vorschau weg, DOM-Freigabe zurücksetzen (sie galt dem vorherigen Code), zum Start auffordern.
function loaded(title,text){clearRun();revoke();panel(title,text);state('loaded',title+' · Start drücken');$('run').classList.add('hint')}
function refuse(msg){log('error',msg);state('error','Datei nicht geöffnet · siehe Konsole')}
$('import').onchange=async()=>{const f=$('import').files[0];$('import').value='';if(!f)return;if(f.size>MAX*4){refuse('Datei zu groß: höchstens 1.000.000 Zeichen.');return}state('run','Datei wird gelesen …');let text;try{text=await f.text()}catch(e){refuse('Datei konnte nicht gelesen werden: '+e.message);return}if(text.length>MAX){refuse('Datei zu groß: höchstens 1.000.000 Zeichen.');return}if(!secured()){refuse('Browserspeicher voll: Der aktuelle Stand konnte nicht gesichert werden. Bitte erst exportieren, danach lässt sich die Datei öffnen.');return}
 const want=/\.js$/i.test(f.name)?'worker':/\.html?$/i.test(f.name)&&mode==='worker'?'static':mode;if(want!==mode)setMode(want);replace(text);const info=`${text.length.toLocaleString('de-DE')} Zeichen · ${editor.state.doc.lines.toLocaleString('de-DE')} ${editor.state.doc.lines===1?'Zeile':'Zeilen'} · Modus: ${$('mode').selectedOptions[0].text}`;loaded(f.name+' geladen',info+'. Drücke Start, um den Code auszuführen.');log('info',`Datei geöffnet: ${f.name} (${info})`)};
$('history').onclick=()=>{const box=$('historyList');box.replaceChildren();for(const item of historyList().reverse()){const b=document.createElement('button');b.textContent=new Date(item.t).toLocaleString('de-DE')+' · '+item.code.length+' Zeichen'+(item.keep?' · gesichert':'');b.onclick=()=>{if(!secured()){log('error','Browserspeicher voll: Bitte den aktuellen Stand erst exportieren, danach lässt sich die Fassung wiederherstellen.');$('historyDialog').close();return}replace(item.code);$('historyDialog').close();save();loaded('Fassung wiederhergestellt','Stand vom '+new Date(item.t).toLocaleString('de-DE')+'. Drücke Start, um den Code auszuführen.')};box.append(b)}$('historyClear').hidden=!box.children.length;$('historyClear').textContent='Verlauf leeren …';if(!box.children.length)box.textContent='Noch keine Schnappschüsse.';$('historyDialog').showModal()};
$('historyClear').onclick=()=>{const b=$('historyClear'),n=historyList().length,ask=`Wirklich ${n===1?'die eine Fassung':'alle '+n+' Fassungen'} löschen?`;if(b.textContent!==ask){b.textContent=ask;return}try{localStorage.removeItem(HIST)}catch{}lastSnapshot=0;$('historyList').textContent='Verlauf geleert. Der Code im Editor ist unverändert.';b.hidden=true};
$('historyClose').onclick=()=>$('historyDialog').close();$('help').onclick=()=>$('helpDialog').showModal();$('helpClose').onclick=()=>$('helpDialog').close();
$('view').onchange=()=>setView($('view').value);
addEventListener('pagehide',save);status();$('modeNote').textContent='HTML/CSS ansehen. JavaScript bleibt aus.';
// Kein automatischer Start gespeicherter Inhalte.
