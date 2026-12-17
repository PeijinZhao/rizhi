
/* Run with node tests/study_ui.cjs <built HTML>. jsdom is a test-only dependency.
   No requests leave this in-memory browser. */
const {JSDOM,VirtualConsole}=require('jsdom');
const assert=require('node:assert/strict'),fs=require('node:fs');
const html=fs.readFileSync(process.argv[2],'utf8');
let win,doc,errors=[],db={rev:0,spaces:[]},files=[];
const vc=new VirtualConsole();
vc.on('jsdomError',e=>{if(!e.message.includes('stylesheet')){errors.push(e.message);console.error(e.detail?.stack||e.message);}});
function start(hash){
  win=new JSDOM(html,{url:'https://example.invalid/'+hash,runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){
    w.scrollTo=w.HTMLElement.prototype.scrollIntoView=w.HTMLElement.prototype.setPointerCapture=()=>{};
    w.confirm=()=>true;
    for(const [k,v] of [['clientWidth',920],['clientHeight',620]])Object.defineProperty(w.HTMLElement.prototype,k,{get:()=>v});
  }}).window;
  doc=win.document;
  win.api=async(method,path,body)=>{
    if(path!=='/api/spaces')return {ok:false};
    if(method==='POST')db=JSON.parse(JSON.stringify({rev:db.rev+1,spaces:body.spaces}));
    return {ok:true,data:JSON.parse(JSON.stringify(db))};
  };
  win.downloadBlob=(blob,name)=>files.push(name);
}
const $=s=>doc.querySelector(s),$$=s=>[...doc.querySelectorAll(s)],wait=(ms=25)=>new Promise(r=>setTimeout(r,ms));
const click=s=>{assert($(s),s);$(s).click();};
const act=(k,v)=>click('[data-w="'+k+'"]'+(v?'[data-v="'+v+'"]':''));
const field=(s,v,e='input')=>{assert($(s),s);$(s).value=v;$(s).dispatchEvent(new win.Event(e,{bubbles:true}));};
const cache=()=>JSON.parse(win.localStorage.getItem('rizhi_spaces_v1'));
const nodes=()=>cache().spaces[0].nodes;
function pointer(el,type,x,y,multi=false){
  const handler=$('#wsSurface')['onpointer'+type];
  assert(handler,'pointer '+type);handler({target:el,clientX:x,clientY:y,shiftKey:multi,button:0,pointerId:1,preventDefault(){}});
}
function drag(el,x,y,u,v,multi=false){
  pointer(el,'down',x,y,multi);pointer($('#wsSurface'),'move',u,v,multi);pointer($('#wsSurface'),'up',u,v,multi);
}
async function run(){
  start('#home');
  assert($('#rzResume button'));assert.equal($$('#nav svg').length,14);
  click('#menuBtn');assert(doc.documentElement.classList.contains('rail'));click('#menuBtn');
  click('#rzFocus');assert(doc.documentElement.classList.contains('rz-focus'));click('#rzFocus');
  field('#rz-size','22');assert.equal(doc.documentElement.style.getPropertyValue('--reading-size'),'22px');
  click('[data-tab=insights]');await wait();
  const allCount=$$('#rtRows button').length;
  assert(allCount>0);assert(!$('.duration-audit').textContent.includes('NaN'));
  console.log('Time audit', $('.kpis .kpi:last-child b').textContent,$('.duration-audit summary').textContent);
  field('#rtPick','未知','change');const missing=$$('#rtRows button').length;
  field('#rtPick','历史备份','change');assert(missing+$$('#rtRows button').length<=allCount);
  click('[data-tab=spaces]');await wait();
  act('new','4');field('#wsName','是否存在自由意志？');click('#wsCreate button');await wait();
  assert.equal($$('.ws-node').length,5);assert.equal($$('.wb-relation').length,3);
  const before=nodes(),basis=before.map(n=>n.parent);
  drag($('#wsSurface'),-50,-50,1300,900,true);
  assert.equal($$('.wb-selected').length,5);
  drag($('.ws-node b'),120,100,170,140);
  const translated=nodes();assert(translated.every((n,i)=>n.xy[0]>before[i].xy[0]));
  assert.deepEqual(basis,translated.map(n=>n.parent));
  act('undo');assert.deepEqual(nodes(),before);act('redo');
  drag($('#wsSurface'),10,10,10,10);
  drag($('.ws-node b'),90,90,90,90,true);assert.equal($$('.wb-selected').length,1);
  act('group');field('#wbColor','#a7b8d0','change');field('#wbStage','待修订','change');field('#wbDue','0','change');field('#wbTo',nodes()[1].id,'change');act('applyGroup');
  assert.equal(nodes()[0].stage,'待修订');assert.equal(nodes()[0].links[0].kind,'支持');
  assert.equal(nodes()[0].color,'#A7B8D0');
  act('mode','outline');assert.equal($$('.ws-line').length,5);assert.equal($$('.ws-line.toned').length,1);
  act('mode','map');act('child');field('#wsTitle','假说');field('#wsText','## 我的想法\n[[核心主张]] $x^2$');
  field('#wsColor','#322a40','change');assert.equal(nodes().at(-1).color,'#322A40');
  assert($('.ws-node.chosen.toned'));click('.tone-auto');assert.equal(nodes().at(-1).color,undefined);
  act('undo');assert.equal(nodes().at(-1).color,'#322A40');
  field('#wsHex','abcdef');act('exactTone');assert.equal(nodes().at(-1).color,'#ABCDEF');
  act('tone','#397766');assert.equal(nodes().at(-1).color,'#397766');
  act('mode','write');assert($('#wsLive math'));assert($('#wsSplit'));
  act('panel','search');field('#wsQuery','人');await wait(230);act('ref');act('clues');assert($('#wsMatches').textContent.includes('本地匹配'));act('panel','note');assert($('.ws-quote'));
  act('mode','board');assert.equal($$('.ws-node').length,6);
  click('.ws-root button');field('#wsHex','#af1650');act('branchTone');
  assert(nodes().every(n=>n.color==='#AF1650'));act('undo');
  assert.equal(nodes().at(-1).color,'#397766');
  act('export');act('file','md');act('file','svg');act('file','canvas');assert.equal(files.length,3);
  click('[data-act=modal-close]');click('[data-tab=home]');await wait();
  act('review');click('.rz-answer summary');act('rate','7');assert.equal(nodes()[0].stage,'已掌握');
  act('organize');field('#rzPick','已掌握','change');assert.equal($$('#rzResults .rz-item').length,1);
  click('#rzResults .rz-item');await wait();assert($('.wb-canvas'));await wait(850);
  assert.equal(cache().pending,false);const hash=win.location.hash;win.close();
  start(hash);await wait(980);
  assert.equal(nodes().at(-1).color,'#397766');assert.equal($$('.ws-node').length,6);assert.deepEqual(nodes()[0].xy,translated[0].xy);
  win.close();
  const many=Array.from({length:150},(_,i)=>({
    id:'sn'+i,parent:i?'sn'+Math.floor((i-1)/4):null,type:'概念',title:'概念 '+i,
    text:i?'':'如何理解不同的概念，以及它们彼此之间的关系？'.repeat(155),
    refs:[],links:i>10?[{id:'sn'+(i-10),kind:'支持'}]:[]
  }));
  db={rev:1,spaces:[{id:'sstress',nodes:many}]};start('#spaces/sstress');await wait(1000);
  assert.equal($$('.ws-node').length,150);act('mode','board');
  assert.equal($$('.wb-relation').length,139);
  act('fit');assert(!$('#wsWorld').style.transform.includes('NaN'));
  act('mode','write');assert($('#wsText').value.length>3000);
  act('mode','outline');assert.equal($$('.ws-line').length,150);
  click('#themeBtn');assert(doc.documentElement.dataset.theme);
  console.log('150 nodes, 139 relations and 3,000+ character note passed');win.close();
  if(process.argv[3])for(const snapshot of JSON.parse(fs.readFileSync(process.argv[3],'utf8'))){
    db=snapshot;start('#spaces');await wait(980);
    if(db.spaces.length){
      assert.equal($$('.ws-hub button[data-go]').length,db.spaces.length);
      click('.ws-hub button[data-go]');await wait();act('mode','board');
      assert.equal($$('.ws-node').length,db.spaces[0].nodes.length);
      assert.deepEqual(cache().spaces,snapshot.spaces);
    }
    win.close();
  }
  assert.deepEqual(errors,[]);console.log('Study UI smoke test passed');
}
run().catch(e=>{console.error(e.stack);process.exit(1);});

