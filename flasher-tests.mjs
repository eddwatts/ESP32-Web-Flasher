import assert from 'node:assert/strict';
import {webcrypto,createHash} from 'node:crypto';
import {validTable,validApp,loadParts,preserveFlash,securityCheck} from './ipmi-usb.mjs';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const table=hex=>{const b=new Uint8Array(4096).fill(255);b.set(Buffer.from(hex,'hex'));return b;};
const single=table('aa500102009000000050000069706d695f686973740000000000000000000000aa5000000000010000003e00666163746f727900000000000000000000000000aa50010200003f00000001006e76730000000000000000000000000000000000ebebffffffffffffffffffffffffffff2e25da67701d87d0ba7f1417f48c1e63');
const dual=table('aa500102009000000050000069706d695f686973740000000000000000000000aa50010000e00000002000006f74616461746100000000000000000000000000aa5000100000010000001f006170703000000000000000000000000000000000aa5000110000200000001f006170703100000000000000000000000000000000aa50010200003f00000001006e76730000000000000000000000000000000000ebebffffffffffffffffffffffffffffeae73a791789346b81e3b4a635f66147');
const app=new Uint8Array(80);app.set([0xe9]);app[12]=9;app.set([0x32,0x54,0xcd,0xab],32);
function part(path,offset,bytes){return {path,offset,bytes,byteLength:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),md5:createHash('md5').update(bytes).digest('hex')};}
const a=part('app.bin',65536,app),t=part('partitions.bin',32768,single);
const manifest={project:'ipmi',board:'s3-4m-psram2',mode:'migrate',layout:'ipmi-single-v1',version:'0.4.8-matter-preview.6',builds:[{chipFamily:'ESP32-S3',parts:[a,t]}]};
globalThis.fetch=async url=>({ok:true,arrayBuffer:async()=>url.pathname.endsWith('app.bin')?app.buffer:single.buffer});
assert(validTable(single,'single')&&validTable(dual,'dual')&&!validTable(dual,'single'));
assert(validApp(app));assert.equal((await loadParts(manifest,manifest.board,'migrate',new URL('https://example.com/fw/migrate.json'))).length,2);
await assert.rejects(()=>loadParts({...manifest,board:'wrong'},manifest.board,'migrate',new URL('https://example.com/fw/migrate.json')));
await assert.rejects(()=>loadParts({...manifest,builds:[{chipFamily:'ESP32-S3',parts:[{...a,offset:0},t]}]},manifest.board,'migrate',new URL('https://example.com/fw/migrate.json')));
function mock(start){
  const flash=new Uint8Array(0x400000).fill(255),writes=[];
  flash.set(start,0x8000);flash.fill(7,0x9000,0xe000);flash.fill(9,0x3f0000);
  return {flash,writes,chip:{CHIP_NAME:'ESP32-S3',getPsramCap:async()=>2,readMac:async()=>'28:84:85:6d:88:08'},getFlashSize:async()=>4096,readReg:async()=>0,readFlash:async(addr,n)=>flash.slice(addr,addr+n),writeFlash:async opts=>{assert.equal(opts.eraseAll,false);const f=opts.fileArray[0];writes.push(f.address);flash.set(Buffer.from(f.data,'latin1'),f.address);}};
}
let loader=mock(dual),backupCount=0;
const perform=(loader,files,mode,confirmed=true)=>preserveFlash(loader,files,mode,manifest.board,()=>{},()=>{},async(mac,old,h,n)=>{assert.equal(h[0],7);assert.equal(n[0],9);backupCount++;},()=>confirmed);
await assert.rejects(()=>perform(loader,[a],'update'));assert.deepEqual(loader.writes,[]);
assert.equal(await perform(loader,[a,t],'migrate',false),false);assert.deepEqual(loader.writes,[]);
assert(await perform(loader,[a,t],'migrate'));assert.deepEqual(loader.writes,[0x10000,0x8000]);
assert.equal(backupCount,2);assert(validTable(loader.flash.slice(0x8000,0x9000),'single'));
assert(loader.flash.slice(0x9000,0xe000).every(b=>b===7));assert(loader.flash.slice(0x3f0000).every(b=>b===9));
loader.writes.length=0;assert(await perform(loader,[a],'update'));assert.deepEqual(loader.writes,[0x10000]);
loader=mock(dual);loader.readReg=async addr=>addr===0x60007034?1<<18:0;
await assert.rejects(()=>perform(loader,[a,t],'migrate'));assert.deepEqual(loader.writes,[]);
loader=mock(dual);loader.writeFlash=async()=>{throw Error('simulated write failure');};await assert.rejects(()=>perform(loader,[a,t],'migrate'));assert(validTable(loader.flash.slice(0x8000,0x9000),'dual'));
console.log('PASS: browser manifest/offset/hash validation, wrong layout refusal, cancelled migration, backup, write order, preserved regions, update and security refusal');
