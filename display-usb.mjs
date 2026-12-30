// Application-only ESP32-S3 display updates. Never use ESP Web Tools here.
// The installed partition table must exactly match the verified full image.
import {equal,securityCheck} from './ipmi-usb.mjs';
import {resetVerifiedS3} from './s3-reset.mjs?v=20261230-bootloader';
const FLASH=0x400000, APP=0x10000, END=0x310000, TABLE=0x8000, SECTOR=0x1000;
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
const sha=async b=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',b)));
const md5Pattern=/^[0-9a-f]{32}$/;
const label=b=>String.fromCharCode(...b).replace(/\0+$/,'');
function validApp(b){return b.length>=40&&b.length<=END-APP&&b[0]===0xe9&&b[12]===9&&b[13]===0&&hex(b.slice(32,36))==='3254cdab';}
const nvs=['nvs',1,2,0x9000,0x5000,0], ota=['otadata',1,0,0xe000,0x2000,0];
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function checkTable(bytes,project){
  if(bytes.length!==SECTOR) throw Error('Invalid partition table size.');
  const e=[];const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let done=false;
  for(let i=0;i<SECTOR;i+=32){
    if(bytes[i]===0xeb&&bytes[i+1]===0xeb){
      if(!bytes.slice(i+2,i+16).every(x=>x===255)||!bytes.slice(i+32).every(x=>x===255))throw Error('Invalid partition padding.');
      done=true;break;
    }
    if(bytes[i]!==0xaa||bytes[i+1]!==0x50)throw Error('Invalid partition record.');
    e.push([label(bytes.slice(i+12,i+28)),bytes[i+2],bytes[i+3],view.getUint32(i+4,true),view.getUint32(i+8,true),view.getUint32(i+28,true)]);
  }
  if(!done)throw Error('Missing partition table checksum.');
  if(project==='stats'){
    if(!same(e,[nvs,ota,['app0',0,0x10,APP,END-APP,0],['pcstats',1,0x40,END,FLASH-END,0]]))throw Error('Unexpected PC Stats partition layout.');
  }else if(project==='emoji'){
    const app=e.filter(x=>x[1]===0);
    if(app.length!==1||![0,0x10].includes(app[0][2])||!same(app[0].slice(3),[APP,END-APP,0])||!e.some(x=>same(x,nvs))||!e.some(x=>same(x,ota)))throw Error('Unexpected EmojiPad partition layout.');
    const other=e.filter(x=>!same(x,nvs)&&!same(x,ota)&&x[1]!==0);
    if(e.length!==3+other.length||(!same(other,[['spiffs',1,0x82,END,FLASH-END,0]])&&!same(other,[['spiffs',1,0x82,END,0xe0000,0],['coredump',1,3,0x3f0000,0x10000,0]])))throw Error('Unexpected EmojiPad data layout.');
  }else throw Error('Unsupported project.');
}
function partOf(m,project,board,version,mode){
  if(!m||m.project!==project||m.board!==board||m.version!==version||m.mode!==mode||m.new_install_prompt_erase!==true||m.builds?.length!==1||m.builds[0].chipFamily!=='ESP32-S3'||m.builds[0].parts?.length!==1)throw Error('Unsupported or old firmware manifest; release metadata needs the no-erase update.');
  const p=m.builds[0].parts[0], updating=mode==='update';
  if(p.path!==(updating?'update.bin':'full.bin')||p.offset!==(updating?APP:0)||!Number.isInteger(p.byteLength)||p.byteLength<40||(updating?p.byteLength>END-APP:p.byteLength!==FLASH)||!/^[0-9a-f]{64}$/.test(p.sha256)||(updating&&!md5Pattern.test(p.md5)))throw Error('Unsafe display firmware metadata.');
  return p;
}
async function get(base,path){
  const url=new URL(path,base);
  if(url.origin!==base.origin)throw Error('Firmware must be hosted locally.');
  const r=await fetch(url,{cache:'no-store'});
  if(!r.ok)throw Error('Missing '+path);
  return r;
}
async function bytesOf(base,p){
  const b=new Uint8Array(await (await get(base,p.path)).arrayBuffer());
  if(b.length!==p.byteLength||await sha(b)!==p.sha256)throw Error('Firmware hash/length mismatch: '+p.path);
  return b;
}
export async function loadDisplayUpdate(manifest,project,board,base,version){
  if(!((project==='stats'&&/^[nrc](-flipped)?$/.test(board))||(project==='emoji'&&/^[rc]$/.test(board)))||typeof version!=='string'||!version)throw Error('Unknown display board or release.');
  const p=partOf(manifest,project,board,version,'update');
  const bytes=await bytesOf(base,p);
  if(!validApp(bytes))throw Error('Not a valid ESP32-S3 app image.');
  const fullManifest=await (await get(base,'full.json')).json();
  const full=await bytesOf(base,partOf(fullManifest,project,board,version,'full'));
  if(full[0]!==0xe9||!equal(full.subarray(APP,APP+bytes.length),bytes))throw Error('Full and update images disagree.');
  const table=full.slice(TABLE,TABLE+SECTOR);
  checkTable(table,project);
  return {project,board,version,bytes,table,md5:p.md5};
}
const binary=b=>{let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return s;};
async function verifiedRead(loader,address,size){
  const a=await loader.readFlash(address,size),b=await loader.readFlash(address,size);
  if(a.length!==size||!equal(a,b))throw Error('Flash read incomplete or inconsistent at 0x'+address.toString(16));
  return a;
}
async function digest(loader,start,size){
  const value=(await loader.flashMd5sum(start,size)).toLowerCase();
  if(!md5Pattern.test(value))throw Error('Cannot verify flash checksum.');
  return value;
}
export async function preserveDisplayFlash(loader,payload,status,onWrite,confirmAction){
  const {project,board,bytes,table,md5}=payload;
  if(!validApp(bytes)||!md5Pattern.test(md5))throw Error('Unsafe application.');
  checkTable(table,project);
  if(loader.chip.CHIP_NAME!=='ESP32-S3'||await loader.getFlashSize()!==4096)throw Error('Expected an ESP32-S3 with exactly 4 MB flash.');
  await securityCheck(loader);
  status('Checking installed partition table and bootloader…');
  if(!equal(await verifiedRead(loader,TABLE,SECTOR),table))throw Error('Partition layout differs. Update refused. A full installation or explicit migration is required; back up first.');
  const boot=await verifiedRead(loader,0,SECTOR);
  if(boot[0]!==0xe9||boot[12]!==9||boot[13]!==0)throw Error('Existing ESP32-S3 bootloader missing or invalid. Update refused; recover with Full flash.');
  status('Checking protected flash regions (bootloader, settings and logs)…');
  const before=await digest(loader,0,APP), data=await digest(loader,END,FLASH-END);
  if(!confirmAction('Update '+project+' / '+board+'? Only the application will be written. No full-chip erase. Confirm the connected board is the selected variant.')){
    status('Cancelled. No flash written. Reset the display to resume operation.');return false;
  }
  onWrite();
  status('Writing application — keep USB connected…');
  await loader.writeFlash({fileArray:[{data:binary(bytes),address:APP}],flashSize:'keep',flashMode:'keep',flashFreq:'keep',eraseAll:false,compress:true,
    calculateMD5Hash:()=>md5,reportProgress:(_,done,total)=>status('Writing application '+Math.round(100*done/total)+'%')});
  status('Verifying application, bootloader, settings and logs…');
  if(await digest(loader,APP,Math.ceil(bytes.length/4)*4)!==md5||await digest(loader,0,APP)!==before||await digest(loader,END,FLASH-END)!==data)throw Error('Flash verification failed. Do not rely on this device until recovered.');
  return true;
}
export async function flashDisplayConnected(payload,status,log){
  if(!navigator.serial)throw Error('Web Serial requires desktop Chrome/Edge over HTTPS.');
  const port=await navigator.serial.requestPort();
  const {ESPLoader,Transport}=await import('./vendor/esptool-js-0.5.7.js');
  const transport=new Transport(port);
  const terminal={clean(){},writeLine(t){log(t+'\n')},write(t){log(t)}};
  const loader=new ESPLoader({transport,baudrate:115200,terminal,debugLogging:false});
  let writing=false,complete=false;
  try{
    status('Connecting to ESP32-S3 bootloader…');await loader.main();
    if(!await preserveDisplayFlash(loader,payload,status,()=>{writing=true;},confirm))return;
    complete=true;
    status('Application verified. Requesting restart…');
    try{
      const result=await resetVerifiedS3(loader,port,log);
      status('Application verified; protected partitions unchanged. '+result+' Wait for the normal display and COM port to return. If it stays in download mode, power-cycle with BOOT released.');
    }catch(e){
      log('Reset request failed: '+e.message+'\n');
      status('Application verified; protected partitions unchanged. Automatic reset failed. Power-cycle with BOOT released or use esptool watchdog-reset. No need to reflash.');
    }
  }catch(e){
    if(writing&&!complete)throw Error(e.message+' Application may be incomplete. Do not erase automatically; retry only with a matching verified update or back up and use Full flash.');
    throw e;
  }finally{try{await transport.disconnect();}catch(e){log('Serial disconnect: '+e.message+'\n');}}
}
