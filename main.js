// Static manifest selector. No firmware images are bundled in this starter kit.
// The install control is only created if the selected JSON manifest AND its local binary parts exist.
'use strict';
const $ = s => document.querySelector(s);
const ui = {
  project:$('#project'), board:$('#board'), orientation:$('#orientation'), ack:$('#ack'),
  notice:$('#notice'),status:$('#status'),install:$('#install-area'), boardRow:$('#board-row'),
  orientationRow:$('#orientation-row'),ackText:$('#ack-text')
};
let catalog = {};
let revision = 0;
let unsupportedIPMILink = false;
const mode = () => document.querySelector('input[name="mode"]:checked').value;
const selectedKey = () => {
  const project = ui.project.value;
  const variant = ui.board.value;
  const flip = project==='stats' && ui.orientation.value==='flipped' ? '-flipped' : '';
  return `${project}-${variant}${flip}`;
};
function setOptions(boardList){
  const old = ui.board.value;
  ui.board.replaceChildren();
  boardList.forEach(b => {
    const option = document.createElement('option');option.value=b.id;option.textContent=b.name;ui.board.append(option);
  });
  if(boardList.some(b=>b.id===old)) ui.board.value=old;
}
async function loadIfPresent(url){
  const response=await fetch(url,{cache:'no-store'});
  if(!response.ok)throw new Error(`Missing ${url} (HTTP ${response.status})`);
  return response.json();
}
function verifyManifest(manifest,project,currentMode){
  if(!manifest||manifest.builds?.length!==1||manifest.builds[0].chipFamily!=='ESP32-S3') throw Error('Unsupported firmware manifest: expected one ESP32-S3 build.');
  const parts=manifest.builds[0].parts;
  if(!Array.isArray(parts)||parts.length!==1)throw Error('Expected exactly one pre-built binary per operation.');
  const requiredOffset = currentMode==='full' ? 0 : 65536;
  if(parts[0].offset!==requiredOffset)throw Error(`Unsafe image offset (expected 0x${requiredOffset.toString(16)}).`);
  if(typeof parts[0].path!=='string'||!parts[0].path.endsWith('.bin')||parts[0].path.includes('://')||parts[0].path.startsWith('/'))throw Error('Manifest must use a local .bin file.');
  return parts[0].path;
}
async function render({resetAck=false,resetBoard=false}={}){
  const seq=++revision;
  if(resetAck)ui.ack.checked=false;
  const p=ui.project.value;const entry=catalog[p];
  if(!entry)return;
  if(resetBoard)setOptions(entry.boards);
  ui.boardRow.hidden=false;
  ui.orientationRow.hidden=!entry.flipped;
  if(!entry.flipped)ui.orientation.value='normal';
  const isFull=mode()==='full';
  ui.ack.disabled=p==='ipmi'&&(unsupportedIPMILink||!entry.boards.length);
  ui.ackText.textContent=isFull
   ?(p==='ipmi'?'I confirm this is a 4 MB flash / 2 MB QSPI PSRAM Mini IPMI board, and understand that full flash may erase settings, pairing and history.':'I have backed up any important data. I understand that the full install may erase settings, pairing, logs, and files.')
   :p==='ipmi'
     ?'I confirm this is my 4 MB flash / 2 MB QSPI PSRAM Mini IPMI board, the PC is safe with control/thermal protection temporarily unavailable, and other serial programs are closed.'
     :'I confirm the device already runs this project, board variant, and compatible flash partition layout.';
  const title=`${entry.name} · ${entry.version}`;
  const hint=p==='stats'
   ? (isFull ? 'Full installation writes a merged image. Changing from EmojiPad can destroy the previous filesystem, calibration and logs. Choose erase data when prompted if you want a completely clean install.'
             : 'Update is ONLY for an existing PC Stats installation with the matching partition table and board variant. It verifies the installed partition table and writes only the application at 0x10000. No full-chip erase.')
   :p==='emoji'
    ? (isFull?'Full installation can erase EmojiPad profiles, cached sounds, and stored macros. Back up first.':'Update verifies the matching EmojiPad partition table and writes only the application at 0x10000. No full-chip erase; it will not convert PC Stats Display.')
    : (isFull?'Mini IPMI full flash requires the ESP32-S3 with 4 MB flash and 2 MB QSPI PSRAM. It may reset Wi-Fi, Matter pairing, login settings and lock configuration. Never flash an unknown ESP32-S3 device just because its chip matches.':'Update verifies the ESP32-S3 has 4 MB flash, 2 MB PSRAM and the single-app layout, then writes only the application at 0x10000. Wi-Fi, login, Matter and power history are untouched.');
  ui.notice.textContent=`${title}. ${hint}`;
  ui.notice.classList.toggle('warning',isFull||p==='ipmi');
  ui.install.replaceChildren();
  ui.status.textContent='';
  if(p==='ipmi'&&!entry.boards.length){ui.ack.checked=false;ui.status.textContent='Supported Mini IPMI firmware catalog entry missing. No flash operation enabled.';return;}
  if(p==='ipmi'&&unsupportedIPMILink){
    ui.ack.checked=false;
    ui.status.textContent='The board requested by this link is no longer supported by the published IPMI firmware. Use your own matching local build; no flash operation enabled. Open the flasher without the old board link to choose a supported device.';return;
  }
  if(!ui.ack.checked){ui.status.textContent='Confirm the selected operation to check the available firmware image.';return;}
  const key=selectedKey();
  const selectedMode=mode();const path=`firmware/${key}/${selectedMode}.json`;
  ui.status.textContent='Checking published firmware…';
  try{
    const manifest=await loadIfPresent(path);
    if(p==='ipmi'||!isFull){
      const base=new URL(path,location.href);
      let flash;
      if(p==='ipmi'){
        const ipmi=await import('./ipmi-usb.mjs');
        const files=await ipmi.loadParts(manifest,ui.board.value,selectedMode,base,entry.version);
        flash=(status,log)=>ipmi.flashConnected(files,selectedMode,manifest.board,status,log);
      }else{
        const display=await import('./display-usb.mjs?v=20261230-bootloader');
        const payload=await display.loadDisplayUpdate(manifest,p,key.slice(p.length+1),base,entry.version);
        flash=(status,log)=>display.flashDisplayConnected(payload,status,log);
      }
      if(seq!==revision)return;
      if(!isFull){
        const button=document.createElement('button');button.textContent='Connect & update over USB';
        const log=document.createElement('pre');log.setAttribute('aria-live','polite');
        let working=false;
        button.addEventListener('click',async()=>{
          if(working)return;working=true;button.disabled=true;
          const controls=[ui.project,ui.board,ui.orientation,ui.ack,...document.querySelectorAll('input[name="mode"]')];
          controls.forEach(c=>c.disabled=true);
          const beforeUnload=e=>{e.preventDefault();e.returnValue='';};
          window.addEventListener('beforeunload',beforeUnload);
          try{
            await flash(msg=>{ui.status.textContent=msg;},msg=>{log.textContent=(log.textContent+msg).slice(-6000);log.scrollTop=log.scrollHeight;});
          }catch(e){ui.status.textContent='Stopped: '+e.message;console.error(e);}
          finally{controls.forEach(c=>c.disabled=false);window.removeEventListener('beforeunload',beforeUnload);working=false;button.disabled=false;}
        });
        ui.install.replaceChildren(button,log);ui.status.textContent='Verified firmware files. Connect the matching USB device in bootloader mode (the COM port may change); no full-chip erase. No flash writes occur until the layout is verified and you confirm.';return;
      }
    }
    // Never pass an application-only image into ESP Web Tools. Its
    // new-install policy can erase the entire flash before writing.
    if(!isFull)throw Error('Unsafe update fallback blocked.');
    if(manifest.new_install_prompt_erase!==true)throw Error('Full-flash manifest does not enable the erase choice.');
    const part=verifyManifest(manifest,p,selectedMode);
    const binURL=new URL(part,new URL(path,location.href));
    if(binURL.origin!==location.origin)throw Error('Firmware must be hosted alongside this site.');
    const response=await fetch(binURL,{method:'HEAD',cache:'no-store'});
    if(!response.ok)throw Error(`Firmware binary missing: ${binURL.pathname}`);
    if(seq!==revision)return;
    const installer=document.createElement('esp-web-install-button');
    installer.setAttribute('manifest',new URL(path,location.href).href);
    const button=document.createElement('button');button.slot='activate';button.textContent=`Connect & install over USB`;
    button.style.cssText='border:none;background:#48aaff;color:#081324;border-radius:12px;font-weight:800;font-size:1rem;padding:13px 20px;cursor:pointer';
    installer.append(button);
    ui.install.replaceChildren(installer);
    ui.status.textContent=`Ready for ${key}. Select the correct USB serial port. Check the erase-data choice in the install dialog.`;
  }catch(e){
    if(seq!==revision)return;
    ui.status.textContent='Firmware unavailable or failed validation: '+e.message+' No flash operation enabled.';
    console.info(e.message);
  }
}
async function start(){
  try{catalog=await loadIfPresent('catalog.json');}
  catch(e){ui.status.textContent='Cannot load catalog.json; host with GitHub Pages or a local HTTP server.';return;}
  if(catalog.ipmi)catalog.ipmi.boards=catalog.ipmi.boards.filter(b=>b.id==='s3-4m-psram2');
  ui.project.addEventListener('change',()=>render({resetAck:true,resetBoard:true}));
  ui.board.addEventListener('change',()=>render({resetAck:true}));
  ui.orientation.addEventListener('change',()=>render({resetAck:true}));
  document.querySelectorAll('input[name="mode"]').forEach(x=>x.addEventListener('change',()=>render({resetAck:true})));
  ui.ack.addEventListener('change',()=>render());
  const params=new URLSearchParams(location.search);
  if(Object.hasOwn(catalog,params.get('project')))ui.project.value=params.get('project');
  const requestedBoard=params.get('board');
  unsupportedIPMILink=ui.project.value==='ipmi'&&params.has('board')&&!catalog.ipmi.boards.some(b=>b.id===requestedBoard);
  setOptions(catalog[ui.project.value].boards);
  if(catalog[ui.project.value].boards.some(b=>b.id===params.get('board')))ui.board.value=params.get('board');
  if(['full','update'].includes(params.get('mode')))document.querySelector(`input[name="mode"][value="${params.get('mode')}"]`).checked=true;
  render({resetAck:true});
}
start();
