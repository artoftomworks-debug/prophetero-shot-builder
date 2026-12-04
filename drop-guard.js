// Installed before modules load to keep a dropped file from replacing the app.
for(const type of ['dragover','drop'])document.addEventListener(type,event=>{
 const transfer=event.dataTransfer;
 if(!transfer||(!transfer.files.length&&!Array.from(transfer.types).includes('Files')))return;
 event.preventDefault();
 if(type==='drop'&&!document.documentElement.dataset.importReady){
  const status=document.getElementById('status');
  if(status)status.textContent='A felület még nem áll készen. Frissítsd az oldalt az F5 billentyűvel.';
 }
},{capture:true});
