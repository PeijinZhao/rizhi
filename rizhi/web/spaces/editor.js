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
