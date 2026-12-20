import {mkdir,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {loadScene,checkDeterminism,buildData,renderPage,BuildError} from './build.mjs';
export function parseArgs(mode,args){
 const usage=`Usage: node scripts/${mode}.mjs <scene.mjs>${mode==='render'?' --out <file.html> [--json <data.json>]':' [--strict]'}`;
 if(!args[0]||args[0].startsWith('-'))return {usage};
 const out={file:args[0],strict:false};
 for(let i=1;i<args.length;i++){
  const arg=args[i];
  if(mode==='validate'&&arg==='--strict'&&!out.strict)out.strict=true;
  else if(mode==='render'&&['--out','--json'].includes(arg)&&args[i+1]&&!args[i+1].startsWith('-')&&!out[arg.slice(2)])out[arg.slice(2)]=args[++i];
  else return {usage};
 }
 if(mode==='render'&&(!out.out||(out.json&&resolve(out.out)===resolve(out.json))))return {usage};
 return out;
}
/** Build and compare complete HTML twice before any output write. */
export async function runStageCli(mode,args,io=console){
 const options=parseArgs(mode,args);if(options.usage){io.error(options.usage);return 2;}
 try{
  const mod=await loadScene(options.file);checkDeterminism(mod);const data=buildData(mod),page=renderPage(data);
  if(page.html!==renderPage(buildData(mod)).html)throw new BuildError(['html: render is not deterministic']);
  for(const warning of page.stats.warnings)io.warn(`warning: ${warning}`);
  if(options.strict&&page.stats.warnings.length){io.error(`${page.stats.warnings.length} warning(s), 0 errors; strict validation failed`);return 1;}
  if(mode==='render'){
   await mkdir(dirname(options.out),{recursive:true});
   if(options.json)await mkdir(dirname(options.json),{recursive:true});
   await writeFile(options.out,page.html,'utf8');if(options.json)await writeFile(options.json,JSON.stringify(data,null,2),'utf8');
  }
  const s=page.stats;io.log(`${mode==='render'?'Rendered '+options.out:'Valid: '+data.meta.id}: ${s.bytes} bytes (${s.rawBytes} raw, ${s.packedBytes} packed), ${s.frames} frames, ${s.shapes} pooled shapes, ${s.cards} cards, ${s.warnings.length} warnings, 0 errors`);return 0;
 }catch(error){
  if(error instanceof BuildError){for(const w of error.warnings)io.warn(`warning: ${w}`);for(const e of error.errors)io.error(`error: ${e}`);io.error(`${error.errors.length} error(s), ${error.warnings.length} warning(s)`);}else io.error(`error: ${error.message}`);return 1;
 }
}
