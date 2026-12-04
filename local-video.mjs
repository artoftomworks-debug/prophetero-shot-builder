import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';
import {pipeline} from 'node:stream/promises';

export async function playLocalFile(target,res,range){
 const {size}=await stat(target);
 const headers={'Content-Type':'video/mp4','Accept-Ranges':'bytes','Content-Length':size};
 const match=range&&/^bytes=(\d*)-(\d*)$/.exec(range);
 let start=0,end=size-1;
 if(match&&(match[1]||match[2])){
  if(match[1]){start=Number(match[1]);if(match[2])end=Math.min(end,Number(match[2]));}
  else start=Math.max(0,size-Number(match[2]));
  if(Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start<=end&&start<size){
   res.writeHead(206,{...headers,'Content-Range':'bytes '+start+'-'+end+'/'+size,'Content-Length':end-start+1});
  }else{res.writeHead(416,{'Content-Range':'bytes */'+size});res.end();return;}
 }else res.writeHead(200,headers);
 await pipeline(createReadStream(target,match&&(match[1]||match[2])?{start,end}:undefined),res).catch(error=>{if(error.code!=='ERR_STREAM_PREMATURE_CLOSE')throw error;});
}
