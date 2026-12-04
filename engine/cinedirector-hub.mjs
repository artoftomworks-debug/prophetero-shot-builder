import {readFile,mkdir,readdir,unlink} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import path from 'node:path';
import {clipFilenamePrefix} from '../model-label.mjs';
import {atomicJSON} from './storage.mjs';
import {backendURL} from './vendor/render-workflow.mjs';
import {hardwareSummary,memoryPolicy,applyResourcePolicy} from './resource-policy.mjs';
import {createRenderLive} from './vendor/render-live.mjs';
import {ASPECTS,LEVELS,GENERATION_LEVELS,normalizeLevel,takeName,safeName} from './director-project.mjs';

const variants={
 h3:{image:'1',save:'21',lora:'7',file:'cinedirector-h3.json'},
 ltx:{image:'3',save:'6',lora:'10',file:'cinedirector-ltx.json'}
};
const jobId=/^[a-f0-9-]{36}$/i;
// 2026-12-01: a sablon fix 640×384-es fekvő mérete helyett a kezdőkép arányát követjük
// (álló képből álló videó), nagyjából azonos képpontszámmal, 32-vel osztható oldalakkal.
const DEFAULT_SIZE={width:640,height:384},STEP=32;
export function imageSize(bytes){
 const b=Buffer.from(bytes||[]);
 if(b.length>=24&&b.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&b.toString('ascii',12,16)==='IHDR')return {width:b.readUInt32BE(16),height:b.readUInt32BE(20)};
 if(b.length>=30&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP'){
  const chunk=b.toString('ascii',12,16);
  if(chunk==='VP8X')return {width:1+b.readUIntLE(24,3),height:1+b.readUIntLE(27,3)};
  if(chunk==='VP8L'&&b[20]===0x2f){const v=b.readUInt32LE(21);return {width:1+(v&0x3fff),height:1+((v>>14)&0x3fff)};}
  if(chunk==='VP8 ')return {width:b.readUInt16LE(26)&0x3fff,height:b.readUInt16LE(28)&0x3fff};
 }
 if(b.length>4&&b[0]===0xff&&b[1]===0xd8){
  let i=2;
  while(i+9<b.length){
   if(b[i]!==0xff){i++;continue;}
   const marker=b[i+1];if(marker===0xff){i++;continue;}
   if(marker===0xd8||marker===0x01||marker>=0xd0&&marker<=0xd7){i+=2;continue;}
   const length=b.readUInt16BE(i+2);
   if(marker>=0xc0&&marker<=0xcf&&![0xc4,0xc8,0xcc].includes(marker))return {height:b.readUInt16BE(i+5),width:b.readUInt16BE(i+7)};
   i+=2+length;
  }
 }
 return null;
}
// 2026-12-01: Minőség – Próba (a régi, kb. 384p), Normál (kb. 512p), Magas (kb. 720p). A képpontszám nő,
// a tájolás továbbra is a kezdőképből jön.
// 2026-12-01 (2): a szint a rövidebb oldal (szakmai „p”: 720p 16:9-nél 1280×720, 9:16-nál 720×1280);
// az arányt a projekt képaránya, ennek hiányában a kezdőkép adja. A régi trial/normal/high is érvényes.
export const DIRECTOR_QUALITY=Object.fromEntries(GENERATION_LEVELS.map(k=>[k,LEVELS[k]]));
export const isDirectorQuality=v=>GENERATION_LEVELS.includes(normalizeLevel(v));
export function directorSize(size,quality='p384',limits={},aspect='auto'){
 const level=normalizeLevel(quality),short=LEVELS[level]??LEVELS.p384;
 const known=size&&size.width>0&&size.height>0,fixed=ASPECTS[aspect];
 if(!known&&!fixed&&level==='p384')return {...DEFAULT_SIZE};
 const ratio=Math.min(3,Math.max(1/3,fixed||(known?size.width/size.height:DEFAULT_SIZE.width/DEFAULT_SIZE.height)));
 const step=Number(limits.step)||STEP;
 const snap=v=>Math.max(256,Math.round(v/step)*step);
 let width=snap(ratio>=1?short*ratio:short),height=snap(ratio>=1?short:short/ratio);
 const maxW=Number(limits.maxWidth)||Infinity,maxH=Number(limits.maxHeight)||Infinity;
 if(width>maxW||height>maxH){const k=Math.min(maxW/width,maxH/height);width=Math.max(256,Math.floor(width*k/step)*step);height=Math.max(256,Math.floor(height*k/step)*step);}
 return {width,height};
}
// A klip hossza: a ComfyUI CineDirector-elemének saját határai (ha nem közli, a régi 2–5 mp marad).
export function durationRange(objects,graph){
 const rule=objects?.[graph?.['2']?.class_type]?.input?.required?.duration_seconds?.[1]||{};
 const min=Number.isFinite(rule.min)?Math.max(1,rule.min):2;
 const max=Number.isFinite(rule.max)?Math.min(60,Math.max(min,rule.max)):5;
 return {min,max};
}
function sizeLimits(objects,graph){const required=objects?.[graph?.['2']?.class_type]?.input?.required||{};return {maxWidth:required.custom_width?.[1]?.max,maxHeight:required.custom_height?.[1]?.max};}
const imagePath=/^(?:[\p{L}\p{N} _.-]+\/)*[\p{L}\p{N} _.-]+\.(?:png|jpe?g|webp)$/iu;
function safeImage(value){
 if(typeof value!=='string'||value.length>512||!imagePath.test(value)||value.split('/').some(part=>part==='.'||part==='..'))throw Error('A kezdőkép neve érvénytelen.');
 const parts=value.split('/');
 return {filename:parts.pop(),subfolder:parts.join('/'),type:'input'};
}
async function graphFor(kind){
 if(!Object.hasOwn(variants,kind))throw Error('Ismeretlen CineDirector-változat.');
 return JSON.parse(await readFile(new URL('./templates/cinedirector/'+variants[kind].file,import.meta.url),'utf8'));
}
async function comfy(backend,route,options={}){
 const response=await fetch(backendURL(backend)+route,{...options,redirect:'error',signal:AbortSignal.timeout(20000)});
 if(!response.ok){
  const details=await response.json().catch(()=>null);
  const problem=Object.values(details?.node_errors||{}).flatMap(node=>node.errors||[])[0];
  throw Error(problem?.details||problem?.message||details?.error?.message||'A ComfyUI kérése sikertelen ('+response.status+').');
 }
 return response;
}
function outputFor(record){
 return Object.values(record?.outputs||{}).flatMap(output=>[...(output.videos||[]),...(output.images||[]),...(output.gifs||[])]).find(file=>file.type==='output'&&/\.mp4$/i.test(file.filename));
}
async function recordFor(backend,id){
 if(!jobId.test(id||''))throw Error('Érvénytelen futásazonosító.');
 return (await (await comfy(backend,'/history/'+id)).json())[id];
}
function optionsFor(graph,objects){
 const required=objects[graph['2'].class_type]?.input?.required;
 if(!required)throw Error('A CineDirector bővítmény nem érhető el a kiválasztott ComfyUI-ban.');
 const range=durationRange(objects,graph);
 return {cameras:required.camera?.[0]||[],speeds:required.camera_speed?.[0]||[],durationMin:range.min,durationMax:range.max,qualities:GENERATION_LEVELS,aspects:Object.keys(ASPECTS),seeds:true,
  model:Object.values(graph).find(node=>node.inputs.unet_name||node.inputs.ckpt_name)?.inputs.unet_name||
   Object.values(graph).find(node=>node.inputs.ckpt_name)?.inputs.ckpt_name};
}
function missingRequirements(graph,objects,kind){
 const optional=kind==='ltx'?graph['43']?.class_type:null;
 const nodes=[],models=[];
 for(const node of Object.values(graph)){
  const entry=objects[node.class_type];
  if(!entry){if(node.class_type!==optional)nodes.push(node.class_type);continue;}
  for(const key of ['unet_name','ckpt_name','clip_name','vae_name','lora_name']){
   const values=entry.input?.required?.[key]?.[0]||entry.input?.optional?.[key]?.[0],value=node.inputs[key];
   if(typeof value==='string'&&value.toLowerCase()!=='none'&&Array.isArray(values)&&!values.includes(value))models.push(value);
  }
 }
 return {missingNodes:[...new Set(nodes)],missingModels:[...new Set(models)]};
}
// A motor elérhetetlenségét érthető mondatra fordítja (a nyers „fetch failed” helyett).
const ENGINE_OFFLINE='A ComfyUI nem válaszol a megadott címen. Indítsd el a ComfyUI-t, ellenőrizd a címét, majd kattints a Kapcsolat ellenőrzése gombra.';
async function engineObjects(getObjects,backend){
 try{return await getObjects(backendURL(backend));}
 catch(e){const text=String(e?.message||'')+' '+String(e?.cause?.code||e?.code||'');if(/fetch failed|ECONNREFUSED|ECONNRESET|ENOTFOUND|EHOSTUNREACH|ETIMEDOUT|timed? ?out|aborted/i.test(text))throw Error(ENGINE_OFFLINE);throw e;}
}
export async function directorOptions({backend,kind},getObjects){
 const graph=await graphFor(kind),objects=await engineObjects(getObjects,backend);
 const missing=missingRequirements(graph,objects,kind);
 const settings=objects[graph['2'].class_type]?optionsFor(graph,objects):{cameras:[],speeds:[]};
 return {...settings,...missing,loras:loraChoices(objects),ready:!missing.missingNodes.length&&!missing.missingModels.length};
}

// ── 2026-12-01: LoRA-k, memóriamód, kockázatbecslés, élő előnézet ─────────────────────────────
export const DIRECTOR_LORA_LIMIT=6;
export function loraChoices(objects){
 const list=objects?.LoraLoader?.input?.required?.lora_name?.[0]||objects?.LoraLoaderModelOnly?.input?.required?.lora_name?.[0];
 return Array.isArray(list)?list.filter(v=>typeof v==='string'):[];
}
const slash=v=>String(v||'').replaceAll('\\','/').toLowerCase();
// A sablon üres „Power Lora Loader (rgthree)” elemét tölti ki; csak a ComfyUI-ban meglévő LoRA mehet.
export function applyDirectorLoras(graph,kind,loras,choices){
 if(loras===undefined||loras===null)return [];
 if(!Array.isArray(loras)||loras.length>DIRECTOR_LORA_LIMIT)throw Error('Legfeljebb '+DIRECTOR_LORA_LIMIT+' LoRA adható meg.');
 const node=graph[variants[kind].lora];
 if(!node||node.class_type!=='Power Lora Loader (rgthree)')throw Error('Ebben a CineDirector-sablonban nincs LoRA-betöltő.');
 const used=[];
 for(const row of loras){
  if(!row||typeof row.name!=='string'||!Number.isFinite(row.strength)||row.strength<-2||row.strength>2)throw Error('Érvénytelen LoRA-beállítás.');
  const name=choices.find(choice=>slash(choice)===slash(row.name));
  if(!name)throw Error('Ez a LoRA nincs meg a ComfyUI-ban: '+row.name.slice(0,200));
  if(row.on===false)continue;
  used.push({name,strength:Math.round(row.strength*100)/100});
 }
 used.forEach((row,i)=>{node.inputs['lora_'+(i+1)]={on:true,lora:row.name,strength:row.strength};});
 return used;
}
// A Hub meglévő memóriamódja (Automatikus / Kímélő / Nagy memória). A H3-sablon eleve kímélő
// (darabolt figyelem és köztes számítás); Nagy memóriánál ezeket kihagyjuk. Az LTX-nél a Kímélő
// mód a meglévő resource-policy darabolását kapja.
export function applyDirectorMemory(graph,kind,objects,{memoryProfile='auto',stats}={}){
 const hardware=hardwareSummary(stats),policy=memoryPolicy(memoryProfile,hardware),applied=[],notes=policy.warning?[policy.warning]:[];
 if(kind==='h3'){
  if(policy.effective==='high'&&graph['9']?.class_type==='MiniMaxLowVRAMAttention'&&graph['10']?.class_type==='MiniMaxChunkFeedForward'&&JSON.stringify(graph['12']?.inputs?.model)===JSON.stringify(['10',0])){
   graph['12'].inputs.model=graph['9'].inputs.model;delete graph['9'];delete graph['10'];applied.push('H3 egyben számolva (Nagy memória)');
  }else if(policy.effective==='low')applied.push('H3 darabolt számítás (Kímélő)');
 }else if(policy.effective==='low'){
  const report=applyResourcePolicy(graph,objects,{memoryProfile:'low',stats});
  applied.push(...report.applied);notes.push(...report.notes.filter(note=>note!==policy.warning));
 }
 return {requested:policy.requested,effective:policy.effective,detected:policy.detected,applied,notes};
}
const GiB=1024**3;
// Becslés, nem mérés: a referencia a 640×384-es, 5 mp-es próba Kímélő módban egy 12 GB-os kártyán.
const BASE_GIB={h3:10.5,ltx:9.5},ACTIVATION_GIB=2,HIGH_EXTRA_GIB=2;
export function directorRisk({hardware={},kind='h3',width=640,height=384,seconds=5,loras=[],memory='low'}={}){
 const ratio=Math.max(.2,(width*height*seconds)/(640*384*5));
 const loraGiB=loras.reduce((sum,row)=>sum+(Number(row?.size)>0?Number(row.size):0),0)/GiB;
 const need=(BASE_GIB[kind]??10)+ACTIVATION_GIB*(ratio-1)+loraGiB*1.1+(memory==='high'?HIGH_EXTRA_GIB:0);
 const have=Number(hardware.vramGiB)||0;
 const round=v=>Math.round(v*10)/10;
 if(!have)return {level:'unknown',need:round(need),have:0,suggestions:[]};
 const level=need<=have-1?'ok':need<=have+.5?'tight':'risky';
 const suggestions=[];
 if(level!=='ok'){
  if(memory!=='low')suggestions.push('Válts Kímélő módra.');
  if(seconds>3)suggestions.push('Rövidítsd a videót 3 mp-re.');
  if(loras.length)suggestions.push('Használj kevesebb vagy kisebb LoRA-t.');
  if(kind==='h3')suggestions.push('Próbáld az LTX modellel.');
 }
 if(level!=='ok'&&Number(hardware.ramGiB)>0&&hardware.ramGiB<=33&&loraGiB>1.5)suggestions.push('Kevés a rendszermemória ennyi LoRA-hoz; zárj be más programokat.');
 return {level,need:round(need),have:round(have),suggestions};
}
export async function directorCheck({backend,kind,seconds,width,height,loras=[],memoryProfile='auto',quality='p384',aspect='auto'},statsFor=b=>comfy(b,'/system_stats').then(r=>r.json())){
 let stats=null;try{stats=await statsFor(backend);}catch{}
 const hardware=hardwareSummary(stats),policy=memoryPolicy(memoryProfile,hardware),size=directorSize(width>0&&height>0?{width,height}:null,isDirectorQuality(quality)?quality:'p384',{},Object.hasOwn(ASPECTS,aspect)?aspect:'auto');
 return {hardware,memory:{requested:policy.requested,effective:policy.effective,detected:policy.detected,warning:policy.warning},size,risk:directorRisk({hardware,kind,...size,seconds:Number(seconds)||5,loras:Array.isArray(loras)?loras.slice(0,DIRECTOR_LORA_LIMIT):[],memory:policy.effective})};
}
// Klipenként saját élő figyelő (a meglévő render-live), így összehasonlításnál mindkét kártya látja a sajátját.
export function createDirectorLive({Socket=globalThis.WebSocket,now=Date.now,limit=8}={}){
 const entries=new Map();
 function drop(id){const e=entries.get(id);if(!e)return;e.live.close();entries.delete(id);}
 async function prepare(promptId,backend,prompt){
  if(!Socket)return null;
  while(entries.size>=limit)drop(entries.keys().next().value);
  const key=promptId.replaceAll('-',''),run={id:'director-'+key,backend:backendURL(backend)},job={shotId:'director',promptId,prompt,state:'queued'};
  const live=createRenderLive({Socket,now});entries.set(promptId,{live,run,job,created:now()});
  await live.watch(run,job);
  return 'scene-dna-'+run.id;
 }
 function snapshot(promptId){const e=entries.get(promptId);if(!e)return null;if(now()-e.created>3*3600e3){drop(promptId);return null;}e.job.state='running';void e.live.watch(e.run,e.job);return e.live.snapshot(e.run);}
 function media(promptId){const e=entries.get(promptId);return e?e.live.media(e.run.id,'director'):null;}
 function finish(promptId){const e=entries.get(promptId);if(!e)return;e.job.state='complete';drop(promptId);}
 function setPaused(promptId,paused){
  const e=entries.get(promptId);
  return e?e.live.setPaused(e.run,paused):null;
 }
 return {prepare,snapshot,media,finish,setPaused,close(){for(const id of [...entries.keys()])drop(id);}};
}
export async function queueDirector({backend,kind,prompt,seconds,camera,speed,image,source,loras,memoryProfile='auto',quality='p384',aspect='auto',seed,take},getObjects,{live,statsFor=b=>comfy(b,'/system_stats').then(r=>r.json())}={}){
 const graph=await graphFor(kind);
 const variant=variants[kind];
 if(typeof prompt!=='string'||!prompt.trim()||prompt.length>16000)throw Error('Adj meg egy legfeljebb 16 000 karakteres jelenetleírást.');
 const objects=await engineObjects(getObjects,backend),range=durationRange(objects,graph);
 if(!Number.isFinite(seconds)||seconds<range.min||seconds>range.max)throw Error('A klip hossza '+range.min+'–'+range.max+' mp lehet.');
 if(!isDirectorQuality(quality))throw Error('Ismeretlen minőség.');
 if(!Object.hasOwn(ASPECTS,aspect))throw Error('Ismeretlen képarány.');
 if(seed!==undefined&&seed!==null&&(!Number.isSafeInteger(seed)||seed<0||seed>4294967295))throw Error('A seed 0 és 4294967295 közötti egész szám legyen.');
 const usedSeed=Number.isSafeInteger(seed)?seed:Math.floor(Math.random()*4294967296);
 const options=optionsFor(graph,objects);
 if(!options.cameras.includes(camera)||!options.speeds.includes(speed))throw Error('Válassz a ComfyUI-ban elérhető kamerabeállítások közül.');
 if(kind==='ltx'&&graph['43']&&!objects[graph['43'].class_type]){
  graph['41'].inputs.audio=graph['43'].inputs.audio;
  delete graph['43'];
 }
 const missing=[...new Set(Object.values(graph).map(node=>node.class_type))].filter(type=>!objects[type]);
 if(missing.length)throw Error('Hiányzó ComfyUI-bővítmények · '+missing.join(', '));
 const usedLoras=applyDirectorLoras(graph,kind,loras,loraChoices(objects));
 let stats=null;try{stats=await statsFor(backend);}catch{}
 const memory=applyDirectorMemory(graph,kind,objects,{memoryProfile,stats});
 const client=randomUUID(),promptId=randomUUID();let sourceSize=null;
 if(image){
  const match=typeof image==='string'&&/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(image);
  if(!match||match[2].length>Math.ceil(8*1024**2/3)*4)throw Error('Válassz PNG, JPEG vagy WebP kezdőképet (legfeljebb 8 MiB).');
  const form=new FormData();
  form.append('image',new Blob([Buffer.from(match[2],'base64')],{type:'image/'+match[1]}),'cinedirector-'+client+'.'+match[1]);
  sourceSize=imageSize(Buffer.from(match[2].slice(0,262144),'base64'))||imageSize(Buffer.from(match[2],'base64'));
  const uploaded=await (await comfy(backend,'/upload/image',{method:'POST',body:form})).json();
  source=[uploaded.subfolder,uploaded.name].filter(Boolean).join('/');
 }else{
  const original=await comfy(backend,'/view?'+new URLSearchParams(safeImage(source)));
  const bytes=Buffer.from(await original.arrayBuffer());
  sourceSize=bytes.length<=64*1024**2?imageSize(bytes):null;
 }
 graph[variant.image].inputs.image=source;
 graph[variant.save].inputs.filename_prefix=take?'ArtofTomworks/CineDirector/'+safeName(take.project)+'/'+takeName({...take,kind}):'ArtofTomworks/'+kind.toUpperCase()+'_CineDirector/'+clipFilenamePrefix(kind,options.model,client.slice(0,8));
 /* seed: a sablonok fix 42-je helyett – új take = új seed, a „Végleges változat” a vázlatét viszi tovább */
 if(kind==='h3'&&graph['13']?.class_type==='RandomNoise')graph['13'].inputs.noise_seed=usedSeed;
 if(kind==='ltx'&&graph['4']?.inputs&&'seed' in graph['4'].inputs)graph['4'].inputs.seed=usedSeed;
 const size=directorSize(sourceSize,quality,{...sizeLimits(objects,graph),step:kind==='ltx'?64:32},aspect);
 Object.assign(graph['2'].inputs,{prompt:prompt.trim(),duration_seconds:seconds,camera,camera_speed:speed,language:'EN',resolution:'Custom dimensions',custom_width:size.width,custom_height:size.height});
 let clientId=client;try{clientId=await live?.prepare(promptId,backend,graph)||client;}catch{}
 // Bleh treats auto as permission to load a TAE checkpoint, which is incompatible
 // with the H3 preview weights. Explicit latent2rgb bypasses that loader.
 const previewMethod=kind==='h3'?'latent2rgb':clientId!==client?'auto':null;
 const queuedAt=Date.now();
 const result=await (await comfy(backend,'/prompt',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({client_id:clientId,prompt_id:promptId,prompt:graph,...(previewMethod?{extra_data:{preview_method:previewMethod}}:{})})})).json();
 if(!jobId.test(result.prompt_id||'')){live?.finish(promptId);throw Error('A ComfyUI nem adott vissza futásazonosítót.');}
 if(result.prompt_id!==promptId)live?.finish(promptId);
 return {id:result.prompt_id,queuedAt,recipe:{kind,prompt:prompt.trim(),seconds,camera,speed,source,model:options.model,loras:usedLoras,memory:memory.effective,quality:normalizeLevel(quality),aspect,seed:usedSeed,...(take?{project:take.project,scene:take.scene,shot:take.shot,take:take.take}:{})},width:graph['2'].inputs.custom_width,height:graph['2'].inputs.custom_height,memory};
}
export async function directorStatus({backend,id}){
 const record=await recordFor(backend,id);
 if(!record)return {state:'waiting'};
 const file=outputFor(record);
 if(file){
  const events=record.status?.messages||[];
  const start=events.find(([type])=>type==='execution_start')?.[1]?.timestamp;
  const end=events.find(([type])=>type==='execution_success')?.[1]?.timestamp;
  return {state:'done',filename:file.filename,subfolder:file.subfolder||'',startedAt:Number.isFinite(start)?start:null,elapsed:Number.isFinite(start)&&Number.isFinite(end)&&end>=start?(end-start)/1000:null};
 }
 const error=record.status?.messages?.find(([type])=>type==='execution_error')?.[1];
 return {state:'error',error:error?.exception_message||'A futás videófájl nélkül ért véget.'};
}
export async function directorMedia(params,res,range){
 const backend=params.get('backend'),id=params.get('id');
 const file=id?outputFor(await recordFor(backend,id)):safeImage(params.get('source'));
 if(!file)throw Error('A CineDirector-videó még nem érhető el.');
 const response=await comfy(backend,'/view?'+new URLSearchParams({filename:file.filename,subfolder:file.subfolder||'',type:file.type}),
  {headers:range?{Range:range}:{}});
 const mime=id?'video/mp4':response.headers.get('content-type');
 if(!id&&!/^image\/(png|jpeg|webp)(;|$)/i.test(mime||''))throw Error('A fájl nem jeleníthető meg kezdőképként.');
 const headers={'Content-Type':mime,'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'};
 for(const name of ['content-length','content-range','accept-ranges']){
  const value=response.headers.get(name);
  if(value)headers[name]=value;
 }
 res.writeHead(response.status,headers);
 await pipeline(Readable.fromWeb(response.body),res);
}


export function createDirectorHistory(root){
 const pending=path.join(root,'data','cinedirector-pending'),runs=path.join(root,'data','runs');
 let running=null;
 async function track(queued,{backend,round},profile){
  const id=queued.id.replaceAll('-','');
  await mkdir(pending,{recursive:true});
  await atomicJSON(path.join(pending,id+'.json'),{...queued,backend:backendURL(backend),profile,round:/^[a-f0-9-]{36}$/i.test(round||'')?round:'',created:Date.now()});
 }
 // 2026-12-01: egy közben érkező hívás megvárja a futó kört (pl. Lomtárba / Filmhez közvetlenül a klip elkészülte után).
 function reconcile(){
  if(running)return running;
  running=reconcileOnce().finally(()=>{running=null;});
  return running;
 }
 async function reconcileOnce(){
  {
   const files=await readdir(pending).catch(e=>{if(e.code==='ENOENT')return [];throw e;});
   await Promise.allSettled(files.filter(name=>/^[a-f0-9]{32}\.json$/.test(name)).map(async name=>{
    const target=path.join(pending,name);
    const saved=JSON.parse(await readFile(target,'utf8'));
    const record=await recordFor(saved.backend,saved.id);
    if(!record)return;
    const result=outputFor(record);
    if(result){
     const id=saved.id.replaceAll('-','');
     const run={schema:'artoftomworks.scene-dna.run',id,profile:saved.profile,backend:saved.backend,title:'CineDirector',
      created:saved.created,state:'complete',mode:'video',...(saved.round?{batch:{id:saved.round,model:saved.recipe.kind.toUpperCase()}}:{}),
      jobs:[{shotId:'director',state:'complete',mode:'video',width:saved.width,height:saved.height,seconds:saved.recipe.seconds,
       fps:24,imagePath:saved.recipe.source,director:saved.recipe,results:[result]}]};
     await mkdir(runs,{recursive:true});
     await atomicJSON(path.join(runs,id+'.json'),run);
    }
    if(result||record.status?.completed||record.status?.status_str==='error')await unlink(target);
   }));
  }
 }
 const timer=setInterval(()=>void reconcile().catch(error=>console.warn('[CineDirector] '+error.message)),4000);
 timer.unref();
 return {track,reconcile,close:()=>clearInterval(timer)};
}
