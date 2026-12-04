// 2026-12-01 (Claude) · CineDirector-projekt: formátum (képarány, generálási és leadási felbontás),
// jelenet / snitt / take számozás, megjelölt („bekarikázott”) take-ek és Look-csomagok.
// Egy fájl a Hub adatmappájában, így oldalfrissítés és Hub-újraindítás után is megmarad.
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {atomicJSON} from './storage.mjs';

export const ASPECTS={auto:null,'16:9':16/9,'9:16':9/16,'1:1':1,'4:5':4/5,'2.39:1':2.39};
// Rövidebb oldal pixelben – a szakmai „p” jelölés (16:9-nél 720p = 1280×720).
export const LEVELS={p384:384,p540:540,p720:720,p1080:1080,p1440:1440,p2160:2160};
export const GENERATION_LEVELS=['p384','p540','p720','p1080'];
export const DELIVERY_LEVELS=['p720','p1080','p1440','p2160'];
const LEGACY={trial:'p384',normal:'p540',high:'p720'};
export const normalizeLevel=v=>LEGACY[v]||v;
// A Befejezés nagyítása 1,5× vagy 2× – ebből adódik, milyen generálásból milyen leadás érhető el.
export function upscaleFor(generation,delivery){
 const g=LEVELS[normalizeLevel(generation)],d=LEVELS[delivery];
 if(!g||!d)return null;
 if(d===g)return 'off';
 if(Math.abs(d/g-1.5)<.01)return '1.5x';
 if(Math.abs(d/g-2)<.01)return '2x';
 return null;
}
export function generationsFor(delivery){return GENERATION_LEVELS.filter(g=>upscaleFor(g,delivery)!==null);}
const LIMITS={looks:40,name:60,style:600};
const clean=(v,max)=>String(v??'').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,max);
export function safeName(v){return clean(v,LIMITS.name).normalize('NFKD').replace(/[̀-ͯ]/g,'').replace(/[^A-Za-z0-9_-]+/g,'_').replace(/^_+|_+$/g,'').slice(0,40)||'Projekt';}
export function normalizeFormat(raw={}){
 const aspect=Object.hasOwn(ASPECTS,raw.aspect)?raw.aspect:'auto';
 const delivery=DELIVERY_LEVELS.includes(raw.delivery)?raw.delivery:'p1080';
 let generation=normalizeLevel(raw.generation);
 if(!GENERATION_LEVELS.includes(generation)||upscaleFor(generation,delivery)===null)generation=generationsFor(delivery).includes('p720')?'p720':generationsFor(delivery).at(-1);
 return {name:clean(raw.name,LIMITS.name)||'Projekt',aspect,delivery,generation,autoUpscale:raw.autoUpscale!==false,/* 2026-12-02: bizalmas (NDA-s) projekt – felhős MI tiltva */localOnly:raw.localOnly===true};
}
const int=(v,min,max,fallback)=>Number.isInteger(v)&&v>=min&&v<=max?v:fallback;
function normalizeLook(raw={}){
 const loras={};for(const kind of ['h3','ltx'])loras[kind]=(Array.isArray(raw.loras?.[kind])?raw.loras[kind]:[]).slice(0,6).filter(r=>r&&typeof r.name==='string'&&r.name.length<=300).map(r=>({name:r.name,strength:Number.isFinite(r.strength)?Math.max(0,Math.min(2,r.strength)):1}));
 return {id:/^[a-f0-9]{32}$/.test(raw.id||'')?raw.id:randomUUID().replaceAll('-',''),name:clean(raw.name,LIMITS.name),camera:clean(raw.camera,120),speed:clean(raw.speed,60),generation:GENERATION_LEVELS.includes(normalizeLevel(raw.generation))?normalizeLevel(raw.generation):'',memory:['auto','low','high'].includes(raw.memory)?raw.memory:'',style:clean(raw.style,LIMITS.style),loras};
}
export function createDirectorProject(root){
 const file=path.join(root,'data','director-project.json');let cache=null,pending=Promise.resolve();
 async function load(){
  if(cache)return cache;
  let raw={};try{raw=JSON.parse(await readFile(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw Error('A CineDirector-projekt fájlja sérült.');}
  cache={format:normalizeFormat(raw.format),scene:int(raw.scene,1,999,1),shot:int(raw.shot,1,999,1),takes:raw.takes&&typeof raw.takes==='object'?raw.takes:{},circled:raw.circled&&typeof raw.circled==='object'?raw.circled:{},looks:(Array.isArray(raw.looks)?raw.looks:[]).slice(0,LIMITS.looks).map(normalizeLook).filter(l=>l.name)};
  return cache;
 }
 const write=async p=>{await atomicJSON(file,{schema:'creator-hub.director-project',version:1,...p});return view(p);};
 const serial=fn=>{const next=pending.catch(()=>{}).then(fn);pending=next;return next;};
 const view=p=>({format:p.format,scene:p.scene,shot:p.shot,circled:Object.keys(p.circled),looks:p.looks,upscale:upscaleFor(p.format.generation,p.format.delivery),generations:generationsFor(p.format.delivery)});
 return {
  async get(){return view(await load());},
  save:data=>serial(async()=>{const p=await load();if(data.format)p.format=normalizeFormat({...p.format,...data.format});if(data.scene!==undefined)p.scene=int(data.scene,1,999,p.scene);if(data.shot!==undefined)p.shot=int(data.shot,1,999,p.shot);return write(p);}),
  // A take-számot a szerver adja, így két ablakból sem lesz két „Take 2”.
  nextTake:({scene,shot}={})=>serial(async()=>{const p=await load();const s=int(scene,1,999,p.scene),h=int(shot,1,999,p.shot),key=s+'-'+h;p.takes[key]=(Number(p.takes[key])||0)+1;await write(p);return {scene:s,shot:h,take:p.takes[key],project:p.format.name};}),
  circle:({id,on}={})=>serial(async()=>{if(!/^[a-f0-9]{32}$/.test(String(id||'').replaceAll('-','')))throw Error('Érvénytelen klipazonosító.');const p=await load(),key=String(id).replaceAll('-','');if(on)p.circled[key]=Date.now();else delete p.circled[key];return write(p);}),
  saveLook:look=>serial(async()=>{const p=await load(),value=normalizeLook(look);if(!value.name)throw Error('Adj nevet a Look-nak.');const same=p.looks.find(l=>l.name===value.name);if(same)Object.assign(same,{...value,id:same.id});else{if(p.looks.length>=LIMITS.looks)throw Error('Legfeljebb 40 Look menthető.');p.looks.push(value);}return write(p);}),
  removeLook:({id}={})=>serial(async()=>{const p=await load();p.looks=p.looks.filter(l=>l.id!==id);return write(p);})
 };
}
// Szakmai fájlnév: Projekt_J01_S03_T02_H3 (ComfyUI kimeneti előtagként).
export function takeName({project,scene,shot,take,kind}){
 const two=n=>String(n).padStart(2,'0');
 return safeName(project)+'_J'+two(scene)+'_S'+two(shot)+'_T'+two(take)+'_'+String(kind||'').toUpperCase();
}
