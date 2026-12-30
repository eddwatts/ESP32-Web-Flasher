import assert from 'node:assert/strict';
import {resetVerifiedS3} from './s3-reset.mjs';
function fake(failAt=0,chip='ESP32-S3'){
  const calls=[];
  return {calls,chip:{CHIP_NAME:chip},async writeReg(...a){calls.push(a);if(calls.length===failAt)throw Error('disconnected')},async after(mode){calls.push([mode])}};
}
const port=(pid,vid=0x303a)=>({getInfo:()=>({usbVendorId:vid,usbProductId:pid})});
const run=(l,p)=>resetVerifiedS3(l,p,()=>{},async()=>{});
const expected=[[0x6000812c,0,1],[0x600080b0,0x50d83aa1],[0x6000809c,2000],[0x60008098,0xd0000102],[0x600080b0,0]];
for(const pid of [0x1001,9]){
  const l=fake();assert.match(await run(l,port(pid)),/watchdog reset requested/);assert.deepEqual(l.calls,expected);
}
const uart=fake();await run(uart,port(0x7523,0x1a86));assert.deepEqual(uart.calls,[['hard_reset']]);
const noinfo=fake();await run(noinfo,{});assert.deepEqual(noinfo.calls,[['hard_reset']]);
const lost=fake(4);assert.match(await run(lost,port(0x1001)),/interrupted/);assert.deepEqual(lost.calls,expected.slice(0,4));
const fail=fake(2);await assert.rejects(run(fail,port(9)),/disconnected/);assert.equal(fail.calls.length,2);
const wrong=fake(0,'ESP32-C3');await assert.rejects(run(wrong,port(9)),/requires ESP32-S3/);assert.equal(wrong.calls.length,0);
console.log('PASS native S3 reset sequence, USB bridge fallback, interrupted reset and chip guard');
