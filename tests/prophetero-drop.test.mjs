import test from 'node:test';
import assert from 'node:assert/strict';
import {bindFileDrop,preventFileNavigation} from '../file-drop.mjs';
function target(){
 const handlers=new Map(),classes=new Set();
 return {handlers,classes,contains:()=>false,addEventListener:(type,fn)=>handlers.set(type,fn),classList:{toggle:(name,on)=>on?classes.add(name):classes.delete(name),remove:name=>classes.delete(name)}};
}
function drag(files=[],types=['Files']){
 return {dataTransfer:{files,types},preventDefault(){this.prevented=true;},stopPropagation(){this.stopped=true;}};
}
test('drop and file picker share the loader and preserve an existing selection on batch drop',()=>{
 const zone=target(),input={value:'file',disabled:false},loaded=[],errors=[];
 const file={name:'portrait.png'};
 bindFileDrop(zone,input,f=>loaded.push(f),{onError:error=>errors.push(error)});
 const over=drag();
 zone.handlers.get('dragover')(over);
 assert.ok(over.prevented);
 assert.ok(zone.classes.has('fileDragOver'));
 const dropped=drag([file]);
 zone.handlers.get('drop')(dropped);
 assert.ok(dropped.prevented&&dropped.stopped);
 assert.ok(!zone.classes.size);
 input.files=[file];input.onchange();
 assert.deepEqual(loaded,[file,file]);
 assert.equal(input.value,'');
 zone.handlers.get('drop')(drag([file,file]));
 assert.equal(loaded.length,2);
 assert.equal(errors.length,1);
 input.disabled=true;
 zone.handlers.get('drop')(drag([file]));
 assert.equal(loaded.length,2);
});
test('dropping files outside import zones does not navigate away',()=>{
 const root=target();
 preventFileNavigation(root);
 const files=drag([{}]),text=drag([],['text/plain']);
 root.handlers.get('drop')(files);
 root.handlers.get('drop')(text);
 assert.equal(files.prevented,true);
 assert.equal(text.prevented,undefined);
});
