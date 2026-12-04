function carriesFiles(event){
 return Array.from(event.dataTransfer?.types||[]).includes('Files');
}

export function preventFileNavigation(root){
 for(const type of ['dragover','drop'])root.addEventListener(type,event=>{
  if(carriesFiles(event))event.preventDefault();
 });
}

// One loader and one validation path for clicking and dropping.
export function bindFileDrop(zone,input,load,{onError=()=>{},enabled=()=>!input.disabled}={}){
 function accept(files){
  if(!enabled()||!files?.length)return;
  if(files.length!==1){onError('Egyszerre egy fájlt adj meg.');return;}
  return load(files[0]);
 }
 input.onchange=()=>{
  const files=Array.from(input.files||[]);
  input.value='';
  return accept(files);
 };
 zone.addEventListener('dragover',event=>{
  if(!carriesFiles(event))return;
  event.preventDefault();
  const canDrop=enabled();
  event.dataTransfer.dropEffect=canDrop?'copy':'none';
  zone.classList.toggle('fileDragOver',canDrop);
 });
 zone.addEventListener('dragleave',event=>{
  if(!event.relatedTarget||!zone.contains(event.relatedTarget))zone.classList.remove('fileDragOver');
 });
 zone.addEventListener('drop',event=>{
  zone.classList.remove('fileDragOver');
  if(!carriesFiles(event)&&!event.dataTransfer?.files?.length)return;
  event.preventDefault();
  event.stopPropagation();
  return accept(event.dataTransfer.files);
 });
}
