// Gegenproben zu build.mjs: Jede beschädigte Vorlage muss den Build abbrechen. Läuft mit der echten build.mjs in Wegwerfordnern unter dist/.
import {execFile} from 'node:child_process';import fs from 'node:fs';import path from 'node:path';
const template=fs.readFileSync('template.html','utf8'),pkg=JSON.parse(fs.readFileSync('package.json','utf8'));fs.mkdirSync('dist',{recursive:true});
async function attempt({html=template,app='console.log("app")',version=pkg.version}){
  const dir=fs.mkdtempSync(path.resolve('dist','build-test-'));
  try{fs.copyFileSync('build.mjs',path.join(dir,'build.mjs'));fs.writeFileSync(path.join(dir,'template.html'),html);fs.writeFileSync(path.join(dir,'app.js'),app);fs.writeFileSync(path.join(dir,'package.json'),JSON.stringify({version}));
    return await new Promise(done=>execFile(process.execPath,['build.mjs'],{cwd:dir},(error,_,stderr)=>{const file=path.join(dir,'dist/FORGE-5.html');done({ok:!error,stderr,page:fs.existsSync(file)?fs.readFileSync(file,'utf8'):''})}))
  }finally{fs.rmSync(dir,{recursive:true,force:true})}}
const without=(text,part)=>{if(!text.includes(part))throw Error('Gegenprobe greift nicht: '+part);return text.replaceAll(part,'')},id=page=>page.match(/Build ([0-9a-f]{7})/)?.[1];
const broken={
  'Version überall entfernt':[{html:without(template,'__VERSION__')},'__VERSION__'],
  'Version nur in der Hilfe entfernt':[{html:template.replace('Version __VERSION__','Version')},'__VERSION__'],
  'Build überall entfernt':[{html:without(template,'__BUILD__')},'__BUILD__'],
  'Build nur in der Hilfe entfernt':[{html:template.replace('Version __VERSION__ · Build __BUILD__','Version __VERSION__')},'__BUILD__'],
  'App-Platzhalter entfernt':[{html:without(template,'/* APP_BUNDLE */')},'APP_BUNDLE'],
  'Platzhalter im App-Code':[{app:'console.log("__BUILD__")'},'app.js'],
  'Version fehlt in package.json':[{version:''},'package.json']};
const [good,changed,...rest]=await Promise.all([attempt({}),attempt({app:'console.log("apq")'}),...Object.values(broken).map(([input])=>attempt(input))]);
const results=[['Unveränderte Vorlage wird gebaut',good.ok&&good.page.includes('Version '+pkg.version+' · Build '+id(good.page))&&!/__(VERSION|BUILD)__/.test(good.page)],['Ein geändertes Zeichen ergibt eine andere Kennung',!!id(good.page)&&!!id(changed.page)&&id(good.page)!==id(changed.page)],
  ...Object.entries(broken).map(([name,[,reason]],i)=>['Build bricht ab: '+name,!rest[i].ok&&!rest[i].page&&rest[i].stderr.includes(reason)])];
for(const [name,pass] of results)console.log((pass?'ok   ':'FEHLT ')+name);
if(results.some(([,pass])=>!pass))process.exit(1);
