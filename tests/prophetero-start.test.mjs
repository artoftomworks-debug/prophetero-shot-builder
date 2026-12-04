import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {listenCompanion,createApp} from '../server.mjs';

test('occupied address: binds a different port and leaves the original listener running',async()=>{
 const occupied=createServer(),server=createApp();
 try{
  await new Promise((resolve,reject)=>{occupied.once('error',reject);occupied.listen(0,'127.0.0.1',resolve);});
  const first=occupied.address().port;
  const url=await listenCompanion(server,{first,last:Math.min(65535,first+9)});
  assert.notEqual(new URL(url).port,String(first));
  assert.equal(Number(new URL(url).port),server.address().port);
  assert.ok(occupied.listening);
 }finally{if(server.listening)server.close();if(occupied.listening)occupied.close();}
});
test('early drop guard prevents file navigation even if app modules did not initialize',async()=>{
 const handlers=new Map(),status={};
 const document={documentElement:{dataset:{}},getElementById:()=>status,addEventListener:(type,fn)=>handlers.set(type,fn)};
 const script=await readFile(new URL('../drop-guard.js',import.meta.url),'utf8');
 runInNewContext(script,{document});
 const event={dataTransfer:{files:[],types:['Files']},preventDefault(){this.prevented=true;}};
 handlers.get('drop')(event);
 assert.equal(event.prevented,true);
 assert.match(status.textContent,/F5/);
 const plain={dataTransfer:{files:[],types:['text/plain']},preventDefault(){this.prevented=true;}};
 handlers.get('drop')(plain);
 assert.equal(plain.prevented,undefined);
});
