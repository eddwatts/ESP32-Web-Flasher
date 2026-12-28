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
  ui.boardRow.hidden=(p==='ipmi');
  ui.orientationRow.hidden=!entry.flipped;
  if(!entry.flipped)ui.orientation.value='normal';
  const isFull=mode()==='full';
  ui.ackText.textContent=isFull
   ?'I have backed up any important data. I understand that the full install may erase settings, pairing, logs, and files.'
   :'I confirm the device already runs this project, board variant, and compatible flash partition layout.';
  const title=`${entry.name} · ${entry.version}`;
  const hint=p==='stats'
   ? (isFull ? 'Full installation writes a merged image. Changing from EmojiPad can destroy the previous filesystem, calibration and logs. Choose erase data when prompted if you want a completely clean install.'
             : 'Update is ONLY for an existing PC Stats installation with the matching partition table and board variant. It writes the application at 0x10000 and does not fix missing or incompatible log partitions.')
   :p==='emoji'
    ? (isFull?'Full installation can erase EmojiPad profiles, cached sounds, and stored macros. Back up first.':'Update is ONLY for a matching EmojiPad firmware and board; it will not convert PC Stats Display safely.')
    : (isFull?'Mini IPMI full flash may reset Wi-Fi, Matter pairing, login settings and lock configuration. Never flash an unknown ESP32-S3 device just because its chip matches.':'Mini IPMI has dual OTA slots. For ordinary updates, use Firmware Update in the device web dashboard; writing at a fixed USB offset can target the wrong slot.');
  ui.notice.textContent=`${title}. ${hint}`;
  ui.notice.classList.toggle('warning',isFull||p==='ipmi');
  ui.install.replaceChildren();
  ui.status.textContent='';
  if(!ui.ack.checked){ui.status.textContent='Confirm the selected operation to check the available firmware image.';return;}
  if(p==='ipmi'&&!isFull){ui.status.textContent='Use the built-in authenticated Mini IPMI web updater for normal upgrades. The browser USB update option is disabled for safety.';return;}
  const key=selectedKey();
  const path=`firmware/${key}/${mode()}.json`;
  ui.status.textContent='Checking published firmware…';
  try{
    const manifest=await loadIfPresent(path);
    const part=verifyManifest(manifest,p,mode());
    const binURL=new URL(part,new URL(path,location.href));
    if(binURL.origin!==location.origin)throw Error('Firmware must be hosted alongside this site.');
    const response=await fetch(binURL,{method:'HEAD',cache:'no-store'});
    if(!response.ok)throw Error(`Firmware binary missing: ${binURL.pathname}`);
    if(seq!==revision)return;
    const installer=document.createElement('esp-web-install-button');
    installer.setAttribute('manifest',new URL(path,location.href).href);
    const button=document.createElement('button');button.slot='activate';button.textContent=`Connect & ${isFull?'install':'update'} over USB`;
    button.style.cssText='border:none;background:#48aaff;color:#081324;border-radius:12px;font-weight:800;font-size:1rem;padding:13px 20px;cursor:pointer';
    installer.append(button);
    ui.install.replaceChildren(installer);
    ui.status.textContent=`Ready for ${key}. Select the correct USB serial port. Check the erase-data choice in the install dialog.`;
  }catch(e){
    if(seq!==revision)return;
    ui.status.textContent='Not published yet: the signed-off firmware binary and manifest must be added to this GitHub Pages site before flashing is enabled.';
    console.info(e.message);
  }
}
async function start(){
  try{catalog=await loadIfPresent('catalog.json');}
  catch(e){ui.status.textContent='Cannot load catalog.json; host with GitHub Pages or a local HTTP server.';return;}
  ui.project.addEventListener('change',()=>render({resetAck:true,resetBoard:true}));
  ui.board.addEventListener('change',()=>render({resetAck:true}));
  ui.orientation.addEventListener('change',()=>render({resetAck:true}));
  document.querySelectorAll('input[name="mode"]').forEach(x=>x.addEventListener('change',()=>render({resetAck:true})));
  ui.ack.addEventListener('change',()=>render());
  render({resetBoard:true});
}
start();
