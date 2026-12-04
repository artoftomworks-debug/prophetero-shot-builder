import {attachLanguage,localize,t} from './i18n.mjs';
import {createAssistantUI} from './assistant-ui.mjs';
import {createFramePicker,frameCanvas} from './frame-analysis.mjs';
import {clipModelLabel} from './model-label.mjs';
import {bindPlayer} from './player-ui.mjs';
import {normalizePreserveTags,planTakes,readRecipe,rememberedChoice} from './planner.mjs';
import {bindFileDrop,preventFileNavigation} from './file-drop.mjs';
preventFileNavigation(document);
const $=id=>document.getElementById(id);
const element=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text||''});
const preserveInputs=[...$('preserveDetails').querySelectorAll('input')];
const selectedPreserve=()=>preserveInputs.filter(input=>input.checked).map(input=>input.value);
function setPreserve(value){
 const checked=normalizePreserveTags(value);
 for(const input of preserveInputs)input.checked=checked.includes(input.value);
}
const report=text=>$('status').textContent=t(text);
const blankImageLabel=$('imageLabel').cloneNode(true);
attachLanguage($('interfaceLanguage'));
const memoryKey='prophetero.choices.v1';
let memory=[],source='',sourceLabel='',recipe={},current=[],session=0,imageVersion=0,batchStarting=false,continuing=false;
const promptBackupKey='prophetero.brief.v1';
let audioSource=null,joinOrder=[],joinItems=[],joining=false,joinedFilename='';
const clipReviews=new Map();
function reviewMarks(review){
 if(!review)return '';
 return [review.starred?'★':'',review.crowned?'♛':'',review.rating?review.rating+'/5':''].filter(Boolean).join(' · ');
}
const crownedClips=()=>joinItems.filter(item=>item.review?.crowned&&!joinOrder.some(clip=>clip.id===item.id))
 .sort((a,b)=>a.created-b.created);
let cutBusy=false,cutRecommendation=null;
let draftReady=false,draftTimer,draftWrites=Promise.resolve();
let previousPrompt='',promptBackup=null;
try{promptBackup=JSON.parse(localStorage.getItem(promptBackupKey));}catch{}
try{const saved=JSON.parse(localStorage.getItem(memoryKey)||'[]');if(Array.isArray(saved))memory=saved.filter(row=>row?.lookChoice&&row?.cameraChoice).slice(-30);}catch{}
const dataUrl=file=>new Promise((resolve,reject)=>{
 const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('A kezdőkép nem olvasható.'));reader.readAsDataURL(file);
});
async function api(route,body){
 const args=body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{};
 const response=await fetch('/api/'+route,args);
 const value=await response.json();
 if(!response.ok)throw Error(value.error);
 return value;
}
function saveDraft(immediate=false){
 if(!draftReady)return;
 const text={keep:$('keep').value,direction:$('direction').value,previousPrompt};
 if(!promptBackup||Object.keys(text).some(key=>text[key]!==promptBackup[key])){
  promptBackup={...text,editedAt:Math.max(Date.now(),(promptBackup?.editedAt||0)+1)};
  try{localStorage.setItem(promptBackupKey,JSON.stringify(promptBackup));}catch{}
 }
 clearTimeout(draftTimer);
 const save=()=>{
  const draft={version:1,source,sourceLabel,continuing,recipe,preserveTags:selectedPreserve(),audioSource,audioMode:$('audioMode').value,joinOrder:joinOrder.map(clip=>({...clip})),joinFade:$('joinFade').value,joinDarken:$('joinDarken').value,joinDarkenStart:$('joinDarkenStart').value,joinedFilename,...promptBackup,
   backend:$('backend').value,showTakes:!$('comparison').hidden,takes:current.map(item=>item.draft())};
  draftWrites=draftWrites.catch(()=>{}).then(async()=>{
   try{await api('draft',draft);$('draftStatus').textContent='';}
   catch{$('draftStatus').textContent=t('A munkamenetet nem sikerült menteni.');}
  });
 };
 if(immediate)save();
 else draftTimer=setTimeout(save,200);
}
function showPreviousPrompt(value){
 previousPrompt=typeof value==='string'?value:'';
 $('previousPrompt').hidden=!previousPrompt;
 $('previousPrompt').open=false;
 $('previousPromptText').textContent=previousPrompt;
}
$('reusePrompt').onclick=()=>{
 const direction=$('direction');
 const existing=direction.value;
 if(!existing.trim())direction.value=previousPrompt;
 else if(existing!==previousPrompt&&!existing.startsWith(previousPrompt+'\n\n')){
  direction.value=previousPrompt+'\n\n'+existing;
  direction.setSelectionRange(previousPrompt.length+2,direction.value.length);
 }
 $('previousPrompt').open=false;
 direction.focus();
 saveDraft(true);
};
const askAssistant=createAssistantUI(api,report);
const briefTargets=()=>({keep:$('keep'),direction:$('direction')});
$('translateBrief').onclick=()=>void askAssistant('translate',briefTargets());
$('suggestBrief').onclick=()=>void askAssistant('suggest',briefTargets());
function renderMemory(){
 $('memoryCount').textContent=memory.length?'· '+memory.length:'';
 $('memoryItems').replaceChildren(...memory.slice().reverse().map(choice=>{
  const row=element('article');
  row.append(element('strong',choice.lookChoice.look||'Mentett látvány'),element('div',[choice.cameraChoice.camera,choice.cameraChoice.speed].filter(Boolean).join(' · ')));
  if(choice.note)row.append(element('div',choice.note));
  return row;
 }));
 if(!memory.length)$('memoryItems').append(element('p','Az összevetés után itt jelenik meg, mit szeretnél megőrizni.'));
}
function applySource(url,label){
 source=url;sourceLabel=label;$('image').src=url;$('image').hidden=false;
 $('imageLabel').textContent=label;
}
function showAudioOptions(){
 $('audioBridge').hidden=!audioSource;
 if(!audioSource)return;
 const mode=$('audioMode').value;
 const time=mode==='background'?audioSource.background:audioSource.position;
 const note=mode==='background'
  ?'A megjelölt pont előtti részletet használja. Ha abban beszéd van, az is átkerül.'
  :mode==='full'?'A vágás előtti kevert hangot úsztatja át.':'A következő snitt a saját hangját használja.';
 $('audioBridgeHelp').textContent=mode==='off'?t(note):t(note)+' · '+time.toFixed(1)+' s';
}
$('audioMode').onchange=()=>{showAudioOptions();saveDraft(true);};
function setContinuation(value){
 continuing=value;
 $('startNext').hidden=!value;
 $('plan').classList.toggle('primary',!value);
 $('pairPlan').textContent=t(value?'Két változat kipróbálása':'Két próba előkészítése');
}
const imageInput=$('imageFile');
async function loadImageFile(file){
 const token=++imageVersion;
 try{
  const extension=file.name.split('.').at(-1)?.toLowerCase();
  const type=file.type||({png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp'})[extension];
  if(!['image/png','image/jpeg','image/webp'].includes(type)||file.size>8*1024**2)throw Error('PNG, JPG vagy WebP képet válassz, legfeljebb 8 MiB méretben.');
  const url=await dataUrl(file.type?file:new Blob([file],{type})),probe=new Image();probe.src=url;await probe.decode();
  if(token!==imageVersion)return;
  setContinuation(false);audioSource=null;showAudioOptions();showPreviousPrompt('');applySource(url,file.name);saveDraft(true);report('');
 }catch(e){if(token===imageVersion)report(e.message);}
}
bindFileDrop(imageInput.closest('.reference'),imageInput,loadImageFile,{onError:report});
document.addEventListener('drop',event=>{
 const files=event.dataTransfer?.files;
 if(files?.length===1)void loadImageFile(files[0]);
 else if(files?.length>1)report('Egyszerre egy kezdőképet húzz be.');
});
const reportRecipe=text=>$('recipeStatus').textContent=text;
bindFileDrop($('recipeDrop'),$('recipe'),async file=>{
 const draftSession=session;
 try{
  if(file.size>300000)throw Error('A recept túl nagy.');
  const raw=JSON.parse(await file.text()),value=raw?.recipe??raw;
  if(draftSession!==session)return;
  if(!value||typeof value!=='object'||!['h3','ltx'].includes(value.kind))throw Error('H3 vagy LTX CineDirector-receptet válassz.');
  recipe=readRecipe(value);saveDraft(true);
  $('recipeStatus').textContent='Betöltve · '+file.name+' · '+recipe.kind.toUpperCase();
 }catch(e){reportRecipe(e.message);}
},{onError:reportRecipe});
$('example').onclick=()=>{
 $('keep').value='Warm practical lighting, close framing, natural textures';
 $('direction').value='Lassú közelítés, nyugodt tempó és egyetlen folyamatos snitt.';
 $('direction').focus();saveDraft(true);
};
const option=(text,value)=>new Option(text,value??text);
function fill(select,choices,currentValue,fallback){
 select.replaceChildren(...choices.map(value=>option(value)));
 select.value=choices.includes(currentValue)?currentValue:choices.includes(fallback)?fallback:choices[0]||'';
}
function videoEvent(video,event,timeout=10000,signal){
 return new Promise((resolve,reject)=>{
  const finish=error=>{
   clearTimeout(timer);
   video.removeEventListener(event,onReady);
   video.removeEventListener('error',onError);
   signal?.removeEventListener('abort',onAbort);
   if(error)reject(error);else resolve();
  };
  const onReady=()=>finish();
  const onAbort=()=>finish(signal.reason);
  const onError=()=>finish(Error(t('A videó képkockája nem olvasható.')));
  const timer=setTimeout(onError,timeout);
  video.addEventListener(event,onReady,{once:true});
  video.addEventListener('error',onError,{once:true});
  if(signal?.aborted)onAbort();else signal?.addEventListener('abort',onAbort,{once:true});
 });
}
async function continueFrom(video,settings,useCurrentFrame=false,clipId){
 const draftSession=session;
 if(batchStarting||current.some(item=>item.busy()))throw Error(t('Várd meg a futó próbát, mielőtt új párt készítesz.'));
 if(video.error)throw Error(t('A videó képkockája nem olvasható.'));
 video.pause();
 if(video.readyState<1)await videoEvent(video,'loadedmetadata');
 if(!Number.isFinite(video.duration)||video.duration<=0)throw Error(t('A videó képkockája nem olvasható.'));
 const markedTime=video.currentTime;
 const time=useCurrentFrame?markedTime:Math.max(0,video.duration-1/24);
 if(Math.abs(video.currentTime-time)>.001){
  const seek=videoEvent(video,'seeked');
  video.currentTime=time;
  await seek;
 }
 if(video.readyState<2)await videoEvent(video,'loadeddata');
 if(!video.videoWidth||!video.videoHeight)throw Error(t('A videó képkockája nem olvasható.'));
 const frame=frameCanvas(video,2048).toDataURL('image/jpeg',.92);
 if(draftSession!==session)return;
 applyContinuation(frame,settings,time,markedTime,clipId);
}
function applyContinuation(frame,settings,time,markedTime,clipId){
 if(batchStarting||current.some(item=>item.busy()))throw Error(t('Várd meg a futó próbát, mielőtt új párt készítesz.'));
 ++imageVersion;
 setContinuation(true);
 if(Array.isArray(settings.preserveTags))setPreserve(settings.preserveTags);
 audioSource=clipId&&time>=0.15?{id:clipId,position:time,background:markedTime>=0.15?markedTime:time}:null;
 $('audioMode').value='background';showAudioOptions();
 applySource(frame,t('Innen indul a következő snitt.'));
 recipe={...readRecipe(settings),prompt:'',seed:null};
 $('recipeStatus').textContent=t('Az előző próba beállításai betöltve.');
 $('keep').value=settings.look||$('keep').value;
 const oldDirection=$('direction').value;
 const prior=settings.writtenPrompt||settings.prompt||oldDirection;
 showPreviousPrompt(prior);
 if(!oldDirection.trim()||oldDirection===settings.writtenPrompt||oldDirection===settings.prompt)$('direction').value='';
 $('comparison').hidden=true;$('preferences').hidden=true;saveDraft(true);
 report(t('Írd le, mi történjen a következő snittben.'));
 $('direction').focus();
 $('direction').scrollIntoView({block:'center'});
}
const suggestStartingFrame=createFramePicker({t,videoEvent});
function renderTake(take,token){
 const node=$('takeTemplate').content.firstElementChild.cloneNode(true),find=s=>node.querySelector(s),field=key=>find('[data-field='+key+']');
 localize(node);
 find('.translate-prompt').onclick=()=>void askAssistant('translate',{prompt:field('prompt')});
 const keys=['kind','aspect','camera','speed','seconds','quality','prompt','look'];
 const status=find('.take-status'),run=find('.run'),video=find('.result-video'),empty=find('.empty-video'),addLora=find('.add-lora');
 const proceed=find('.continue-take'),frameButton=find('.continue-frame'),suggestFrame=find('.suggest-frame');
 const updatePlayback=bindPlayer(video,find('.player-controls'),{translate:t,onError:text=>{status.textContent=text;}});
 const retry=find('.retry-engine'),stop=find('.stop-take'),pauseLive=find('.pause-live'),liveFrame=find('img.live-frame'),liveVideo=find('.live-video');
 const emptyLabel=empty.textContent;
 let activeId='',lastFrame=0,livePaused=false,livePauseChoice=null,changingLive=false;
 function setLivePaused(paused){
  livePaused=paused;
  pauseLive.textContent=t(paused?'Élő előnézet folytatása':'Élő előnézet szüneteltetése');
  empty.textContent=paused?t('Az élő előnézet szünetel.'):emptyLabel;
  if(paused)clearLive();
 }
 pauseLive.onclick=async()=>{
  const id=activeId;
  if(!id||changingLive)return;
  livePauseChoice=!livePaused;
  changingLive=pauseLive.disabled=true;
  setLivePaused(livePauseChoice);
  try{await api('live-preview',{id,paused:livePauseChoice});}
  catch(error){if(activeId===id)status.textContent=t(error.message);}
  finally{if(activeId===id)changingLive=pauseLive.disabled=false;}
 };
 function previewUnavailable(){
  const target=this;
  if(target.hidden)return;
  target.hidden=true;
  if(video.hidden)empty.hidden=false;
 }
 liveFrame.addEventListener('error',previewUnavailable);
 liveVideo.addEventListener('error',previewUnavailable);
 async function chooseFrame(useCurrentFrame){
  proceed.disabled=frameButton.disabled=suggestFrame.disabled=true;
  try{await continueFrom(video,rendered||get(),useCurrentFrame,currentResult?.id);}
  catch(error){status.textContent=t(error.message);}
  finally{proceed.disabled=frameButton.disabled=suggestFrame.disabled=false;}
 }
 proceed.onclick=()=>void chooseFrame(false);
 frameButton.onclick=()=>void chooseFrame(true);
 suggestFrame.onclick=()=>void suggestStartingFrame(video,({image,time,markedTime})=>{
  if(token===session)applyContinuation(image,rendered||get(),time,markedTime,currentResult?.id);
  return ()=>$('direction').focus();
 });
 const resultFiles=find('.result-files'),resultName=find('.result-name'),resultModel=find('.result-model'),timing=find('.take-timing');
 const reveal=find('.reveal'),recycle=find('.recycle'),reviewTake=find('.review-take');
 let currentResult=null,job=null;
 reviewTake.onclick=()=>{
  if(currentResult)openRecent({...currentResult,recipe:{...(rendered||get()),...currentResult.recipe}},true);
 };
 function displayResultFile(result){
  currentResult=result;
  resultFiles.hidden=!result;
  resultName.textContent=result?.filename||'';
  resultModel.textContent=clipModelLabel(result?.recipe);
  resultModel.hidden=!resultModel.textContent;
  timing.textContent=trialTimingText(result?.timing);
  timing.hidden=!timing.textContent;
 }
 function clearResult(id){
  if(currentResult?.id!==id)return;
  video.pause();video.removeAttribute('src');video.load();
  job=null;displayResultFile(null);
  video.hidden=true;empty.hidden=false;proceed.hidden=frameButton.hidden=suggestFrame.hidden=true;
  ready=false;rendered=null;updatePlayback();$('preferences').hidden=true;
  status.textContent=t('A videó a Windows Lomtárába került.');
 }
 async function fileAction(action){
  const result=currentResult;
  if(!result||busy)return;
  if(action==='recycle'&&!confirmRecycle(result,status))return;
  reveal.disabled=recycle.disabled=true;
  const resume=action==='recycle'?releaseVideo(video):null;
  try{
   await api('result-file',{id:result.id,action,confirmed:action==='recycle'});
   if(action==='recycle')removeRecycledClip(result.id);
   else if(currentResult===result)status.textContent=t('A fájl kijelölve az Explorerben.');
  }catch(error){
   if(currentResult===result)resume?.();
   if(currentResult===result)status.textContent=t(error.message);
  }finally{reveal.disabled=recycle.disabled=false;}
 }
 reveal.onclick=()=>void fileAction('reveal');
 recycle.onclick=()=>void fileAction('recycle');
 const model=field('kind'),camera=field('camera'),speed=field('speed'),seconds=field('seconds');
 let installed=[],loras=take.loras.map(row=>({...row})),videoUrl='',ready=false,settingsVersion=0,rendered=null,connected=null,busy=false;
 find('.letter').hidden=!take.letter;find('.letter').textContent=take.letter;find('h3').textContent=t(take.name);find('.take-direction').textContent=t(take.direction);
 fill(camera,[take.camera||'Rögzített kamera'],take.camera);
 fill(speed,[take.speed||'Lassú'],take.speed);
 for(const key of keys)if(take[key])field(key).value=take[key];
 function paintLoras(){
  const controls=loras.map((row,index)=>{
   const wrap=element('div'),select=element('select'),weight=element('input'),remove=element('button','×');
   select.setAttribute('aria-label','LoRA '+(index+1));
   weight.setAttribute('aria-label','LoRA-erősség '+(index+1));weight.type='number';weight.min=-4;weight.max=4;weight.step=.05;weight.value=row.strength;
   if(!installed.includes(row.name)){const missing=option(row.name+' · nem elérhető',row.name);missing.disabled=true;select.append(missing);}
   select.append(...installed.map(name=>option(name)));select.value=row.name;
   select.onchange=()=>{row.name=select.value;};weight.oninput=()=>{row.strength=weight.valueAsNumber;};
   remove.type='button';remove.setAttribute('aria-label','LoRA eltávolítása');remove.onclick=()=>{loras.splice(index,1);paintLoras();saveDraft();};
   wrap.append(select,weight,remove);return wrap;
  });
  find('.loras').replaceChildren(...controls);
  addLora.disabled=!installed.length||loras.length>=6;
 }
 addLora.onclick=()=>{if(installed.length&&loras.length<6){loras.push({name:installed[0],strength:1});paintLoras();saveDraft();}};
 paintLoras();
 const get=()=>{
  const values=Object.fromEntries(keys.map(key=>[key,key==='seconds'?seconds.valueAsNumber:field(key).value]));
  return {...take,...values,writtenPrompt:values.prompt===take.prompt?take.writtenPrompt:values.prompt,
   loras:loras.map(row=>({...row}))};
 };
 async function checkEngine(){
  const version=++settingsVersion,kind=model.value,backend=$('backend').value.trim();
  status.textContent=t('ComfyUI ellenőrzése…');
  retry.hidden=true;
  let engine;
  try{engine=await api('options',{kind,backend});}
  catch(error){
   if(version===settingsVersion&&token===session){connected=null;status.textContent=t(error.message);retry.hidden=false;$('connection').textContent=t('ComfyUI-kapcsolat ellenőrzendő');}
   return false;
  }
  if(version!==settingsVersion||token!==session)return false;
  if(!engine.ready){
   connected=null;status.textContent=['A ComfyUI elérhető. Hiányzó összetevők',...engine.missingNodes,...engine.missingModels].join(' · ');
   retry.hidden=false;
   $('connection').textContent=t('ComfyUI elérhető · összetevők hiányoznak');
   return false;
  }
  const moving=engine.cameras.find(value=>/közel|oldal|pan|dolly|slide/i.test(value));
  const suggested=take.letter==='B'&&!take.camera?moving:camera.value;
  fill(camera,engine.cameras,suggested,'Rögzített kamera');
  fill(speed,engine.speeds,speed.value,'Lassú');
  seconds.min=engine.durationMin??2;seconds.max=engine.durationMax??5;
  seconds.value=Math.max(Number(seconds.min),Math.min(Number(seconds.max),seconds.valueAsNumber||3));
  installed=engine.loras;paintLoras();
  connected={kind,backend};status.textContent=t('Indításra kész.');$('connection').textContent=t('Helyi ComfyUI elérhető');
  return true;
 }
 retry.onclick=()=>{if(!busy)void checkEngine();};
 model.onchange=()=>{if(!busy)void checkEngine();};
 function showVideo(url){
  if(videoUrl)URL.revokeObjectURL(videoUrl);
  videoUrl=url.startsWith('blob:')?url:'';
  video.src=url;video.hidden=false;empty.hidden=true;ready=true;proceed.hidden=frameButton.hidden=suggestFrame.hidden=false;updatePlayback();
  $('preferences').hidden=$('comparison').hidden||current.length!==2||!current.every(item=>item.ready());
  if(!$('preferences').hidden)$('choiceStatus').textContent='';
 }
 const videoInput=find('.attach input');
 bindFileDrop(find('.screen'),videoInput,file=>{
  if(!['video/mp4','video/webm'].includes(file.type)){status.textContent=t('MP4 vagy WebM videót válassz.');return;}
  job=null;displayResultFile(null);saveDraft(true);rendered=get();showVideo(URL.createObjectURL(file));status.textContent=t('Saját videó betöltve.');
 },{onError:text=>{status.textContent=text;}});

 function disable(value){
  busy=value;
  updateBatchButton();run.disabled=retry.disabled=reveal.disabled=recycle.disabled=reviewTake.disabled=value;
  for(const control of node.querySelectorAll('input,select,textarea,.loras button'))control.disabled=value;
  addLora.disabled=value||!installed.length||loras.length>=6;
 }
 function clearLive(){
  liveFrame.hidden=liveVideo.hidden=true;
  liveFrame.removeAttribute('src');
  liveVideo.pause();liveVideo.removeAttribute('src');liveVideo.load();
  lastFrame=0;
  if(video.hidden)empty.hidden=false;
 }
 async function watch(id,snapshot){
  try{
   for(let retries=0;token===session&&activeId===id;){
    let value;
    try{value=await api('status?id='+encodeURIComponent(id));retries=0;}
    catch(error){if(++retries>=3)throw error;await wait();continue;}
    if(activeId!==id||token!==session)return;
    if(value.state==='cancelled'){status.textContent=t('A próba leállt.');return;}
    if(value.state==='error')throw Error(value.error);
    if(value.state==='done'){
     rendered=snapshot;clearLive();showVideo('/api/video?id='+encodeURIComponent(id));
     displayResultFile({id,filename:value.filename,recipe:{kind:snapshot.kind,model:value.model},timing:value.timing,review:value.review,hasStartingImage:value.hasStartingImage,audioApplied:value.audioApplied,audioWarning:value.audioWarning});status.textContent=t(value.audioApplied?'A próba hangátvezetéssel elkészült.':value.audioWarning?'A próba elkészült. A kiválasztott hangot nem sikerült átvezetni.':'A próba elkészült.');void refreshRecent();return;
    }
    const progress=value.live;
    if(progress){
     pauseLive.hidden=false;
     const paused=livePauseChoice??progress.paused;
     if(typeof paused==='boolean'&&paused!==livePaused)setLivePaused(paused);
    }
    if(progress?.total>0&&Number.isFinite(progress.step)){
     status.textContent=t('Mintavétel')+' · '+progress.step+' / '+progress.total;
    }else if(progress?.node){status.textContent=t('A ComfyUI dolgozik…');}
    if(!livePaused&&!changingLive&&progress?.preview?.sequence&&progress.preview.sequence!==lastFrame){
     lastFrame=progress.preview.sequence;
     const animated=progress.preview.mime==='video/mp4';
     const frame=animated?liveVideo:liveFrame;
     liveVideo.hidden=!animated;liveFrame.hidden=animated;
     if(!animated)liveVideo.pause();
     frame.src='/api/preview?id='+encodeURIComponent(id)+'&frame='+lastFrame;
     if(animated)void liveVideo.play().catch(()=>{});
     empty.hidden=true;
    }
    await wait();
   }
  }catch(error){status.textContent=t(error.message);}
  finally{
   if(activeId===id){
    activeId='';stop.hidden=pauseLive.hidden=true;changingLive=pauseLive.disabled=false;
    livePauseChoice=null;setLivePaused(false);clearLive();disable(false);
   }
  }
 }
 const wait=()=>new Promise(resolve=>setTimeout(resolve,900));
 stop.onclick=async()=>{
  const id=activeId;
  if(!id)return;
  stop.disabled=true;
  try{
   const result=await api('cancel',{id});
   if(activeId===id)status.textContent=t(result.cancelled?'Leállítás kérve.':'A ComfyUI nem talált leállítható próbát.');
  }catch(error){if(activeId===id)status.textContent=t(error.message);}
  finally{stop.disabled=false;}
 };
 async function start(localImage=source){
  if(!localImage){status.textContent=t('Húzz be egy kezdőképet, vagy válassz képet.');return false;}
  if(busy)return false;
  disable(true);
  try{
   if(!connected||connected.kind!==model.value||connected.backend!==$('backend').value.trim()){
    if(!await checkEngine()){disable(false);return false;}
    disable(true);
   }
   const snapshot={...get(),preserveTags:selectedPreserve()};
   if(!snapshot.prompt.trim()||!seconds.checkValidity())throw Error('Adj meg promptot és érvényes hosszt.');
   if(loras.some(row=>!installed.includes(row.name)))throw Error('Távolítsd el vagy cseréld a nem elérhető LoRA-kat.');
   const mode=$('audioMode').value;
   const audioBridge=audioSource&&mode!=='off'
    ?{id:audioSource.id,mode,position:mode==='background'?audioSource.background:audioSource.position}:undefined;
   const prompt=[snapshot.prompt,snapshot.look?'Visual treatment: '+snapshot.look:'',
    audioBridge?'Keep scene sounds in sync. Do not generate any new background music.':''].filter(Boolean).join('\n');
   const {id,width,height}=await api('run',{...snapshot,originalPrompt:snapshot.prompt,prompt,audioBridge,backend:connected.backend,image:localImage});
   video.pause();
   if(videoUrl)URL.revokeObjectURL(videoUrl);
   videoUrl='';video.removeAttribute('src');video.load();video.hidden=true;empty.hidden=false;updatePlayback();
   ready=false;proceed.hidden=frameButton.hidden=suggestFrame.hidden=true;$('preferences').hidden=true;displayResultFile(null);
   job={id,snapshot};saveDraft(true);
   activeId=id;stop.hidden=false;stop.disabled=false;
   status.textContent=t('Sorban áll vagy készül a ComfyUI-ban.')+(width&&height?' · '+width+' × '+height:'');
   void watch(id,snapshot);
   return true;
  }catch(error){
   connected=null;status.textContent=t(error.message);retry.hidden=false;disable(false);
   return false;
  }
 }
 run.onclick=()=>{if(!batchStarting)void start();};
 return {node,get,start,ready:()=>ready,choice:()=>rendered||get(),busy:()=>busy,
  draft:()=>({take:get(),job}),
  initialize(savedJob){
   if(!savedJob?.id){void checkEngine();return;}
   job=savedJob;activeId=job.id;disable(true);stop.hidden=false;
   void watch(job.id,job.snapshot||get());
  },
  clearResult,
  forgetFailed(id){if(job?.id===id&&!currentResult)job=null;},
  forgetFailed(id){if(!busy&&job?.id===id&&!currentResult)job=null;},
  releaseResult(id){return currentResult?.id===id?releaseVideo(video):null;},
  dispose(){if(videoUrl)URL.revokeObjectURL(videoUrl);}
 };
}
function updateBatchButton(){
 const busy=batchStarting||current.some(item=>item.busy());
 $('runBoth').disabled=$('startNext').disabled=$('plan').disabled=busy;
}
$('runBoth').onclick=async()=>{
 if(batchStarting||current.length!==2||current.some(item=>item.busy()))return;
 const image=source;
 if(!image){report('Húzz be egy kezdőképet, vagy válassz képet.');return;}
 batchStarting=true;updateBatchButton();
 try{
  const a=await current[0].start(image);
  const b=await current[1].start(image);
  report(a&&b?'Mindkét próba sorba állt.':a||b?'Az egyik próba sorba állt. A másik kártyán látszik, mi hiányzik.':'A próbák nem kerültek sorba. Nézd meg a kártyák üzenetét.');
 }finally{batchStarting=false;updateBatchButton();}
};
function showPlans(entries,{autoStart=false}={}){
 for(const item of current)item.dispose();
 const token=++session;
 current=entries.map(({take})=>renderTake(take,token));
 $('takes').replaceChildren(...current.map(item=>item.node));
 const pair=current.length===2;
 $('runBoth').hidden=!pair;
 $('trialsTitle').textContent=t(pair?'Két próba':'Következő snitt');
 $('comparison').hidden=false;$('preferences').hidden=true;
 $('feedback').value='';$('choiceStatus').textContent='';
 if(!autoStart)current.forEach((item,index)=>item.initialize(entries[index].job));
 updateBatchButton();
}
async function preparePlans(single){
 if(batchStarting||current.some(item=>item.busy()))return;
 if(single&&!$('direction').value.trim()){report('Írd le, mi történjen a következő snittben.');$('direction').focus();return;}
 try{
  const plans=planTakes({direction:$('direction').value,keep:$('keep').value,recipe,memory,seed:crypto.getRandomValues(new Uint32Array(1))[0],single});
  const writtenPrompt=$('direction').value;
  const preserveTags=selectedPreserve();
  showPlans(plans.map(take=>({take:{...take,writtenPrompt,preserveTags}})),{autoStart:single});saveDraft(true);
  if(single){
   report(await current[0].start()?'A következő snitt sorba állt.':'Nézd meg a snitt kártyáján az indítás állapotát.');
  }else{
   report(source?'A két terv szerkeszthető. Együtt vagy külön is sorba állíthatod őket.':'A két terv elkészült. A generálás előtt húzz be egy kezdőképet, vagy válassz képet.');
  }
  $('comparison').scrollIntoView({block:'start'});
 }catch(error){report(error.message);}
}
$('plan').onclick=()=>void preparePlans(false);
$('startNext').onclick=()=>void preparePlans(true);
$('export').onclick=()=>{
 const link=element('a'),url=URL.createObjectURL(new Blob([JSON.stringify({schema:'prophetero.trials',takes:current.map(item=>item.get())},null,2)],{type:'application/json'}));
 link.href=url;link.download='prophetero-probak.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1200);
};
$('saveChoice').onclick=()=>{
 const chosen=id=>current.find(item=>item.get().letter===$(id).value).choice();
 const value=rememberedChoice({look:chosen('chooseLook'),camera:chosen('chooseCamera'),note:$('feedback').value});
 const next=[...memory,value].slice(-30);
 try{localStorage.setItem(memoryKey,JSON.stringify(next));memory=next;renderMemory();$('choiceStatus').textContent=t('Elmentve. A következő terv figyelembe veszi a látványt és a kamerát.');}
 catch{$('choiceStatus').textContent=t('A böngésző nem tudta elmenteni a döntést.');}
};
const recentDialog=$('recentDialog'),recentVideo=$('recentVideo'),recentStatus=$('recentStatus');
const updateRecentPlayer=bindPlayer(recentVideo,$('recentPlayerControls'),{translate:t,onError:text=>{$('recentDialogStatus').textContent=text;}});
let recentVersion=0,selectedRecent=null;
function duration(seconds){
 const locale=document.documentElement.lang;
 const units=new Intl.NumberFormat(locale,{style:'unit',unit:'second',unitDisplay:'short'});
 if(seconds>0&&seconds<1)return t('Kevesebb mint 1 mp');
 const wholeSeconds=Math.round(seconds);
 const minutes=Math.floor(wholeSeconds/60);
 const rest=wholeSeconds%60;
 if(!minutes)return units.format(rest);
 const minuteText=new Intl.NumberFormat(locale,{style:'unit',unit:'minute',unitDisplay:'short'}).format(minutes);
 return rest?minuteText+' '+units.format(rest):minuteText;
}
function trialTimingText(timing){
 const parts=[];
 if(Number.isFinite(timing?.renderSeconds))parts.push(t('Elkészítési idő')+' · '+duration(timing.renderSeconds));
 if(Number.isFinite(timing?.waitSeconds))parts.push(t('Sorban töltött idő')+' · '+duration(timing.waitSeconds));
 return parts.join(' | ');
}
function clearCut(){
 cutRecommendation=null;$('cutApply').hidden=true;$('cutStatus').textContent='';
 $('cutPreviews').hidden=true;
 for(const id of ['cutOriginal','cutAdjusted']){
  const video=$(id);
  if(!video.hasAttribute('src'))continue;
  video.pause();video.removeAttribute('src');video.load();
 }
}
function currentCut(){
 const index=Number($('cutPair').value);
 return joinOrder.slice(index,index+2);
}
function showCutValues(){
 const [first,second]=currentCut();
 $('cutLeft').value=first?.tail||0;
 $('cutRight').value=second?.head||0;
 $('cutNotes').replaceChildren(...[first,second].flatMap((clip,i)=>{
  const note=clipReviews.get(clip?.id)?.note;
  return note?[element('p',t(i===0?'Első snitt':'Második snitt')+' · '+note)]:[];
 }));
}
function paintCut(){
 const select=$('cutPair'),index=Number(select.value);
 const pairs=joinOrder.slice(0,-1).map((clip,i)=>option((i+1)+' → '+(i+2)+' · '+clip.filename+' → '+joinOrder[i+1].filename,String(i)));
 select.replaceChildren(...pairs);
 if(pairs.length)select.value=String(Math.min(index,pairs.length-1));
 $('joinCut').hidden=!pairs.length;
 for(const id of ['cutPair','cutLeft','cutRight','cutCompare','cutSuggest','cutApply'])$(id).disabled=joining||cutBusy;
 showCutValues();
}
$('cutPair').onchange=()=>{clearCut();showCutValues();};
for(const [id,index,key] of [['cutLeft',0,'tail'],['cutRight',1,'head']]){
 $(id).onchange=()=>{
  const clip=currentCut()[index];
  if(!clip||!$(id).checkValidity()){showCutValues();return;}
  clip[key]=$(id).valueAsNumber;
  clearCut();saveDraft(true);
 };
}
async function requestCut(suggest){
 const clips=currentCut();
 if(cutBusy||joining||clips.length!==2)return;
 clearCut();cutBusy=true;paintJoin();
 $('cutStatus').textContent=t('A vágás előnézete készül…');
 try{
  const result=await api('cut',{ids:clips.map(clip=>clip.id),left:clips[0].tail||0,right:clips[1].head||0,suggest});
  if(suggest)cutRecommendation=result;
  $('cutAdjustedLabel').textContent=t(suggest?'Javasolt vágás':'Pontosított vágás');
  const src='/api/cut-preview?id='+encodeURIComponent(result.id);
  $('cutOriginal').src=src+'&kind=original';$('cutAdjusted').src=src+'&kind=adjusted';
  $('cutPreviews').hidden=false;
  $('cutApply').hidden=!suggest||(result.left===0&&result.right===0);
  $('cutStatus').textContent=suggest?result.left||result.right
   ?t('Javasolt levágás (képkocka)')+' · '+result.left+' / '+result.right
   :t('A vizsgált képkockák alapján maradhat az eredeti vágás.'):'';
 }catch(error){$('cutStatus').textContent=t(error.message);}
 finally{cutBusy=false;paintJoin();}
}
$('cutCompare').onclick=()=>void requestCut(false);
$('cutSuggest').onclick=()=>void requestCut(true);
$('cutApply').onclick=()=>{
 const [first,second]=currentCut();
 if(!cutRecommendation||!first||!second)return;
 first.tail=cutRecommendation.left;second.head=cutRecommendation.right;
 cutRecommendation=null;$('cutApply').hidden=true;
 $('cutStatus').textContent=t('A javasolt vágás mentve.');
 showCutValues();saveDraft(true);
};
function paintJoin(){
 const select=$('joinSource'),selected=select.value;
 select.replaceChildren(...joinItems.map(item=>option([clipModelLabel(item.recipe),item.filename].filter(Boolean).join(' — '),item.id)));
 if(joinItems.some(item=>item.id===selected))select.value=selected;
 select.disabled=joining||cutBusy||!joinItems.length;
 $('joinAdd').disabled=select.disabled||joinOrder.length>=12;
 $('joinCrowned').disabled=joining||cutBusy||joinOrder.length>=12||!crownedClips().length;
 $('joinExport').disabled=joining||cutBusy||joinOrder.length<2;
 paintCut();
 $('joinFade').disabled=$('joinDarken').disabled=$('joinDarkenStart').disabled=joining;
 $('joinMarkDarken').disabled=joining||!Number.isFinite($('joinedVideo').duration);
 $('joinDarkenStartField').hidden=$('joinDarken').value!=='custom';
 const control=(label,action,disabled=false)=>{
  const button=element('button',t(label));
  button.type='button';button.disabled=joining||cutBusy||disabled;button.onclick=action;
  return button;
 };
 function changeOrder(from,to){
  const [clip]=joinOrder.splice(from,1);
  if(to!==null)joinOrder.splice(to,0,clip);
  clearCut();paintJoin();saveDraft(true);
 }
 $('joinOrder').replaceChildren(...joinOrder.map((clip,i)=>{
  const row=element('li'),actions=element('div');
  actions.className='row';
  actions.append(control('Fel',()=>changeOrder(i,i-1),i===0),
   control('Le',()=>changeOrder(i,i+1),i===joinOrder.length-1),
   control('Eltávolítás',()=>changeOrder(i,null)));
  const review=clipReviews.get(clip.id);
  const title=[clip.filename,reviewMarks(review)].filter(Boolean).join(' · ');
  row.append(element('span',title));
  if(review?.note){const note=element('p',review.note);note.className='clip-note';row.append(note);}
  row.append(actions);
  return row;
 }));
}
function showJoinedFile(filename){
 joinedFilename=filename;
 if(!filename){
  const video=$('joinedVideo');video.pause();video.removeAttribute('src');video.load();
  $('joinDownload').removeAttribute('href');$('joinResult').hidden=true;
  return;
 }
 const url='/api/joined-video?file='+encodeURIComponent(filename);
 $('joinedVideo').src=url;
 $('joinDownload').href=url;$('joinDownload').download=filename;
 $('joinResult').hidden=false;
}
$('joinAdd').onclick=()=>{
 const item=joinItems.find(clip=>clip.id===$('joinSource').value);
 if(!item||joining||cutBusy||joinOrder.length>=12)return;
 joinOrder.push({id:item.id,filename:item.filename});clearCut();paintJoin();saveDraft(true);
};
$('joinCrowned').onclick=()=>{
 if(joining||cutBusy)return;
 const clips=crownedClips().slice(0,12-joinOrder.length);
 if(!clips.length)return;
 joinOrder.push(...clips.map(({id,filename})=>({id,filename})));
 clearCut();paintJoin();saveDraft(true);
};
$('joinFade').onchange=()=>saveDraft(true);
$('joinDarken').onchange=()=>{paintJoin();saveDraft(true);};
$('joinDarkenStart').oninput=()=>saveDraft();
$('joinedVideo').addEventListener('loadedmetadata',paintJoin);
$('joinedVideo').addEventListener('emptied',paintJoin);
$('joinMarkDarken').onclick=()=>{
 const video=$('joinedVideo');
 video.pause();
 $('joinDarken').value='custom';
 $('joinDarkenStart').value=video.currentTime.toFixed(2);
 paintJoin();saveDraft(true);
 $('joinDarkenStart').focus();
};
$('joinExport').onclick=async()=>{
 if(joining||cutBusy||joinOrder.length<2)return;
 const darken=$('joinDarken').value;
 const start=$('joinDarkenStart').valueAsNumber;
 if(darken==='custom'&&(!Number.isFinite(start)||!$('joinDarkenStart').checkValidity())){
  $('joinStatus').textContent=t('Adj meg érvényes kezdőpontot másodpercben.');
  $('joinDarkenStart').focus();return;
 }
 joining=true;paintJoin();
 $('joinStatus').textContent=t('A klipek összefűzése folyamatban…');
 try{
  const {filename}=await api('join',{ids:joinOrder.map(clip=>clip.id),
   trims:joinOrder.map(clip=>({head:clip.head||0,tail:clip.tail||0})),fadeSeconds:Number($('joinFade').value),darkenSeconds:darken==='custom'?0:Number(darken),darkenStart:darken==='custom'?start:null});
  showJoinedFile(filename);saveDraft(true);
  $('joinStatus').textContent=t('Az összefűzött videó elkészült.');
 }catch(error){$('joinStatus').textContent=t(error.message);}
 finally{joining=false;paintJoin();}
};
$('joinReveal').onclick=async()=>{
 try{await api('joined-reveal',{filename:joinedFilename});}
 catch(error){$('joinStatus').textContent=t(error.message);}
};
function releaseVideo(video){
 const url=video.getAttribute('src'),time=video.currentTime;
 if(!url)return null;
 video.pause();video.removeAttribute('src');video.load();
 return ()=>{
  video.addEventListener('loadedmetadata',()=>{video.currentTime=time;},{once:true});
  video.src=url;
 };
}
function confirmRecycle(item,status){
 if(joining||cutBusy){
  status.textContent=t('Várd meg az összefűzés vagy a vágási előnézet végét.');return false;
 }
 const review=clipReviews.has(item.id)?clipReviews.get(item.id):item.review;
 const message=[t('Lomtárba teszed ezt a próbát?'),item.filename];
 if(review?.crowned)message.push(t('Ez a snitt koronával van megjelölve.'));
 if(joinOrder.some(clip=>clip.id===item.id))message.push(t('A snitt az összefűzési listából is kikerül.'));
 return confirm(message.join('\n'));
}
function removeRecycledClip(id){
 for(const item of current)item.clearResult(id);
 clipReviews.delete(id);
 joinItems=joinItems.filter(item=>item.id!==id);
 if(joinOrder.some(clip=>clip.id===id)){
  joinOrder=joinOrder.filter(clip=>clip.id!==id);clearCut();
 }
 if(audioSource?.id===id){audioSource=null;showAudioOptions();}
 paintJoin();saveDraft(true);void refreshRecent();
}
async function removeRecentEntry(item,button){
 if(!confirm(t('Eltávolítod ezt a bejegyzést az előzményekből?')))return;
 button.disabled=true;
 try{
  await api('recent-remove',{id:item.id});
  for(const card of current)card.forgetFailed(item.id);
  saveDraft(true);
  await refreshRecent();
  $('recentNotice').textContent=t('A bejegyzés kikerült az előzményekből.');
 }catch(error){$('recentNotice').textContent=t(error.message);}
 finally{button.disabled=false;}
}
async function refreshRecent(){
 const version=++recentVersion;
 try{
  const {items}=await api('recent');
  if(version!==recentVersion)return;
  joinItems=items.filter(item=>item.state==='done'&&item.filename);
  for(const item of joinItems)clipReviews.set(item.id,item.review);
  paintJoin();
  $('recentItems').replaceChildren(...items.map(item=>{
   const row=element('article');
   const name=item.filename||item.recipe.kind.toUpperCase();
   const state={done:'A próba elkészült.',waiting:'Sorban áll vagy készül a ComfyUI-ban.',error:'A próba hibával végződött.',cancelled:'A próba leállt.'};
   const date=new Intl.DateTimeFormat(document.documentElement.lang,{dateStyle:'short',timeStyle:'short'}).format(item.created);
   row.append(element('strong',name));
   const model=clipModelLabel(item.recipe);
   if(item.filename&&model){
    const tag=element('span',model);tag.className='clip-model';row.append(tag);
   }
   row.append(element('span',date+' · '+t(state[item.state]||state.waiting)));
   if(item.state==='done'){
    const timing=trialTimingText(item.timing);
    if(timing)row.append(element('span',timing));
    const marks=reviewMarks(item.review);
    if(marks)row.append(element('strong',marks));
    if(item.review?.note){const note=element('p',item.review.note);note.className='clip-note';row.append(note);}
    const open=element('button',t('Megnézem'));
    open.type='button';open.onclick=()=>openRecent(item);row.append(open);
   }else if(!item.filename&&['cancelled','error'].includes(item.state)){
    const remove=element('button',t('Eltávolítás az előzményekből'));
    remove.type='button';remove.onclick=()=>void removeRecentEntry(item,remove);row.append(remove);
   }
   return row;
  }));
  recentStatus.textContent=items.length?'':t('Még nincs elmentett próba.');
 }catch(error){if(version===recentVersion)recentStatus.textContent=t(error.message);}
}
const clipReviewFields=['clipStar','clipCrown','clipRating','clipNote','saveClipReview'];
let savingReview=false;
$('saveClipReview').onclick=async()=>{
 if(!selectedRecent||savingReview)return;
 const item=selectedRecent,id=item.id;
 savingReview=true;
 for(const field of clipReviewFields)$(field).disabled=true;
 $('clipReviewStatus').textContent='';
 try{
  const {review}=await api('clip-review',{id,starred:$('clipStar').checked,crowned:$('clipCrown').checked,
   rating:Number($('clipRating').value),note:$('clipNote').value});
  item.review=review;clipReviews.set(id,review);
  const listed=joinItems.find(clip=>clip.id===id);
  if(listed)listed.review=review;
  paintJoin();
  if(selectedRecent===item)$('clipReviewStatus').textContent=t('Az értékelés mentve.');
  void refreshRecent();
 }catch(error){if(selectedRecent===item)$('clipReviewStatus').textContent=t(error.message);}
 finally{
  savingReview=false;
  for(const field of clipReviewFields)$(field).disabled=false;
 }
};
function openRecent(item,focusReview=false){
 selectedRecent=item;
 const review=clipReviews.has(item.id)?clipReviews.get(item.id):item.review;
 $('clipStar').checked=!!review?.starred;$('clipCrown').checked=!!review?.crowned;
 $('clipRating').value=String(review?.rating||0);$('clipNote').value=review?.note||'';
 $('clipReviewStatus').textContent='';$('clipReview').open=focusReview;
 $('recentTitle').textContent=item.filename||t('Mentett próba');
 $('recentModel').textContent=clipModelLabel(item.recipe);
 $('recentModel').hidden=!$('recentModel').textContent;
 const timing=$('recentTiming');
 timing.textContent=trialTimingText(item.timing);
 timing.hidden=!timing.textContent;
 $('recentRecipe').textContent=JSON.stringify(item.recipe,null,2);
 $('recentSource').hidden=!item.hasStartingImage;
 if(item.hasStartingImage)$('recentSource').href='/api/starting-image?id='+encodeURIComponent(item.id);
 else $('recentSource').removeAttribute('href');
 recentVideo.src='/api/video?id='+encodeURIComponent(item.id);updateRecentPlayer();
 $('recentDialogStatus').textContent=item.audioApplied?t('A próba hangátvezetéssel elkészült.'):item.audioWarning?t('A próba elkészült. A kiválasztott hangot nem sikerült átvezetni.'):'';
 if(!recentDialog.open)recentDialog.showModal();
 if(focusReview)$('clipStar').focus();
}
$('recent').addEventListener('toggle',()=>{if($('recent').open)void refreshRecent();});
$('recentRefresh').onclick=()=>void refreshRecent();
$('recentClose').onclick=()=>recentDialog.close();
recentDialog.addEventListener('cancel',event=>{if($('recentContinue').disabled||$('recentFrame').disabled)event.preventDefault();});
recentDialog.addEventListener('close',()=>{recentVideo.pause();recentVideo.removeAttribute('src');recentVideo.load();});
async function continueRecent(useCurrentFrame){
 if(!selectedRecent)return;
 $('recentContinue').disabled=$('recentFrame').disabled=$('recentClose').disabled=true;
 try{await continueFrom(recentVideo,selectedRecent.recipe,useCurrentFrame,selectedRecent.id);recentDialog.close();$('direction').focus();}
 catch(error){$('recentDialogStatus').textContent=t(error.message);}
 finally{$('recentContinue').disabled=$('recentFrame').disabled=$('recentClose').disabled=false;}
}
$('recentContinue').onclick=()=>void continueRecent(false);
$('recentFrame').onclick=()=>void continueRecent(true);
$('recentSuggestFrame').onclick=()=>{
 const item=selectedRecent;
 if(item)void suggestStartingFrame(recentVideo,({image,time,markedTime})=>{
  applyContinuation(image,item.recipe,time,markedTime,item.id);
  return ()=>{recentDialog.close();$('direction').focus();};
 });
};
let recyclingRecent=false;
$('recentRecycle').onclick=async()=>{
 const item=selectedRecent,status=$('recentDialogStatus');
 if(!item||recyclingRecent||savingReview||!confirmRecycle(item,status))return;
 recyclingRecent=true;
 const controls=['recentRecycle','recentClose','recentContinue','recentFrame','recentSuggestFrame','recentReveal','saveClipReview'];
 for(const id of controls)$(id).disabled=true;
 const restores=[releaseVideo(recentVideo),...current.map(card=>card.releaseResult(item.id))];
 try{
  await api('result-file',{id:item.id,action:'recycle',confirmed:true});
  recentDialog.close();
  removeRecycledClip(item.id);
  $('recentNotice').textContent=t('A videó a Windows Lomtárába került.');
 }catch(error){
  for(const resume of restores)resume?.();
  status.textContent=t(error.message);
 }finally{
  recyclingRecent=false;
  for(const id of controls)$(id).disabled=false;
 }
};
$('recentReveal').onclick=async()=>{
 if(!selectedRecent)return;
 try{await api('result-file',{id:selectedRecent.id,action:'reveal'});$('recentDialogStatus').textContent=t('A fájl kijelölve az Explorerben.');}
 catch(error){$('recentDialogStatus').textContent=t(error.message);}
};
$('newProject').onclick=()=>{
 if(batchStarting||joining||cutBusy||current.some(item=>item.busy())){
  report('Az új projekt előtt várd meg, amíg az aktuális művelet befejeződik.');return;
 }
 const hasWork=source||selectedPreserve().length||previousPrompt||current.length||joinOrder.length||joinedFilename||
  $('direction').value.trim()||$('keep').value.trim()||Object.keys(recipe).length;
 if(hasWork&&!confirm(t('Új projekt indul, és a jelenlegi munkalap kiürül. A mentett videók az előzményekben maradnak. Folytatod?')))return;
 ++session;++imageVersion;
 for(const item of current)item.dispose();
 current=[];source=sourceLabel='';recipe={};audioSource=null;
 $('image').removeAttribute('src');$('image').hidden=true;
 $('imageFile').value='';$('recipe').value='';
 const label=blankImageLabel.cloneNode(true);
 localize(label);$('imageLabel').replaceWith(label);
 for(const id of ['keep','direction','recipeStatus','feedback','choiceStatus','joinStatus','joinDarkenStart']){
  const field=$(id);
  if('value' in field)field.value='';else field.textContent='';
 }
 showPreviousPrompt('');setPreserve([]);setContinuation(false);
 $('audioMode').value='background';showAudioOptions();
 $('takes').replaceChildren();$('comparison').hidden=$('preferences').hidden=true;
 joinOrder=[];
 $('joinFade').value=$('joinDarken').value='0';
 clearCut();showJoinedFile('');paintJoin();
 $('joinClips').open=$('recent').open=false;
 updateBatchButton();saveDraft(true);
 report('Az új projekt készen áll.');$('direction').focus();
};
function restorePromptFields(){
 $('keep').value=promptBackup?.keep||'';
 $('direction').value=promptBackup?.direction||'';
 showPreviousPrompt(promptBackup?.previousPrompt);
}
async function restoreDraft(){
 let syncPromptBackup=false;
 const main=document.querySelector('main');
 main.inert=true;
 report('Munka visszaállítása…');
 try{
  const {draft}=await api('draft');
  syncPromptBackup=promptBackup?.editedAt>(draft?.editedAt||0);
  if(draft?.version===1&&!syncPromptBackup){
   promptBackup={keep:draft.keep,direction:draft.direction,previousPrompt:draft.previousPrompt,editedAt:draft.editedAt||0};
  }
  restorePromptFields();
  if(draft?.version!==1){
   report(promptBackup?.direction?'A beírt prompt visszaállt.':'');
   return;
  }
  if(draft.backend)$('backend').value=draft.backend;
  recipe=draft.recipe||{};
  setPreserve(draft.preserveTags);
  setContinuation(draft.continuing===true);
  joinOrder=Array.isArray(draft.joinOrder)?draft.joinOrder.slice(0,12):[];
  paintJoin();
  if(['0','1','2','3'].includes(draft.joinFade))$('joinFade').value=draft.joinFade;
  if(['0','1','2','3','custom'].includes(draft.joinDarken))$('joinDarken').value=draft.joinDarken;
  if(typeof draft.joinDarkenStart==='string')$('joinDarkenStart').value=draft.joinDarkenStart;
  paintJoin();
  if(draft.joinedFilename)showJoinedFile(draft.joinedFilename);
  audioSource=draft.audioSource||null;
  $('audioMode').value=['background','full','off'].includes(draft.audioMode)?draft.audioMode:'background';
  showAudioOptions();
  if(draft.source)applySource(draft.source,draft.continuing?t('Innen indul a következő snitt.'):draft.sourceLabel);
  if(draft.takes.length){
   showPlans(draft.takes);
   if(draft.showTakes===false){$('comparison').hidden=true;$('preferences').hidden=true;}
  }
  report('Az előző munkamenet visszaállt.');
 }catch{
  restorePromptFields();
  report(promptBackup?.direction?'A beírt prompt visszaállt.':'');
  $('draftStatus').textContent=t('A munkamenetet nem sikerült visszaállítani.');
 }finally{
  draftReady=true;main.inert=false;
  if(syncPromptBackup)saveDraft(true);
 }
}
for(const event of ['input','change']){
 document.querySelector('main').addEventListener(event,event=>{
  if(event.target.matches('#keep,#direction,#backend,#preserveDetails input,#takes input,#takes textarea,#takes select'))saveDraft(event.type==='change');
 });
}
$('saveOutputFolder').onclick=async()=>{
 const button=$('saveOutputFolder');
 button.disabled=true;
 try{
  const {outputRoot}=await api('settings',{folder:$('outputFolder').value});
  $('outputFolder').value=outputRoot;$('outputStatus').textContent=t('A kimeneti mappa mentve.');
 }catch(error){$('outputStatus').textContent=t(error.message);}
 finally{button.disabled=false;}
};
$('quitCompanion').onclick=async()=>{
 if(batchStarting||joining||cutBusy||current.some(item=>item.busy())){
  $('outputStatus').textContent=t('Várd meg, amíg az aktuális művelet befejeződik.');return;
 }
 saveDraft(true);
 await draftWrites;
 try{
  await api('quit',{});
  $('outputStatus').textContent=t('Az Alkotótárs leállt. Ezt a lapot bezárhatod.');
  $('quitCompanion').disabled=true;
 }catch(error){$('outputStatus').textContent=t(error.message);}
};
renderMemory();
await restoreDraft();
try{
 const {outputRoot}=await api('settings');
 $('outputFolder').value=outputRoot||'';
 if(!outputRoot)$('engineSetup').open=true;
}catch(error){$('outputStatus').textContent=t(error.message);}
document.documentElement.dataset.importReady='true';
