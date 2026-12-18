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
