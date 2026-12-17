
/* Free placement is independent from the document's parent/child order. */
const PaperBoard=(()=>{
  const positions=arr=>{
    const list=arr.map(p=>({...p}));
    const taken=[];
    for(const p of list){
      if(!p.n.xy)continue;
      [p.x,p.y]=p.n.xy;taken.push(p);
    }
    for(const p of list){
      if(p.n.xy)continue;
      p.x=p.depth*300;p.y=Math.round(p.y*1.42);
      while(taken.some(t=>Math.abs(t.x-p.x)<210&&Math.abs(t.y-p.y)<98))p.y+=144;
      taken.push(p);
    }
    return list;
  };
  function bounds(a){
    const left=Math.min(...a.map(p=>p.x)),top=Math.min(...a.map(p=>p.y));
    return {left,top,w:Math.max(...a.map(p=>p.x))+188-left,h:Math.max(...a.map(p=>p.y))+72-top};
  }
  function wires(a,showTree){
    const map=new Map(a.map(p=>[p.n.id,p]));
    let html='<defs>';
    const colors={支持:'#40846a',反驳:'#bb6454',推导:'#657f9f',相关:'#887e71'};
    for(const [key,color] of Object.entries(colors)){
      html+='<marker id="arrow'+key+'" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path fill="'+color+'" stroke="none" d="M0 0L6 3L0 6Z"/></marker>';
    }
    html+='</defs>';
    function edge(a,b,label){
      const dx=b.x-a.x,dy=b.y-a.y;
      if(!dx&&!dy)return '';
      const k=Math.min(98/Math.abs(dx),40/Math.abs(dy),.46);
      const x=a.x+94+k*dx,y=a.y+36+k*dy,u=b.x+94-k*dx,v=b.y+36-k*dy;
      if(!label)return '<path stroke="#969d93" stroke-opacity=".46" stroke-dasharray="3 4" d="M'+x+' '+y+' L'+u+' '+v+'"/>';
      const key=Object.hasOwn(colors,label)?label:'相关',color=colors[key];
      const length=Math.hypot(dx,dy),offset=Math.min(48,length*.135);
      const mx=(x+u)/2-dy/length*offset,my=(y+v)/2+dx/length*offset;
      const tx=(x+u+2*mx)/4,ty=(y+v+2*my)/4;
      return '<path stroke="'+color+'" marker-end="url(#arrow'+key+')" d="M'+x+' '+y+' Q'+mx+' '+my+' '+u+' '+v+'"/>'+
        '<text class="wb-relation" x="'+tx+'" y="'+(ty+4)+'" text-anchor="middle" fill="'+color+'" stroke="#fafaf8" stroke-width="5" paint-order="stroke" font-size="12">'+esc(label.slice(0,12))+'</text>';
    }
    if(showTree)for(const p of a){
      const parent=map.get(p.n.parent);
      if(parent&&!p.n.links.some(l=>l.id===parent.n.id)&&!parent.n.links.some(l=>l.id===p.n.id))html+=edge(parent,p,'');
    }
    for(const p of a)for(const l of p.n.links)if(map.has(l.id))html+=edge(p,map.get(l.id),l.kind);
    return html;
  }

  // Apply one undo step per gesture. Until pointerup only the displayed layout moves.
  function attach(el,ctx){
    const {a,pan,selected,showTree}=ctx;
    const els=[...el.querySelectorAll('.ws-node')],world=el.querySelector('#wsWorld');
    function mark(){
      els.forEach((b,i)=>b.classList.toggle('wb-selected',selected.has(a[i].n.id)));
      const output=document.getElementById('wbCount');if(output)output.textContent=selected.size?'选中 '+selected.size+' 项':'Shift 框选';
    }
    function paint(){
      els.forEach((b,i)=>{b.style.left=a[i].x+'px';b.style.top=a[i].y+'px';});
      world.querySelector('svg').innerHTML=wires(a,showTree);
    }
    mark();
    el.onpointerdown=e=>{
      if(e.button!==0)return;
      const target=e.target.closest('.ws-node'),id=target?.dataset.id;
      const multi=e.shiftKey||e.ctrlKey||e.metaKey;
      const rect=el.getBoundingClientRect(),sx=e.clientX-rect.left,sy=e.clientY-rect.top;
      const x0=pan.x,y0=pan.y,z=pan.z;
      const start=a.map(p=>[p.x,p.y]),prior=new Set(selected);
      let moved=false,box=null;
      e.preventDefault();el.focus({preventScroll:true});el.setPointerCapture(e.pointerId);
      if(!target&&multi){
        box=document.createElement('div');box.className='wb-box';el.append(box);
      }
      el.onpointermove=ev=>{
        const dx=ev.clientX-e.clientX,dy=ev.clientY-e.clientY;
        if(!moved&&Math.hypot(dx,dy)<4)return;
        if(!moved&&id&&!selected.has(id)){if(!multi)selected.clear();selected.add(id);mark();}
        moved=true;
        if(box){
          const x=Math.min(sx,sx+dx),y=Math.min(sy,sy+dy),w=Math.abs(dx),h=Math.abs(dy);
          Object.assign(box.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'});
          selected.clear();
          for(const p of a){
            const l=p.x*z+x0,t=p.y*z+y0;
            if(prior.has(p.n.id)||(l<x+w&&l+188*z>x&&t<y+h&&t+72*z>y))selected.add(p.n.id);
          }
          mark();
        }else if(id){
          a.forEach((p,i)=>{
            if(!selected.has(p.n.id))return;
            p.x=Math.round(start[i][0]+dx/z);p.y=Math.round(start[i][1]+dy/z);
          });
          paint();
        }else{pan.x=x0+dx;pan.y=y0+dy;ctx.transform();}
      };
      function done(cancelled){
        el.onpointermove=el.onpointerup=el.onpointercancel=el.onlostpointercapture=null;
        box?.remove();
        if(cancelled){
          a.forEach((p,i)=>[p.x,p.y]=start[i]);paint();selected.clear();prior.forEach(x=>selected.add(x));mark();return;
        }
        if(id&&moved)ctx.commit(a);
        else if(!moved&&id&&multi){if(selected.has(id))selected.delete(id);else selected.add(id);mark();}
        else if(!moved&&id){selected.clear();ctx.pick(id);}
        else if(!moved&&!id){selected.clear();mark();}
        ctx.remember();
      }
      el.onpointerup=()=>done(false);
      el.onpointercancel=el.onlostpointercapture=()=>done(true);
    };
    el.ondblclick=e=>{
      if(e.target.closest('.ws-node'))return;
      const r=el.getBoundingClientRect();ctx.addAt(Math.round((e.clientX-r.left-pan.x)/pan.z-94),Math.round((e.clientY-r.top-pan.y)/pan.z-36));
    };
  }
  return {positions,bounds,wires,attach};
})();

