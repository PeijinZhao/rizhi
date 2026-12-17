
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

  const stages=['萌芽','整理中','已掌握','待修订'];
  const selected=new Set();
  let treeVisible=true,filterBy='全部',session=[],sessionDone=0;
  function remember(){
    if(!space||!['map','board'].includes(mode))return;
    store.set('rz_view_'+space.id+'_'+mode,{...pan});
  }
  function stage(n){return stages.includes(n.stage)?n.stage:'萌芽';}
  function due(){
    return all().filter(({n})=>n.due&&n.due<=localDay()).sort((a,b)=>a.n.due.localeCompare(b.n.due));
  }
  function resume(){
    const block=$('rzResume');if(!block)return;
    const recent=store.get('rz_recents',[]).map(id=>all().find(x=>x.n.id===id)).filter(Boolean);
    for(const s of spaces)if(!recent.some(x=>x.s===s))recent.push({n:root(s),s});
    const item=(s,n)=>'<button data-go="spaces/'+s.id+'/'+n.id+'"><span>'+esc(title(n))+'</span><small>'+esc(n===root(s)?s.nodes.length+' 个节点':title(root(s)))+'</small></button>';
    const qs=allQuestions().filter(o=>!o.a.trim()).slice(0,2);
    const dueNow=due();
    const todo=all().filter(({n})=>n.type==='问题'&&!n.text.trim()&&stage(n)!=='已掌握');
    block.innerHTML='<section><h2>继续思考</h2>'+(recent.slice(0,3).map(x=>item(x.s,x.n)).join('')||
      '<button data-go="spaces"><span>建立第一张思维导图</span><small>从模板开始 ↗</small></button>')+'</section>'+
      '<section><h2>温习与追问</h2>'+(dueNow.length?'<button data-w="review"><span>今天到期的笔记</span><small>'+dueNow.length+' 篇 →</small></button>':'')+
      qs.map(o=>'<button '+(o.baked?'data-go="myq"':'data-act="myq-answer" data-id="'+esc(o.id)+'"')+'><span>'+esc(o.q)+'</span><small>待回答</small></button>').join('')+
      todo.slice(0,Math.max(0,3-qs.length-(dueNow.length?1:0))).map(x=>item(x.s,x.n)).join('')+
      (!qs.length&&!todo.length&&!dueNow.length?'<button data-go="myq"><span>记下一个想弄懂的问题</span><small>我的问题 ↗</small></button>':'')+'</section>';
  }
  function visit(){
    if(!node)return;
    const a=store.get('rz_recents',[]).filter(id=>id!==node.id);
    store.set('rz_recents',[node.id,...a].slice(0,12));
  }
  function reviewTools(){
    const count=due().length;
    return '<div class="ws-row rz-review">'+btn('organize','整理笔记')+
      btn('review',count?'待温习 · '+count:'温习计划','',count?'primary':'')+'</div>';
  }
  function studyControls(){
    return '<div class="rz-stage"><label>掌握程度<select id="rzStage">'+opts(stages,stage(node))+'</select></label>'+
      '<label>下次温习<input aria-label="下次温习" type="date" id="rzDue" value="'+esc(node.due||'')+'"></label></div>'+
      btn('today','加入今日温习')+(node.due?btn('unschedule','取消温习'):'')+'<hr>';
  }
  function organize(){
    const options=['全部','待温习','无引用','缺少来源','无关联','同名',...stages];
    const list=all(),tally=new Map(),connected=new Set(),linkedTitles=new Set();
    for(const {n} of list){
      tally.set(title(n),(tally.get(title(n))||0)+1);
      for(const l of n.links){connected.add(n.id);connected.add(l.id);}
      for(const m of n.text.matchAll(wiki)){
        connected.add(n.id);linkedTitles.add(m[1].trim());
      }
    }
    dialog('整理笔记','<div class="ws-row"><input id="rzFilter" type="search" placeholder="查找空间、标题或正文"><select id="rzPick">'+opts(options,filterBy)+'</select></div><div id="rzResults"></div>');
    function results(){
      filterBy=$('rzPick').value;
      const q=$('rzFilter').value.trim().toLowerCase();
      const hits=list.filter(({s,n})=>{
        if(!(title(root(s))+' '+n.title+' '+n.text).toLowerCase().includes(q))return false;
        switch(filterBy){
          case '全部':return true;
          case '待温习':return n.due&&n.due<=localDay();
          case '无引用':return !n.refs.length;
          case '缺少来源':return n.refs.some(id=>!ID_MAP.has(id));
          case '无关联':return !connected.has(n.id)&&!linkedTitles.has(title(n));
          case '同名':return tally.get(title(n))>1;
          default:return stage(n)===filterBy;
        }
      });
      $('rzResults').innerHTML='<p>'+hits.length+' 条'+(filterBy==='无关联'?' · 只检查显式连接与正文双链':'')+'</p>'+hits.map(({n,s})=>'<button class="rz-item" data-w="jump" data-v="'+n.id+'"><span>'+esc(title(n))+'</span><small>'+esc(title(root(s)))+' · '+stage(n)+'</small></button>').join('');
    }
    $('rzFilter').oninput=$('rzPick').onchange=results;results();
  }
  function showReview(){
    const target=all().find(x=>x.n.id===session[0]);
    if(!target){
      dialog('温习计划','<p>'+(sessionDone?'本轮完成 '+sessionDone+' 篇。':'今天没有到期笔记。')+'在节点的「整理」里选择下次温习日期。</p>'+btn('organize','整理笔记'));return;
    }
    const {s,n}=target;
    dialog('主动回忆 · 还剩 '+session.length+' 篇','<small>'+esc(title(root(s)))+'</small><h3>'+esc(title(n))+'</h3><p>先试着用自己的话解释，再对照笔记和引用。</p>'+
      '<details class="rz-answer"><summary>查看笔记与来源</summary><div class="ws-md">'+markdown(n.text||'尚未写下正文')+'</div>'+
      n.refs.map(id=>'<blockquote>'+esc(source(id).text)+'<br><small>'+esc(source(id).label)+'</small></blockquote>').join('')+
      '<p>下次温习</p>'+btn('rate','再想想 · 明天','1')+btn('rate','熟悉 · 3 天','3')+btn('rate','掌握 · 7 天','7')+'</details>'+btn('jump','打开原笔记',n.id));
  }
  function plan(days,n){
    const when=new Date();when.setDate(when.getDate()+days);n.due=localDay(when);
  }
  function resurface(){
    if(curTab==='home')resume();
    if(curTab==='spaces')space?draw():render();
  }
  function boardBar(){
    return '<div class="wb-bar"><span id="wbCount"></span>'+btn('group','批量整理')+
      btn('tree',treeVisible?'隐藏层级':'显示层级')+btn('align','自动排列')+'</div>';
  }

  const palette={'松青':'#397766','靛蓝':'#466FA1','藤紫':'#8463A6','朱砂':'#B34D41','琥珀':'#BA812C','石墨':'#637076'};
  const safeTone=v=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v);
  const tone=n=>safeTone(n.color)?n.color:types[n.type];
  function colorRow(){
    const c=tone(node);
    const choices=Object.entries(palette).map(([label,hex])=>
      '<button class="tone-choice" style="--swatch:'+hex+'" data-w="tone" data-v="'+hex+'" title="'+label+'" aria-label="'+label+'" aria-pressed="'+(node.color?.toUpperCase()===hex)+'"></button>').join('');
    return '<div class="tone-row"><span>颜色</span>'+choices+
      '<label class="tone-picker" title="自定义颜色"><input id="wsColor" aria-label="自定义节点颜色" type="color" value="'+c+'"><span>＋</span></label>'+
      btn('tone','自动','','tone-auto')+'</div>'+
      '<details class="tone-detail"><summary>精确配色与分支</summary><div class="ws-row">'+
      '<input id="wsHex" aria-label="十六进制颜色" value="'+c.toUpperCase()+'" maxlength="7" placeholder="#397766">'+
      btn('exactTone','应用')+btn('branchTone','应用到整支')+'</div>'+btn('branchClear','整支恢复自动配色')+'</details>';
  }
  function recolor(raw,branch=false){
    let value=raw.trim();
    if(value&&!value.startsWith('#'))value='#'+value;
    if(raw!==''&&!safeTone(value)){toast('请输入六位颜色值，例如 #397766');return;}
    const targets=branch?current().filter(n=>n===node||ancestors(n).includes(node)):[node];
    if(targets.every(n=>(n.color||'').toLowerCase()===value.toLowerCase()))return;
    checkpoint();
    targets.forEach(n=>{if(value)n.color=value.toUpperCase();else delete n.color;});
    save();draw();
    if(branch)toast('已调整 '+targets.length+' 个节点，可撤销');
  }


  function groupForm(){
    const ids=current().filter(n=>selected.has(n.id));
    if(!ids.length)return toast('按住 Shift 点击或拖框选择节点');
    dialog('已选 '+ids.length+' 项','<label>掌握程度<select id="wbStage"><option value="">保持原状</option>'+opts(stages)+'</select></label>'+
      '<label>节点类型<select id="wbType"><option value="">保持原状</option>'+opts(Object.keys(types))+'</select></label>'+
      '<div class="ws-row"><label>颜色<select id="wbTone"><option value="">保持原状</option><option value="set">统一颜色</option><option value="auto">恢复自动</option></select></label><input type="color" id="wbColor" aria-label="批量设置节点颜色" value="'+tone(ids[0])+'"></div>'+
      '<label>温习时间<select id="wbDue"><option value="">保持原状</option><option value="0">今天</option><option value="1">明天</option><option value="7">7 天后</option></select></label>'+
      '<label>连接到<select id="wbTo"><option value="">不创建连接</option>'+current().filter(n=>!selected.has(n.id)).map(n=>'<option value="'+n.id+'">'+esc(title(n))+'</option>').join('')+'</select></label>'+
      '<label>所选节点对目标的关系<select id="wbKind">'+opts(['支持','反驳','相关','推导','依赖','举例','定义'])+'</select></label>'+btn('applyGroup','应用','','primary'));
    $('wbColor').oninput=$('wbColor').onchange=()=>{$('wbTone').value='set';};
  }
  function setGroup(){
    const to=$('wbTo').value;
    checkpoint();
    current().filter(n=>selected.has(n.id)).forEach(n=>{
      if($('wbTone').value==='auto')delete n.color;
      if($('wbTone').value==='set')n.color=$('wbColor').value.toUpperCase();
      if($('wbType').value)n.type=$('wbType').value;
      if($('wbStage').value)n.stage=$('wbStage').value;
      if($('wbDue').value!=='')plan(+$('wbDue').value,n);
      if(to){
        const link=n.links.find(l=>l.id===to),kind=$('wbKind').value;
        if(link)link.kind=kind;else n.links.push({id:to,kind});
      }
    });
    closeModal();save();draw();
  }
  function commitPositions(list){
    checkpoint();for(const p of list)p.n.xy=[p.x,p.y];save();
  }
  function newAt(x,y){
    if(ancestors(node).length>=500)return;
    checkpoint();layout.forEach(p=>p.n.xy=[p.x,p.y]);
    const n=newNode('',node.id);n.xy=[x,y];current().push(n);
    panel='note';hide=false;select(n);centerIfOutside();save();$('wsTitle').focus();
  }
  function boardHTML(){
    layout=PaperBoard.positions(place(true));
    return '<div id="wsSurface" class="wb-canvas" tabindex="0" aria-label="白板，Shift 框选或多选，拖动节点改变位置"><div id="wsWorld">'+
      '<svg width="1" height="1" style="overflow:visible;position:absolute" fill="none" stroke-width="1.5">'+PaperBoard.wires(layout,treeVisible)+'</svg>'+
      layout.map(({n,x,y})=>'<div class="ws-node '+(n===node?'chosen ':'')+(n.parent?'':'ws-root')+(n.color?' toned':'')+'" data-id="'+n.id+'" style="left:'+x+'px;top:'+y+'px;--tone:'+tone(n)+'"><button data-w="select" data-v="'+n.id+'"><small>'+n.type+' · '+stage(n)+(n.refs.length?'　'+n.refs.length+' 引用':'')+'</small><b title="'+esc(title(n))+'">'+esc(title(n))+'</b></button></div>').join('')+
      '</div></div>'+boardBar()+'<div class="ws-zoom">'+btn('out','−')+btn('fit','适应')+btn('in','＋')+'</div>';
  }
  function split(){
    const handle=$('wsSplit'),body=handle?.parentElement;
    if(!handle)return;
    function resize(v){
      const width=Math.min(640,Math.max(270,v));
      body.style.setProperty('--split',width+'px');
      handle.setAttribute('aria-valuenow',width);store.set('rz_split',width);
    }
    const value=()=>+store.get('rz_split',344);
    resize(value());
    handle.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();resize(value()+(e.key==='ArrowRight'?16:-16));}};
    handle.onpointerdown=e=>{
      const r=body.getBoundingClientRect();handle.setPointerCapture(e.pointerId);
      handle.onpointermove=ev=>resize(Math.round(ev.clientX-r.left));
      handle.onlostpointercapture=()=>handle.onpointermove=null;
    };
    handle.ondblclick=()=>resize(344);
  }


  function render(arg=''){
    selected.clear();
    const [sid,nid]=arg.split('/'),s=spaces.find(x=>x.id===sid);
    pageEl.className='page full '+(s?'ws-page':'ws-home');
    if(!s){
      space=node=null;
      view.innerHTML='<div class="ws ws-hub"><div class="ws-row"><h1>思维空间</h1><span class="ws-fill"></span>'+btn('status',status,'','quiet').replace('type=', 'id="wsStatus" type=')+btn('versions','历史')+btn('backup','备份')+btn('import','导入')+'</div><p>从一个问题开始，把书摘、证据和自己的判断放在一起。</p>'+reviewTools()+'<h3>我的空间 · '+spaces.length+'</h3><div class="ws-grid"><button class="ws-new" data-w="new" data-v="0">＋ 新建空间</button>'+spaces.map(s=>'<button class="ws-card" data-go="spaces/'+s.id+'"><small>'+s.nodes.length+' 个节点　'+s.nodes.reduce((a,n)=>a+n.refs.length,0)+' 条引用</small><b>'+esc(title(root(s)))+'</b><small>'+esc(s.nodes.slice(1,4).map(title).join(' · ')||'打开导图 →')+'</small></button>').join('')+'</div><h3>从模板起步</h3><div class="ws-grid">'+starters.slice(1).map(([t,desc,ns],i)=>'<button class="ws-card" data-w="new" data-v="'+(i+1)+'"><small>0'+(i+1)+'　/　'+ns.length+' 个分支</small><b>'+t+'</b><span>'+desc+'</span></button>').join('')+'</div><details open class="ws-guide"><summary>第一次整理？试试这三步</summary><p>一　把想弄懂的问题写成标题，按 Tab 添加分支。</p><p>二　在「找资料」里检索书摘，点击引用，或拖到任意节点。</p><p>三　在「笔记」写下你的判断，用 [[节点名]] 连接其他思考。在「写作」对照原文整理长文。</p></details></div>';
      return;
    }
    if(space!==s){
      trail=[];future=[];hide=false;
      const last=store.get('rz_mode_'+s.id,'map');
      mode=['map','board','outline','write'].includes(last)?last:'map';
    }preview=false;sourceQuery='';
    space=s;node=byId(nid)||byId(store.get('rz3_last_'+s.id,''))||root(s);panel='note';reveal(node);visit();draw(true);
    const lastView=store.get('rz_view_'+space.id+'_'+mode,null);
    if(lastView&&$('wsSurface')){Object.assign(pan,lastView);transform();}
    if($('wsSurface'))centerIfOutside();
  }


  function ancestors(n){
    const a=[];while(n.parent){n=byId(n.parent);a.unshift(n);}return a;
  }
  function reveal(n){ancestors(n).forEach(p=>p.fold=false);}
  function place(full=false){
    const out=[],kids=new Map();let y=0;
    current().forEach(n=>{if(!kids.has(n.parent))kids.set(n.parent,[]);kids.get(n.parent).push(n);});
    function visit(n,depth){
      const children=kids.get(n.id)||[], p={n,x:depth*232,y,depth,count:children.length};
      out.push(p);
      if(children.length&&(full||!n.fold)){
        const a=children.map(c=>visit(c,depth+1));p.y=(a[0].y+a.at(-1).y)/2;
      }else y+=102;
      return p;
    }
    visit(root(space),0);return out;
  }
  function wires(a){
    const m=new Map(a.map(x=>[x.n.id,x]));
    return a.map(p=>{
      const from=m.get(p.n.parent);
      let h=from?'<path stroke="'+(p.n.color||'#93a49c')+'"  d="M'+(from.x+188)+' '+(from.y+36)+' C'+(from.x+214)+' '+(from.y+36)+' '+(p.x-26)+' '+(p.y+36)+' '+p.x+' '+(p.y+36)+'"/>':'';
      for(const l of p.n.links){
        const q=m.get(l.id);if(!q)continue;
        const x=p.x+94,y=p.y+72,u=q.x+94,v=q.y+72;
        h+='<path stroke="#bc8164" stroke-dasharray="5 4" d="M'+x+' '+y+' Q'+((x+u)/2+64)+' '+(Math.max(y,v)+46)+' '+u+' '+v+'"/>';
      }
      return h;
    }).join('');
  }
  function canvasHTML(){
    if(mode==='board')return boardHTML();
    layout=place();
    if(mode==='outline')return '<div class="ws-outline">'+layout.map(({n,depth,count})=>'<div data-id="'+n.id+'" draggable="true" class="ws-line '+(n.color?'toned ':'')+(node===n?'chosen':'')+'" style="--tone:'+tone(n)+';margin-left:'+depth*22+'px">'+(count?btn('fold',n.fold?'▸':'▾',n.id):'<span>·</span>')+'<button data-w="select" data-v="'+n.id+'"><small style="color:'+tone(n)+'">'+n.type+'</small> '+esc(title(n))+'</button><small>'+n.refs.length+' 引用</small></div>').join('')+'</div>';
    return '<div id="wsSurface" tabindex="0" aria-label="思维导图，Tab 添加子节点，Enter 添加同级"><div id="wsWorld"><svg width="1" height="1" style="overflow:visible;position:absolute" fill="none" stroke-width="1.6">'+wires(layout)+'</svg>'+layout.map(({n,x,y,count})=>'<div class="ws-node '+(n===node?'chosen ':'')+(n.parent?'':'ws-root')+(n.color?' toned':'')+'" data-id="'+n.id+'" style="left:'+x+'px;top:'+y+'px;--tone:'+tone(n)+'"><button draggable="true" data-w="select" data-v="'+n.id+'"><small>'+n.type+(n.text?'　✎':'')+(n.refs.length?'　'+n.refs.length+' 引用':'')+'</small><b title="'+esc(title(n))+'">'+esc(title(n))+'</b></button>'+(count?btn('fold',n.fold?'+'+count:'−',n.id,'ws-fold'):'')+'</div>').join('')+'</div></div><div class="ws-zoom">'+btn('out','−')+btn('fit','适应')+btn('in','＋')+'</div>';
  }
  function centerIfOutside(){
    const el=$('wsSurface'),p=layout.find(p=>p.n===node);
    if(!el||!p)return;
    const x=p.x*pan.z+pan.x,y=p.y*pan.z+pan.y;
    if(x<0||x+188*pan.z>el.clientWidth||y<0||y+72*pan.z>el.clientHeight){
      pan.x=el.clientWidth/2-(p.x+94)*pan.z;pan.y=el.clientHeight/2-(p.y+36)*pan.z;transform();
    }
  }
  function transform(){
    if($('wsSurface'))$('wsSurface').classList.toggle('overview',pan.z<.65);
    if($('wsWorld'))$('wsWorld').style.transform='translate('+pan.x+'px,'+pan.y+'px) scale('+pan.z+')';
  }
  function fit(){
    const el=$('wsSurface');if(!el)return;
    const {w,h,left,top}=PaperBoard.bounds(layout);
    const z=Math.max(.01,Math.min(1.07,(el.clientWidth-72)/w,(el.clientHeight-80)/h));
    Object.assign(pan,{z,x:(el.clientWidth-w*z)/2-left*z,y:(el.clientHeight-h*z)/2-top*z});transform();
  }
  function zoom(f,x,y){
    const el=$('wsSurface');if(!el)return;
    x??=el.clientWidth/2;y??=el.clientHeight/2;
    const z=Math.min(2.6,Math.max(.01,pan.z*f));
    Object.assign(pan,{z,x:x-(x-pan.x)*z/pan.z,y:y-(y-pan.y)*z/pan.z});transform();remember();
  }
  function bindMap(reset){
    const el=$('wsSurface');if(!el)return;
    if(reset)fit();else transform();
    const active=layout.find(p=>p.n===node);
    if(reset&&active&&pan.z<.56){
      pan.z=.78;pan.x=el.clientWidth/2-(active.x+94)*pan.z;
      pan.y=el.clientHeight/2-(active.y+36)*pan.z;transform();
    }
    el.onwheel=e=>{
      e.preventDefault();const r=el.getBoundingClientRect();
      zoom(Math.exp(-e.deltaY*.002),e.clientX-r.left,e.clientY-r.top);
    };
    if(mode==='board'){
      PaperBoard.attach(el,{a:layout,pan,selected,showTree:treeVisible,remember,transform,
        commit:commitPositions,pick:id=>select(byId(id)),addAt:newAt});
      return;
    }
    el.onpointerdown=e=>{
      if(e.target.closest('button'))return;
      el.focus();const x=e.clientX-pan.x,y=e.clientY-pan.y;
      el.setPointerCapture(e.pointerId);
      el.onpointermove=ev=>{pan.x=ev.clientX-x;pan.y=ev.clientY-y;transform();};
      el.onlostpointercapture=()=>{el.onpointermove=null;remember();};
    };
    el.ondblclick=e=>{if(!e.target.closest('button'))add(false);};
  }
  function select(n,reset=false){
    selected.clear();node=n;visit();store.set('rz3_last_'+space.id,n.id);batch='';reveal(n);sourceQuery='';preview=false;
    try{window.history.replaceState(null,'','#spaces/'+space.id+'/'+n.id);}catch{}
    draw(reset);
  }
  function add(sibling){
    const p=sibling&&node.parent?byId(node.parent):node;
    if(ancestors(p).length>=500)return toast('请在较浅的分支继续整理');
    checkpoint();
    const n=newNode('',p.id);current().splice(sibling&&node.parent?current().indexOf(node)+1:current().length,0,n);
    if(mode==='board'){
      layout.forEach(t=>t.n.xy=[t.x,t.y]);
      n.xy=[p.xy[0]+300,p.xy[1]];
      while(layout.some(t=>Math.abs(t.x-n.xy[0])<210&&Math.abs(t.y-n.xy[1])<100))n.xy[1]+=144;
    }
    panel='note';hide=false;select(n,mode!=='board');centerIfOutside();save();$('wsTitle').focus();
  }
  function move(n,p){
    if(!n?.parent||!p||p===n||ancestors(p).includes(n))return toast('不能移动根节点或形成循环');
    const depth=ancestors(p).length+1;
    if(depth+current().length>500&&current().some(c=>ancestors(c).reverse().indexOf(n)+1+depth>500))return toast('分支过深');
    checkpoint();n.parent=p.id;select(n,true);save();
  }
  function source(id){
    const e=ID_MAP.get(id);if(!e)return {label:'原文暂不可用 · '+id,text:'保留引用，等待下次重建。'};
    const b=BOOKS[e.b];return {label:[b.t,b.a,e.ch,e.ts].filter(Boolean).join(' · '),text:e.text,note:annoOf(e.id)||e.th};
  }
  function references(n){
    return n.refs.map(id=>{
      const r=source(id);
      return '<div class="ws-quote"><small>'+esc(r.label)+'</small><blockquote>'+esc(r.text)+'</blockquote>'+(r.note?'<p>批注　'+esc(r.note)+'</p>':'')+btn('origin','查看原文',id)+btn('unref','移除引用',id)+'</div>';
    }).join('');
  }
  function searchSources(){
    const q=sourceQuery.trim(),a=q?runSearch(q).results.map(r=>r.e):[...new Set([...favIds.map(id=>ID_MAP.get(id)).filter(Boolean),...ENTRIES.slice(-20).reverse()])];
    $('wsMatches').innerHTML='<p>'+(q?'匹配 '+a.length+' 条，显示前 40 条':'收藏与最近收录 · 拖到节点即可引用')+'</p>'+a.slice(0,40).map(e=>'<div class="ws-quote" draggable="true" data-ref="'+esc(e.id)+'"><small>'+esc(BOOKS[e.b].t)+'</small><blockquote>'+esc(e.text.slice(0,220))+(e.text.length>220?'…':'')+'</blockquote>'+btn('origin','全文',e.id)+btn('ref',node.refs.includes(e.id)?'已引用':'＋ 引用',e.id)+'</div>').join('');
  }

  // Explain recommendations with actual shared phrases. Never send note data off-device.
  function localClues(){
    const excerpts=node.refs.map(id=>ID_MAP.get(id)?.text||'').join(' ');
    const input=(node.title+' '+node.text.slice(0,500)+' '+excerpts.slice(0,650)).trim();
    if(input.length<2)return toast('先写下关键词或引用一条书摘');
    const key='workspace:'+node.id;
    GRAM_CACHE.delete(key);
    const seed={id:key,text:input,b:-1},terms=grams(seed).m;
    const ranked=similarTo(seed,32).filter(e=>!node.refs.includes(e.id));
    GRAM_CACHE.delete(key);
    const result=ranked.slice(0,8).map(e=>{
      const common=[...grams(e).m.keys()].filter(k=>terms.has(k)).sort((a,b)=>terms.get(b)-terms.get(a));
      return '<div class="ws-quote" draggable="true" data-ref="'+esc(e.id)+'"><small>'+esc(BOOKS[e.b].t)+
        ' · 共同用词 '+esc(common.slice(0,3).join('、'))+'</small><blockquote>'+esc(e.text.slice(0,200))+
        (e.text.length>200?'…':'')+'</blockquote>'+btn('origin','全文',e.id)+btn('ref','＋ 引用',e.id)+'</div>';
    });
    $('wsMatches').innerHTML='<p>按当前节点的标题、正文和引用在本地匹配。用词相近的观点也可能相反。</p>'+
      (result.join('')||'<p>没有接近的书摘，试试在上方搜索单个概念。</p>');
    const sidebar=document.querySelector('.ws-side');if(sidebar)sidebar.scrollTop=0;
  }


  function cite(n,id){
    if(!ID_MAP.has(id)||n.refs.includes(id))return toast('原文不可用或已经引用');
    checkpoint();n.refs.push(id);if(node!==n)select(n);else draw();save();toast('已引用到「'+title(n)+'」');
  }
  const wiki=/\[\[([^\]\n]+)\]\]/g;
  const matches=name=>all().filter(x=>title(x.n)===name.trim());
  function inline(s){
    return s.split(/(\[\[[^\]\n]+\]\]|\x60[^\x60]+\x60|\*\*[^*]+\*\*|\$[^$\n]+\$)/g).map((x,i)=>{
      if(i%2===0)return esc(x);
      if(x.startsWith('[['))return btn('wiki',x.slice(2,-2),x.slice(2,-2),'ws-wiki');
      if(x[0]==='$')return math(x.slice(1,-1),false);
      if(x[0]==='*')return '<strong>'+esc(x.slice(2,-2))+'</strong>';
      return '<code>'+esc(x.slice(1,-1))+'</code>';
    }).join('');
  }
  function math(s,displayMode){
    try{return spaceMath.renderToString(s,{output:'mathml',displayMode,trust:false,maxSize:10,maxExpand:300});}
    catch{return '<code>'+esc(s)+'</code>';}
  }
  function markdown(s){
    const lines=s.split('\n');let html='';
    for(let i=0;i<lines.length;i++){
      const l=lines[i],m=l.match(/^(#{1,6})\s+(.*)/);
      if(l.startsWith('~~~')||l.startsWith('\x60\x60\x60')){
        const code=[];while(++i<lines.length&&!lines[i].startsWith(l.slice(0,3)))code.push(lines[i]);
        html+='<pre>'+esc(code.join('\n'))+'</pre>';
      }else if(l.startsWith('$$')){
        let t=l.slice(2);while(!t.endsWith('$$')&&i+1<lines.length)t+='\n'+lines[++i];
        html+=math(t.replace(/\$\$$/,''),true);
      }else if(m)html+='<h'+m[1].length+'>'+inline(m[2])+'</h'+m[1].length+'>';
      else if(l.includes('|')&&/^\|?\s*:?-{3}/.test(lines[i+1]||'')){
        const cells=(line,tag)=>'<tr>'+line.replace(/^\||\|$/g,'').split('|').map(c=>'<'+tag+'>'+inline(c.trim())+'</'+tag+'>').join('')+'</tr>';
        html+='<table>'+cells(l,'th');i++;while(lines[i+1]?.includes('|'))html+=cells(lines[++i],'td');html+='</table>';
      }else if(l.startsWith('> '))html+='<blockquote>'+inline(l.slice(2))+'</blockquote>';
      else html+='<div>'+inline(l.replace(/^- \[ \] /,'☐ ').replace(/^- \[[xX]\] /,'☑ ').replace(/^[-*] /,'• '))+'</div>';
    }
    return html;
  }


  const jumpBtn=(s,n,prefix='')=>btn('jump',prefix+title(n),n.id,'ws-wiki');
  function links(){
    const incoming=all().filter(x=>x.n!==node&&([...x.n.text.matchAll(wiki)].some(m=>m[1].trim()===title(node))||x.n.links.some(l=>l.id===node.id)));
    return '<h4>关联节点</h4>'+node.links.map(l=>{
      const x=all().find(a=>a.n.id===l.id);
      return '<div>'+(x?jumpBtn(x.s,x.n,l.kind+' → '):'目标已删除')+btn('unlink','×',l.id)+'</div>';
    }).join('')+'<div class="ws-row"><select id="wsKind">'+opts(['相关','支持','反驳','推导','依赖','举例','定义'])+'</select><select id="wsTarget"><option value="">选择节点</option>'+all().filter(x=>x.n!==node).map(({n,s})=>'<option value="'+n.id+'">'+esc((space===s?'':title(root(s))+' / ')+title(n))+'</option>').join('')+'</select>'+btn('link','连接')+'</div><h4>反向链接 · '+incoming.length+'</h4>'+incoming.map(({s,n})=>jumpBtn(s,n,title(root(s))+' / ')).join('')+'<p>正文写入 [[节点名]] 后可在预览中跳转。指定关系的连接会跟随改名，同空间内用虚线显示。</p>';
  }
  const tools={'标题':['\n## ',''],'粗体':['**','**'],'引用':['\n> ',''],'任务':['\n- [ ] ',''],'公式':['$','$'],'代码':['\n~~~\n','\n~~~\n'],'链接':['[[',']]'],'表格':['\n| 项目 | 说明 |\n| --- | --- |\n| ',' |  |\n']};
  function editor(){
    return '<div class="ws-row"><select id="wsTemplate"><option value="">插入模板…</option>'+opts(Object.keys(prompts))+'</select><span class="ws-fill"></span>'+btn('preview',preview?'编辑':'预览')+'</div>'+
      (preview?'<article class="ws-md">'+markdown(node.text||'还没有笔记')+'</article>':'<div class="ws-tools">'+Object.keys(tools).map(k=>btn('tool',k,k)).join('')+'</div><textarea aria-label="节点笔记" id="wsText" placeholder="用自己的话写下来…">'+esc(node.text)+'</textarea>')+
      '<small id="wsCount">'+node.text.length+' 字符 · Markdown / LaTeX</small>';
  }
  function side(){
    const parents=panel==='edit'?current().filter(n=>n!==node&&!ancestors(n).includes(node)):[];
    return '<aside class="ws-side"><div class="ws-row"><select aria-label="节点类型" id="wsType">'+opts(Object.keys(types),node.type)+'</select><input id="wsTitle" maxlength="120" aria-label="节点名" placeholder="输入节点名" value="'+esc(node.title)+'"></div>'+
      colorRow()+
      (node.hint?'<p class="ws-hint">'+esc(node.hint)+'</p>':'')+
      '<div class="ws-tabs">'+[['note',mode==='write'?'原文 '+node.refs.length:'笔记 '+node.refs.length],['search','找资料'],['links','关联'],['edit','整理']].map(([k,v])=>btn('panel',v,k,k===panel?'active':'')).join('')+'</div>'+
      (panel==='search'?'<input id="wsQuery" type="search" placeholder="检索划线、笔记和批注" value="'+esc(sourceQuery)+'"><div class="ws-tools">'+btn('clues','从笔记和引用找相似书摘')+'</div><div id="wsMatches"></div>':
      panel==='links'?links():panel==='edit'?studyControls()+
      (node.parent?'<label>上级节点<select id="wsParent">'+parents.map(n=>'<option value="'+n.id+'" '+(n.id===node.parent?'selected':'')+'>'+esc(title(n))+'</option>').join('')+'</select></label>'+btn('up','上移')+btn('down','下移')+btn('remove','删除分支','','danger'):'<p>这是空间的中心主题，修改节点名即可重命名。</p>'+btn('delete','删除本空间','','danger'))+ '<p>删除分支会移除子节点及其笔记，引用的书摘原文仍保留。</p>':
      (mode==='write'?'':editor())+'<h4>引用资料 · '+node.refs.length+'</h4>'+references(node)+btn('panel','＋ 查找并引用','search'))+'</aside>';
  }
  function draw(reset=false){
    const y=document.querySelector('.ws-side')?.scrollTop||0;
    const writing=mode==='write';
    const splitHandle=writing&&!hide?'<div role="separator" aria-label="调整资料栏宽度" aria-orientation="vertical" aria-valuemin="270" aria-valuemax="640" tabindex="0" id="wsSplit" class="ws-split"></div>':'';
    view.innerHTML='<div class="ws ws-desk"><div class="ws-row ws-head">'+btn('home','‹ 空间')+'<strong id="wsHeading">'+esc(title(root(space)))+'</strong><span class="ws-fill"></span>'+btn('status',status,'','quiet').replace('type=','id="wsStatus" type=')+btn('export','导出')+btn('help','指引')+'</div><div class="ws-row ws-bar"><div class="ws-tabs">'+[['map','导图'],['board','白板'],['outline','大纲'],['write','写作']].map(([k,t])=>btn('mode',t,k,mode===k?'active':'')).join('')+'</div>'+btn('child','＋ 子节点','','primary')+btn('sibling','同级')+btn('undo','撤销')+btn('redo','重做')+'<span class="ws-fill"></span>'+btn('hide',hide?'显示侧栏':'收起侧栏')+'</div><div class="ws-body '+(writing?'writing ':'')+(hide?'solo':'')+'"><section id="wsMain">'+(writing?'<div class="ws-writing"><div class="ws-row">'+btn('prev','‹')+'<select id="wsChapter">'+place(true).map(({n,depth})=>'<option value="'+n.id+'" '+(node===n?'selected':'')+'>'+esc('　'.repeat(depth)+title(n))+'</option>').join('')+'</select>'+btn('next','›')+'</div>'+editor()+(!preview?'<article id="wsLive" class="ws-md">'+markdown(node.text)+'</article>':'')+'</div>':canvasHTML())+'</section>'+splitHandle+(hide?'':side())+'</div></div>';
    split();bindMap(reset);
    if($('rzStage')){
      $('rzStage').onchange=e=>{checkpoint();node.stage=e.target.value;save();draw();};
      $('rzDue').onchange=e=>{checkpoint();node.due=e.target.value;save();};
    }
    if(panel==='search'&&document.querySelector('.ws-side'))document.querySelector('.ws-side').scrollTop=y;
    if($('wsQuery')){
      searchSources();let wait;const query=$('wsQuery');
      $('wsQuery').oninput=e=>{sourceQuery=e.target.value;clearTimeout(wait);wait=setTimeout(()=>{if($('wsMatches')&&$('wsQuery')===query)searchSources();},160);};
    }
    if($('wsTitle')){
      $('wsTitle').oninput=e=>{
        checkpoint('title'+node.id);node.title=e.target.value;save();
        $('wsHeading').textContent=title(root(space));
        if(writing)$('wsChapter').selectedOptions[0].textContent=title(node);
        else{$('wsMain').innerHTML=canvasHTML();bindMap(false);}
      };
      $('wsTitle').onkeydown=e=>{
        if(e.isComposing||e.keyCode===229)return;
        if(e.key==='Enter'||(e.key==='Tab'&&!e.shiftKey&&mode!=='write')){
          e.preventDefault();e.stopPropagation();
          if(e.key==='Tab')add(false);else if($('wsSurface'))$('wsSurface').focus();else if($('wsText'))$('wsText').focus();else $('wsTitle').blur();
        }
      };
      $('wsColor').onchange=e=>recolor(e.target.value);
      $('wsHex').onkeydown=e=>{
        if(e.key==='Enter'&&!e.isComposing){e.preventDefault();e.stopPropagation();recolor(e.target.value||' ');}
      };
      $('wsType').onchange=e=>{checkpoint();node.type=e.target.value;save();draw();};
    }
    if($('wsParent'))$('wsParent').onchange=e=>move(node,byId(e.target.value));
    if($('wsChapter'))$('wsChapter').onchange=e=>select(byId(e.target.value));
    if($('wsText'))$('wsText').oninput=e=>{
      checkpoint('text'+node.id);node.text=e.target.value;save();
      $('wsCount').textContent=node.text.length+' 字符 · Markdown / LaTeX';
      if($('wsLive'))$('wsLive').innerHTML=markdown(node.text);
    };
    if($('wsTemplate'))$('wsTemplate').onchange=e=>{
      if(!e.target.value)return;
      checkpoint();node.text+=(node.text?'\n\n':'')+prompts[e.target.value];preview=false;save();draw();$('wsText').focus();
    };
  }
  function exportFile(kind){
    const name=title(root(space)).replace(/[\\/:*?"<>|]/g,'_'),a=place(true);
    if(kind==='md'){
      downloadMD(a.map(({n,depth})=>[
        '#'.repeat(Math.min(6,1+depth))+' '+title(n),n.text,
        ...n.refs.map(id=>{const r=source(id);return '> '+r.text.replace(/\n/g,'\n> ')+'\n>\n> — '+r.label+(r.note?'\n\n批注：'+r.note:'');}),
        ...n.links.map(l=>l.kind+' → [['+(all().find(x=>x.n.id===l.id)?.n.title||'缺失')+']]')
      ].filter(Boolean).join('\n\n')).join('\n\n'),name+'.md');return;
    }
    if(mode==='board'||kind==='canvas'){
      const coords=PaperBoard.positions(a);
      const {left,top}=PaperBoard.bounds(coords);
      a.forEach((p,i)=>{p.x=coords[i].x-(kind==='canvas'?0:left);p.y=coords[i].y-(kind==='canvas'?0:top);});
    }
    if(kind==='canvas'){
      const nodes=a.map(({n,x,y})=>({id:n.id,type:'text',color:n.color,x:Math.round(x*1.8),y:Math.round(y*2.2),width:340,height:190,text:'## '+title(n)+'\n'+n.text+'\n'+n.refs.map(id=>'> '+source(id).text+' — '+source(id).label).join('\n')}));
      const edges=a.flatMap(({n})=>[...(n.parent?[{id:uid(),fromNode:n.parent,toNode:n.id}]:[]),...n.links.filter(l=>byId(l.id)).map(l=>({id:uid(),fromNode:n.id,toNode:l.id,label:l.kind}))]);
      downloadBlob(new Blob([JSON.stringify({nodes,edges})],{type:'application/json'}),name+'.canvas');return;
    }
    const w=Math.max(...a.map(p=>p.x))+252,h=Math.max(...a.map(p=>p.y))+160;
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"><rect width="100%" height="100%" fill="#f8f9f6"/><g transform="translate(30 30)" fill="none" stroke-width="1.5">'+(mode==='board'?PaperBoard.wires(a,treeVisible):wires(a))+a.map(({n,x,y})=>'<g transform="translate('+x+' '+y+')"><rect width="188" height="72" rx="10" fill="white" stroke="'+tone(n)+'"/>'+(n.color?'<rect width="188" height="72" rx="10" fill="'+tone(n)+'" fill-opacity=".14"/><rect x="2" y="12" width="4" height="48" fill="'+tone(n)+'"/>':'')+'<text x="12" y="22" fill="'+(n.color?'#343b38':tone(n))+'" font-size="12">'+n.type+'</text><text x="12" y="49" fill="#21332c" font-size="14" '+(title(n).length>11?'textLength="162" lengthAdjust="spacingAndGlyphs"':'')+'>'+esc(title(n))+'</text></g>').join('')+'</g></svg>';
    const blob=new Blob([svg],{type:'image/svg+xml'});
    if(kind==='pdf'){
      const sheet=document.createElement('div');sheet.id='wsPrint';sheet.innerHTML=svg;
      document.body.appendChild(sheet);window.addEventListener('afterprint',()=>sheet.remove(),{once:true});
      window.print();return;
    }
    if(kind==='svg')return downloadBlob(blob,name+'.svg');
    const img=new Image(),url=URL.createObjectURL(blob);
    img.onload=()=>{
      const c=document.createElement('canvas'),z=Math.min(2,8192/Math.max(w,h),Math.sqrt(15000000/(w*h)));
      c.width=w*z;c.height=h*z;c.getContext('2d').drawImage(img,0,0,c.width,c.height);
      c.toBlob(b=>b?downloadBlob(b,name+'.png'):toast('图片过大，请导出 SVG'));URL.revokeObjectURL(url);
    };
    img.src=url;
  }


  // Check graph shape before rendering imported data as a tree.
  function validate(arr){
    if(!Array.isArray(arr))throw Error();
    const ids=new Set();
    for(const s of arr){
      if(typeof s.id!=='string'||!Array.isArray(s.nodes)||!s.nodes.length||!/^s[a-z0-9]+$/.test(s.id)||ids.has(s.id))throw Error();
      ids.add(s.id);
      const m=new Map(s.nodes.map(n=>[n.id,n]));
      for(const n of s.nodes){
        if(typeof n.id!=='string'||!/^s[a-z0-9]+$/.test(n.id)||ids.has(n.id)||!Object.hasOwn(types,n.type)||
          ![n.title,n.text,n.type,n.hint||''].every(x=>typeof x==='string')||
          !Array.isArray(n.refs)||!n.refs.every(x=>typeof x==='string')||
          !Array.isArray(n.links)||!n.links.every(l=>typeof l.id==='string'&&typeof l.kind==='string'))throw Error();
        if(n.color!==undefined&&!safeTone(n.color))throw Error();
        if(n.xy!==undefined&&(!Array.isArray(n.xy)||n.xy.length!==2||!n.xy.every(x=>Number.isFinite(x)&&Math.abs(x)<1e8)))throw Error();
        if(n.due&&!(typeof n.due==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(n.due)))throw Error();
        ids.add(n.id);let p=n,d=0;
        while(p.parent){p=m.get(p.parent);if(!p||++d>500)throw Error();}
        if(p!==root(s))throw Error();
      }
    }
    return arr;
  }
  function backup(){
    downloadBlob(new Blob([JSON.stringify({v:1,spaces},null,2)],{type:'application/json'}),'日知_思维空间_'+ymd()+'.json');
  }
  // Canvas is a general graph. Keep the first acyclic incoming edge as the
  // parent and preserve other connections as explicit relations.
  function canvasImport(data,name){
    if(!Array.isArray(data.nodes)||!data.nodes.length||!Array.isArray(data.edges))throw Error();
    const map=new Map(),list=[];
    for(const a of data.nodes){
      if(!a.id||map.has(a.id))throw Error();
      const text=String(a.text||a.label||a.file||a.url||'未命名');
      const lines=text.split('\n'),first=lines.shift();
      const n=newNode(first.replace(/^#+\s*/, '').slice(0,120),null,a.type==='file'?'文献':'概念');
      n.text=first.startsWith('## ' )&&first.length<=120?lines.join('\n'):text;
      if(safeTone(a.color))n.color=a.color.toUpperCase();
      if(Number.isFinite(a.x)&&Number.isFinite(a.y))n.xy=[Math.round(a.x/1.8),Math.round(a.y/2.2)];
      map.set(a.id,n);list.push(n);
    }
    const m=new Map(list.map(n=>[n.id,n]));
    for(const e of data.edges){
      const a=map.get(e.fromNode),b=map.get(e.toNode);
      if(!a||!b||a===b)continue;
      let p=a;while(p&&p!==b)p=m.get(p.parent);
      if(!p&&!b.parent&&!e.label)b.parent=a.id;
      else a.links.push({id:b.id,kind:String(e.label||'相关')});
    }
    const roots=list.filter(n=>!n.parent),r=roots.length===1?roots[0]:newNode(name);
    for(const n of roots)if(r!==n)n.parent=r.id;
    return [{id:uid(),nodes:[r,...list.filter(n=>n!==r)]}];
  }
  // Import as independent copies. Cross-space edges must follow the new IDs.
  function merge(arr){
    validate(arr);
    const ids=new Map(arr.flatMap(s=>s.nodes.map(n=>[n.id,uid()])));
    for(const s of arr){
      s.id=uid();delete s.last;
      if(s.nodes.some(n=>n.xy))store.set('rz_mode_'+s.id,'board');
      for(const n of s.nodes){
        n.id=ids.get(n.id);n.parent=ids.get(n.parent)||null;
        n.links.forEach(l=>l.id=ids.get(l.id)||l.id);
      }
    }
    spaces.unshift(...arr);save();switchTab('spaces');
  }
  async function versions(){
    const r=await api('GET','/api/spaces');
    if(!r.ok)return toast('请先双击启动日知，连接本地服务');
    dialog('最近 30 次保存','<p>恢复会创建副本，保留当前空间。</p>'+r.data.versions.map(([v,t])=>'<p>'+esc(new Date(t.replace(' ','T')+'Z').toLocaleString())+'　'+btn('restore','恢复副本 #'+v,String(v))+'</p>').join('')||'暂无版本');
  }
  function removeBranch(){
    if(!node.parent)return;
    const branch=current().filter(n=>n===node||ancestors(n).includes(node));
    if(!confirm('删除「'+title(node)+'」及其分支，共 '+branch.length+' 个节点和对应笔记？'))return;
    checkpoint();const parent=byId(node.parent);
    space.nodes=current().filter(n=>!branch.includes(n));select(parent,true);save();
  }
  function reorder(delta){
    const a=current(),group=a.filter(n=>n.parent===node.parent),to=group[group.indexOf(node)+delta];
    if(!to)return;
    const i=a.indexOf(node),j=a.indexOf(to);checkpoint();[a[i],a[j]]=[a[j],a[i]];save();draw(true);
  }
  async function act(k,v){
    switch(k){
      case 'home':remember();switchTab('spaces');break;
      case 'tone':recolor(v);break;
      case 'exactTone':case 'branchTone':recolor($('wsHex').value||' ',k==='branchTone');break;
      case 'branchClear':recolor('',true);break;
      case 'group':groupForm();break;
      case 'applyGroup':setGroup();break;
      case 'align':
        checkpoint();current().forEach(n=>delete n.xy);selected.clear();save();draw(true);remember();break;
      case 'tree':treeVisible=!treeVisible;draw();break;
      case 'organize':organize();break;
      case 'today':case 'unschedule':
        checkpoint();if(k==='today')plan(0,node);else delete node.due;save();draw();break;
      case 'review':session=due().map(x=>x.n.id);sessionDone=0;showReview();break;
      case 'rate':{
        const x=all().find(x=>x.n.id===session.shift());if(!x)return;
        if(x.s===space)checkpoint();
        plan(Number(v),x.n);x.n.stage=({'1':'待修订','3':'整理中','7':'已掌握'})[v];
        sessionDone++;save();resurface();showReview();break;
      }
      case 'new':selectedTemplate=+v;createForm();break;
      case 'backup':backup();break;
      case 'versions':versions();break;
      case 'restore':{
        const r=await api('GET','/api/spaces?rev='+Number(v));
        if(!r.ok)return toast('版本不可用');
        if(confirm('将该版本的全部 '+r.data.spaces.length+' 个空间作为副本加入？')){closeModal();merge(r.data.spaces);}break;
      }
      case 'import':{
        const f=document.createElement('input');f.type='file';f.accept='.json,.canvas';
        f.onchange=async()=>{
          try{const file=f.files[0],data=JSON.parse(await file.text());
            const arr=validate(file.name.endsWith('.canvas')?canvasImport(data,file.name.slice(0,-7)):data.spaces);
            if(confirm('导入 '+arr.length+' 个空间副本？现有内容会保留。'))merge(arr);}
          catch{toast('请选择有效的空间 JSON 或 Obsidian Canvas');}
        };f.click();break;
      }
      case 'status':
        if(conflict)dialog('发现不同版本','<p>已停止写入，避免覆盖其他窗口。先导出当前副本，再载入本机版本，可在空间首页导入副本。</p>'+btn('backup','导出当前副本')+btn('reload','载入本机版本'));
        else connect();break;
      case 'reload':{
        const r=await api('GET','/api/spaces');
        if(!r.ok)return toast('本机连接失败');
        if(!confirm('将替换当前浏览器副本。请确认已导出未同步的改动。'))return;
        conflict=pending=false;spaces=r.data.spaces;rev=r.data.rev;cacheNow();report('已保存至本机');switchTab('spaces');break;
      }
      case 'mode':remember();selected.clear();mode=v;store.set('rz_mode_'+space.id,v);hide=false;panel='note';preview=false;draw(true);
        if($('wsSurface')){
          const last=store.get('rz_view_'+space.id+'_'+mode,null);
          if(last){Object.assign(pan,last);transform();centerIfOutside();}
        }
        break;
      case 'hide':hide=!hide;draw(true);break;
      case 'panel':panel=v;if(v==='search'&&!sourceQuery)sourceQuery=node.title;draw();if($('wsQuery'))$('wsQuery').select();break;
      case 'select':select(byId(v));if($('wsSurface'))$('wsSurface').focus({preventScroll:true});break;
      case 'fold':{
        const n=byId(v);checkpoint();n.fold=!n.fold;if(n.fold&&ancestors(node).includes(n))node=n;draw(true);save();break;
      }
      case 'child':case 'sibling':add(k==='sibling');break;
      case 'remove':removeBranch();break;
      case 'delete':
        if(confirm('删除整个「'+title(root(space))+'」及全部笔记？建议先导出备份。')){
          spaces=spaces.filter(s=>s!==space);save();switchTab('spaces');
        }break;
      case 'up':case 'down':reorder(k==='up'?-1:1);break;
      case 'undo':undo(trail,future);break;
      case 'redo':undo(future,trail);break;
      case 'fit':fit();remember();break;
      case 'in':case 'out':zoom(k==='in'?1.2:1/1.2);break;
      case 'clues':localClues();break;
      case 'ref':cite(node,v);break;
      case 'origin':{
        const e=ID_MAP.get(v);
        if(!e)return toast('原文暂不可用');
        openModal('原始资料',entryCard(e,[],null));break;
      }
      case 'unref':checkpoint();node.refs=node.refs.filter(id=>id!==v);save();draw();break;
      case 'link':{
        const id=$('wsTarget').value;
        if(!id||node.links.some(l=>l.id===id))return toast('请选择尚未关联的节点');
        checkpoint();node.links.push({id,kind:$('wsKind').value});save();draw();break;
      }
      case 'unlink':checkpoint();node.links=node.links.filter(l=>l.id!==v);save();draw();break;
      case 'wiki':{
        const a=matches(v);
        if(!a.length){
          if(confirm('创建子节点「'+v+'」？')){checkpoint();const n=newNode(v,node.id);if(ancestors(node).length>=500)return toast('分支过深');current().push(n);select(n,true);save();}
        }else if(a.length===1)jump(a[0].s,a[0].n);
        else dialog('选择同名节点',a.map(({s,n})=>jumpBtn(s,n,title(root(s))+' / ')).join(''));
        break;
      }
      case 'jump':{
        const x=all().find(x=>x.n.id===v);if(x)jump(x.s,x.n);break;
      }
      case 'next':case 'prev':{
        const a=place(true).map(p=>p.n);select(a[(a.indexOf(node)+(k==='next'?1:-1)+a.length)%a.length]);break;
      }
      case 'preview':preview=!preview;draw();break;
      case 'tool':{
        const el=$('wsText'),i=el.selectionStart,j=el.selectionEnd,[l,r]=tools[v];
        el.setRangeText(l+el.value.slice(i,j)+r,i,j,'end');el.focus();el.setSelectionRange(i+l.length,j+l.length);el.dispatchEvent(new Event('input'));break;
      }
      case 'export':dialog('导出当前空间','<p>导出完整分支，包括已折叠的内容。Markdown 包含笔记、引用原文和来源。</p>'+[['md','Markdown'],['canvas','Obsidian Canvas'],['svg','SVG'],['png','PNG'],['pdf','打印 / 存为 PDF']].map(([v,t])=>btn('file',t,v)).join('')+'<p>需要恢复全部空间和关联时，请另存 JSON。</p>'+btn('backup','全部空间 JSON'));break;
      case 'file':exportFile(v);break;
      case 'help':dialog('思维空间 · 使用指引','<h4>自定义颜色</h4><p>选择节点后点击色点或 ＋。展开「精确配色与分支」可输入六位色值，整支操作会覆盖已有子节点配色，可撤销。「自动」恢复按类型配色。</p><h4>自由白板</h4><p>拖动卡片不会改变大纲。Shift 点击多选或在空白处拖框，拖动任一选中项即可一起移动。批量整理可指定目标与支持、反驳等关系。双击空白新建，单击空白取消选择。</p><h4>温习</h4><p>从整理设置掌握程度和下次温习的日期，今日页会显示到期笔记。</p><h4>搭建框架</h4><p>选中节点后，Tab 新建子节点，Enter 新建同级。标题中按回车结束输入。双击空白新增分支，拖到另一个节点可更换上级。滚轮缩放，拖动画布平移。</p><h4>整理笔记</h4><p>「整理」里可调整顺序。用「找资料」检索并拖入原文；「写作」可对照资料和实时预览。输入 $x^2$ 插入公式，[[节点名]] 建立双向链接。</p><h4>找回内容</h4><p>⌘K 查找空间笔记。⌘Z 撤销，⇧⌘Z 重做。空间首页可恢复历史和导出完整备份。离线编辑后，请在同一浏览器重连。</p>');break;
    }
  }
  document.addEventListener('click',e=>{
    const b=e.target.closest('[data-w]');if(b)act(b.dataset.w,b.dataset.v);
  });
  view.addEventListener('dragstart',e=>{
    const el=e.target.closest('.ws [data-id],.ws [data-ref]');if(!el)return;
    e.dataTransfer.setData(el.dataset.id?'text/rizhi-node':'text/rizhi-ref',el.dataset.id||el.dataset.ref);
  });
  view.addEventListener('dragover',e=>{
    const target=e.target.closest('.ws [data-id]');if(target){e.preventDefault();target.classList.add('over');}
  });
  view.addEventListener('dragleave',e=>e.target.closest('.ws [data-id]')?.classList.remove('over'));
  view.addEventListener('drop',e=>{
    const target=e.target.closest('.ws [data-id]');if(!target)return;
    e.preventDefault();target.classList.remove('over');
    const n=byId(target.dataset.id),id=e.dataTransfer.getData('text/rizhi-node'),ref=e.dataTransfer.getData('text/rizhi-ref');
    if(id&&mode!=='board')move(byId(id),n);else if(ref)cite(n,ref);
  });
  document.addEventListener('keydown',e=>{
    if(e.isComposing||e.defaultPrevented||modalEl.classList.contains('open')||palEl.classList.contains('open')||SYNC.open)return;
    if(e.target.closest('textarea,input,select,[contenteditable]'))return;
    if(e.altKey&&e.code==='Digit3'){e.preventDefault();switchTab('spaces');return;}
    if(!space||curTab!=='spaces'||document.documentElement.classList.contains('zen'))return;
    if(mode==='board'&&e.key==='Escape'&&selected.size){selected.clear();draw();return;}
    if(mode==='board'&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='a'&&e.target.closest('#wsSurface')){
      e.preventDefault();current().forEach(n=>selected.add(n.id));draw();$('wsSurface').focus();return;
    }
    if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'){e.preventDefault();act(e.shiftKey?'redo':'undo');return;}
    if(mode==='write'||e.shiftKey||e.altKey||e.metaKey||e.ctrlKey||e.target.closest('button'))return;
    if(e.key==='Tab'||e.key==='Enter'){e.preventDefault();add(e.key==='Enter');}
  });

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
  return {render,capture,find,notesIndex,topic,resume};
})();

