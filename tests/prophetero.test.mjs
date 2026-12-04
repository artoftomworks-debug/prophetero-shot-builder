import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createApp} from '../server.mjs';
import {planTakes,rememberedChoice,readRecipe} from '../planner.mjs';
const local='http://127.0.0.1:8188',page='http://127.0.0.1:18941';
const call=async(server,method,url,body,headers={})=>{
 const request=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);
 Object.assign(request,{method,url,socket:{localPort:18941},headers:{host:'127.0.0.1:18941',origin:page,'content-type':'application/json',...headers}});
 let code,result;
 await server.listeners('request')[0](request,{setHeader(){},writeHead(value){code=value;},end(value){result=value;}});
 return {code,result};
};
test('drafts share a seed and use the explicit preference from both prior takes',()=>{
 const [a,b]=planTakes({direction:'Lassú közelítés',keep:'warm light',seed:33});
 assert.equal(a.seed,b.seed);
 assert.notEqual(a.prompt,b.prompt);
 assert.notEqual(a.look,b.look);
 const memory=[rememberedChoice({look:b,camera:{camera:'Oldalra',speed:'Lassú'},note:'Hold the frame longer'})];
 const [next]=planTakes({direction:'one shot',memory,seed:3});
 assert.match(next.prompt,/strong depth/);
 assert.match(next.prompt,/Hold the frame longer/);
 assert.equal(next.camera,'Oldalra');
 assert.equal(readRecipe({recipe:{kind:'ltx',seed:42}}).kind,'ltx');
});
test('local app validates requests and uses returned job IDs for playback',async()=>{
 const queued=[];
 const server=createApp({
  options:async()=>({ready:true,loras:['verified.safetensors']}),
  queue:async request=>{queued.push(request);return {id:'test-id'};},
  status:async({id})=>({state:'done',id}),
  media:async(params,res)=>{res.writeHead(200);res.end(params.get('id'));}
 });
 assert.equal((await call(server,'GET','/')).code,200);
 const data={backend:local,kind:'h3',image:'data:image/png;base64,abc',loras:[{name:'verified.safetensors',strength:.8}]};
 assert.equal((await call(server,'POST','/api/run',data,{origin:'https://example.com'})).code,403);
 assert.equal((await call(server,'POST','/api/run',{...data,backend:'https://example.com'})).code,400);
 assert.equal((await call(server,'POST','/api/run',{...data,loras:[{name:'missing',strength:1}]})).code,400);
 assert.equal((await call(server,'GET','/api/status?id=unknown')).code,404);
 assert.equal((await call(server,'POST','/api/run',data)).code,200);
 assert.equal(queued.length,1);
 assert.deepEqual(queued[0].loras,data.loras);
 assert.equal(JSON.parse((await call(server,'GET','/api/status?id=test-id')).result).state,'done');
 assert.equal((await call(server,'GET','/api/video?id=test-id')).result,'test-id');
});
import {directorOptions} from '../engine/cinedirector-hub.mjs';
test('the offline message points to the companion retry and options can be checked again',async()=>{
 const input={backend:local,kind:'h3'};
 await assert.rejects(directorOptions(input,async()=>{throw new Error('fetch failed');}),/Kapcsolat ellenőrzése/);
 const options=await directorOptions(input,async()=>({}));
 assert.equal(options.ready,false);
 assert.ok(options.missingNodes.length);
});
import {mkdtemp,mkdir,writeFile,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
test('only the generated trial can be selected in Explorer or explicitly recycled',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'prophetero-filetest-'));
 const subfolder='ArtofTomworks/H3_CineDirector',filename='Hub_57c43abc_00001_.mp4';
 await mkdir(path.join(root,subfolder),{recursive:true});
 const source=path.join(root,subfolder,filename);
 await writeFile(source,'test only');
 const handled=[];
 let result={state:'done',subfolder,filename};
 const server=createApp({
  outputRoot:root,options:async()=>({ready:true,loras:[]}),
  queue:async()=>({id:'trial'}),status:async()=>result,
  reveal:async target=>handled.push(['reveal',target]),recycle:async target=>handled.push(['recycle',target]),
 });
 const run={backend:local,kind:'h3',image:'data:image/png;base64,abc'};
 await call(server,'POST','/api/run',run);
 const file={id:'trial'};
 assert.equal((await call(server,'POST','/api/result-file',{...file,action:'recycle'})).code,400);
 assert.equal((await call(server,'POST','/api/result-file',{...file,id:'other',action:'reveal'})).code,404);
 assert.equal((await call(server,'POST','/api/result-file',{...file,action:'reveal'},{origin:'https://example.com'})).code,403);
 result={...result,subfolder:'../other'};
 assert.equal((await call(server,'POST','/api/result-file',{...file,action:'reveal'})).code,400);
 result={...result,subfolder};
 assert.equal((await call(server,'POST','/api/result-file',{...file,action:'reveal'})).code,200);
 assert.equal((await call(server,'POST','/api/result-file',{...file,action:'recycle',confirmed:true})).code,200);
 assert.deepEqual(handled,[['reveal',await realpath(source)],['recycle',await realpath(source)]]);
 assert.equal((await call(server,'GET','/api/status?id=trial')).code,404);
});
import {createLocalAssistant} from '../local-assistant.mjs';
test('translation and direction suggestions send only text to a selected local model',async()=>{
 const requests=[];
 const ai=createLocalAssistant(async (url,options)=>{
  requests.push({url,body:options.body&&JSON.parse(options.body)});
  if(url.endsWith('/tags'))return Response.json({models:[{name:'qwen:local'},{name:'qwen:cloud',remote_host:'cloud.example'}]});
  if(url.endsWith('/show'))return Response.json({});
  const body=requests.at(-1).body;
  const output=body.format.required.includes('idea')?{idea:'Próbálj enyhe oldalirányú mozgást.'}:{direction:'Move the camera in slowly.'};
  return Response.json({response:JSON.stringify(output)});
 });
 assert.deepEqual(await ai.models(),['qwen:local']);
 await assert.rejects(ai.assist({action:'translate',model:'qwen:cloud',input:{direction:'Közelíts lassan'}}),/telepített helyi/);
 const translated=await ai.assist({action:'translate',model:'qwen:local',input:{direction:'Közelíts lassan',image:'private',path:'private'}});
 assert.equal(translated.result.direction,'Move the camera in slowly.');
 const suggested=await ai.assist({action:'suggest',input:{direction:'Közelíts lassan'},language:'hu'});
 assert.match(suggested.result.idea,/Próbálj/);
 const generations=requests.filter(r=>r.url.endsWith('/generate'));
 assert.equal(generations.length,2);
 for(const request of generations){
  assert.match(request.url,/^http:\/\/127\.0\.0\.1:11434\//);
  assert.deepEqual(JSON.parse(request.body.prompt),{direction:'Közelíts lassan'});
  assert.equal(request.body.keep_alive,0);
 }
});
import {cancelTrial} from '../server.mjs';
test('each preview and targeted cancellation belongs to its own submitted take',async()=>{
 const ids=['a','b'],ended=[],stops=[];
 const paused=new Set();
 const live={snapshot:id=>({step:id==='a'?4:1,total:20,paused:paused.has(id)}),
  media:id=>paused.has(id)?null:{mime:'image/png',bytes:Buffer.from(id)},
  setPaused(id,value){if(value)paused.add(id);else paused.delete(id);return value;},
  finish:id=>ended.push(id),close(){}};
 const server=createApp({
  options:async()=>({ready:true,loras:[]}),
  queue:async(data,objects,settings)=>{assert.equal(settings.live,live);return {id:ids.shift()};},
  status:async()=>({state:'waiting'}),live,cancel:async item=>{stops.push(item);return true;}
 });
 const request={backend:local,kind:'h3',image:'data:image/png;base64,abc'};
 assert.equal(JSON.parse((await call(server,'POST','/api/run',request)).result).id,'a');
 assert.equal(JSON.parse((await call(server,'POST','/api/run',request)).result).id,'b');
 assert.equal((await call(server,'GET','/api/preview?id=b')).result.toString(),'b');
 assert.equal(JSON.parse((await call(server,'GET','/api/status?id=a')).result).live.step,4);
 assert.equal((await call(server,'POST','/api/live-preview',{id:'a',paused:true},{origin:'https://example.com'})).code,403);
 assert.deepEqual(JSON.parse((await call(server,'POST','/api/live-preview',{id:'a',paused:true})).result),{paused:true});
 assert.equal((await call(server,'GET','/api/preview?id=a')).code,204);
 assert.equal(JSON.parse((await call(server,'GET','/api/status?id=a')).result).live.step,4);
 assert.equal((await call(server,'GET','/api/preview?id=b')).code,200);
 assert.deepEqual(JSON.parse((await call(server,'POST','/api/live-preview',{id:'a',paused:false})).result),{paused:false});
 assert.equal((await call(server,'POST','/api/cancel',{id:'other'})).code,404);
 assert.equal((await call(server,'POST','/api/cancel',{id:'a'},{origin:'https://example.com'})).code,403);
 assert.equal(JSON.parse((await call(server,'POST','/api/cancel',{id:'a'})).result).cancelled,true);
 assert.deepEqual(stops,[{backend:local,id:'a'}]);
 assert.deepEqual(ended,['a']);
 assert.equal(JSON.parse((await call(server,'GET','/api/status?id=a')).result).state,'cancelled');
 assert.equal(JSON.parse((await call(server,'GET','/api/status?id=b')).result).state,'waiting');
});
test('targeted cancel never falls back to a global interrupt', async()=>{
 const id='22222222-2222-4222-8222-222222222222',requests=[];
 await assert.rejects(cancelTrial({backend:local,id},async(url,options)=>{
  requests.push([url,options.method]);return new Response(null,{status:404});
 }),/célzott leállítást/);
 assert.deepEqual(requests,[[local+'/api/jobs/'+id+'/cancel','POST']]);
});
import {directorSize,isDirectorQuality} from '../engine/cinedirector-hub.mjs';
test('LTX trial dimensions satisfy the installed 64-pixel grid at every quality',()=>{
 const limits={step:64,maxWidth:2048,maxHeight:2048};
 assert.equal(directorSize({width:1080,height:1920},'p384',{},'9:16').height,672);
 assert.deepEqual(directorSize({width:1080,height:1920},'p384',limits,'9:16'),{width:384,height:704});
 for(const quality of ['p384','p540','p720','p1080']){
  for(const aspect of ['auto','16:9','9:16','1:1','4:5','2.39:1']){
   const {width,height}=directorSize({width:1080,height:1920},quality,limits,aspect);
   for(const size of [width,height]){assert.equal(size%64,0);assert.ok(size>=256&&size<=2048);}
  }
 }
 assert.equal(isDirectorQuality('p1080'),true);
 assert.equal(readRecipe({quality:'p1080'}).quality,'p1080');
 assert.deepEqual(directorSize(null,'p1080',limits,'16:9'),{width:1920,height:1088});
});
import {createRecentTrials} from '../recent-trials.mjs';
import {playLocalFile} from '../local-video.mjs';
import {Writable} from 'node:stream';
test('recent recipes, finished videos and timings survive restarting the app',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'prophetero-recent-test-'));
 const file=path.join(root,'recent.json'),id='44444444-4444-4444-8444-444444444444';
 const recent=createRecentTrials(file);
 const server=createApp({
  recent,options:async()=>({ready:true,loras:[]}),
  queue:async()=>({id,queuedAt:1000,recipe:{kind:'ltx',prompt:'Stored with appended look',source:'frame.png',seed:42}}),
  status:async()=>({state:'done',filename:'Hub_57c43abc_00001_.mp4',subfolder:'ArtofTomworks/LTX_CineDirector',startedAt:46000,elapsed:138})
 });
 const run={backend:local,kind:'ltx',image:'data:image/png;base64,abc',prompt:'Full prompt',originalPrompt:'Original prompt',writtenPrompt:'Lassú közelítés',look:'Warm light'};
 assert.equal((await call(server,'POST','/api/run',run)).code,200);
 const result=JSON.parse((await call(server,'GET','/api/status?id='+id)).result);
 assert.equal(result.state,'done');
 assert.deepEqual(result.timing,{renderSeconds:138,waitSeconds:45});
 const reopened=createApp({
  recent:createRecentTrials(file),status:async()=>{throw Error('ComfyUI offline');},
  media:async(params,res)=>{res.writeHead(200);res.end(params.get('source')||params.get('id'));}
 });
 const {items}=JSON.parse((await call(reopened,'GET','/api/recent')).result);
 assert.equal(items.length,1);
 assert.equal(items[0].state,'done');
 assert.deepEqual(items[0].timing,result.timing);
 assert.equal(items[0].recipe.prompt,'Original prompt');
 assert.equal(items[0].recipe.look,'Warm light');
 assert.equal(items[0].recipe.writtenPrompt,'Lassú közelítés');
 assert.equal(items[0].recipe.source,undefined);
 assert.ok(items[0].hasStartingImage);
 assert.equal((await call(reopened,'GET','/api/starting-image?id='+id)).result,'frame.png');
});
test('older completed videos only report available timing data',async()=>{
 const recent=createRecentTrials();
 const id='44444444-4444-4444-8444-444444444444';
 await recent.put({id,backend:local,created:1000,recipe:{kind:'ltx'}});
 await recent.finish(id,{state:'done',filename:'old.mp4',elapsed:90});
 const server=createApp({recent});
 const {items}=JSON.parse((await call(server,'GET','/api/recent')).result);
 assert.deepEqual(items[0].timing,{renderSeconds:90,waitSeconds:null});
});
test('local playback returns byte ranges for frame seeking',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'prophetero-range-test-'));
 const file=path.join(root,'trial.mp4');await writeFile(file,'0123456789');
 const chunks=[];
 const res=new Writable({write(chunk,encoding,callback){chunks.push(chunk);callback();}});
 res.writeHead=(code,headers)=>{res.code=code;res.headers=headers;};
 await playLocalFile(file,res,'bytes=5-8');
 assert.equal(res.code,206);
 assert.equal(res.headers['Content-Range'],'bytes 5-8/10');
 assert.equal(Buffer.concat(chunks).toString(),'5678');
});
import {bindPlayer} from '../player-ui.mjs';
test('portrait playback keeps native controls and exposes play, time and seeking',async()=>{
 const screen={dataset:{}},button={},seek={matches:()=>false},time={};
 const tray={querySelector:key=>({button,input:seek,output:time})[key]};
 const video=Object.assign(new EventTarget(),{hidden:false,videoWidth:608,videoHeight:1088,duration:7.7,currentTime:1.5,paused:true,
  closest:()=>screen,hasAttribute:()=>true,async play(){this.paused=false;this.dispatchEvent(new Event('play'));}});
 const update=bindPlayer(video,tray);
 assert.equal(video.controls,true);
 assert.equal(screen.dataset.orientation,'portrait');
 assert.equal(tray.hidden,false);
 assert.equal(time.textContent,'0:01 / 0:07');
 await button.onclick();
 assert.equal(button.textContent,'Szünet');
 seek.value='3';seek.oninput();
 assert.equal(video.currentTime,3);
 video.hidden=true;update();
 assert.ok(tray.hidden);
 assert.equal(screen.dataset.orientation,undefined);
});

test('single continuation retains the selected recipe and produces one shot',()=>{
 const plans=planTakes({single:true,direction:'Static camera',keep:'warm light',
  recipe:{kind:'ltx',quality:'p720',seconds:4,loras:[{name:'look.safetensors',strength:0.6}]},seed:33});
 assert.equal(plans.length,1);
 const [shot]=plans;
 assert.equal(shot.kind,'ltx');
 assert.equal(shot.quality,'p720');
 assert.equal(shot.seconds,4);
 assert.equal(shot.seed,33);
 assert.deepEqual(shot.loras,[{name:'look.safetensors',strength:0.6}]);
 assert.match(shot.prompt,/Static camera/);
 assert.doesNotMatch(shot.prompt,/Restrained interpretation|expressive interpretation/);
});
test('workspace keeps the starting frame, prompt and queued shot after restarting',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'prophetero-draft-test-'));
 const draftFile=path.join(root,'draft.json'),recentFile=path.join(root,'recent.json');
 const id='55555555-5555-4555-8555-555555555555';
 const recent=createRecentTrials(recentFile);
 const take=planTakes({single:true,direction:'Slow push',seed:42})[0];
 const draft={version:1,source:'data:image/jpeg;base64,abc',sourceLabel:'Starting frame',
  direction:'Slow push',previousPrompt:'Hold the frame',editedAt:42,backend:local,continuing:true,takes:[{take,job:{id,snapshot:take}}]};
 const server=createApp({draftFile,recent});
 assert.equal((await call(server,'POST','/api/draft',draft,{origin:'https://example.com'})).code,403);
 assert.equal((await call(server,'POST','/api/draft',draft)).code,200);
 await recent.put({id,backend:local,created:1000,recipe:take});
 const reopened=createApp({draftFile,recent:createRecentTrials(recentFile),status:async()=>({state:'waiting'})});
 const restored=JSON.parse((await call(reopened,'GET','/api/draft')).result).draft;
 assert.deepEqual(restored,draft);
 assert.equal(JSON.parse((await call(reopened,'GET','/api/status?id='+restored.takes[0].job.id)).result).state,'waiting');
});
import {createDirectorLive} from '../engine/cinedirector-hub.mjs';

test('live monitor receives KJ animated MP4 and ComfyUI still frames separately',async()=>{
 const sockets=[];
 class TestSocket extends EventTarget{
  constructor(url){super();this.url=url;sockets.push(this);queueMicrotask(()=>this.dispatchEvent(new Event('open')));}
  send(){}
  close(){}
  message(data){this.dispatchEvent(new MessageEvent('message',{data}));}
 }
 const first='11111111-1111-4111-8111-111111111111',second='22222222-2222-4222-8222-222222222222';
 const live=createDirectorLive({Socket:TestSocket});
 try{
  const graph={'5':{class_type:'ModelPreviewOverrideKJ'},'28':{class_type:'SamplerCustomAdvanced'}};
  for(const id of [first,second])await live.prepare(id,local,graph);
  assert.notEqual(sockets[0].url.searchParams.get('clientId'),sockets[1].url.searchParams.get('clientId'));
  const emit=(socket,type,data)=>socket.message(JSON.stringify({type,data}));
  const image=Buffer.from('00000018667479706d703432000000006d70343269736f6d','hex');
  emit(sockets[0],'execution_start',{prompt_id:first});
  emit(sockets[0],'executing',{prompt_id:first,node:'28'});
  emit(sockets[0],'kj_preview_override',{node_id:'5',step:2,total:8,image:image.toString('base64')});
  assert.equal(live.snapshot(first).preview.mime,'video/mp4');
  assert.deepEqual(live.media(first).bytes,image);
  assert.equal(live.media(second),null);
  emit(sockets[1],'execution_start',{prompt_id:second});
  const metadata=Buffer.from(JSON.stringify({prompt_id:second,node_id:'28'}));
  const header=Buffer.alloc(8);
  header.writeUInt32BE(4);
  header.writeUInt32BE(metadata.length,4);
  const png=Buffer.from('89504e470d0a1a0a0000000d494844520000004000000040','hex');
  const message=Buffer.concat([header,metadata,png]);
  sockets[0].message(message);
  sockets[1].message(message);
  assert.equal(live.snapshot(second).preview.mime,'image/png');
  assert.equal(live.setPaused(first,true),true);
  assert.equal(live.media(first),null);
  emit(sockets[0],'kj_preview_override',{node_id:'5',step:4,total:8,image:image.toString('base64')});
  assert.equal(live.snapshot(first).paused,true);
  assert.equal(live.snapshot(first).step,4);
  assert.equal(live.snapshot(first).preview,null);
  assert.equal(live.media(second).mime,'image/png');
  assert.equal(live.setPaused(first,false),false);
  assert.equal(live.media(first),null);
  emit(sockets[0],'kj_preview_override',{node_id:'5',step:5,total:8,image:image.toString('base64')});
  assert.equal(live.snapshot(first).preview.sequence,2);
  assert.equal(live.snapshot(first).preview.mime,'video/mp4');
 }finally{live.close();}
});
import {bridgeAudio,findFFmpeg} from '../audio-bridge.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

test('audio bridge carries the marked excerpt into the next video and preserves its own sound',async t=>{
 const ffmpeg=await findFFmpeg(process.env.PROPHETERO_COMFY_OUTPUT||'output');
 if(!ffmpeg){t.skip('FFmpeg unavailable');return;}
 const exec=promisify(execFile),root=await mkdtemp(path.join(tmpdir(),'prophetero-audio-test-'));
 const previous=path.join(root,'previous.mp4'),next=path.join(root,'next.mp4'),silent=path.join(root,'silent.mp4');
 async function clip(name,frequency){
  const audio=frequency?['-f','lavfi','-i','sine=frequency='+frequency+':sample_rate=16000','-c:a','aac']:[];
  await exec(ffmpeg,['-v','error','-f','lavfi','-i','color=c=black:s=64x64:r=12',...audio,'-t','2.5','-c:v','mpeg4',name]);
 }
 await clip(previous,320);await clip(next,800);await clip(silent);
 const mixed=path.join(root,'mixed.mp4'),fromSilent=path.join(root,'from-silent.mp4');
 await bridgeAudio(ffmpeg,previous,next,mixed,{mode:'background',position:1});
 await bridgeAudio(ffmpeg,previous,silent,fromSilent,{mode:'full',position:1});
 async function frequencyPower(file,start,hz){
  const {stdout}=await exec(ffmpeg,['-v','error','-ss',String(start),'-i',file,'-t','0.15','-map','0:a:0','-ac','1','-ar','16000','-f','s16le','-'],{encoding:'buffer'});
  let p=0,q=0;
  for(let i=0;i+1<stdout.length;i+=2){
   const value=stdout.readInt16LE(i),angle=2*Math.PI*hz*(i/2)/16000;
   p+=value*Math.sin(angle);q+=value*Math.cos(angle);
  }
  return Math.hypot(p,q);
 }
 assert.ok(await frequencyPower(mixed,0.07,320)>await frequencyPower(mixed,0.07,800));
 assert.ok(await frequencyPower(mixed,1.5,800)>await frequencyPower(mixed,1.5,320));
 assert.ok(await frequencyPower(fromSilent,0.07,320)>10000);
});

test('same audio transition is created only once for concurrent status and saved in history',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'prophetero-audio-api-')),folder='ArtofTomworks/H3_CineDirector';
 await mkdir(path.join(root,folder),{recursive:true});
 const source='Hub_1234abcd_00001_.mp4',filename='Hub_1234abcd_00002_.mp4';
 await writeFile(path.join(root,folder,source),'source');
 await writeFile(path.join(root,folder,filename),'generated');
 const previous='11111111-1111-4111-8111-111111111111',id='22222222-2222-4222-8222-222222222222';
 const recent=createRecentTrials();
 await recent.put({id:previous,backend:local,created:1,recipe:{kind:'h3'},result:{state:'done',filename:source,subfolder:folder}});
 let calls=0;
 const server=createApp({recent,outputRoot:root,options:async()=>({ready:true,loras:[]}),
  queue:async()=>({id,recipe:{kind:'h3'}}),status:async()=>({state:'done',filename,subfolder:folder}),
  audioTools:async()=> 'mock',mixAudio:async(tool,prior,clip,target,bridge)=>{
   calls++;assert.equal(path.basename(prior),source);assert.equal(path.basename(clip),filename);
   assert.deepEqual(bridge,{id:previous,mode:'full',position:2});await writeFile(target,'mixed');
  }});
 const body={backend:local,kind:'h3',image:'data:image/png;base64,abc',audioBridge:{id:previous,mode:'full',position:2}};
 assert.equal((await call(server,'POST','/api/run',body)).code,200);
 const results=await Promise.all([call(server,'GET','/api/status?id='+id),call(server,'GET','/api/recent')]);
 const result=JSON.parse(results[0].result);
 assert.equal(result.audioApplied,true);
 assert.match(result.filename,/hangatvezetes\.mp4$/);
 assert.equal(JSON.parse(results[1].result).items[0].filename,result.filename);
 assert.equal(calls,1);
});
import {queueDirector} from '../engine/cinedirector-hub.mjs';
import {readFile as readTemplate} from 'node:fs/promises';

test('H3 queue requests latent RGB preview explicitly to bypass the incompatible TAE loader',async t=>{
 const graph=JSON.parse(await readTemplate(new URL('../engine/templates/cinedirector/cinedirector-h3.json',import.meta.url)));
 const objects=Object.fromEntries(Object.values(graph).map(node=>[node.class_type,{}]));
 objects[graph['2'].class_type]={input:{required:{camera:[['Fixed']],camera_speed:[['Slow']]}}};
 let sent;
 t.mock.method(globalThis,'fetch',async(url,request)=>{
  if(url.endsWith('/upload/image'))return Response.json({name:'frame.png'});
  if(url.endsWith('/prompt')){
   sent=JSON.parse(request.body);
   return Response.json({prompt_id:sent.prompt_id});
  }
  throw Error('Unexpected request');
 });
 await queueDirector({backend:local,kind:'h3',prompt:'Continue',seconds:3,camera:'Fixed',speed:'Slow',image:'data:image/png;base64,abc'},
  async()=>objects,{live:{prepare:async()=> 'live-client'},statsFor:async()=>null});
 assert.equal(sent.extra_data.preview_method,'latent2rgb');
 assert.match(sent.prompt['21'].inputs.filename_prefix,/Hub_H3_DasiwaMinimaxH3_dasiwaHybridV4Turbo_3281858_[a-f0-9]{8}$/);
 assert.equal(sent.client_id,'live-client');
 assert.equal(sent.prompt['6'].inputs.vae_name,graph['6'].inputs.vae_name);
});
import {inspectClip} from '../audio-bridge.mjs';

test('export joins finished clips in the selected order, preserving the first aspect and supplying silent audio',async t=>{
 const ffmpeg=await findFFmpeg(process.env.PROPHETERO_COMFY_OUTPUT||'output');
 if(!ffmpeg){t.skip('FFmpeg unavailable');return;}
 const exec=promisify(execFile),outputRoot=await mkdtemp(path.join(tmpdir(),'prophetero-join-test-'));
 const subfolder='ArtofTomworks/H3_CineDirector';
 await mkdir(path.join(outputRoot,subfolder),{recursive:true});
 const recent=createRecentTrials();
 for(const [index,color,size] of [[0,'red','64x96'],[1,'blue','96x64']]){
  const filename='Hub_1234abcd_0000'+(index+1)+'_.mp4';
  const audio=index?[]:['-f','lavfi','-i','sine=frequency=440','-c:a','aac'];
  await exec(ffmpeg,['-nostdin','-v','error','-f','lavfi','-i','color=c='+color+':s='+size+':r=24',...audio,'-t','1','-c:v','mpeg4',path.join(outputRoot,subfolder,filename)]);
  await recent.put({id:index?'22222222-2222-4222-8222-222222222222':'11111111-1111-4111-8111-111111111111',
   backend:local,created:index,recipe:{kind:'h3'},result:{state:'done',filename,subfolder}});
 }
 let revealed;
 const server=createApp({recent,outputRoot,audioTools:async()=>ffmpeg,reveal:async file=>{revealed=file;}});
 const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'];
 assert.equal((await call(server,'POST','/api/join',{ids:[ids[0]]})).code,400);
 assert.equal((await call(server,'POST','/api/join',{ids},{origin:'https://example.com'})).code,403);
 const result=await call(server,'POST','/api/join',{ids});
 assert.equal(result.code,200,result.result);
 const {filename}=JSON.parse(result.result);
 assert.equal((await call(server,'POST','/api/joined-reveal',{filename})).code,200);
 const info=await inspectClip(ffmpeg,revealed);
 assert.equal(info.width,64);
 assert.equal(info.height,96);
 assert.ok(Math.abs(info.length-2)<0.12);
 assert.ok(info.hasAudio);
 async function channelsAt(time){
  const {stdout}=await exec(ffmpeg,['-v','error','-ss',String(time),'-i',revealed,'-frames:v','1','-vf','crop=2:2','-pix_fmt','rgb24','-f','rawvideo','-'],{encoding:'buffer'});
  return [stdout[0],stdout[2]];
 }
 const [red,firstBlue]=await channelsAt(.4),[secondRed,blue]=await channelsAt(1.4);
 assert.ok(red>firstBlue+100);
 assert.ok(blue>secondRed+100);
 assert.equal((await call(server,'POST','/api/join',{ids,fadeSeconds:5})).code,400);
 const faded=await call(server,'POST','/api/join',{ids:[...ids].reverse(),fadeSeconds:1});
 assert.equal(faded.code,200,faded.result);
 await call(server,'POST','/api/joined-reveal',JSON.parse(faded.result));
 async function peak(time){
  const {stdout}=await exec(ffmpeg,['-v','error','-ss',String(time),'-i',revealed,'-t','0.06','-ac','1','-f','s16le','-'],{encoding:'buffer'});
  let max=0;
  for(let i=0;i+1<stdout.length;i+=2)max=Math.max(max,Math.abs(stdout.readInt16LE(i)));
  return max;
 }
 assert.ok(await peak(1.15)>100);
 assert.ok(await peak(1.15)>2*await peak(1.85));
 const rejected=await call(server,'POST','/api/join',{ids,darkenStart:2});
 assert.equal(rejected.code,400);
 assert.match(JSON.parse(rejected.result).error,/utolsó képkocka/);
 for(const options of [{darkenStart:1.5},{darkenSeconds:1}]){
  const darkened=await call(server,'POST','/api/join',{ids,...options});
  assert.equal(darkened.code,200,darkened.result);
  await call(server,'POST','/api/joined-reveal',JSON.parse(darkened.result));
  const [,early]=await channelsAt(1.49);
  const [,late]=await channelsAt(1.77);
  const [,last]=await channelsAt(1.95);
  assert.ok(early>late&&late>last);
  assert.ok(last<20);
  assert.ok(await peak(0.7)>100);
 }
});
test('cut suggestion finds a matching frame, creates both previews and exports the chosen trim',async t=>{
 const ffmpeg=await findFFmpeg(process.env.PROPHETERO_COMFY_OUTPUT||'output');
 if(!ffmpeg){t.skip('FFmpeg unavailable');return;}
 const exec=promisify(execFile),outputRoot=await mkdtemp(path.join(tmpdir(),'prophetero-cut-test-'));
 const subfolder='ArtofTomworks/H3_CineDirector';
 await mkdir(path.join(outputRoot,subfolder),{recursive:true});
 const recent=createRecentTrials(),ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'];
 for(const [i,id] of ids.entries()){
  const filename='Hub_1234abcd_0000'+(i+1)+'_.mp4';
  const filter=i?[]:['-vf',"drawbox=0:0:iw:ih:color=blue:t=fill:enable='gte(t,0.75)'"];
  await exec(ffmpeg,['-nostdin','-v','error','-f','lavfi','-i','color=c=red:s=64x64:r=24',
   ...filter,'-t','1','-c:v','mpeg4',path.join(outputRoot,subfolder,filename)]);
  await recent.put({id,backend:local,created:i,recipe:{kind:'h3'},result:{state:'done',filename,subfolder}});
 }
 let revealed;
 const server=createApp({recent,outputRoot,audioTools:async()=>ffmpeg,reveal:async file=>{revealed=file;}});
 t.after(()=>server.emit('close'));
 const response=await call(server,'POST','/api/cut',{ids,suggest:true});
 assert.equal(response.code,200,response.result);
 const suggested=JSON.parse(response.result);
 assert.equal(suggested.left,6);
 assert.equal(suggested.right,0);
 assert.match(suggested.id,/^[a-f0-9-]{36}$/);
 const joined=await call(server,'POST','/api/join',{ids,trims:[{head:0,tail:suggested.left},{head:suggested.right,tail:0}]});
 assert.equal(joined.code,200,joined.result);
 await call(server,'POST','/api/joined-reveal',JSON.parse(joined.result));
 const info=await inspectClip(ffmpeg,revealed);
 assert.ok(Math.abs(info.length-1.75)<0.05);
 const {stdout}=await exec(ffmpeg,['-v','error','-ss','0.78','-i',revealed,'-frames:v','1','-vf','crop=2:2',
  '-pix_fmt','rgb24','-f','rawvideo','-'],{encoding:'buffer'});
 assert.ok(stdout[0]>stdout[2]+100);
});
import {createAssistantUI} from '../assistant-ui.mjs';

test('director suggestion can translate its edited text and insert the result from the same dialog',async t=>{
 class Field extends EventTarget{
  value='';children=[];isConnected=true;maxLength=-1;
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;}
  showModal(){this.open=true;}
  close(){this.open=false;this.dispatchEvent(new Event('close'));}
  focus(){}
 }
 const nodes=new Map();
 const document={
  createElement:()=>new Field(),
  getElementById(id){if(!nodes.has(id))nodes.set(id,new Field());return nodes.get(id);}
 };
 const originalDocument=Object.getOwnPropertyDescriptor(globalThis,'document');
 Object.defineProperty(globalThis,'document',{configurable:true,value:document});
 t.after(()=>{
  if(originalDocument)Object.defineProperty(globalThis,'document',originalDocument);
  else delete globalThis.document;
 });
 const requests=[];
 const ask=createAssistantUI(async(route,body)=>{
  assert.equal(route,'assistant');requests.push(body);
  return body.action==='suggest'?{result:{idea:'Lassú kameramozgás.'},model:'local-model'}:
   {result:{prompt:requests.length===2?body.input.prompt:'Move the camera back slowly.'}};
 },()=>{});
 const direction=new Field();
 direction.value='Keep the framing close.';
 await ask('suggest',{direction});
 const button=nodes.get('assistantTranslateIdea'),area=nodes.get('assistantResult').children[0].children[0];
 const apply=nodes.get('assistantApply');
 assert.equal(button.hidden,false);
 assert.equal(apply.hidden,true);
 apply.onclick();
 assert.equal(direction.value,'Keep the framing close.');
 area.value='A kamera lassan hátrál.';
 await button.onclick();
 assert.equal(apply.disabled,true);
 assert.match(nodes.get('assistantStatus').textContent,/returned the suggestion unchanged/);
 await button.onclick();
 assert.deepEqual(requests[2].input,{prompt:'A kamera lassan hátrál.'});
 assert.equal(requests[2].model,'local-model');
 assert.equal(apply.hidden,false);
 assert.equal(direction.value,'Keep the framing close.');
 apply.onclick();
 assert.equal(direction.value,'Keep the framing close.\nMove the camera back slowly.');
 assert.equal(nodes.get('assistantDialog').open,false);
});

test('chosen reference details reach both queued trials and persist in their recipes',async()=>{
 const queued=[],ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'];
 const server=createApp({options:async()=>({ready:true,loras:[]}),
  queue:async request=>{queued.push(request);return {id:ids[queued.length-1],recipe:{kind:'h3',prompt:request.prompt}};},
  status:async()=>({state:'waiting'})});
 for(const prompt of ['Version A','Version B']){
  const body={backend:local,kind:'h3',image:'data:image/png;base64,abc',prompt,originalPrompt:prompt,
   preserveTags:['environment','wardrobe','subject','wardrobe','bad key']};
  assert.equal((await call(server,'POST','/api/run',body)).code,200);
 }
 for(const take of queued){
  assert.match(take.prompt,/^Version [AB]/);
  assert.match(take.prompt,/facial features/);
  assert.match(take.prompt,/clothing, fabric/);
  assert.match(take.prompt,/scenery and background layout/);
  assert.doesNotMatch(take.prompt,/bad key|color grading/);
 }
 const {items}=JSON.parse((await call(server,'GET','/api/recent')).result);
 for(const item of items){
  assert.deepEqual(item.recipe.preserveTags,['subject','wardrobe','environment']);
  assert.match(item.recipe.prompt,/^Version [AB]$/);
 }
});
import {rankFrames} from '../frame-analysis.mjs';

test('frame picker prioritizes sharp detail in the marked region and keeps an equally good selection',()=>{
 const width=40,height=32,region={x:.25,y:.25,w:.5,h:.5};
 function frame(time,sharpCenter,sharpBackground){
  const pixels=Uint8Array.from({length:width*height},(_,i)=>{
   const x=i%width,y=Math.floor(i/width),inside=x>=10&&x<30&&y>=8&&y<24;
   const textured=inside?sharpCenter:sharpBackground;
   return textured&&Math.floor(x/3)%2?180:85;
  });
  return {time,width,height,pixels};
 }
 const early=frame(.3,true,false),similar=frame(.4,true,false),blurry=frame(.55,false,true);
 assert.equal(rankFrames([early,similar,blurry],region),similar);
 assert.equal(rankFrames([early,similar],region),similar);
 assert.equal(rankFrames([blurry],region),blurry);
});
test('clip ratings and notes survive a restart and keep a crowned clip in the recent list',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'prophetero-review-test-'));
 const file=path.join(root,'recent.json'),recent=createRecentTrials(file);
 const id='00000000-0000-4000-8000-000000000001';
 const finished={state:'done',filename:'old.mp4'};
 await recent.put({id,backend:local,created:1,recipe:{kind:'h3'},result:finished});
 const server=createApp({recent});
 const review={id,starred:true,crowned:true,rating:5,note:'  A végéből hat kockát le.  '};
 assert.equal((await call(server,'POST','/api/clip-review',review,{origin:'https://example.com'})).code,403);
 assert.equal((await call(server,'POST','/api/clip-review',{...review,rating:6})).code,400);
 const saved=await call(server,'POST','/api/clip-review',review);
 assert.equal(saved.code,200);
 for(let i=2;i<=34;i++)await recent.put({id:'00000000-0000-4000-8000-'+String(i).padStart(12,'0'),
  backend:local,created:i,recipe:{kind:'h3'},result:finished});
 const reopened=createApp({recent:createRecentTrials(file)});
 const {items}=JSON.parse((await call(reopened,'GET','/api/recent')).result);
 assert.deepEqual(items.find(item=>item.id===id)?.review,{starred:true,crowned:true,rating:5,note:'A végéből hat kockát le.'});
});
test('history-only removal accepts failed and cancelled entries but protects finished files and waiting runs',async()=>{
 const recent=createRecentTrials(),deleted=[];
 const states=['cancelled','error','done','waiting'];
 const ids=states.map((_,i)=>'00000000-0000-4000-8000-00000000000'+(i+1));
 for(const [i,state] of states.entries()){
  await recent.put({id:ids[i],backend:local,created:i,recipe:{kind:'h3'},
   result:state==='done'?{state,filename:'finished.mp4'}:{state}});
 }
 const server=createApp({recent,recycle:async file=>{deleted.push(file);}});
 assert.equal((await call(server,'POST','/api/recent-remove',{id:ids[0]},{origin:'https://example.com'})).code,403);
 for(const id of ids.slice(2))assert.equal((await call(server,'POST','/api/recent-remove',{id})).code,400);
 for(const id of ids.slice(0,2))assert.equal((await call(server,'POST','/api/recent-remove',{id})).code,200);
 assert.deepEqual((await recent.list()).map(row=>row.id),ids.slice(2).reverse());
 assert.deepEqual(deleted,[]);
});
import {clipFilenamePrefix,clipModelLabel} from '../model-label.mjs';
import {resolveTrialFile as resolveModelClip} from '../trial-files.mjs';

test('model filenames retain the H3 variant and allow playback of old and new named clips',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'prophetero-model-'));
 const model='folder\\Dasiwa Hybrid V4 Turbo.safetensors';
 assert.equal(clipModelLabel({kind:'h3',model}),'H3 · Dasiwa Hybrid V4 Turbo');
 assert.equal(clipModelLabel({kind:'ltx'}),'LTX');
 assert.equal(clipModelLabel({kind:'h3'}),'H3');
 const dir='ArtofTomworks/H3_CineDirector';
 await mkdir(path.join(root,dir),{recursive:true});
 for(const filename of ['Hub_1234abcd_00001_.mp4',clipFilenamePrefix('h3',model,'1234abcd')+'_00002_hangatvezetes.mp4']){
  const file=path.join(root,dir,filename);
  await writeFile(file,'generated');
  assert.equal(await resolveModelClip(root,{state:'done',filename,subfolder:dir}),await realpath(file));
 }
 assert.equal(clipFilenamePrefix('ltx','unused','1234abcd'),'Hub_LTX_1234abcd');
 await assert.rejects(resolveModelClip(root,{state:'done',filename:'Hub_LTX_1234abcd_00001_.mp4',subfolder:dir}),/nem azonosítható/);
});
test('output folder is explicitly configured, validated and persisted',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'prophetero-folder-test-'));
 const file=path.join(root,'user-settings.json');
 const server=createApp({outputRoot:'',settingsFile:file});
 assert.equal(JSON.parse((await call(server,'GET','/api/settings')).result).outputRoot,'');
 assert.equal((await call(server,'POST','/api/settings',{folder:'relative'})).code,400);
 assert.equal((await call(server,'POST','/api/settings',{folder:root},{origin:'https://example.com'})).code,403);
 assert.equal((await call(server,'POST','/api/settings',{folder:root})).code,200);
 assert.equal(JSON.parse((await call(server,'GET','/api/settings')).result).outputRoot,await realpath(root));
 const {readFile}=await import('node:fs/promises');
 assert.equal(JSON.parse(await readFile(file,'utf8')).outputRoot,await realpath(root));
 assert.equal(JSON.parse((await call(server,'GET','/api/health')).result).version,'0.1.0-beta.1');
});
