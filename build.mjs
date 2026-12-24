import {build} from 'esbuild';import fs from 'node:fs';import {createHash} from 'node:crypto';
await build({entryPoints:['app.js'],bundle:true,minify:true,format:'iife',outfile:'bundle.js',legalComments:'inline'});
let app=fs.readFileSync('bundle.js','utf8').replace(/<\/script/gi,'<\\/script');
// Versionsanzeige: Die Nummer kommt aus package.json. Die Build-Kennung ist der Anfang des SHA-256 über die fertige Seite (mit __BUILD__
// an ihrer Stelle). Sie ändert sich bei jeder Änderung von selbst; zwei verschiedene Stände können nicht gleich aussehen.
const {version}=JSON.parse(fs.readFileSync('package.json','utf8')),template=fs.readFileSync('template.html','utf8');
if(!/^\d+\.\d+\.\d+/.test(version))throw Error('package.json: gültige Version fehlt');
// Vor dem Ersetzen zählen: Danach wäre ein fehlender Platzhalter nicht mehr von einem ersetzten zu unterscheiden. build-test.mjs prüft das.
for(const [mark,want] of [['__VERSION__',2],['__BUILD__',2],['/* APP_BUNDLE */',1]]){const found=template.split(mark).length-1;if(found!==want)throw Error(`template.html: ${mark} muss ${want}-mal vorkommen, gefunden: ${found}`)}
if(/__(VERSION|BUILD)__/.test(app))throw Error('app.js enthält einen Platzhalter für Version oder Build');
const page=template.replaceAll('__VERSION__',version).replace('/* APP_BUNDLE */',()=>app);
const id=createHash('sha256').update(page).digest('hex').slice(0,7);
fs.mkdirSync('dist',{recursive:true});fs.writeFileSync('dist/FORGE-5.html',page.replaceAll('__BUILD__',id));
