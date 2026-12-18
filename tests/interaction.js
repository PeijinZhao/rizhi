// Browser fixture with an in-memory server. No calls to the user's local service.
(async () => {
  const q=s=>document.querySelector(s);
  const check=(ok,msg)=>{if(!ok)throw Error(msg);};
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const action=(a,v)=>q('[data-w="'+a+'"]'+(v?'[data-v="'+v+'"]':'')).click();
  const state=()=>JSON.parse(localStorage.getItem('rizhi_spaces_v1'));
  const nodes=()=>state().spaces[0].nodes;
  const card=i=>q('.ws-node[data-id="'+nodes()[i].id+'"]');
  function drop(source,target){
    const data=new Map();
    const transfer={setData:(k,v)=>data.set(k,v),getData:k=>data.get(k)||''};
    for(const [el,type] of [[card(source).querySelector('button'),'dragstart'],[card(target),'dragover'],[card(target),'drop']]){
      const e=new Event(type,{bubbles:true,cancelable:true});
      Object.defineProperty(e,'dataTransfer',{value:transfer});
      el.dispatchEvent(e);
    }
  }
  let db=JSON.parse(window.seed||'{"rev":0,"spaces":[]}');
  bridgeConnect=async()=>false;
  api=async(method,path,body)=>{
    if(path!=='/api/spaces')return {ok:false};
    if(method==='POST')db=JSON.parse(JSON.stringify({rev:db.rev+1,spaces:body.spaces}));
    return {ok:true,data:JSON.parse(JSON.stringify(db))};
  };
  if(db.rev){
    await wait(1100);
    navigate('#spaces/'+db.spaces[0].id);await wait(100);
    check(nodes()[2].parent===nodes()[1].id && card(2),'reload hierarchy');
    action('mode','board');
    check(nodes()[2].xy[0]===db.spaces[0].nodes[2].xy[0] && card(2),'reload board');
    window.result='PASS';return;
  }
  navigate('#spaces');await wait(100);
  action('new','4');q('#wsName').value='测试';q('#wsCreate button').click();await wait(100);
  check(document.querySelectorAll('.wb-relation').length===3,'relations');
  action('mode','map');
  const before=nodes();
  drop(2,1);
  check(nodes()[2].parent===before[1].id,'reparent');
  const valid=JSON.stringify(nodes());
  drop(1,2);drop(0,1);drop(2,2);
  check(JSON.stringify(nodes())===valid,'invalid drop');
  action('undo');check(JSON.stringify(nodes())===JSON.stringify(before),'undo');
  action('redo');check(JSON.stringify(nodes())===valid,'redo');
  action('mode','board');drop(2,3);
  check(JSON.stringify(nodes())===valid,'board cannot reparent');
  const surface=q('#wsSurface');
  surface.setPointerCapture=()=>{};
  function drag(end){
    for(const [type,x] of [['down',20],['move',95],[end,95]]){
      const e=new Event('pointer'+type,{bubbles:true,cancelable:true});
      Object.assign(e,{clientX:x,clientY:150,button:0,pointerId:1});
      card(2).querySelector('b').dispatchEvent(e);
    }
  }
  drag('cancel');check(JSON.stringify(nodes())===valid,'cancel');
  drag('up');check(nodes()[2].xy[0]>before[2].xy[0],'board move');
  check(nodes()[2].parent===nodes()[1].id,'board hierarchy');
  await wait(1100);
  check(!state().pending && JSON.stringify(db.spaces)===JSON.stringify(state().spaces),'save');
  window.result=JSON.stringify(db);
})().catch(e=>window.result='FAIL '+e.message+' '+e.stack);
