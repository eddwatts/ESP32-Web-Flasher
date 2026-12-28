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
    addEventListener(type,fn){this[type]=fn},replaceChildren(...kids){this.children=kids;if(!kids.length)this.value='';},
    append(k){this.children.push(k);if(this.children.length===1&&k.value)this.value=k.value;}};
}
async function setup(search,oldCatalog=false){
  const elements=Object.fromEntries(['project','board','orientation','ack','notice','status','install-area','board-row','orientation-row','ack-text'].map(k=>['#'+k,el()]));
  elements['#project'].value='stats';elements['#orientation'].value='normal';
  const update=el('update'),full=el('full');update.checked=true;
  const document={querySelector(sel){if(sel==='input[name="mode"]:checked')return full.checked?full:update;
    if(sel==='input[name="mode"][value="update"]')return update;
    if(sel==='input[name="mode"][value="full"]')return full;
    assert(sel in elements,sel);return elements[sel];},
    querySelectorAll(){return [update,full]},createElement(){return el()}};
  const catalog=structuredClone(data);
  if(oldCatalog)catalog.ipmi.boards.push({id:'s3-4m',name:'No PSRAM'});
  const requests=[];
  const context=vm.createContext({document,location:{search},URLSearchParams,console,
    fetch:async(url)=>{requests.push(url);assert.equal(url,'catalog.json');return {ok:true,json:async()=>catalog}}});
  await vm.runInContext(code.replace(/start\(\);\s*$/,'start();'),context);
  return {elements,requests,context};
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
