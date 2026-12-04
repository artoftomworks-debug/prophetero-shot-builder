import {realpath,stat} from 'node:fs/promises';
import {spawn,execFile} from 'node:child_process';
import path from 'node:path';
import {promisify} from 'node:util';

const exec=promisify(execFile);
const allowedFolder=/^ArtofTomworks\/(H3|LTX)_CineDirector$/i;
const allowedFile=/^Hub_(?:(H3)_(?:[a-z0-9_-]{1,64}_)?|(LTX)_)?[a-f0-9]{8}_\d+_(?:hangatvezetes)?\.mp4$/i;

export async function resolveTrialFile(root,result){
 const folder=String(result?.subfolder||'').replaceAll('\\','/');
 const filename=String(result?.filename||'');
 const folderMatch=allowedFolder.exec(folder),fileMatch=allowedFile.exec(filename);
 const family=fileMatch?.[1]||fileMatch?.[2];
 if(result?.state!=='done'||!folderMatch||!fileMatch||family&&family.toUpperCase()!==folderMatch[1].toUpperCase())
  throw Error('A kész próba fájlja nem azonosítható.');
 const base=await realpath(root).catch(()=>{throw Error('A ComfyUI kimeneti mappája nem érhető el.');});
 const target=await realpath(path.join(base,...folder.split('/'),filename)).catch(()=>{throw Error('A próba MP4-fájlja már nem található a ComfyUI kimeneti mappájában.');});
 const relative=path.relative(base,target);
 if(relative.toLowerCase()!==path.join(...folder.split('/'),filename).toLowerCase()||!(await stat(target)).isFile())throw Error('A próba fájlja nem az engedélyezett kimeneti mappában van.');
 return target;
}
export async function openTrialInExplorer(target){
 if(process.platform!=='win32')throw Error('Az Explorer gomb Windowson használható.');
 const child=spawn('explorer.exe',['/select,'+target],{windowsHide:false,stdio:'ignore'});
 await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});
 child.unref();
}
export async function recycleTrial(target){
 if(process.platform!=='win32')throw Error('A Lomtár gomb Windowson használható.');
 const script="Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($env:PROPHETERO_RECYCLE_FILE, 'OnlyErrorDialogs', 'SendToRecycleBin', 'ThrowException')";
 await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{
  env:{...process.env,PROPHETERO_RECYCLE_FILE:target},windowsHide:true,timeout:15000
 }).catch(()=>{throw Error('A fájlt nem sikerült a Lomtárba helyezni. Lehet, hogy használatban van.');});
}
