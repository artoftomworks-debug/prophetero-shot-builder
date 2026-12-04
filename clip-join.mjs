import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdir,realpath,rename,stat,unlink} from 'node:fs/promises';
import path from 'node:path';
import {promisify} from 'node:util';
import {inspectClip} from './audio-bridge.mjs';

const exec=promisify(execFile);
export const cutLimit=24;
const fps=24;
const frameCount=clip=>Math.max(1,Math.round(clip.length*fps));
const filenamePattern=/^Osszefuzott_\d{8}-\d{6}_[a-f0-9]{8}\.mp4$/;

export function joinedFilename(){
 const stamp=new Date().toISOString().slice(0,19).replaceAll(':','').replaceAll('-','').replace('T','-');
 return 'Osszefuzott_'+stamp+'_'+randomUUID().slice(0,8)+'.mp4';
}
export async function joinedFile(root,filename,{create=false}={}){
 if(!filenamePattern.test(filename))throw Error('A videó nem található.');
 const base=await realpath(root);
 const folder=path.join(base,'ArtofTomworks','Alkototars_Exportok');
 if(create)await mkdir(folder,{recursive:true});
 if(path.relative(base,await realpath(folder)).toLowerCase()!==path.relative(base,folder).toLowerCase())
  throw Error('Az exportmappa nem érhető el.');
 const target=path.join(folder,filename);
 if(create)return target;
 if(path.relative(folder,await realpath(target)).toLowerCase()!==filename.toLowerCase()||!(await stat(target)).isFile())
  throw Error('A videó nem található.');
 return target;
}
export async function joinClips(ffmpeg,inputs,target,{fadeSeconds=0,darkenSeconds=0,darkenStart=null,trims=[],scaleLimit}={}){
 const clips=await Promise.all(inputs.map(file=>inspectClip(ffmpeg,file)));
 const first=clips[0];
 const scale=scaleLimit?Math.min(1,scaleLimit/Math.max(first.width,first.height)):1;
 const width=Math.max(2,Math.ceil(first.width*scale/2)*2),height=Math.max(2,Math.ceil(first.height*scale/2)*2);
 const spans=clips.map((clip,i)=>{
  const {head=0,tail=0}=trims[i]||{};
  return {head,end:frameCount(clip)-tail};
 });
 if(spans.some(({head,end})=>end<=head))throw Object.assign(Error('Minden klipből maradjon legalább egy képkocka.'),{code:'CUT_RANGE'});
 const counts=spans.map(({head,end})=>end-head);
 const frames=counts.reduce((sum,count)=>sum+count,0);
 const total=frames/fps;
 const last=frames-1;
 const start=darkenStart===null?Math.max(0,last-darkenSeconds*fps):Math.round(darkenStart*fps);
 if(darkenStart!==null&&start>=last)throw Object.assign(Error('Az elsötétítést az utolsó képkocka elé állítsd.'),{code:'DARKEN_START'});
 const darken=(darkenSeconds>0||darkenStart!==null)&&start<last;
 const filters=clips.flatMap(({hasAudio},i)=>{
  const {head,end}=spans[i];
  const video='['+i+':v:0]setpts=PTS-STARTPTS,scale='+width+':'+height+
   ':force_original_aspect_ratio=decrease:force_divisible_by=2,pad='+width+':'+height+':(ow-iw)/2:(oh-ih)/2,setsar=1,fps='+fps+',tpad=stop_mode=clone:stop=-1,trim=start_frame='+head+':end_frame='+end+',setpts=PTS-STARTPTS,format=yuv420p[v'+i+']';
  const audio=hasAudio?'['+i+':a:0]aformat=sample_rates=48000:channel_layouts=stereo,asetpts=PTS-STARTPTS,apad,atrim=start='+(head/fps)+',asetpts=PTS-STARTPTS':
   'anullsrc=r=48000:cl=stereo';
  return [video,audio+',atrim=duration='+(counts[i]/fps)+'[a'+i+']'];
 });
 const fade=Math.min(fadeSeconds,total);
 filters.push(clips.map((_,i)=>'[v'+i+'][a'+i+']').join('')+'concat=n='+clips.length+':v=1:a=1'+(darken?'[picture]':'[v]')+(fade?'[joined]':'[a]'));
 if(darken)filters.push('[picture]fps='+fps+',fade=t=out:s='+start+':n='+(last-start)+'[v]');
 if(fade)filters.push('[joined]afade=t=out:st='+(total-fade)+':d='+fade+'[a]');
 const temp=target+'.'+randomUUID()+'.mp4';
 try{
  await exec(ffmpeg,['-nostdin','-hide_banner','-loglevel','error',...inputs.flatMap(file=>['-i',file]),
   '-filter_complex',filters.join(';'),'-map','[v]','-map','[a]','-c:v','libx264','-preset','veryfast','-crf','19',
   '-c:a','aac','-b:a','192k','-movflags','+faststart',temp],{windowsHide:true,timeout:600000,maxBuffer:1024*1024});
  await rename(temp,target);
 }finally{await unlink(temp).catch(()=>{});}
}

async function sampleCut(ffmpeg,file,first,last){
 const {stdout}=await exec(ffmpeg,['-nostdin','-v','error','-i',file,'-an','-vf',
  'setpts=PTS-STARTPTS,fps='+fps+',tpad=stop_mode=clone:stop=-1,trim=start_frame='+first+
  ':end_frame='+last+',scale=32:24:force_original_aspect_ratio=decrease,pad=32:24:(ow-iw)/2:(oh-ih)/2,format=gray',
  '-pix_fmt','gray','-f','rawvideo','-'],{windowsHide:true,timeout:30000,maxBuffer:256*1024,encoding:'buffer'});
 const frames=[];
 for(let i=0;i+768<=stdout.length;i+=768)frames.push(stdout.subarray(i,i+768));
 return frames;
}

export async function inspectCut(ffmpeg,inputs){
 const counts=(await Promise.all(inputs.map(file=>inspectClip(ffmpeg,file)))).map(frameCount);
 const [left,right]=await Promise.all([
  sampleCut(ffmpeg,inputs[0],Math.max(0,counts[0]-cutLimit-2),counts[0]),
  sampleCut(ffmpeg,inputs[1],0,Math.min(counts[1],cutLimit+2))
 ]);
 if(!left.length||!right.length)throw Error('A vágás képkockái nem olvashatók.');
 let best={left:0,right:0},score=Infinity,original=Infinity;
 for(let a=0;a<Math.min(left.length,cutLimit+1);a++)for(let b=0;b<Math.min(right.length,cutLimit+1);b++){
  const end=left.length-1-a,one=left[end],two=right[b];
  const before=left[Math.max(0,end-1)],after=right[Math.min(right.length-1,b+1)];
  let error=0;
  for(let i=0;i<one.length;i++){
   error+=Math.abs(one[i]-two[i])+0.35*Math.abs((one[i]-before[i])-(after[i]-two[i]));
  }
  const candidate=error/one.length+0.25*(a+b);
  if(a===0&&b===0)original=candidate;
  if(candidate<score){score=candidate;best={left:a,right:b};}
 }
 return original-score>=0.5?best:{left:0,right:0};
}

export async function previewCut(ffmpeg,inputs,target,{left,right}){
 const [first,second]=(await Promise.all(inputs.map(file=>inspectClip(ffmpeg,file)))).map(frameCount);
 const trims=[{head:Math.max(0,first-left-18),tail:left},
  {head:right,tail:Math.max(0,second-right-18)}];
 await joinClips(ffmpeg,inputs,target,{trims,scaleLimit:480});
}
