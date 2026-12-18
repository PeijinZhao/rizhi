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


