const trim=value=>typeof value==='string'?value.trim():'';
const quality=new Set(['p384','p540','p720','p1080']);
const aspects=new Set(['auto','16:9','9:16','1:1','4:5','2.39:1']);
const referenceDetails={
 subject:'the identity, facial features, age and body proportions of each subject',
 hair:'hairstyle, hair color and makeup',
 wardrobe:'clothing, fabric, cut, patterns and fit',
 accessories:'jewelry, glasses, headwear and other accessories',
 environment:'the location, architecture, scenery and background layout',
 props:'the recognizable props and their visual details',
 light:'the lighting direction, intensity and quality, and the character of the shadows',
 palette:'the color palette, contrast and color grading',
 camera:'the camera viewpoint, framing and composition',
 pose:'the subject’s pose, hand positions and visible gestures',
 style:'the visual medium, texture and overall aesthetic',
 weather:'the time of day, weather and atmospheric conditions',
 text:'the wording, placement and appearance of existing signs, text and logos',
};
export function normalizePreserveTags(value){
 return Array.isArray(value)?Object.keys(referenceDetails).filter(key=>value.includes(key)):[];
}
export function preservePrompt(value){
 const details=normalizePreserveTags(value).map(key=>referenceDetails[key]);
 return details.length?'Keep these details consistent with the source image throughout the shot: '+details.join('; ')+'.':'';
}
export function readRecipe(raw={}){
 const r=raw?.recipe&&typeof raw.recipe==='object'?raw.recipe:raw||{};
 return {
  kind:r.kind==='ltx'?'ltx':'h3',
  prompt:trim(r.prompt).slice(0,12000),
  quality:quality.has(r.quality)?r.quality:'p384',
  aspect:aspects.has(r.aspect)?r.aspect:'auto',
  seconds:Number.isFinite(r.seconds)?Math.min(5,Math.max(2,r.seconds)):3,
  seed:Number.isSafeInteger(r.seed)&&r.seed>=0&&r.seed<=4294967295?r.seed:null,
  camera:trim(r.camera),speed:trim(r.speed),
  loras:Array.isArray(r.loras)?r.loras.filter(row=>trim(row?.name)&&Number.isFinite(row?.strength)&&Math.abs(row.strength)<=4).slice(0,6).map(row=>({name:row.name,strength:row.strength})):[]
 };
}
export function planTakes({direction,keep,recipe,memory=[],seed,single=false}){
 const base=readRecipe(recipe);
 const ask=trim(direction),preserve=trim(keep);
 if(!ask&&!preserve&&!base.prompt)throw Error('Írd le, mit szeretnél látni a videóban.');
 const latest=memory.at(-1),cameraMemory=latest?.cameraChoice?.camera;
 const text=ask.toLocaleLowerCase('hu');
 const speed=/lass|nyugodt|finom|slow|gentle/i.test(text)?'Lassú':base.speed||latest?.cameraChoice?.speed||'Lassú';
 const move=/közel|push.?in|zoom.?in/i.test(text)?'push':/oldal|slide|track/i.test(text)?'slide':/rögz|fix|static/i.test(text)?'fixed':'gentle';
 const additions={
  push:'A slow, gentle camera push-in.',
  slide:'A subtle sideways camera move.',
  fixed:'Keep the camera locked and let the subject carry the movement.',
  gentle:'Natural, restrained motion in a single continuous shot.'
 };
 const look=latest?.lookChoice?.look||'';
 const core=[base.prompt,'Use the supplied image as the first frame and visual reference. Preserve the subject identity and scene continuity.',
  preserve?'Preserve: '+preserve:'',look?'Saved visual preference: '+look:'',
  latest?.note?'Previous feedback: '+latest.note:'',ask?'Director direction: '+ask:''].filter(Boolean).join('\n');
 const shared={...base,seed:base.seed??seed,speed};
 const baseLook=preserve||look;
 if(single)return [{...shared,letter:'',name:'Folytatás',direction:'',
  camera:move==='fixed'?'Rögzített kamera':base.camera||cameraMemory||'',
  look:baseLook,prompt:core+'\n'+additions[move]}];
 return [
  {...shared,letter:'A',name:'Hű az eredetihez',camera:move==='fixed'?'Rögzített kamera':base.camera||cameraMemory||'Rögzített kamera',
   direction:'Visszafogott mozgás',look:[baseLook,'natural lighting and restrained composition'].filter(Boolean).join(', '),prompt:core+'\nRestrained interpretation. '+additions[move]},
  {...shared,letter:'B',name:'Több tér és mozgás',camera:move==='fixed'?'Rögzített kamera':base.camera||cameraMemory||'',
   direction:'Erősebb térhatás',look:[baseLook,'strong depth and foreground separation'].filter(Boolean).join(', '),prompt:core+'\nA more expressive interpretation with clear depth and foreground separation. '+additions[move]}
 ];
}
export function rememberedChoice({look,camera,note}){
 return {lookChoice:{look:trim(look.look).slice(0,500)},cameraChoice:{camera:trim(camera.camera),speed:trim(camera.speed)},note:trim(note).slice(0,500),created:Date.now()};
}
