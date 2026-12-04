import {t,uiLanguage} from './i18n.mjs';
const $=id=>document.getElementById(id);
export function createAssistantUI(api,report){
 const dialog=$('assistantDialog'),status=$('assistantStatus'),host=$('assistantResult'),apply=$('assistantApply');
 const translateIdea=$('assistantTranslateIdea');
 const model=$('assistantModel'),setupStatus=$('assistantSetupStatus');
 let busy=false,version=0,applying=null,preferred='';
 try{preferred=localStorage.getItem('prophetero.aiModel')||'';}catch{}
 model.onchange=()=>{preferred=model.value;try{localStorage.setItem('prophetero.aiModel',preferred);}catch{}};
 $('assistantRefresh').onclick=async()=>{
  $('assistantRefresh').disabled=true;
  try{
   const {models}=await api('assistant/models');
   model.replaceChildren(new Option(t('Automatikus választás'),''),...models.map(name=>new Option(name,name)));
   if(models.includes(preferred))model.value=preferred;
   setupStatus.textContent=t(models.length?'Helyi modellek betöltve.':'Nincs telepített helyi Ollama-modell.');
  }catch{setupStatus.textContent=t('Indítsd el az Ollamát, majd frissítsd a modelllistát.');}
  finally{$('assistantRefresh').disabled=false;}
 };
 $('assistantClose').onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>{version++;applying=null;translateIdea.hidden=true;translateIdea.onclick=null;});
 apply.onclick=()=>{
  if(!apply.disabled&&applying?.()){
   report(t('Alkalmazva.'));
   dialog.close();
  }
 };
 return async function ask(action,targets){
  if(busy){report(t('A helyi MI már dolgozik. Várd meg a válaszát.'));return;}
  const input=Object.fromEntries(Object.entries(targets).map(([key,field])=>[key,field.value]));
  if(!Object.values(input).some(value=>value.trim())){report(t('Adj meg fordítható vagy továbbgondolható szöveget.'));return;}
  const token=++version;
  busy=true;
  $('assistantTitle').textContent=t(action==='translate'?'Fordítás angolra':'Rendezői javaslat');
  status.textContent=t('A helyi MI dolgozik…');host.replaceChildren();apply.disabled=true;
  translateIdea.hidden=true;translateIdea.onclick=null;
  apply.hidden=action==='suggest';
  apply.textContent=t(action==='suggest'?'Beillesztés a promptba':'Alkalmazás');
  if(!dialog.open)dialog.showModal();
  try{
   const {result,model:usedModel}=await api('assistant',{action,input,language:uiLanguage(),model:model.value||preferred});
   if(token!==version||!dialog.open)return;
   const labels={keep:'Mi maradjon meg?',direction:'Mi változzon?',prompt:'Prompt',idea:'Rendezői javaslat'};
   const edits={};
   for(const [key,value] of Object.entries(result)){
    const label=document.createElement('label'),area=document.createElement('textarea');
    label.textContent=t(labels[key]||key);area.value=value;area.rows=4;
    area.maxLength=key==='idea'?2000:(targets[key]?.maxLength>0?targets[key].maxLength:16000);
    label.append(area);host.append(label);edits[key]=area;
   }
   status.textContent=t(action==='suggest'?'Fordítsd le a javaslatot, majd illeszd be a promptba.':'Nézd át az eredményt, majd alkalmazd, ha tetszik.');
   applying=()=>{
    if(Object.entries(targets).some(([key,field])=>!field.isConnected||input[key]!==field.value)){
     status.textContent=t('A szöveg közben megváltozott. Kérj új javaslatot vagy fordítást.');return false;
    }
    const changes=action==='translate'?Object.entries(edits).map(([key,area])=>[targets[key],area.value.trim()]):
     [[targets.direction,[input.direction.trim(),edits.idea.value.trim()].filter(Boolean).join('\n')]];
    for(const [field,value] of changes){
     if(!field||!value||field.maxLength>0&&value.length>field.maxLength){
      status.textContent=t('A helyi MI hiányos vagy túl hosszú választ adott.');return false;
     }
    }
    for(const [field,value] of changes){field.value=value;field.dispatchEvent(new Event('input',{bubbles:true}));}
    return true;
   };
   apply.disabled=action==='suggest';
   if(action==='suggest'&&edits.idea){
    const area=edits.idea;
    translateIdea.hidden=false;translateIdea.disabled=false;
    translateIdea.onclick=async()=>{
     const prompt=area.value.trim();
     if(!prompt){status.textContent=t('Adj meg fordítható vagy továbbgondolható szöveget.');return;}
     if(busy)return;
     busy=true;
     translateIdea.disabled=area.readOnly=true;
     status.textContent=t('A javaslat fordítása folyamatban…');
     try{
      const {result}=await api('assistant',{action:'translate',input:{prompt},language:uiLanguage(),model:usedModel||model.value||preferred});
      if(token!==version||!dialog.open)return;
      const translated=result?.prompt?.trim();
      const comparable=text=>text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
      if(!translated||comparable(translated)===comparable(prompt))
       throw Error('A helyi MI változatlanul adta vissza a javaslatot. Próbáld újra a fordítást.');
      area.value=translated;translateIdea.hidden=true;
      apply.hidden=apply.disabled=false;
      status.textContent=t('Az angol javaslat beilleszthető a promptba.');
      area.focus();
     }catch(error){if(token===version&&dialog.open)status.textContent=t(error.message);}
     finally{
      busy=false;
      if(token===version){translateIdea.disabled=area.readOnly=false;}
     }
    };
   }
  }catch(error){if(token===version&&dialog.open)status.textContent=t(error.message==='fetch failed'?'Indítsd el az Ollamát, majd frissítsd a modelllistát.':error.message);}
  finally{busy=false;}
 };
}
