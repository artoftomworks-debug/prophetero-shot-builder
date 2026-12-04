function bounds(frame,region){
 const {width,height}=frame;
 const {x,y,w,h}=region||{x:.18,y:.12,w:.64,h:.76};
 return {left:Math.max(1,Math.floor(x*width)),top:Math.max(1,Math.floor(y*height)),
  right:Math.min(width-1,Math.ceil((x+w)*width)),bottom:Math.min(height-1,Math.ceil((y+h)*height))};
}
function detail(frame,region){
 const {left,top,right,bottom}=bounds(frame,region),{width,pixels}=frame;
 let edges=0,detail=0,clipped=0,count=0;
 for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
  const i=y*width+x,p=pixels[i];
  const gradient=Math.abs(pixels[i-1]-pixels[i+1])+Math.abs(pixels[i-width]-pixels[i+width]);
  if(gradient>=14){
   edges++;
   detail+=Math.min(96,Math.abs(4*p-pixels[i-1]-pixels[i+1]-pixels[i-width]-pixels[i+width]));
  }
  if(p<12||p>243)clipped++;
  count++;
 }
 return count?detail/count+5*edges/count-8*clipped/count:0;
}
function difference(a,b,region){
 if(!b)return 0;
 const {left,top,right,bottom}=bounds(a,region);
 let sum=0,count=0;
 for(let y=top;y<bottom;y+=2)for(let x=left;x<right;x+=2){
  const i=y*a.width+x;
  sum+=Math.abs(a.pixels[i]-b.pixels[i]);count++;
 }
 return count?sum/count:0;
}

export function rankFrames(frames,region){
 const original=frames.at(-1);
 let best=original,top=-Infinity;
 if(!original)return null;
 const scores=frames.map((frame,i)=>{
  const neighbors=[frames[i-1],frames[i+1]].filter(Boolean);
  const movement=neighbors.length?Math.min(...neighbors.map(other=>difference(frame,other,region))):0;
  return detail(frame,region)-.14*movement-.8*(original.time-frame.time);
 });
 scores.forEach((score,i)=>{if(score>=top){best=frames[i];top=score;}});
 const baseline=scores.at(-1);
 return top-baseline>=Math.max(.7,Math.abs(baseline)*.12)?best:original;
}

export function frameCanvas(video,maxSize,region){
 const {videoWidth:w,videoHeight:h}=video;
 const crop=region||{x:0,y:0,w:1,h:1};
 const width=w*crop.w,height=h*crop.h;
 const canvas=document.createElement('canvas'),scale=Math.min(1,maxSize/Math.max(width,height));
 canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
 canvas.getContext('2d').drawImage(video,crop.x*w,crop.y*h,width,height,0,0,canvas.width,canvas.height);
 return canvas;
}
function sampleFrame(video,time){
 const canvas=frameCanvas(video,192),{width,height}=canvas;
 const rgba=canvas.getContext('2d').getImageData(0,0,width,height).data;
 const pixels=new Uint8Array(width*height);
 for(let i=0;i<pixels.length;i++)pixels[i]=(rgba[4*i]*54+rgba[4*i+1]*183+rgba[4*i+2]*19)>>8;
 return {width,height,pixels,time};
}
function regionAround(x,y,w,h){
 return {x:Math.min(1-w,Math.max(0,x-w/2)),y:Math.min(1-h,Math.max(0,y-h/2)),w,h};
}
async function detectRegion(video){
 if(typeof globalThis.FaceDetector!=='function')return null;
 const canvas=frameCanvas(video,480);
 try{
  const faces=await new globalThis.FaceDetector({fastMode:true,maxDetectedFaces:3}).detect(canvas);
  const box=faces.map(face=>face.boundingBox).sort((a,b)=>b.width*b.height-a.width*a.height)[0];
  if(box)return regionAround((box.x+box.width/2)/canvas.width,(box.y+box.height/2)/canvas.height,
   Math.min(.95,1.3*box.width/canvas.width),Math.min(.95,1.3*box.height/canvas.height));
 }catch{}
 return null;
}

export function createFramePicker({t,videoEvent}){
 const $=id=>document.getElementById(id);
 const dialog=$('frameDialog'),status=$('frameStatus'),choices=$('frameChoices');
 const originalButton=$('useOriginalFrame'),suggestedButton=$('useSuggestedFrame');
 let scan;
 function dispose(){
  if(!scan)return;
  scan.controller.abort();scan.video.removeAttribute('src');scan.video.load();scan=null;
  for(const id of ['frameOriginal','frameSuggested','frameOriginalDetail','frameSuggestedDetail'])$(id).removeAttribute('src');
 }
 $('frameClose').onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>{if(!dialog.open)dispose();});
 async function seek(state,time){
  const {video,controller:{signal}}=state;
  signal.throwIfAborted();
  if(Math.abs(video.currentTime-time)>.001){
   const done=videoEvent(video,'seeked',10000,signal);
   video.currentTime=time;await done;
  }
  if(video.readyState<2)await videoEvent(video,'loadeddata',10000,signal);
 }
 async function paint(state){
  state.updating=true;originalButton.disabled=suggestedButton.disabled=true;
  status.textContent=t('Képkockák összehasonlítása…');
  try{
   const original=state.frames.at(-1),suggestion=rankFrames(state.frames,state.region);
   const box=$('frameRegionBox');
   box.hidden=!state.region;
   if(state.region){
    const {x,y,w,h}=state.region;
    Object.assign(box.style,{left:x*100+'%',top:y*100+'%',width:w*100+'%',height:h*100+'%'});
   }
   for(const [suffix,choice] of [['Original',original],['Suggested',suggestion]]){
    await seek(state,choice.time);
    if(state!==scan||!dialog.open)return;
    choice.image=frameCanvas(state.video,2048).toDataURL('image/jpeg',.93);
    $('frame'+suffix).src=choice.image;
    $('frame'+suffix+'Time').textContent=new Intl.NumberFormat(document.documentElement.lang,{maximumFractionDigits:2}).format(choice.time)+' s';
    const detail=$('frame'+suffix+'Detail');
    detail.hidden=!state.region;
    if(state.region)detail.src=frameCanvas(state.video,512,state.region).toDataURL('image/jpeg',.9);
   }
   state.suggestion=suggestion;
   choices.hidden=$('frameHelp').hidden=false;
   originalButton.disabled=suggestedButton.disabled=false;
   status.textContent=t(suggestion===original?'A vizsgált képkockák között a kiválasztott maradt a legjobb.':'Találtam egy korábbi, élesebb képkockát.');
  }finally{state.updating=false;}
 }
 $('frameRegionPicker').onclick=async event=>{
  const state=scan;
  if(!state||state.updating||!state.suggestion)return;
  const box=$('frameOriginal').getBoundingClientRect();
  state.region=regionAround((event.clientX-box.left)/box.width,(event.clientY-box.top)/box.height,.3,.38);
  try{await paint(state);}
  catch(error){if(state===scan&&dialog.open)status.textContent=t(error.message);}
 };
 function use(suggested){
  if(!scan||scan.updating)return;
  const choice=suggested?scan.suggestion:scan.frames.at(-1);
  if(!choice?.image)return;
  try{
   const afterClose=scan.apply({...choice,markedTime:scan.markedTime});
   dialog.close();dispose();afterClose?.();
  }catch(error){status.textContent=t(error.message);}
 }
 originalButton.onclick=()=>use(false);
 suggestedButton.onclick=()=>use(true);
 return async function suggest(sourceVideo,apply){
  if(dialog.open)return;
  dispose();sourceVideo.pause();
  const video=document.createElement('video');video.muted=true;video.preload='auto';
  const state={video,apply,controller:new AbortController(),frames:[]};
  scan=state;
  choices.hidden=$('frameHelp').hidden=true;
  status.textContent=t('Képkockák összehasonlítása…');dialog.showModal();
  try{
   video.src=sourceVideo.currentSrc||sourceVideo.src;
   if(video.readyState<1)await videoEvent(video,'loadedmetadata',10000,state.controller.signal);
   if(!Number.isFinite(video.duration)||video.duration<=0)throw Error(t('A videó képkockája nem olvasható.'));
   const time=Math.max(0,Math.min(sourceVideo.currentTime,video.duration-.01));
   state.markedTime=time;
   const from=Math.max(0,time-1.6),count=Math.max(1,Math.ceil((time-from)*8));
   for(let i=0;i<=count;i++){
    const timestamp=i===count?time:from+(time-from)*i/count;
    if(state.frames.at(-1)?.time===timestamp)continue;
    await seek(state,timestamp);
    state.frames.push(sampleFrame(video,timestamp));
   }
   state.region=await detectRegion(video);
   if(state===scan&&dialog.open)await paint(state);
  }catch(error){if(state===scan&&dialog.open)status.textContent=t(error.message);}
 };
}
