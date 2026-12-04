import {createServer} from 'node:http';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {homedir,tmpdir} from 'node:os';
import {createRecentTrials,hasReview} from './recent-trials.mjs';
import {playLocalFile} from './local-video.mjs';
import {createLocalAssistant} from './local-assistant.mjs';
import {bridgeAudio,findFFmpeg} from './audio-bridge.mjs';
import {cutLimit,inspectCut,joinClips,joinedFile,joinedFilename,previewCut} from './clip-join.mjs';
import {normalizePreserveTags,preservePrompt} from './planner.mjs';
import {atomicJSON} from './engine/storage.mjs';
import {mkdtemp,readFile,realpath,rmdir,stat,unlink} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {resolveTrialFile,openTrialInExplorer,recycleTrial} from './trial-files.mjs';
import {backendURL} from './engine/vendor/render-workflow.mjs';
import {directorOptions,queueDirector,directorStatus,directorMedia,createDirectorLive} from './engine/cinedirector-hub.mjs';

const VERSION='0.1.0-beta.1';
const assets=new Map([['/',['index.html','text/html']],['/app.mjs',['app.mjs','text/javascript']],['/style.css',['style.css','text/css']],['/planner.mjs',['planner.mjs','text/javascript']],['/file-drop.mjs',['file-drop.mjs','text/javascript']],['/drop-guard.js',['drop-guard.js','text/javascript']],['/i18n.mjs',['i18n.mjs','text/javascript']],['/assistant-ui.mjs',['assistant-ui.mjs','text/javascript']],['/player-ui.mjs',['player-ui.mjs','text/javascript']],['/frame-analysis.mjs',['frame-analysis.mjs','text/javascript']],['/model-label.mjs',['model-label.mjs','text/javascript']]]);
const objects=async backend=>{
 const r=await fetch(backend+'/object_info',{redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error('A ComfyUI nem adta vissza az összetevőlistát.');
 return r.json();
};
export async function cancelTrial({backend,id},fetchImpl=fetch){
 if(!/^[a-f0-9-]{36}$/i.test(id))throw Error('Érvénytelen próbaazonosító.');
 const response=await fetchImpl(backendURL(backend)+'/api/jobs/'+encodeURIComponent(id)+'/cancel',{
  method:'POST',redirect:'error',signal:AbortSignal.timeout(6000)
 });
 if(response.status===404||response.status===405)throw Error('A ComfyUI ezen a címen nem támogatja a célzott leállítást.');
 if(!response.ok)throw Error('A ComfyUI nem fogadta el a leállítási kérést.');
 return (await response.json()).cancelled===true;
}
async function readBody(req){
 const chunks=[];let size=0;
 for await(const part of req){size+=part.length;if(size>12*1024**2)throw Error('A kérés túl nagy. Legfeljebb 8 MiB-os képet használj.');chunks.push(part);}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
function trialTiming(row,result){
 if(result.state!=='done')return null;
 const {elapsed,startedAt}=result;
 const queuedAt=row?.queuedAt;
 const renderSeconds=Number.isFinite(elapsed)&&elapsed>=0?elapsed:null;
 const waitSeconds=Number.isFinite(queuedAt)&&Number.isFinite(startedAt)&&startedAt>=queuedAt
  ?(startedAt-queuedAt)/1000:null;
 return {renderSeconds,waitSeconds};
}

export function createApp({options=directorOptions,queue=queueDirector,status=directorStatus,media=directorMedia,getObjects=objects,
 outputRoot=process.env.PROPHETERO_COMFY_OUTPUT||'',settingsFile,
 reveal=openTrialInExplorer,recycle=recycleTrial,assistant=createLocalAssistant(),live=createDirectorLive(),cancel=cancelTrial,recent=createRecentTrials(),draftFile,audioTools=findFFmpeg,mixAudio=bridgeAudio}={}){
 let draft=null, draftWrites=Promise.resolve();
 const jobs=new Map(),pending=new Set(),fileOperations=new Set(),cancelled=new Set(),renders=new Set();
 let joining=false,checkingCut=false,cutPreview=null,savingSettings=false;
 const working=()=>joining||checkingCut||pending.size||fileOperations.size||audioWork.size||renders.size||savingSettings;
 const localOutput=()=>{
  if(!outputRoot)throw Error('Állítsd be a ComfyUI kimeneti mappáját.');
  return outputRoot;
 };
 const validId=id=>typeof id==='string'&&/^[a-f0-9-]{36}$/i.test(id);
 const validTrim=frames=>Number.isSafeInteger(frames)&&frames>=0&&frames<=cutLimit;
 async function clearCutPreview(preview){
  if(!preview)return;
  await Promise.all(['original','adjusted'].map(kind=>unlink(path.join(preview.dir,kind+'.mp4')).catch(()=>{})));
  await rmdir(preview.dir).catch(()=>{});
 }
 const trialInputs=ids=>Promise.all(ids.map(async id=>resolveTrialFile(localOutput(),(await recent.get(id))?.result)));
 const audioWork=new Map();
 async function finishResult(row,result){
  if(!['done','error','cancelled'].includes(result.state))return result;
  if(row)renders.delete(row.id);
  if(!row||row.result)return result;
  if(!result.filename||!row.audioBridge){
   await recent.finish(row.id,result);
   return result;
  }
  if(audioWork.has(row.id))return audioWork.get(row.id);
  const processing=(async()=>{
   let value=result;
   try{
    const bridge=row.audioBridge,previous=await recent.get(bridge.id);
    const previousFile=await resolveTrialFile(localOutput(),previous?.result);
    const clip=await resolveTrialFile(localOutput(),result);
    const ffmpeg=await audioTools(localOutput());
    if(!ffmpeg)throw Error('Az FFmpeg nem érhető el.');
    const filename=result.filename.replace(/\.mp4$/i,'hangatvezetes.mp4');
    const target=clip.replace(/\.mp4$/i,'hangatvezetes.mp4');
    await mixAudio(ffmpeg,previousFile,clip,target,bridge);
    value={...result,filename,audioApplied:true};
   }catch{value={...result,audioWarning:true};}
   await recent.finish(row.id,value);
   return value;
  })();
  audioWork.set(row.id,processing);
  try{return await processing;}
  finally{audioWork.delete(row.id);}
 }
 const reply=(res,code,value)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));};
 const server=createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'");
  try{
   const expected='127.0.0.1:'+req.socket.localPort,origin='http://'+expected;
   if(req.headers.host!==expected)return reply(res,403,{error:'Csak helyi hozzáférés.'});
   const url=new URL(req.url,origin),file=assets.get(url.pathname);
   if(req.method==='GET'&&file){
    const body=await readFile(new URL(file[0],import.meta.url));
    res.writeHead(200,{'Content-Type':file[1]+'; charset=utf-8'});res.end(body);return;
   }
   if(req.method==='GET'&&url.pathname==='/api/health')return reply(res,200,{app:'prophetero-shot-builder',version:VERSION});
   if(req.method==='GET'&&url.pathname==='/api/settings')return reply(res,200,{outputRoot});
   if(req.method==='POST'&&['/api/settings','/api/quit'].includes(url.pathname)){
    if(req.headers.origin!==origin||!req.headers['content-type']?.startsWith('application/json'))return reply(res,403,{error:'Csak az alkotótárs felületéről indítható.'});
    if(working())return reply(res,409,{error:'Várd meg, amíg az aktuális művelet befejeződik.'});
    if(url.pathname==='/api/quit'){
     await draftWrites.catch(()=>{});
     reply(res,200,{ok:true});
     server.close();
     return;
    }
    savingSettings=true;
    try{
     const {folder}=await readBody(req);
     if(typeof folder!=='string'||folder.length>1024||!path.isAbsolute(folder.trim()))throw Error('Add meg a ComfyUI létező kimeneti mappájának teljes útvonalát.');
     const resolved=await realpath(folder.trim()).catch(()=>null);
     if(!resolved||!(await stat(resolved)).isDirectory())throw Error('Add meg a ComfyUI létező kimeneti mappájának teljes útvonalát.');
     if(settingsFile)await atomicJSON(settingsFile,{outputRoot:resolved});
     outputRoot=resolved;
     return reply(res,200,{outputRoot});
    }finally{savingSettings=false;}
   }
   if(url.pathname==='/api/draft'){
    if(req.method==='GET'){
     await draftWrites.catch(()=>{});
     if(!draft&&draftFile){
      try{draft=JSON.parse(await readFile(draftFile,'utf8'));}
      catch(error){if(error.code!=='ENOENT')throw error;}
     }
     return reply(res,200,{draft});
    }
    if(req.method==='POST'){
     if(req.headers.origin!==origin||!req.headers['content-type']?.startsWith('application/json'))return reply(res,403,{error:'Csak az alkotótárs felületéről indítható.'});
     const value=await readBody(req);
     if(value?.version!==1||!Array.isArray(value.takes)||value.takes.length>2)return reply(res,400,{error:'Érvénytelen munkamenet.'});
     draftWrites=draftWrites.catch(()=>{}).then(async()=>{
      if(draftFile)await atomicJSON(draftFile,value);
      draft=value;
     });
     await draftWrites;
     return reply(res,200,{ok:true});
    }
   }
   if(req.method==='GET'&&url.pathname==='/api/assistant/models')return reply(res,200,{models:await assistant.models()});
   if(req.method==='POST'&&url.pathname==='/api/assistant'){
    if(req.headers.origin!==origin||!req.headers['content-type']?.startsWith('application/json'))return reply(res,403,{error:'Csak az alkotótárs felületéről indítható.'});
    return reply(res,200,await assistant.assist(await readBody(req)));
   }
   if(req.method==='POST'&&['/api/options','/api/run'].includes(url.pathname)){
    if(req.headers.origin!==origin||!req.headers['content-type']?.startsWith('application/json'))return reply(res,403,{error:'Csak az alkotótárs felületéről indítható.'});
    const body=await readBody(req),backend=backendURL(body.backend),{kind}=body;
    const engine=await options({backend,kind},getObjects);
    if(url.pathname==='/api/options')return reply(res,200,engine);
    if(!engine.ready)throw Error(['Hiányzó ComfyUI-összetevők',...(engine.missingNodes||[]),...(engine.missingModels||[])].join(' · '));
    if(savingSettings||pending.has(backend))throw Error('Várd meg a másik kérés sorba állítását.');
    if(typeof body.image!=='string'||!body.image.startsWith('data:image/'))throw Error('Válassz kezdőképet.');
    const loras=Array.isArray(body.loras)?body.loras:[];
    if(loras.length>6||loras.some(row=>!engine.loras.includes(row?.name)||!Number.isFinite(row.strength)||Math.abs(row.strength)>4))throw Error('Válassz legfeljebb hat telepített LoRA-t és érvényes erősséget.');
    pending.add(backend);
    try{
     let audioBridge;
     if(body.audioBridge){
      const {id,mode,position}=body.audioBridge;
      if(!['background','full'].includes(mode)||!Number.isFinite(position)||position<0.15||position>86400)throw Error('Válassz érvényes hangrészletet az előző klipből.');
      const previous=await recent.get(id);
      await resolveTrialFile(localOutput(),previous?.result);
      if(!await audioTools(localOutput()))throw Error('A hangátvezetéshez FFmpeg szükséges.');
      audioBridge={id,mode,position};
     }
     const preserveTags=normalizePreserveTags(body.preserveTags);
     const preserve=preservePrompt(preserveTags);
     const prompt=typeof body.prompt==='string'&&preserve?[body.prompt,preserve].join('\n'):body.prompt;
     const run=await queue({backend,kind,image:body.image,prompt,seconds:body.seconds,
      camera:body.camera,speed:body.speed,aspect:body.aspect,quality:body.quality,seed:body.seed,loras},getObjects,{live});
     if(jobs.size>=100){const oldest=jobs.keys().next().value;jobs.delete(oldest);cancelled.delete(oldest);live.finish(oldest);}
     jobs.set(run.id,backend);renders.add(run.id);
     if(run.recipe){
      const look=typeof body.look==='string'?body.look.trim().slice(0,500):'';
      const prompt=typeof body.originalPrompt==='string'?body.originalPrompt.slice(0,16000):run.recipe.prompt;
      const writtenPrompt=typeof body.writtenPrompt==='string'?body.writtenPrompt.slice(0,16000):'';
      await recent.put({id:run.id,backend,created:Date.now(),queuedAt:run.queuedAt,audioBridge,recipe:{...run.recipe,prompt,look,writtenPrompt,preserveTags}});
     }
     return reply(res,200,{id:run.id,width:run.width,height:run.height});
    }finally{pending.delete(backend);}
   }
   if(req.method==='POST'&&url.pathname==='/api/clip-review'){
    if(req.headers.origin!==origin||!req.headers['content-type']?.startsWith('application/json'))return reply(res,403,{error:'Csak az alkotótárs felületéről indítható.'});
    const {id,starred,crowned,rating,note}=await readBody(req);
    if(!validId(id)||typeof starred!=='boolean'||typeof crowned!=='boolean'||!Number.isInteger(rating)||rating<0||rating>5||typeof note!=='string'||note.length>1000)
     return reply(res,400,{error:'Érvénytelen snittértékelés.'});
    const review={starred,crowned,rating,note:note.trim()};
    await recent.review(id,review);
    return reply(res,200,{review});
   }
   if(req.method==='GET'&&url.pathname==='/api/recent'){
    const rows=await recent.list();
    const items=await Promise.all(rows.filter((row,i)=>i<16||hasReview(row.review)).map(async row=>{
     let result=row.result;
     if(!result){
      try{
       result=await status({id:row.id,backend:row.backend});
       result=await finishResult(row,result);
      }catch{result={state:'waiting'};}
     }
     const {source,...recipe}=row.recipe;
     return {id:row.id,created:row.created,state:result.state,filename:result.filename,review:row.review,timing:trialTiming(row,result),audioApplied:result.audioApplied,audioWarning:result.audioWarning,recipe,hasStartingImage:!!source};
    }));
    return reply(res,200,{items});
   }
   if(req.method==='GET'&&url.pathname==='/api/cut-preview'){
    const kind=url.searchParams.get('kind');
    if(!cutPreview||url.searchParams.get('id')!==cutPreview.id||!['original','adjusted'].includes(kind))
     return reply(res,404,{error:'A vágás előnézete már nem érhető el.'});
    return await playLocalFile(path.join(cutPreview.dir,kind+'.mp4'),res,req.headers.range);
   }
   if(req.method==='POST'&&url.pathname==='/api/cut'){
    if(req.headers.origin!==origin||!req.headers['content-type']?.startsWith('application/json'))return reply(res,403,{error:'Csak az alkotótárs felületéről indítható.'});
    const {ids,suggest=false,left=0,right=0}=await readBody(req);
    if(!Array.isArray(ids)||ids.length!==2||!ids.every(validId)||!validTrim(left)||!validTrim(right))
     return reply(res,400,{error:'Válassz két szomszédos klipet és 0–24 képkockát.'});
    if(checkingCut)return reply(res,409,{error:'A vágás előnézete már készül.'});
    checkingCut=true;
    let pendingPreview;
    try{
     const inputs=await trialInputs(ids),ffmpeg=await audioTools(localOutput());
     if(!ffmpeg)throw Error('Az összefűzéshez FFmpeg szükséges.');
     const cut=suggest?await inspectCut(ffmpeg,inputs):{left,right};
     pendingPreview={id:randomUUID(),dir:await mkdtemp(path.join(tmpdir(),'alkototars-cut-'))};
     const results=await Promise.allSettled([
      previewCut(ffmpeg,inputs,path.join(pendingPreview.dir,'original.mp4'),{left:0,right:0}),
      previewCut(ffmpeg,inputs,path.join(pendingPreview.dir,'adjusted.mp4'),cut)
     ]);
     if(results.some(result=>result.status==='rejected'))throw Error('A vágás előnézete nem készült el.');
     await clearCutPreview(cutPreview);
     cutPreview=pendingPreview;pendingPreview=null;
     return reply(res,200,{id:cutPreview.id,...cut});
    }finally{
     await clearCutPreview(pendingPreview);
     checkingCut=false;
    }
   }
   if(req.method==='GET'&&url.pathname==='/api/joined-video'){
    const file=await joinedFile(localOutput(),url.searchParams.get('file'));
    return await playLocalFile(file,res,req.headers.range);
   }
   if(req.method==='POST'&&['/api/join','/api/joined-reveal'].includes(url.pathname)){
    if(req.headers.origin!==origin||!req.headers['content-type']?.startsWith('application/json'))return reply(res,403,{error:'Csak az alkotótárs felületéről indítható.'});
    const body=await readBody(req);
    if(url.pathname==='/api/joined-reveal'){
     await reveal(await joinedFile(localOutput(),body.filename));
     return reply(res,200,{ok:true});
    }
    const {ids,fadeSeconds=0,darkenSeconds=0,darkenStart=null,trims=[]}=body;
    if(![0,1,2,3].includes(darkenSeconds)||(darkenStart!==null&&(!Number.isFinite(darkenStart)||darkenStart<0||darkenStart>86400||darkenSeconds)))
     return reply(res,400,{error:'Adj meg érvényes kezdőpontot másodpercben.'});
    if(![0,1,2,3].includes(fadeSeconds))return reply(res,400,{error:'Válassz érvényes halkítási időt.'});
    if(!Array.isArray(ids)||ids.length<2||ids.length>12||!ids.every(validId))
     return reply(res,400,{error:'Válassz 2–12 elkészült klipet.'});
    if(!Array.isArray(trims)||trims.length>ids.length||trims.some(trim=>!trim||!validTrim(trim.head)||!validTrim(trim.tail)))
     return reply(res,400,{error:'Klipenként 0–24 képkockát adhatsz meg.'});
    if(joining)return reply(res,409,{error:'Már folyamatban van egy összefűzés.'});
    joining=true;
    try{
     const inputs=await trialInputs(ids);
     const ffmpeg=await audioTools(localOutput());
     if(!ffmpeg)throw Error('Az összefűzéshez FFmpeg szükséges.');
     const filename=joinedFilename(),target=await joinedFile(localOutput(),filename,{create:true});
     try{await joinClips(ffmpeg,inputs,target,{fadeSeconds,darkenSeconds,darkenStart,trims});}
     catch(error){if(['DARKEN_START','CUT_RANGE'].includes(error.code))throw error;throw Error('Az összefűzés nem sikerült. Ellenőrizd, hogy a kiválasztott klipek lejátszhatók.');}
     return reply(res,200,{filename});
    }finally{joining=false;}
   }
   if(req.method==='POST'&&url.pathname==='/api/recent-remove'){
    if(req.headers.origin!==origin||!req.headers['content-type']?.startsWith('application/json'))return reply(res,403,{error:'Csak az alkotótárs felületéről indítható.'});
    const {id}=await readBody(req);
    const saved=validId(id)?await recent.get(id):undefined;
    if(!saved||!['cancelled','error'].includes(saved.result?.state)||saved.result.filename)
     return reply(res,400,{error:'Csak fájl nélküli, leállított vagy hibás próbát távolíthatsz el innen.'});
    await recent.remove(id);
    jobs.delete(id);cancelled.delete(id);live.finish(id);
    return reply(res,200,{ok:true});
   }
   if(req.method==='POST'&&url.pathname==='/api/result-file'){
    if(req.headers.origin!==origin||!req.headers['content-type']?.startsWith('application/json'))return reply(res,403,{error:'Csak az alkotótárs felületéről indítható.'});
    const {id,action,confirmed}=await readBody(req),saved=await recent.get(id),backend=jobs.get(id)||saved?.backend;
    if(!backend)return reply(res,404,{error:'Ez a próba már nem érhető el ebben a munkamenetben.'});
    if(!['reveal','recycle'].includes(action))return reply(res,400,{error:'Ismeretlen fájlművelet.'});
    if(action==='recycle'&&confirmed!==true)return reply(res,400,{error:'A Lomtárba helyezéshez megerősítés kell.'});
    if(fileOperations.has(id))return reply(res,409,{error:'A fájlművelet már folyamatban van.'});
    fileOperations.add(id);
    try{
     const target=await resolveTrialFile(localOutput(),saved?.result||await status({id,backend}));
     if(action==='reveal')await reveal(target);
     else{await recycle(target);await recent.remove(id);jobs.delete(id);cancelled.delete(id);live.finish(id);}
     return reply(res,200,{ok:true});
    }finally{fileOperations.delete(id);}
   }
   if(req.method==='POST'&&url.pathname==='/api/live-preview'){
    if(req.headers.origin!==origin||!req.headers['content-type']?.startsWith('application/json'))return reply(res,403,{error:'Csak az alkotótárs felületéről indítható.'});
    const {id,paused}=await readBody(req);
    if(typeof paused!=='boolean')return reply(res,400,{error:'Érvénytelen előnézeti beállítás.'});
    const value=jobs.has(id)?live.setPaused?.(id,paused):null;
    if(typeof value!=='boolean')return reply(res,404,{error:'Ehhez a próbához már nincs élő előnézet.'});
    return reply(res,200,{paused:value});
   }
   if(req.method==='POST'&&url.pathname==='/api/cancel'){
    if(req.headers.origin!==origin||!req.headers['content-type']?.startsWith('application/json'))return reply(res,403,{error:'Csak az alkotótárs felületéről indítható.'});
    const {id}=await readBody(req),saved=await recent.get(id),backend=jobs.get(id)||saved?.backend;
    if(!backend)return reply(res,404,{error:'Ez a próba már nem érhető el ebben a munkamenetben.'});
    if(!cancelled.has(id)&&await cancel({backend,id})){cancelled.add(id);renders.delete(id);live.finish(id);await recent.finish(id,{state:'cancelled'});}
    return reply(res,200,{cancelled:cancelled.has(id)});
   }
   if(req.method==='GET'&&['/api/status','/api/video','/api/preview','/api/starting-image'].includes(url.pathname)){
    const id=url.searchParams.get('id'),saved=await recent.get(id),backend=jobs.get(id)||saved?.backend;
    if(!backend)return reply(res,404,{error:'Ez a próba már nem érhető el ebben a munkamenetben.'});
    if(url.pathname==='/api/starting-image'){
     if(!saved?.recipe.source)return reply(res,404,{error:'A kezdőkép nem érhető el.'});
     return await media(new URLSearchParams({source:saved.recipe.source,backend}),res);
    }
    if(url.pathname==='/api/status'){
     if(cancelled.has(id))return reply(res,200,{state:'cancelled'});
     let value=saved?.result||await status({id,backend});
     if(value.state==='done'||value.state==='error'){
      renders.delete(id);live.finish(id);
      value=await finishResult(saved,value);
      return reply(res,200,{...value,model:saved?.recipe.model,review:saved?.review,hasStartingImage:!!saved?.recipe.source,timing:trialTiming(saved,value)});
     }
     return reply(res,200,{...value,live:live.snapshot(id)});
    }
    if(url.pathname==='/api/preview'){
     const frame=live.media(id);
     if(!frame){res.writeHead(204);res.end();return;}
     res.writeHead(200,{'Content-Type':frame.mime,'Content-Length':frame.bytes.length});res.end(frame.bytes);return;
    }
    if(saved?.result?.state==='done'){
     try{const target=await resolveTrialFile(localOutput(),saved.result);return await playLocalFile(target,res,req.headers.range);}
     catch(error){if(res.headersSent)throw error;}
    }
    return await media(new URLSearchParams({id,backend}),res,req.headers.range);
   }
   reply(res,404,{error:'Ismeretlen művelet.'});
  }catch(error){if(res.headersSent)res.destroy();else reply(res,400,{error:error.message});}
 });
 server.on('close',()=>{live.close();void clearCutPreview(cutPreview);});
 return server;
}
export async function listenCompanion(server,{first=18941,last=18950}={}){
 for(let port=first;port<=last;port++){
  try{
   await new Promise((resolve,reject)=>{
    const failed=error=>{server.off('listening',started);reject(error);};
    const started=()=>{server.off('error',failed);resolve();};
    server.once('error',failed);
    server.once('listening',started);
    server.listen(port,'127.0.0.1');
   });
   return 'http://127.0.0.1:'+server.address().port;
  }catch(error){if(error.code!=='EADDRINUSE')throw error;}
 }
 throw Error('Az alkotótárs címei foglaltak (18941–18950). Zárd be a régi Alkotótárs indítóablakát, majd próbáld újra.');
}
async function runningCompanion(){
 if(!process.argv.includes('--background')||process.env.PROPHETERO_NO_BROWSER==='1')return null;
 const candidates=Array.from({length:10},(_,i)=>'http://127.0.0.1:'+(18941+i));
 return await Promise.any(candidates.map(async url=>{
  const response=await fetch(url+'/api/health',{signal:AbortSignal.timeout(500),redirect:'error'});
  const data=await response.json();
  if(data.app!=='prophetero-shot-builder'||data.version!==VERSION)throw Error('Different server');
  return url;
 })).catch(()=>null);
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{
  const data=process.env.PROPHETERO_DATA||path.join(process.env.LOCALAPPDATA||homedir(),'Prophetero-Alkototars');
  const settingsFile=path.join(data,'settings.json');
  let savedSettings;
  try{savedSettings=JSON.parse(await readFile(settingsFile,'utf8'));}
  catch(error){if(error.code!=='ENOENT')throw error;}
  const outputRoot=process.env.PROPHETERO_COMFY_OUTPUT||savedSettings?.outputRoot||'';
  if(Number(process.versions.node.split('.')[0])<22)throw Error('Node.js 22 or later is required.');
  const url=await runningCompanion()||await listenCompanion(createApp({outputRoot,settingsFile,
   recent:createRecentTrials(path.join(data,'recent.json')),draftFile:path.join(data,'draft.json')}));
  console.log('Prophetero Shot Builder · '+url+' · PID '+process.pid);
  if(process.argv.includes('--open')&&process.platform==='win32'&&process.env.PROPHETERO_NO_BROWSER!=='1'){
   const child=spawn('explorer.exe',[url],{windowsHide:true,stdio:'ignore'});child.on('error',()=>{});
  }
 }catch(error){console.error(error.message);process.exitCode=1;}
}
