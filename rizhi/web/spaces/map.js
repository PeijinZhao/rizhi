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
  function place(full=false){return SpaceTree.layout(current(),full);}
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
    const error=SpaceTree.moveError(current(),n,p);
    if(error)return toast(error);
    if(n.parent===p.id)return;
    checkpoint();n.parent=p.id;select(n,true);save();
  }
