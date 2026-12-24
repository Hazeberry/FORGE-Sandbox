import {build} from 'esbuild';import fs from 'node:fs';import {createHash} from 'node:crypto';
await build({entryPoints:['app.js'],bundle:true,minify:true,format:'iife',outfile:'bundle.js',legalComments:'inline'});
let app=fs.readFileSync('bundle.js','utf8').replace(/<\/script/gi,'<\\/script');
// Versionsanzeige: Die Nummer kommt aus package.json. Die Build-Kennung ist der Anfang des SHA-256 über die fertige Seite (mit __BUILD__
// an ihrer Stelle). Sie ändert sich bei jeder Änderung von selbst; zwei verschiedene Stände können nicht gleich aussehen.
const {version}=JSON.parse(fs.readFileSync('package.json','utf8'));
const page=fs.readFileSync('template.html','utf8').replaceAll('__VERSION__',version).replace('/* APP_BUNDLE */',()=>app);
if(!page.includes('__BUILD__')||page.includes('__VERSION__'))throw Error('Versionsplatzhalter fehlt oder blieb stehen');
const id=createHash('sha256').update(page).digest('hex').slice(0,7);
fs.mkdirSync('dist',{recursive:true});fs.writeFileSync('dist/FORGE-5.html',page.replaceAll('__BUILD__',id));
