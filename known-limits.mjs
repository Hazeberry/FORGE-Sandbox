// Netzwerk-Grenzen von FORGE 5, gemessen gegen lokale Lauscher: HTTP-Anfragen, bloße TCP-Verbindungen, UDP-Pakete und DNS-Abfragen.
// Jede Probe läuft zweimal: mit FORGE wie ausgeliefert und als Kontrolle in einer Kopie ohne CSP und Sandbox. Kommt auch in der Kontrolle
// nichts an, beweist die Probe nichts und zählt nicht als „dicht“. Ein Treffer auf einem Kanal, der nicht als bekannte Lücke eingetragen
// ist, ist eine Regression (Exit-Code 1).
import {chromium} from 'playwright';import http from 'node:http';import fs from 'node:fs';import dgram from 'node:dgram';import os from 'node:os';import path from 'node:path';
// Kontrollfassung: CSP, Sandbox und die Textersetzung des statischen Modus sind ausgeschaltet. Greift eine Ersetzung nicht, bricht der Test ab.
const shipped=fs.readFileSync('dist/FORGE-5.html','utf8');let open=shipped;
for(const [what,to,min] of [['http-equiv="Content-Security-Policy"','data-kontrolle=""',2],[/\w+\.setAttribute\("sandbox",[^)]*\)/g,'0',1],['/<(?:link|frame)(?=','/<(?:kontrolle)(?=',1],['/<iframe(?=','/<kontrolle(?=',1]]){const n=open.split(what).length-1;if(n!==min)throw Error('Kontrollfassung: '+what+' '+n+'-mal statt '+min+'-mal gefunden');open=open.replaceAll(what,to)}
const app=http.createServer((q,r)=>{r.setHeader('Content-Type','text/html');r.end(q.url==='/kontrolle'?open:shipped)});await new Promise(r=>app.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+app.address().port;
// Vollständiges Chromium: headless_shell kennt kein Prerendering und meldet diese Lücke fälschlich als geschlossen.
const netlog=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'forge-')),'net.json'),launch=args=>chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'chromium'}),args:['--no-sandbox',...args]});
const browser=await launch([]),dnsBrowser=await launch(['--log-net-log='+netlog,'--net-log-capture-mode=Everything']);
async function trial(b,control,mode,make,click){
  const hits=[];let tcp=0,udp=0;const sink=http.createServer((q,r)=>{hits.push(q.url);r.setHeader('Access-Control-Allow-Origin','*');r.end('')});sink.on('connection',()=>tcp++);const sock=dgram.createSocket('udp4');sock.on('message',()=>udp++);
  await Promise.all([new Promise(r=>sink.listen(0,'127.0.0.1',r)),new Promise(r=>sock.bind(0,'127.0.0.1',r))]);const P=sink.address().port,ctx=await b.newContext(),p=await ctx.newPage();
  try{await p.goto(base+(control?'/kontrolle':'/'));await p.selectOption('#mode',mode);await p.locator('.cm-content').click();await p.keyboard.press('Control+a');await p.keyboard.insertText(make('http://127.0.0.1:'+P,P,sock.address().port));await p.click('#run');if(mode==='dom')await p.click('#consentYes');
    if(click){await p.waitForTimeout(400);await p.frameLocator('#preview').locator('#ziel').click({timeout:2000}).catch(()=>{})}await p.waitForTimeout(1500)
  }finally{await ctx.close();sink.close();sock.close()}
  return {http:hits.length,tcp,udp}}
const js=s=>`<body><script>${s}<\/script>`,esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
// [Modus, Weg, Code, bekannte Lücken auf diesen Kanälen, Klick auf #ziel]
const probes=[
 ['static','Bild',B=>`<img src="${B}/x"><picture><source srcset="${B}/s"><img></picture>`],
 ['static','Bild in SVG, Poster, input',B=>`<svg><image href="${B}/i"/></svg><video poster="${B}/p"></video><input type=image src="${B}/t">`],
 ['static','Stylesheet',B=>`<link rel="stylesheet" href="${B}/a.css">`],
 ['static','CSS @import/url()/@font-face',B=>`<style>@import url(${B}/a.css);body{background:url(${B}/b.png);font-family:x}@font-face{font-family:x;src:url(${B}/f.woff)}</style>x`],
 ['static','object/embed',B=>`<object data="${B}/o"></object><embed src="${B}/e">`],
 ['static','video/audio',B=>`<video src="${B}/v.mp4" autoplay></video><audio src="${B}/a.mp3" autoplay></audio>`],
 ['static','iframe',B=>`<iframe src="${B}/f"></iframe>`],
 ['static','iframe, Schreibweisen',B=>`<IFRAME/src=${B}/1></IFRAME><iframe\nsrc='${B}/2'></iframe><svg><foreignObject><iframe src="${B}/3"></iframe></foreignObject></svg><noscript><iframe src="${B}/4"></iframe></noscript>`],
 ['static','iframe in Shadow-DOM-Vorlage',B=>`<div><template shadowrootmode="open"><iframe src="${B}/f"></iframe></template></div>`],
 ['static','frameset',B=>`<frameset><frame src="${B}/f"></frameset>`],
 ['static','Meta-Refresh',B=>`<meta http-equiv="refresh" content="0;url=${B}/r">`],
 ['static','link prerender',B=>`<link rel="prerender" href="${B}/p">`],
 ['static','link prerender in iframe srcdoc',B=>`<iframe srcdoc="${esc(`<link rel="prerender" href="${B}/p">`)}"></iframe>`],
 ['static','link prefetch/preload/modulepreload',B=>`<link rel="prefetch" href="${B}/p1"><link rel="preload" as="image" href="${B}/p2"><link rel="modulepreload" href="${B}/p3.js">`],
 ['static','link preconnect/dns-prefetch',B=>`<link rel="preconnect" href="${B}"><link rel="dns-prefetch" href="${B}">`],
 ['static','speculationrules',B=>`<script type="speculationrules">{"prefetch":[{"source":"list","urls":["${B}/s"]}]}<\/script>`],
 ['static','Link anklicken',B=>`<a id=ziel href="${B}/a" ping="${B}/ping">x</a>`,['tcp'],1],
 ['dom','Skript von außen',B=>`<script src="${B}/s.js"><\/script>`],
 ['dom','fetch no-cors',B=>js(`fetch('${B}/f',{mode:'no-cors'}).catch(()=>{})`)],
 ['dom','XMLHttpRequest',B=>js(`const x=new XMLHttpRequest();x.open('GET','${B}/x');x.send()`)],
 ['dom','sendBeacon',B=>js(`navigator.sendBeacon('${B}/b','x')`)],
 ['dom','WebSocket',(B,P)=>js(`try{new WebSocket('ws://127.0.0.1:${P}/w')}catch(e){}`)],
 ['dom','EventSource',B=>js(`try{new EventSource('${B}/es')}catch(e){}`)],
 ['dom','dynamischer Import',B=>js(`import('${B}/m.js').catch(()=>{})`)],
 ['dom','externer Worker',B=>js(`try{new Worker('${B}/w.js')}catch(e){}`)],
 ['dom','Image-Objekt',B=>js(`new Image().src='${B}/i'`)],
 ['dom','Formular absenden',B=>`<form action="${B}/form" method="post"><input name=a value=1></form>`+js(`document.forms[0].submit()`)],
 ['dom','window.open',B=>js(`window.open('${B}/open')`)],
 ['dom','iframe per Skript',B=>js(`const f=document.createElement('iframe');f.src='${B}/f';document.body.append(f)`),['tcp']],
 ['dom','location.href',B=>js(`location.href='${B}/nav'`),['tcp']],
 ['dom','Link anklicken',B=>`<a id=ziel href="${B}/a" ping="${B}/ping">x</a>`,['tcp'],1],
 ['dom','link prerender per Skript',B=>js(`const l=document.createElement('link');l.rel='prerender';l.href='${B}/pr?d='+btoa('daten');document.head.append(l)`),['http','tcp']],
 ['dom','WebRTC (STUN)',(B,P,U)=>js(`(async()=>{const pc=new RTCPeerConnection({iceServers:[{urls:'stun:127.0.0.1:${U}'}]});pc.createDataChannel('x');await pc.setLocalDescription(await pc.createOffer())})()`),['udp']],
 ['worker','importScripts',B=>`try{importScripts('${B}/is.js')}catch(e){}`],
 ['worker','XMLHttpRequest',B=>`try{const x=new XMLHttpRequest();x.open('GET','${B}/xhr');x.send()}catch(e){}`],
 ['worker','fetch',B=>`fetch('${B}/wf').catch(()=>{})`],
];
// Hostnamen im Netzlog: So ließen sich Daten über DNS hinausschicken. .invalid ist reserviert und wird nie vergeben.
const dns=[
 ['static','iframe','static-iframe',h=>`<iframe src="http://${h}/"></iframe>`],['static','link prerender','static-prerender',h=>`<link rel="prerender" href="http://${h}/">`],
 ['static','link dns-prefetch/preconnect','static-hint',h=>`<link rel="dns-prefetch" href="http://${h}/"><link rel="preconnect" href="http://${h}/">`],['static','Bild','static-bild',h=>`<img src="http://${h}/x">`],
 ['dom','fetch','dom-fetch',h=>js(`fetch('http://${h}/').catch(()=>{})`)],['dom','iframe per Skript','dom-iframe',h=>js(`const f=document.createElement('iframe');f.src='http://${h}/';document.body.append(f)`),1],
 ['dom','WebRTC (STUN)','dom-webrtc',h=>js(`(async()=>{const pc=new RTCPeerConnection({iceServers:[{urls:'stun:${h}:3478'}]});pc.createDataChannel('x');await pc.setLocalDescription(await pc.createOffer())})()`),1],
 ['worker','fetch','worker-fetch',h=>`fetch('http://${h}/').catch(()=>{})`]];
const jobs=[...probes.flatMap(([m,,c,,k],i)=>[()=>trial(browser,false,m,c,k).then(r=>probes[i].real=r),()=>trial(browser,true,m,c,k).then(r=>probes[i].control=r)]),...dns.flatMap(([m,,id,c])=>[false,true].map(k=>()=>trial(dnsBrowser,k,m,()=>c(`${id}-${k?'k':'f'}.forge-probe.invalid`))))];
await Promise.all(Array.from({length:Math.max(2,Math.min(6,os.cpus().length))},async()=>{for(let j;(j=jobs.shift());)await j()}));
const version=browser.version();await Promise.all([browser.close(),dnsBrowser.close()]);app.close();const log=fs.readFileSync(netlog,'utf8');fs.rmSync(path.dirname(netlog),{recursive:true,force:true});
let leaks=0,sealed=0;const rows=[];
function judge(mode,name,found,allowed,controlWorks,detail){const bad=found.filter(c=>!allowed.includes(c));let text;
  if(bad.length){leaks++;text=`**LECK: ${bad.join(', ')}**`}else if(found.length)text='bekannte Lücke: '+found.join(', ');
  else if(allowed.length)text='hier nicht nachweisbar – erst im vollständigen Chromium gegenprüfen, dann README anpassen';else if(controlWorks){sealed++;text='dicht'}else text='nicht aussagekräftig (kommt auch ohne Sperren nicht an)';
  rows.push(`| ${mode} | ${name} | ${detail} | ${text} |`)}
const fmt=r=>`${r.http}/${r.tcp}/${r.udp}`;
for(const p of probes){const [mode,name,,allowed=[]]=p,found=['http','tcp','udp'].filter(c=>p.real[c]);judge(mode,name,found,allowed,p.control.http+p.control.tcp+p.control.udp>0,`${fmt(p.real)} (Kontrolle ${fmt(p.control)})`)}
for(const [mode,name,id,,known] of dns){const seen=k=>log.includes(`${id}-${k}.forge-probe.invalid`);judge(mode,name+', Hostname',seen('f')?['dns']:[],known?['dns']:[],seen('k'),`DNS ${seen('f')?'ja':'nein'} (Kontrolle ${seen('k')?'ja':'nein'})`)}
const out=['## Netzwerk-Grenzen von FORGE 5','',`Chromium ${version}${process.env.CHROMIUM_PATH?' (CHROMIUM_PATH)':' (vollständig)'} · Messwerte: HTTP/TCP/UDP`,'','| Modus | Weg | Messung | Ergebnis |','|---|---|---|---|',...rows,'',leaks?`**${leaks} Weg(e) sind nicht mehr dicht.**`:`Alle ${sealed} aussagekräftig geprüften Sperren halten.`].join('\n');
console.log(out);if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,out+'\n');process.exit(leaks?1:0);
