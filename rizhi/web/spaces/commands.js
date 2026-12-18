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

