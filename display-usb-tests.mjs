import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {loadDisplayUpdate,preserveDisplayFlash} from './display-usb.mjs';
const APP=0x10000,END=0x310000,FLASH=0x400000;
const hash=(algo,b)=>createHash(algo).update(b).digest('hex');
function table(project){
  const e=[['nvs',1,2,0x9000,0x5000],['otadata',1,0,0xe000,0x2000],['app0',0,0x10,APP,END-APP],project==='stats'?['pcstats',1,0x40,END,FLASH-END]:['spiffs',1,0x82,END,FLASH-END]];
  const b=Buffer.alloc(4096,255);
  e.forEach(([name,t,s,off,size],i)=>{const o=i*32;b.fill(0,o,o+32);b[o]=0xaa;b[o+1]=0x50;b[o+2]=t;b[o+3]=s;b.writeUInt32LE(off,o+4);b.writeUInt32LE(size,o+8);b.write(name,o+12);});
  b[128]=b[129]=0xeb;createHash('md5').update(b.subarray(0,128)).digest().copy(b,144);
  return new Uint8Array(b);
}
const bytes=new Uint8Array(4096).fill(17);bytes[0]=0xe9;bytes[12]=9;bytes[13]=0;bytes.set([0x32,0x54,0xcd,0xab],32);
function fixture(project,board){
  const image=new Uint8Array(FLASH).fill(255);image[0]=0xe9;image[12]=9;image[13]=0;image.set(table(project),0x8000);image.set(bytes,APP);
  const make=(mode,data)=>({project,board,version:'1.2.3',mode,new_install_prompt_erase:true,builds:[{chipFamily:'ESP32-S3',parts:[{path:mode==='update'?'update.bin':'full.bin',offset:mode==='update'?APP:0,byteLength:data.length,sha256:hash('sha256',data),md5:hash('md5',data)}]}]});
  return {image,m:make('update',bytes),f:make('full',image)};
}
for(const [project,board] of [['stats','r-flipped'],['emoji','c']]){
  const {image,m,f}=fixture(project,board);
  globalThis.fetch=async url=>({ok:true,arrayBuffer:async()=>url.pathname.endsWith('update.bin')?bytes.buffer:image.buffer,json:async()=>f});
  const base=new URL('https://example.invalid/firmware/update.json');
  const payload=await loadDisplayUpdate(m,project,board,base,'1.2.3');
  const legacy=structuredClone(m);legacy.new_install_prompt_erase=false;
  await assert.rejects(loadDisplayUpdate(legacy,project,board,base,'1.2.3'),/old firmware manifest/);
  const noMd5=structuredClone(m);delete noMd5.builds[0].parts[0].md5;
  await assert.rejects(loadDisplayUpdate(noMd5,project,board,base,'1.2.3'),/Unsafe/);
  const corrupt=structuredClone(m);corrupt.builds[0].parts[0].sha256='0'.repeat(64);
  await assert.rejects(loadDisplayUpdate(corrupt,project,board,base,'1.2.3'),/hash\/length/);
  let writes=0, corruptAfter=false;
  const flash=new Uint8Array(image);flash[0x9001]=77;flash[END+40]=66;flash[APP+50]=99;
  const old=new Uint8Array(flash);
  const loader={chip:{CHIP_NAME:'ESP32-S3'},getFlashSize:async()=>4096,readReg:async()=>0,
    readFlash:async(a,n)=>flash.slice(a,a+n),flashMd5sum:async(a,n)=>hash('md5',flash.subarray(a,a+n)),
    eraseFlash:async()=>{throw Error('FORBIDDEN ERASE');},
    writeFlash:async o=>{writes++;assert.equal(o.eraseAll,false);assert.equal(o.fileArray.length,1);assert.equal(o.fileArray[0].address,APP);
      flash.set(Buffer.from(o.fileArray[0].data,'latin1'),APP);assert.equal(o.calculateMD5Hash(),hash('md5',bytes));if(corruptAfter)flash[END+1]^=1;}
  };
  const run=(confirm=true)=>preserveDisplayFlash(loader,payload,()=>{},()=>{},()=>confirm);
  assert.equal(await run(false),false);assert.equal(writes,0);
  flash[0x8000]=0;await assert.rejects(run(),/layout differs/);assert.equal(writes,0);flash[0x8000]=old[0x8000];
  flash[0]=255;await assert.rejects(run(),/bootloader missing/);assert.equal(writes,0);flash[0]=old[0];
  loader.readReg=async()=>1<<20;await assert.rejects(run(),/Encrypted/);assert.equal(writes,0);loader.readReg=async()=>0;
  loader.chip.CHIP_NAME='ESP32';await assert.rejects(run(),/Expected an ESP32-S3/);assert.equal(writes,0);loader.chip.CHIP_NAME='ESP32-S3';
  assert.equal(await run(),true);assert.equal(writes,1);assert.deepEqual(flash.subarray(0,APP),old.subarray(0,APP));assert.deepEqual(flash.subarray(END),old.subarray(END));assert.deepEqual(flash.subarray(APP,APP+bytes.length),bytes);
  corruptAfter=true;await assert.rejects(run(),/Flash verification failed/);
  console.log('PASS '+project+' '+board+': metadata, no erase, exact layout, cancellation, wrong chip, secure device, bootloader, and preserved data verification');
}
