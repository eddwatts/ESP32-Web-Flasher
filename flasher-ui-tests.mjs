import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const code=readFileSync(new URL('./main.js',import.meta.url),'utf8');
const data=JSON.parse(readFileSync(new URL('./catalog.json',import.meta.url),'utf8'));
assert.deepEqual(data.ipmi.boards.map(b=>b.id),['s3-4m-psram2']);
assert.deepEqual(data.stats.boards.map(b=>b.id),['n','r','c']);
assert.deepEqual(data.emoji.boards.map(b=>b.id),['c','r']);
function el(value=''){
  return {value,checked:false,disabled:false,hidden:false,textContent:'',children:[],classList:{toggle(){}},
    setAttribute(name,value){this[name]=value},addEventListener(type,fn){this[type]=fn},replaceChildren(...kids){this.children=kids;if(!kids.length)this.value='';},
    append(k){this.children.push(k);if(this.children.length===1&&k.value)this.value=k.value;}};
}
async function setup(search,oldCatalog=false,firmware=null,failModule=false){
  const elements=Object.fromEntries(['project','board','orientation','ack','notice','status','install-area','board-row','orientation-row','ack-text'].map(k=>['#'+k,el()]));
  elements['#project'].value='stats';elements['#orientation'].value='normal';
  const update=el('update'),full=el('full');update.checked=true;
  const document={querySelector(sel){if(sel==='input[name="mode"]:checked')return full.checked?full:update;
    if(sel==='input[name="mode"][value="update"]')return update;
    if(sel==='input[name="mode"][value="full"]')return full;
    assert(sel in elements,sel);return elements[sel];},
    querySelectorAll(){return [update,full]},createElement(tag){return {...el(),tag,style:{}}}};
  const catalog=structuredClone(data);
  if(oldCatalog)catalog.ipmi.boards.push({id:'s3-4m',name:'No PSRAM'});
  const requests=[];
  const imports=[];
  const context=vm.createContext({document,location:{search,href:'https://test.invalid/',origin:'https://test.invalid'},URL,URLSearchParams,console,
    mockImport:async name=>{
      imports.push(name);
      if(failModule)throw Error('mock update module refused');
      return {loadDisplayUpdate:async()=>({}),loadParts:async()=>[],flashDisplayConnected:async()=>{},flashConnected:async()=>{}};
    },
    fetch:async(url,opts)=>{requests.push(String(url));if(url==='catalog.json')return {ok:true,json:async()=>catalog};
      if(firmware&&String(url).endsWith('.json'))return {ok:true,json:async()=>firmware};
      if(firmware&&opts?.method==='HEAD')return {ok:true};
      throw Error('Unexpected fetch '+url);
    }});
  await vm.runInContext(code.replaceAll("await import(", "await mockImport(").replace(/start\(\);\s*$/,'start();'),context);
  return {elements,requests,context,imports,full,update};
}
const legacy=await setup('?project=ipmi&board=s3-4m&mode=update',true);
assert.deepEqual(legacy.elements['#board'].children.map(x=>x.value),['s3-4m-psram2']);
assert(legacy.elements['#ack'].disabled);
assert.match(legacy.elements['#status'].textContent,/no longer supported/);
legacy.elements['#ack'].checked=true;
await vm.runInContext('render()',legacy.context);
assert.deepEqual(legacy.requests,['catalog.json']);
assert.equal(legacy.elements['#install-area'].children.length,0);
legacy.elements['#project'].value='stats';await vm.runInContext('render({resetAck:true,resetBoard:true})',legacy.context);
assert(!legacy.elements['#ack'].disabled);
assert.equal(legacy.elements['#board'].children.length,3);
const supported=await setup('?project=ipmi&board=s3-4m-psram2&mode=update');
assert(!supported.elements['#ack'].disabled);
assert.equal(supported.elements['#board'].value,'s3-4m-psram2');
assert.match(supported.elements['#status'].textContent,/Confirm the selected operation/);
const normal=await setup('?project=emoji&board=r');
assert.equal(normal.elements['#board'].value,'r');
assert(!normal.elements['#ack'].disabled);
console.log('PASS: sole IPMI board in catalogue and UI, old-link refusal even with stale catalogue, Stats Display and EmojiPad selectors unchanged');

// In every Update path the UI must create an ordinary USB update button,
// never the ESP Web Tools custom element (even on failed validation).
const manifest={new_install_prompt_erase:true,builds:[{chipFamily:'ESP32-S3',parts:[{path:'update.bin',offset:65536}]}]};
for(const project of ['stats','emoji','ipmi']){
  const t=await setup('?project='+project+'&mode=update',false,manifest);
  t.elements['#ack'].checked=true;await vm.runInContext('render()',t.context);
  assert.equal(t.elements['#install-area'].children[0].tag,'button');
  assert.match(t.imports[0],project==='ipmi'?/ipmi-usb/:/display-usb/);
  const fail=await setup('?project='+project+'&mode=update',false,manifest,true);
  fail.elements['#ack'].checked=true;await vm.runInContext('render()',fail.context);
  assert.equal(fail.elements['#install-area'].children.length,0);
  assert.match(fail.elements['#status'].textContent,/No flash operation enabled/);
}
const fullManifest={new_install_prompt_erase:true,builds:[{chipFamily:'ESP32-S3',parts:[{path:'full.bin',offset:0}]}]};
const tf=await setup('?project=stats&mode=full',false,fullManifest);
tf.elements['#ack'].checked=true;await vm.runInContext('render()',tf.context);
assert.equal(tf.elements['#install-area'].children[0].tag,'esp-web-install-button');
const tfBad=await setup('?project=stats&mode=full',false,{...fullManifest,new_install_prompt_erase:false});
tfBad.elements['#ack'].checked=true;await vm.runInContext('render()',tfBad.context);
assert.equal(tfBad.elements['#install-area'].children.length,0);
console.log('PASS: all three update modes avoid ESP Web Tools including failure paths; only Full flash uses it with the erase prompt enabled');
