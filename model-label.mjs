function modelStem(model){
 return typeof model==='string'?model.trim().split(/[\\/]/).at(-1).replace(/\.[a-z0-9]{2,15}$/i,''):'';
}
export function clipModelLabel({kind,model}={}){
 const stem=modelStem(model);
 if(kind==='h3')return stem?'H3 · '+stem:'H3';
 return kind==='ltx'?'LTX':'';
}
export function clipFilenamePrefix(kind,model,token){
 const slug=modelStem(model).normalize('NFKD').replace(/\p{M}/gu,'')
  .replace(/[^a-z0-9_-]+/gi,'_').replace(/^[-_]+|[-_]+$/g,'').slice(0,64);
 const family=kind.toUpperCase();
 return ['Hub',family,kind==='h3'?slug:'',token].filter(Boolean).join('_');
}
