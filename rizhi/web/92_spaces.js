
/* 思维空间 · 每个节点也是一篇笔记。父子结构、跨节点链接和书摘引用分别保存。 */
const Studio = (() => {
  const $ = id => document.getElementById(id);
  const uid = () => 's'+Array.from(crypto.getRandomValues(new Uint32Array(3)),x=>x.toString(36)).join('');
  const types = {概念:'#426b91',观点:'#b4523f',问题:'#ab772f',证据:'#37816c',反驳:'#a03d56',假说:'#8866a7',思考:'#677579',文献:'#8f7252'};
  const starters = [
    ['空白导图','从一个关键词出发，自由建立分支。',[]],
    ['研究问题','梳理概念，比较证据，形成自己的判断。',[['概念','关键概念','这个问题里的关键词分别指什么？'],['观点','已有解释','有哪些不同的答案？'],['证据','支持证据','哪些原文或观察支持它？'],['反驳','反例与局限','什么情况会推翻它？'],['思考','我的判断','用自己的话写下暂时的结论。']]],
    ['学科框架','从基础到应用，找出还没弄懂的部分。',[['概念','基础定义','用一句话解释核心对象。'],['观点','定理与方法','写下适用条件和推导。'],['证据','例题与应用','试着独立完成一个例子。'],['问题','易错与待复习','在哪一步遇到了困难？']]],
    ['比较阅读','把几本书放在同一个问题下对读。',[['问题','共同问题','这些书试图回答什么？'],['文献','作者甲','添加原文并转述作者观点。'],['文献','作者乙','另一位作者怎么看？'],['反驳','分歧与前提','双方的前提有什么不同？'],['思考','我的理解','有什么想法发生了变化？']]]
  ];
  starters.push(['论证地图','用支持与反驳检验一个主张。',[['观点','核心主张','写下可以被检验的结论。'],['证据','支持证据','引用一条支持主张的材料。'],['反驳','反例','在哪些条件下，结论不成立？'],['思考','回应','反例改变了哪个前提？']]]);
  const prompts = {'永久笔记':'## 核心观点\n\n## 用自己的话解释\n\n## 例子与边界\n\n## 关联问题\n',
    '文献笔记':'## 作者主张\n\n## 证据与出处\n\n## 我的评议\n','康奈尔':'## 线索与问题\n\n## 课堂笔记\n\n## 合上书后的总结\n',
    '论证分析':'## 结论\n\n## 前提\n- \n\n## 推导\n\n## 反例与回应\n','费曼学习':'## 给初学者的解释\n\n## 卡住的地方\n\n## 更简单的类比\n'};
  const cacheKey='rizhi_spaces_v1';
  const cache=store.get(cacheKey,null);
  let spaces=cache?.spaces||[], rev=cache?.rev||0, pending=!!cache?.pending;
  let status='正在连接…', busy=false, timer, conflict=false, localOK=true;
  let space, node, mode='map', panel='note', trail=[], future=[], batch='', lastEdit=0;
  let pan={x:45,y:50,z:1}, layout=[], sourceQuery='', preview=false, hide=false, selectedTemplate=0;
  const all=()=>spaces.flatMap(s=>s.nodes.map(n=>({s,n})));
  const root=s=>s.nodes[0], current=()=>space?.nodes||[];
  const byId=id=>current().find(n=>n.id===id);
  const title=n=>n.title.trim()||'未命名';
  const btn=(a,t,v='',cls='')=>'<button type="button" class="ws-btn '+cls+'" data-w="'+a+'" data-v="'+esc(v)+'">'+esc(t)+'</button>';
  const opts=(a,v)=>a.map(x=>'<option '+(v===x?'selected':'')+'>'+esc(x)+'</option>').join('');
  const newNode=(name,parent=null,type='概念',hint='')=>({id:uid(),parent,type,title:name,hint,text:'',refs:[],links:[],fold:false});
  const report=t=>{status=t;if($('wsStatus')) $('wsStatus').textContent=t;};
  function cacheNow(){
    try{localStorage.setItem(cacheKey,JSON.stringify({spaces,rev,pending}));localOK=true;}
    catch{localOK=false;report('浏览器未能暂存，请导出备份');}
  }
  // Persist locally on each input, coalesce disk writes and reject stale revisions.
  function save(){
    pending=true;cacheNow();
    if(conflict) return report('版本冲突 · 请处理');
    if(localOK) report('暂存中…');
    clearTimeout(timer);timer=setTimeout(flush,600);
  }
  async function flush(){
    if(busy||!pending||conflict)return;
    busy=true;
    const sent=JSON.stringify(spaces);
    const r=await api('POST','/api/spaces',{rev,spaces:JSON.parse(sent)});
    busy=false;
    if(r.status===409){conflict=true;report('版本冲突 · 请处理');return;}
    if(!r.ok){report(localOK?'仅浏览器暂存 · 重试':'未保存 · 请导出');return;}
    rev=r.data.rev;pending=sent!==JSON.stringify(spaces);cacheNow();
    if(pending)flush();else report('已保存至本机');
  }
  async function connect(){
    if(busy)return;
    if(SYNC.conn==='offline')await bridgeConnect(true);
    const r=await api('GET','/api/spaces');
    if(!r.ok)return report(localOK?(pending?'仅浏览器暂存 · 重连':'离线 · 点击重连'):'未保存 · 请导出');
    if(busy)return;
    if(pending){
      if(rev!==r.data.rev && JSON.stringify(spaces)!==JSON.stringify(r.data.spaces)){
        conflict=true;return report('版本冲突 · 请处理');
      }
      return flush();
    }
    if(rev>r.data.rev){conflict=true;return report('本机版本较旧 · 请处理');}
    if(rev!==r.data.rev||JSON.stringify(spaces)!==JSON.stringify(r.data.spaces)){
      spaces=validate(r.data.spaces);rev=r.data.rev;cacheNow();trail=[];future=[];
      if(curTab==='spaces')render(location.hash.slice(8));
      if(curTab==='notes')notesIndex();
      if(curTab==='home')resume();
    }
    report('已保存至本机');
  }
  window.addEventListener('beforeunload',e=>{if(pending&&(!localOK||conflict)){e.preventDefault();e.returnValue='';}});
  window.addEventListener('pagehide',flush);
  setTimeout(connect,850);
  window.addEventListener('resize',()=>{if(curTab==='spaces'&&space&&mode==='map')fit();});
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden&&pending)flush();
    else if(!document.hidden&&pending&&!busy&&!conflict)connect();
  });
  function checkpoint(key=''){
    if(!key||batch!==key||Date.now()-lastEdit>1400){
      trail.push(JSON.stringify([space,node.id]));if(trail.length>60)trail.shift();
    }
    batch=key;lastEdit=Date.now();future.length=0;
  }
  function undo(from,to){
    if(!from.length)return toast('没有更多操作');
    selected.clear();
    to.push(JSON.stringify([space,node.id]));
    const i=spaces.indexOf(space),[s,id]=JSON.parse(from.pop());
    space=spaces[i]=s;node=byId(id)||root(s);batch='';save();draw(true);
  }
  function dialog(t,h){
    return openModal(t,'<div class="ws ws-form">'+h+'</div>');
  }
  function createForm(entry){
    const d=dialog('新建思维空间','<form id="wsCreate"><label>主题或问题<input id="wsName" required maxlength="120" placeholder="例如，人的记忆如何塑造自我？"></label><div class="ws-choice">'+starters.map(([t,desc],i)=>'<label><input type="radio" name="starter" value="'+i+'" '+(i===selectedTemplate?'checked':'')+'><b>'+t+'</b><small>'+desc+'</small></label>').join('')+'</div><button class="ws-btn primary">创建空间</button></form>');
    $('wsName').focus();
    d.querySelector('form').onsubmit=e=>{
      e.preventDefault();const name=$('wsName').value.trim();if(!name)return;
      const idx=+$('wsCreate').elements.starter.value,r=newNode(name,null,idx===1?'问题':'概念');
      if(entry)r.refs.push(entry.id);
      const s={id:uid(),nodes:[r,...starters[idx][2].map(([t,l,h])=>newNode(l,r.id,t,h))]};
      if(idx===4){
        const [,claim,evidence,objection,reply]=s.nodes;
        evidence.links.push({id:claim.id,kind:'支持'});
        objection.links.push({id:claim.id,kind:'反驳'});
        reply.links.push({id:objection.id,kind:'反驳'});
        [r.xy,claim.xy,evidence.xy,objection.xy,reply.xy]=[[0,110],[305,110],[615,0],[615,220],[315,324]];
        store.set('rz_mode_'+s.id,'board');
      }
      spaces.unshift(s);save();closeModal();jump(s,r);
    };
  }
  function jump(s,n){navigate('#spaces/'+s.id+'/'+n.id);}
  function capture(e){
    if(!spaces.length){selectedTemplate=0;return createForm(e);}
    const d=dialog('加入思维空间','<blockquote>'+esc(e.text.slice(0,180))+'</blockquote><label>选择目标节点<select id="wsDest">'+spaces.map(s=>'<optgroup label="'+esc(title(root(s)))+'">'+s.nodes.map(n=>'<option value="'+n.id+'">'+esc(title(n))+'</option>').join('')+'</optgroup>').join('')+'</select></label>'+btn('capture','引用并打开','','primary')+btn('createWith','另建空间'));
    d.querySelector('[data-w=capture]').onclick=()=>{
      const {s,n}=all().find(x=>x.n.id===$('wsDest').value);
      if(!n.refs.includes(e.id)){n.refs.push(e.id);save();}
      closeModal();jump(s,n);
    };
    d.querySelector('[data-w=createWith]').onclick=()=>createForm(e);
  }
  function find(q){
    return all().filter(({n})=>(n.title+' '+n.text).toLowerCase().includes(q)).slice(0,10).map(({s,n})=>({g:'思维空间',t:title(n),ic:'◇',sub:title(root(s)),run:()=>jump(s,n)}));
  }
  function notesIndex(){
    if(!$('spaceNotes'))return;
    const a=all().filter(x=>x.n.text.trim());
    $('spaceNotes').innerHTML=a.length?'<details><summary>空间笔记 · '+a.length+' 篇</summary>'+a.map(({s,n})=>'<p><button class="minibtn" data-go="spaces/'+s.id+'/'+n.id+'">'+esc(title(root(s))+' / '+title(n))+'</button></p>').join('')+'</details>':'';
  }

  // @include spaces/review.js
  // @include spaces/board-tools.js
  // @include spaces/map.js
  // @include spaces/editor.js
  // @include spaces/exchange.js
  // @include spaces/commands.js
  function topic(t){
    if(!t)return;
    const r=newNode(t.title),s={id:uid(),nodes:[r]};
    r.text='来自日知专题。书名和原文一致的摘录显示为引用，其余保留为待核对文字。';
    for(const a of t.stances){
      const n=newNode(a.label,r.id,'观点');
      n.text=a.summary||'';
      for(const q of a.quotes||[]){
        const hit=ENTRIES.find(e=>BOOKS[e.b].t===q.book&&e.text===q.text);
        if(hit)n.refs.push(hit.id);
        else n.text+='\n\n> 待核对 · 《'+q.book+'》 '+q.text;
      }
      s.nodes.push(n);
      if(a.counter){
        const c=newNode(a.counter.book,n.id,'反驳');
        c.text='AI 建议，非本地引文。\n'+(a.counter.desc||'');s.nodes.push(c);
      }
    }
    spaces.unshift(s);save();jump(s,r);
  }
  // 回声 → 思维空间：根节点是主题，确认过的母题直接引用 entry_id，每条「我现在怎么看」是一个思考节点
  function fromEcho(spec){
    const plan=EchoCore.spacePlan(spec), made={}, s={id:uid(),nodes:[]};
    for(const p of plan){
      const n=newNode(p.title,p.parent?made[p.parent].id:null,p.type);
      n.text=p.text;n.refs=p.refs.filter(id=>ID_MAP.has(id));
      made[p.key]=n;s.nodes.push(n);
    }
    spaces.unshift(s);save();jump(s,s.nodes[0]);
    return s;
  }
  return {render,capture,find,notesIndex,topic,resume,fromEcho};
})();

