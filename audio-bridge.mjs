import {execFile} from 'node:child_process';
import {readdir,rename,unlink} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {promisify} from 'node:util';

const exec=promisify(execFile);
const toolOptions={windowsHide:true,timeout:60000,maxBuffer:1024*1024};

export async function findFFmpeg(outputRoot){
 if(process.env.PROPHETERO_FFMPEG)return process.env.PROPHETERO_FFMPEG;
 const comfy=path.dirname(outputRoot);
 const roots=[path.join(comfy,'venv'),path.join(path.dirname(comfy),'python_embeded')];
 for(const root of roots){
  const binaries=path.join(root,'Lib','site-packages','imageio_ffmpeg','binaries');
  const files=await readdir(binaries).catch(()=>[]);
  const bundled=files.find(name=>/^ffmpeg-win-.*\.exe$/i.test(name));
  if(bundled)return path.join(binaries,bundled);
 }
 try{await exec('ffmpeg',['-version'],toolOptions);return 'ffmpeg';}
 catch{return null;}
}

export async function inspectClip(ffmpeg,next){
 const probe=await exec(ffmpeg,['-nostdin','-hide_banner','-i',next,'-map','0:v:0','-t','0','-f','null','-'],toolOptions);
 const inputInfo=probe.stderr.split('Stream mapping:')[0];
 const clock=/Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(inputInfo);
 if(!clock)throw Error('A következő snitt hossza nem olvasható.');
 const length=Number(clock[1])*3600+Number(clock[2])*60+Number(clock[3]);
 if(!Number.isFinite(length)||length<=0)throw Error('A következő snitt hossza nem olvasható.');
 const hasAudio=/Stream #0:[^\r\n]+Audio:/.test(inputInfo);
 const size=/Stream #0:[^\r\n]+Video:[^\r\n]*?\b(\d{2,5})x(\d{2,5})\b/.exec(inputInfo);
 if(!size)throw Error('A klip képmérete nem olvasható.');
 return {length,hasAudio,width:Number(size[1]),height:Number(size[2])};
}

export async function bridgeAudio(ffmpeg,previous,next,target,{mode,position}){
 const duration=Math.min(mode==='background'?2:1,position);
 if(duration<0.15)throw Error('A kiválasztott pont előtt túl rövid a hangrészlet.');
 const tailStart=position-duration;
 const fadeStart=duration*0.2,fadeLength=duration-fadeStart;
 const {length,hasAudio:hasNewAudio}=await inspectClip(ffmpeg,next);
 const pad=',apad=whole_dur='+length+',atrim=duration='+length+'[out]';
 const source='[0:a:0]atrim=duration='+duration+',asetpts=PTS-STARTPTS,afade=t=in:d=0.035,afade=t=out:st='+fadeStart+':d='+fadeLength;
 const filter=hasNewAudio
  ?source+'[tail];[1:a:0]afade=t=in:d='+duration+'[new];[new][tail]amix=inputs=2:duration=first:normalize=0'+pad
  :source+pad;
 const temp=target+'.'+randomUUID()+'.mp4';
 try{
  await exec(ffmpeg,['-nostdin','-hide_banner','-loglevel','error','-ss',String(tailStart),'-i',previous,'-i',next,
   '-filter_complex',filter,'-map','1:v:0','-map','[out]','-c:v','copy','-c:a','aac',
   '-t',String(length),'-movflags','+faststart',temp],toolOptions);
  await rename(temp,target);
 }finally{await unlink(temp).catch(()=>{});}
}
