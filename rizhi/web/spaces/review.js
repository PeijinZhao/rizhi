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
