export function bindPlayer(video,controls,{translate=t=>t,onError=()=>{}}={}){
 const toggle=controls.querySelector('button'),seek=controls.querySelector('input'),time=controls.querySelector('output');
 const screen=video.closest('.screen');
 const clock=value=>{
  const seconds=Math.max(0,Math.floor(value||0));
  return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
 };
 function update(){
  const available=!video.hidden&&video.hasAttribute('src');
  controls.hidden=!available;
  if(screen){
   if(!available||!video.videoWidth||!video.videoHeight)delete screen.dataset.orientation;
   else screen.dataset.orientation=video.videoWidth===video.videoHeight?'square':video.videoWidth<video.videoHeight?'portrait':'landscape';
  }
  const duration=Number.isFinite(video.duration)?video.duration:0;
  toggle.disabled=!available||!duration;
  toggle.textContent=translate(video.paused?'Lejátszás':'Szünet');
  seek.disabled=!duration;
  seek.max=String(duration||1);
  if(!seek.matches(':active'))seek.value=String(video.currentTime||0);
  time.textContent=clock(video.currentTime)+' / '+clock(duration);
 }
 video.controls=true;
 toggle.onclick=async()=>{
  try{
   if(video.paused)await video.play();
   else video.pause();
  }catch{onError(translate('A videó lejátszása nem indítható.'));}
 };
 seek.oninput=()=>{if(Number.isFinite(video.duration))video.currentTime=Number(seek.value);};
 for(const event of ['loadedmetadata','durationchange','emptied','play','pause','timeupdate','ended','error'])video.addEventListener(event,update);
 update();
 return update;
}
