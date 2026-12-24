import {chromium} from 'playwright';import http from 'node:http';import fs from 'node:fs';import {createHash} from 'node:crypto';
const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end(fs.readFileSync('dist/FORGE-5.html'))}).listen(0,'127.0.0.1');await new Promise(r=>server.on('listening',r));

// Vollständiges Chromium statt Playwrights headless_shell: Nur dort läuft die Vorschau wie in echten Desktop-Browsern in einem eigenen Prozess.
// In headless_shell hängt bei einer Endlosschleife der ganze Tab, die Prüfung „Endless DOM loop“ kann dort nicht bestehen.
const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'chromium'}),headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader']});const page=await browser.newPage({viewport:{width:1440,height:960}});const results=[];const errors=[];
// Nur Fehler der App selbst zählen; Fehler im Vorschau-iframe lösen einzelne Prüfungen absichtlich aus.
await page.addInitScript(()=>{if(self!==top)return;const tell=m=>console.debug('APPFEHLER '+m);addEventListener('error',e=>tell(e.message));addEventListener('unhandledrejection',e=>tell(e.reason))});page.on('console',m=>{if(m.text().startsWith('APPFEHLER '))errors.push(m.text())});

const check=(name,value)=>{results.push({name,pass:!!value});if(!value)throw Error(name)};
async function code(text){await page.locator('.cm-content').click();await page.keyboard.press('Control+a');await page.keyboard.insertText(text)}
async function run(mode,text){await page.selectOption('#mode',mode);await code(text);await page.click('#clear');await page.click('#run');if(mode==='dom')await page.click('#consentYes');await page.waitForTimeout(350)}
const logs=()=>page.locator('#logs').innerText();
try{
await page.goto('http://127.0.0.1:'+server.address().port);check('No automatic execution',await page.locator('iframe').count()===0);
await run('static','<h1 id="title">Hallo</h1><script>document.querySelector("h1").textContent="FAILED"<\/script><img src="https://example.com/no.png">');check('Static scripts blocked',await page.frameLocator('#preview').locator('h1').innerText()==='Hallo');
await run('dom','<button id="n">0</button><script>let n=0;document.querySelector("button").onclick=e=>e.target.textContent=++n;for(const kind of ["parent","storage","eval"]){try{if(kind==="parent")parent.document.body;if(kind==="storage")localStorage.getItem("x");if(kind==="eval")eval("1");console.log(kind+" FAILED")}catch(e){console.log(kind+" blocked")}}fetch("https://example.com/probe").catch(()=>console.log("fetch blocked"));<\/script>');
check('Opaque origin blocks parent and storage',/parent blocked/.test(await logs())&&/storage blocked/.test(await logs()));check('CSP blocks eval and fetch',/eval blocked/.test(await logs())&&/fetch blocked/.test(await logs()));
await page.frameLocator('#preview').locator('#n').click();await page.click('#full');check('Fullscreen keeps state',await page.frameLocator('#preview').locator('#n').innerText()==='1');check('Only one iframe',await page.locator('iframe').count()===1);await page.click('#full');check('Return keeps state',await page.frameLocator('#preview').locator('#n').innerText()==='1');
await run('worker','console.log("worker works", typeof document);try{indexedDB.open("x");console.log("IDB FAILED")}catch(e){console.log("IDB blocked")}fetch("https://example.com/probe").catch(()=>console.log("worker fetch blocked"));');check('Worker executes without DOM',/worker works undefined/.test(await logs()));check('Worker opaque storage',/IDB blocked/.test(await logs()));check('Worker network blocked',/worker fetch blocked/.test(await logs()));
await run('worker','while(true){}');await page.click('#search');check('Editor responsive during infinite worker',await page.locator('.cm-search').isVisible());await page.waitForTimeout(5100);check('Infinite worker removed by deadline',await page.locator('iframe').count()===0);await page.keyboard.press('Escape');
await run('worker','console.log("recovered")');check('Recovery after infinite worker',/recovered/.test(await logs()));await page.click('#stop');check('Manual stop removes runner',await page.locator('iframe').count()===0);
await code('const original = 1;');await page.waitForTimeout(450);await page.reload();check('Saved code restored',await page.locator('.cm-content').innerText()==='const original = 1;');check('Reload resets execution mode',await page.inputValue('#mode')==='static'&&await page.locator('iframe').count()===0);
await code('replacement');await page.click('#undo');check('Undo restores prior text',await page.locator('.cm-content').innerText()==='const original = 1;');
await page.setViewportSize({width:390,height:844});await page.selectOption('#view','editor');check('Mobile editor-only view',!await page.locator('#rightPane').isVisible());await page.selectOption('#view','preview');check('Mobile preview-only view',!await page.locator('#leftPane').isVisible());check('Mobile no document overflow',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
// Mobile: Vorschau darf nicht zusammenschrumpfen, Starttext nicht in die Konsole laufen, Start muss sichtbar etwas tun
await page.selectOption('#view','all');const box=s=>page.locator(s).evaluate(e=>{const r=e.getBoundingClientRect();return {top:r.top,bottom:r.bottom,height:r.height}});
check('Mobile split view keeps a usable preview',(await box('#previewHost')).height>=150&&(await box('#editor')).height>=130);
check('Mobile start text stays inside the preview',await page.evaluate(()=>{const c=document.querySelector('#console').getBoundingClientRect(),e=document.elementFromPoint(c.left+40,c.top+60);return !!e?.closest('#console')&&getComputedStyle(document.querySelector('#previewHost')).overflowY!=='visible'}));
await page.selectOption('#view','editor');await page.click('#run');check('Mobile start switches to the preview',await page.locator('#rightPane').isVisible()&&await page.locator('#preview').isVisible());
await page.setViewportSize({width:1440,height:960});await page.selectOption('#view','all',{force:true}).catch(()=>{});

// Versionsanzeige: Nummer aus package.json, Kennung aus dem Inhalt der ausgelieferten Seite nachgerechnet, in jeder Ansicht sichtbar
{const {version}=JSON.parse(fs.readFileSync('package.json','utf8')),built=fs.readFileSync('dist/FORGE-5.html','utf8'),id=built.match(/Build ([0-9a-f]{7})/)?.[1]??'fehlt';
check('Build id matches the page content',createHash('sha256').update(built.replaceAll('Build '+id,'Build __BUILD__')).digest('hex').startsWith(id));
check('Version and build are shown',await page.locator('#version').innerText()===`v${version} · Build ${id}`);await page.click('#help');check('Help shows version and build',await page.locator('#versionFull').innerText()===`Version ${version} · Build ${id}`&&await page.locator('#versionFull').isVisible());await page.click('#helpClose');
await page.setViewportSize({width:360,height:700});for(const v of ['editor','preview','all']){await page.selectOption('#view',v);check('Phone shows the version in view '+v,await page.locator('#version').isVisible()&&await page.locator('#version').innerText()==='v'+version&&await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.querySelector('header').scrollWidth<=innerWidth))}
await page.setViewportSize({width:1440,height:960})}

// Statusanzeige
const state=()=>page.locator('#state').innerText(),kind=()=>page.locator('#state').getAttribute('data-kind'),until=async(re,ms=4000)=>{try{await page.waitForFunction(([s,f])=>new RegExp(s,f).test(document.querySelector('#state').innerText),[re.source,re.flags],{timeout:ms});return true}catch{return false}};
const open=(name,text)=>page.locator('#import').setInputFiles({name,mimeType:'text/plain',buffer:Buffer.from(text)});
await run('static','<button onclick="x()">a</button><!-- <img src="kommentar.png"> --><script>const s=\'<img src="skript.png">\'<\/script><img src="bild.png"><p style="background:url(https://example.com/b.png)">p</p><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">');
check('Static mode says that JavaScript is off',/JavaScript ist aus/.test(await state())&&/enthält JavaScript/.test(await logs()));check('Static mode counts blocked resources',/2 Ressourcen blockiert/.test(await state())&&/bild\.png/.test(await logs()));
await run('static','<h1>nur Text</h1>');check('Plain page has no warning',await state()==='Angezeigt'&&await logs()==='');
await run('static','<a href="https://example.com/">extern</a>');await page.frameLocator('#preview').locator('a').click();check('Blocked outside link is explained',await until(/Link nach außen blockiert/));
await run('dom','<body><img src="https://example.com/a.png"><script src="https://example.com/lib.js"><\/script><script>alert("hallo");console.log("confirm="+confirm("ok?"));addEventListener("message",()=>console.log("PING SICHTBAR"))<\/script>');await page.waitForTimeout(700);
check('DOM mode counts blocked resources once',/^Läuft · 2 Ressourcen blockiert$/.test(await state()));check('Blocked dialogs are visible',/alert\(\).*hallo/.test(await logs())&&/confirm=false/.test(await logs()));check('Status pings are hidden from user code',!/PING SICHTBAR/.test(await logs()));
await run('dom','<script>setTimeout(()=>{throw new Error("kaputt")},50)<\/script>');check('DOM error reaches the status',await until(/Läuft · Fehler/)&&/kaputt/.test(await logs()));
await run('dom','<script>for(let i=0;i<200;i++)console.log("z"+i)<\/script>');await page.waitForTimeout(2200);check('Dropped messages are reported',/150 weitere Meldungen ausgelassen/.test(await logs()));
await run('dom','<h1>ok</h1>');await page.waitForTimeout(2600);check('Responsive page is not reported as hanging',await state()==='Läuft'&&await kind()==='run');
await run('dom','<script>setTimeout(()=>{while(true){}},300)<\/script>');check('Endless DOM loop is reported',await until(/Reagiert nicht/)&&await kind()==='hang');await page.click('#hangStop');check('Hanging preview can be stopped',await page.locator('iframe').count()===0&&await state()==='Gestoppt');
await run('worker','console.log("kurz")');check('Finished worker says so',await until(/^Fertig/,1500));await page.waitForTimeout(5000);check('Finished worker ends without a warning',!/5 Sekunden/.test(await logs())&&/^Fertig/.test(await state())&&await page.locator('iframe').count()===0);
await run('worker','setTimeout(()=>console.log("spät"),1200);const i=setInterval(()=>{},100);setTimeout(()=>clearInterval(i),900)');check('Worker with pending timers keeps running',/^Läuft/.test(await state()));check('Worker finishes after its last timer',await until(/^Fertig/,3000)&&/spät/.test(await logs()));
await run('worker','(async()=>{throw new Error("weg")})()');check('Worker promise rejection is shown',await until(/^Beendet · Fehler/)&&/weg/.test(await logs()));
await run('worker','let = = 1');check('Worker syntax error is shown',await until(/^Beendet · Fehler/)&&/SyntaxError/.test(await logs()));

// Datei öffnen
await run('dom','<p>meins</p>');await open('fremd.html','<script>console.log("FREMD")<\/script>');check('Opening a file gives feedback',await until(/fremd\.html geladen · Start drücken/)&&/fremd\.html geladen/.test(await page.locator('#empty').innerText()));check('Opening a file removes the old preview',await page.locator('iframe').count()===0);
await page.click('#run');check('Opening a file resets the DOM permission',await page.locator('#consent').isVisible()&&!/FREMD\n?$/.test(await logs()));await page.click('#consentNo');
await open('app.js','console.log("aus js")');check('A .js file selects worker mode',await until(/app\.js geladen/)&&await page.inputValue('#mode')==='worker'&&await page.locator('iframe').count()===0);await page.click('#run');check('Opened .js file runs',await until(/^Fertig/)&&/aus js/.test(await logs()));
await open('gross.html','x'.repeat(1000001));check('Oversized file is refused visibly',await until(/nicht geöffnet/)&&await page.evaluate(()=>document.querySelector('#import').value==='')&&await page.locator('.cm-content').innerText()==='console.log("aus js")');

// Zwei Tabs mit demselben Speicher
{const url=page.url(),ctx=await browser.newContext(),A=await ctx.newPage(),type=async(p,t)=>{await p.locator('.cm-content').click();await p.keyboard.press('Control+a');await p.keyboard.insertText(t);await p.waitForTimeout(500)},stored=p=>p.evaluate(()=>localStorage.getItem('forge5-document'));
await A.goto(url);await type(A,'ALT');const B=await ctx.newPage();await B.goto(url);await type(B,'NEU 1');await type(B,'NEU 2');check('Other tab is told about the change',/anderen Tab geändert/.test(await A.locator('#save').innerText()));
await A.goto('about:blank');check('Closing an old tab keeps the newer document',await stored(B)==='NEU 2');
const C=await ctx.newPage();await C.goto(url);await type(B,'NEU 3');await type(C,'C');check('Conflicting edit keeps the other version in history',await stored(C)==='C'&&await C.evaluate(()=>JSON.parse(localStorage.getItem('forge5-history')).some(x=>x.code==='NEU 3'))&&/anderer Tab/i.test(await C.locator('#logs').innerText()));await ctx.close()}

// Lesbarkeit der Syntaxfarben
await page.selectOption('#mode','static');await code('<!doctype html>\n<!-- k -->\n<a href="x" class=y>t</a>&amp;\n<style>\n/* k */\nbody { color: #fff; padding: 3rem !important }\n</style>\n<script>\n// k\nlet zahl = 42; const s = "t"; if (true) { foo(zahl, null, /re/g, `a${s}\\n`) }\nclass A { m() { return this.x } }\nconst o = { eins: 1 }; function f(a) { return new Map() }\n<\/script>');await page.waitForTimeout(500);
const weak=await page.evaluate(()=>{const L=c=>{const m=c.match(/[\d.]+/g).slice(0,3).map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4});return .2126*m[0]+.7152*m[1]+.0722*m[2]},bgs=['rgb(16,23,32)','rgb(29,41,55)'].map(L),bad=[];let n=0;for(const e of document.querySelectorAll('.cm-line span')){if(!e.textContent.trim())continue;n++;const l=L(getComputedStyle(e).color);for(const b of bgs){const q=(Math.max(l,b)+.05)/(Math.min(l,b)+.05);if(q<4.5)bad.push(e.textContent+' '+q.toFixed(1))}}return n<25?['nur '+n+' farbige Stellen']:bad});check('Syntax colours reach WCAG AA'+(weak.length?': '+weak.join(', '):''),weak.length===0);
await page.setViewportSize({width:1440,height:960});await page.screenshot({path:'desktop.png'});check('No app page errors',errors.length===0);
}catch(e){results.push({failure:e.message,errors});process.exitCode=1}finally{fs.writeFileSync('test-results.json',JSON.stringify({chromium:browser.version(),results},null,2));console.log(JSON.stringify({chromium:browser.version(),results},null,2));await browser.close();server.close()}
