// All IPMI non-destructive writes use esptool-js 0.5.7 (local pinned bundle).
const FLASH=0x400000, APP=0x10000, APP_SIZE=0x3e0000, TABLE=0x8000;
const VERSION='0.4.8-matter-preview.6';
const HISTORY=[0x9000,0x5000], NVS=[0x3f0000,0x10000];
const DUAL='aa500102009000000050000069706d695f686973740000000000000000000000aa50010000e00000002000006f74616461746100000000000000000000000000aa5000100000010000001f006170703000000000000000000000000000000000aa5000110000200000001f006170703100000000000000000000000000000000aa50010200003f00000001006e76730000000000000000000000000000000000ebebffffffffffffffffffffffffffffeae73a791789346b81e3b4a635f66147';
const SINGLE='aa500102009000000050000069706d695f686973740000000000000000000000aa5000000000010000003e00666163746f727900000000000000000000000000aa50010200003f00000001006e76730000000000000000000000000000000000ebebffffffffffffffffffffffffffff2e25da67701d87d0ba7f1417f48c1e63';
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
export const equal=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i]);
export function validTable(bytes,kind){
  const prefix=kind==='dual'?DUAL:kind==='single'?SINGLE:null;
  return !!prefix&&bytes.length===0x1000&&hex(bytes.slice(0,prefix.length/2))===prefix&&bytes.slice(prefix.length/2).every(b=>b===255);
}
export function validApp(b){
  return b.length>=40&&b.length<=APP_SIZE&&b[0]===0xe9&&b[12]===9&&b[13]===0&&hex(b.slice(32,36))==='3254cdab';
}
const sha=async b=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',b)));
const erased=b=>b.every(x=>x===255);
export async function loadParts(manifest,board,mode,base){
  if(!['s3-4m','s3-4m-psram2'].includes(board)||!['full','update','migrate'].includes(mode)||
      manifest.project!=='ipmi'||manifest.board!==board||manifest.layout!=='ipmi-single-v1'||manifest.mode!==mode||
      manifest.version!==VERSION||manifest.builds?.length!==1||manifest.builds[0].chipFamily!=='ESP32-S3')throw Error('Unexpected IPMI build metadata.');
  const parts=manifest.builds[0].parts;
  const expected=mode==='full'?[['full.bin',0]]:mode==='update'?[['app.bin',APP]]:[['app.bin',APP],['partitions.bin',TABLE]];
  if(!Array.isArray(parts)||parts.length!==expected.length)throw Error('Wrong number of IPMI flash parts.');
  const files=[];
  for(let i=0;i<parts.length;i++){
    const p=parts[i],[name,offset]=expected[i];
    if(p.path!==name||p.offset!==offset||!Number.isInteger(p.byteLength)||p.byteLength<=0||
       p.byteLength>(offset===APP?APP_SIZE:offset===TABLE?0x1000:FLASH)||
       !/^[0-9a-f]{64}$/.test(p.sha256)||!/^[0-9a-f]{32}$/.test(p.md5))throw Error('Unsafe IPMI binary metadata.');
    const url=new URL(name,base);if(url.origin!==base.origin)throw Error('Firmware must be hosted locally.');
    const response=await fetch(url,{cache:'no-store'});if(!response.ok)throw Error('Missing '+name);
    const bytes=new Uint8Array(await response.arrayBuffer());
    if(bytes.length!==p.byteLength||await sha(bytes)!==p.sha256)throw Error('Firmware hash/length mismatch: '+name);
    if(offset===APP&&!validApp(bytes))throw Error('Not an ESP32-S3 application.');
    if(offset===TABLE&&!validTable(bytes,'single'))throw Error('Unexpected new partition table.');
    if(offset===0&&(bytes.length!==FLASH||bytes[0]!==0xe9||!validTable(bytes.slice(TABLE,TABLE+0x1000),'single')||
        !validApp(bytes.slice(APP,NVS[0]))||!erased(bytes.slice(HISTORY[0],HISTORY[0]+HISTORY[1]))||
        !erased(bytes.slice(NVS[0]))))throw Error('Invalid full image or non-empty data partition.');
    files.push({...p,bytes});
  }
  return files;
}
function binary(bytes){let result='';for(let i=0;i<bytes.length;i+=8192)result+=String.fromCharCode(...bytes.subarray(i,i+8192));return result;}
async function verifiedRead(loader,address,size){
  const a=await loader.readFlash(address,size),b=await loader.readFlash(address,size);
  if(a.length!==size||!equal(a,b))throw Error('Flash read incomplete or inconsistent at 0x'+address.toString(16));
  return a;
}
export async function securityCheck(loader){
  // ESP32-S3 EFUSE_RD_REPEAT_DATA1/2/3 (ESP-IDF v5.5 efuse_reg.h).
  const regs=[];
  for(const addr of [0x60007034,0x60007038,0x6000703c]){
    const v=await loader.readReg(addr);if(!Number.isInteger(v))throw Error('Cannot inspect security eFuses.');regs.push(v>>>0);
  }
  const crypt=(regs[0]>>>18)&7;
  const encrypted=((crypt&1)+((crypt>>>1)&1)+((crypt>>>2)&1))%2!==0;
  if(encrypted||(regs[1]&(1<<20))||(regs[2]&0x21))throw Error('Encrypted, secure-boot or restricted download devices are unsupported.');
}
async function downloadBackup(mac,table,history,nvs){
  const b64=b=>btoa(binary(b));
  const record={format:'ipmi-private-partition-backup-v1',date:new Date().toISOString(),mac,
    warning:'PRIVATE: contains Wi-Fi, web login and Matter credentials. Never publish.',
    regions:[{address:TABLE,data:b64(table),sha256:await sha(table)},{address:HISTORY[0],data:b64(history),sha256:await sha(history)},{address:NVS[0],data:b64(nvs),sha256:await sha(nvs)}]};
  const url=URL.createObjectURL(new Blob([JSON.stringify(record)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download='IPMI-PRIVATE-'+mac.replaceAll(':','')+'-'+Date.now()+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
export async function flashConnected(files,mode,board,status,log){
  if(!navigator.serial)throw Error('Web Serial requires desktop Chrome/Edge over HTTPS.');
  if(!['update','migrate'].includes(mode))throw Error('Invalid non-destructive operation.');
  // The chooser must run directly from the user's click, before any imports/awaits.
  const port=await navigator.serial.requestPort();
  const {ESPLoader,Transport}=await import('./vendor/esptool-js-0.5.7.js');
  const transport=new Transport(port);
  const terminal={clean(){},writeLine(t){log(t+'\n')},write(t){log(t)}};
  const loader=new ESPLoader({transport,baudrate:115200,terminal,debugLogging:false});
  let writing=false,complete=false;
  try{
    status('Connecting to ESP32-S3 bootloader…');await loader.main();
    if(!await preserveFlash(loader,files,mode,board,status,()=>{writing=true;},downloadBackup,confirm))return;
    complete=true;
    await loader.after('hard_reset');
    status('Flash verified. Settings and history unchanged before reboot. Wait for Wi-Fi and Matter; use RESET if the controller does not restart.');
  }catch(e){
    if(writing&&!complete)throw Error(e.message+' Flash may be incomplete. Keep USB connected, do NOT reconnect PC control wiring; use the documented USB recovery.');
    throw e;
  }finally{try{await transport.disconnect();}catch(e){log('Serial disconnect: '+e.message+'\n')}}
}

// Separable transaction for mocked USB regression tests. No erase-all operation is used.
export async function preserveFlash(loader,files,mode,board,status,onWrite,backup,confirmAction){
  if(!['update','migrate'].includes(mode))throw Error('Invalid preserving operation.');
  if(files.length!==(mode==='migrate'?2:1)||files[0].offset!==APP||!validApp(files[0].bytes)||
      (mode==='migrate'&&(files[1].offset!==TABLE||!validTable(files[1].bytes,'single'))))throw Error('Unsafe operation offsets or images.');
    if(loader.chip.CHIP_NAME!=='ESP32-S3'||await loader.getFlashSize()!==4096)throw Error('Expected an ESP32-S3 with exactly 4 MB flash.');
    await securityCheck(loader);
    if(board==='s3-4m-psram2'&&await loader.chip.getPsramCap(loader)!==2)throw Error('Selected variant requires embedded 2 MB PSRAM.');
    const mac=await loader.chip.readMac(loader);
    status('Reading and checking the connected partition table…');
    const old=await verifiedRead(loader,TABLE,0x1000);
    if(!validTable(old,mode==='migrate'?'dual':'single'))throw Error(mode==='migrate'?'Not the exact preview.4/.5 layout. Use Update for an already migrated device; use the documented recovery path for other layouts.':'Not the single-app layout. Select Migrate for preview.4/.5; do not use Update on an older layout.');
    status('Reading and verifying private history and NVS…');
    const history=await verifiedRead(loader,...HISTORY),nvs=await verifiedRead(loader,...NVS);
    if(mode==='migrate'){
      await backup(mac,old,history,nvs);
      if(!confirmAction('Private data backup downloaded for '+mac+'. Confirm you have saved it securely, the PC is safe and this is the correct board. Convert to the single-app layout now?')){status('Cancelled, no flash written. Reset the board to resume operation.');return false;}
    }else if(!confirmAction('Update Mini IPMI '+mac+'? The controller will be offline while flashing. Only the application will be written.')){status('Cancelled, no flash written. Reset the board to resume operation.');return false;}
    onWrite();
    // Keep app and table separate: write/verify application before selecting factory.
    for(const f of files){
      status('Writing '+f.path+' — keep USB connected…');
      await loader.writeFlash({fileArray:[{data:binary(f.bytes),address:f.offset}],flashSize:'keep',flashMode:'keep',flashFreq:'keep',eraseAll:false,compress:true,
        calculateMD5Hash:()=>f.md5,reportProgress:(_,done,total)=>status('Writing '+f.path+' '+Math.round(100*done/total)+'%')});
    }
    status('Verifying table and unchanged settings…');
    if(!validTable(await verifiedRead(loader,TABLE,0x1000),'single')||
       !equal(history,await verifiedRead(loader,...HISTORY))||!equal(nvs,await verifiedRead(loader,...NVS)))throw Error('Data verification failed. Keep the device disconnected from PC control wiring.');
    return true;
}
