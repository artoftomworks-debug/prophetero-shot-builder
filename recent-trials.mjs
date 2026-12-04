import {readFile} from 'node:fs/promises';
import {atomicJSON} from './engine/storage.mjs';
import {backendURL} from './engine/vendor/render-workflow.mjs';

export const hasReview=review=>!!(review?.starred||review?.crowned||review?.rating||review?.note);
const keepTrials=rows=>rows.filter((row,i)=>i<30||hasReview(row.review));

export function createRecentTrials(file){
 let rows=[],loaded,serial=Promise.resolve();
 async function load(){
  loaded??=(async()=>{
   if(!file)return;
   try{
    const data=JSON.parse(await readFile(file,'utf8'));
    if(!Array.isArray(data))throw Error('Érvénytelen próbanapló.');
    rows=keepTrials(data.filter(row=>{
     try{return /^[a-f0-9-]{36}$/i.test(row.id)&&backendURL(row.backend)&&row.recipe&&Number.isFinite(row.created);}
     catch{return false;}
    }));
   }catch(error){if(error.code!=='ENOENT')throw error;}
  })();
  return loaded;
 }
 function mutate(fn){
  const next=serial.catch(()=>{}).then(async()=>{
   await load();
   const updated=fn(rows);
   if(file)await atomicJSON(file,updated);
   rows=updated;
  });
  serial=next;
  return next;
 }
 return {
  async list(){await load();return rows;},
  async get(id){await load();return rows.find(row=>row.id===id);},
  put(row){return mutate(old=>keepTrials([row,...old.filter(item=>item.id!==row.id)]));},
  review(id,review){return mutate(old=>{
   if(!old.some(row=>row.id===id&&row.result?.state==='done'))throw Error('Csak elkészült snittet értékelhetsz.');
   return keepTrials(old.map(row=>row.id===id?{...row,review}:row));
  });},
  finish(id,result){return mutate(old=>old.map(row=>row.id===id?{...row,result}:row));},
  remove(id){return mutate(old=>old.filter(row=>row.id!==id));}
 };
}
