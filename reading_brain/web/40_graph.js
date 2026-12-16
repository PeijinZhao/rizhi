/* ---------- graph (Obsidian-style live force simulation) ---------- */
let G = null;
let gView = {scale:1, ox:0, oy:0, fitted:false};
let gCfg = Object.assign({repel:900, linkDist:80, linkK:40, center:30, nodeR:4.2, text:42}, store.get("rb_graphcfg", {}));
let gFilter = "";
let gHover = null, gDim = 0, gDrag = null, gSuppressClick = false;
let gAlpha = 0, gRAF = 0;
let gAdj = null;
let gCanvas = null, gCtx = null, gTip = null, gW = 0, gH = 0;
let gNeedsDraw = true;
let gWinBound = false;
let gAutoFit = false, gTick = 0;
let gShow = Object.assign({sim:true, influence:true, rebuttal:true, dialogue:true, mine:true}, store.get("rb_gshow", {}));
let LIN_RES = null, gLinHover = null, gLinkMode = 0, gLinkA = null, gLinEdit = null;
let userLin = store.get("rb_userlin", []);

function gSaveCfg(){ store.set("rb_graphcfg", gCfg); }

/* ---- lineage (思想脉络层) ---- */
function linTypes(){ return (LINEAGE && LINEAGE.types) || {}; }
function linFind(m){
  let best = -1, bestN = -1;
  if(m.t){
    for(let i=0;i<GRAPH.nodes.length;i++){
      const nd = GRAPH.nodes[i];
      if(nd.n>0 && nd.title.indexOf(m.t)>=0 && nd.n>bestN){ best=i; bestN=nd.n; }
    }
    if(best>=0) return best;
  }
  if(m.a){
    for(let i=0;i<GRAPH.nodes.length;i++){
      const nd = GRAPH.nodes[i];
      if(nd.n>0 && (nd.author||"").indexOf(m.a)>=0 && nd.n>bestN){ best=i; bestN=nd.n; }
    }
  }
  return best;
}
function linResolve(){
  LIN_RES = [];
  (((LINEAGE||{}).edges)||[]).forEach(function(e){
    const s = linFind(e.from), t = linFind(e.to);
    if(s<0 || t<0 || s===t) return;
    LIN_RES.push({s:s, t:t, type:e.type, note:e.note||"", lf:e.from.label, lt:e.to.label, user:false});
  });
  userLin.forEach(function(e, ui){
    const s = linFind({t:e.from_t, a:e.from_a}), t = linFind({t:e.to_t, a:e.to_a});
    if(s<0 || t<0 || s===t) return;
    const cut = function(x){ return x.length>12? x.slice(0,12)+"…" : x; };
    LIN_RES.push({s:s, t:t, type:e.type, note:e.note||"", lf:cut(GRAPH.nodes[s].title), lt:cut(GRAPH.nodes[t].title), user:true, ui:ui});
  });
}
function linColor(type){
  const dark = document.documentElement.getAttribute("data-theme")==="dark";
  const tt = linTypes()[type];
  if(!tt) return dark? "#aaa" : "#888";
  return dark? (tt.colorDark||tt.color) : tt.color;
}
function linVisible(e){ return e.user ? gShow.mine : (gShow[e.type] !== false); }
function segDist(px,py,x1,y1,x2,y2){
  const dx=x2-x1, dy=y2-y1, L2=dx*dx+dy*dy;
  if(L2<0.001) return Math.hypot(px-x1,py-y1);
  let t=((px-x1)*dx+(py-y1)*dy)/L2; t=Math.max(0,Math.min(1,t));
  return Math.hypot(px-(x1+t*dx), py-(y1+t*dy));
}
function gFindLin(mx,my){
  if(!LIN_RES) return null;
  let best=null, bestD=7;
  for(let k=0;k<LIN_RES.length;k++){
    const e = LIN_RES[k];
    if(!linVisible(e)) continue;
    const s1=gS(G.nodes[e.s]), s2=gS(G.nodes[e.t]);
    const d = segDist(mx,my,s1[0],s1[1],s2[0],s2[1]);
    if(d<bestD){ bestD=d; best=k; }
  }
  return best;
}
function gArrow(ctx,x1,y1,x2,y2,r,color,alpha,width,dash,arrow){
  const dx=x2-x1, dy=y2-y1, d=Math.sqrt(dx*dx+dy*dy)||1;
  const ux=dx/d, uy=dy/d;
  const ax1=x1+ux*(r+2), ay1=y1+uy*(r+2);
  const ax2=x2-ux*(r+4), ay2=y2-uy*(r+4);
  ctx.strokeStyle=color; ctx.globalAlpha=alpha; ctx.lineWidth=width;
  if(dash) ctx.setLineDash(dash);
  ctx.beginPath(); ctx.moveTo(ax1,ay1); ctx.lineTo(ax2,ay2); ctx.stroke();
  ctx.setLineDash([]);
  if(arrow){
    const hl = 6.5+width;
    ctx.fillStyle=color;
    ctx.beginPath();
    ctx.moveTo(ax2,ay2);
    ctx.lineTo(ax2-ux*hl-uy*hl*0.45, ay2-uy*hl+ux*hl*0.45);
    ctx.lineTo(ax2-ux*hl+uy*hl*0.45, ay2-uy*hl-ux*hl*0.45);
    ctx.closePath(); ctx.fill();
  }
  ctx.globalAlpha=1;
}

function gSeed(){
  const n = GRAPH.nodes.length;
  const nodes = new Array(n);
  const golden = Math.PI*(3-Math.sqrt(5));
  for(let i=0;i<n;i++){
    const r = 14*Math.sqrt(i+1), a = i*golden;
    nodes[i] = {x:r*Math.cos(a), y:r*Math.sin(a), vx:0, vy:0, fx:null, fy:null};
  }
  G = {nodes:nodes};
  gAutoFit = true; gTick = 0;
  if(!gAdj){
    gAdj = GRAPH.nodes.map(function(){ return new Set(); });
    GRAPH.edges.forEach(function(e){ gAdj[e[0]].add(e[1]); gAdj[e[1]].add(e[0]); });
  }
  gAlpha = 1;
}

function gStep(){
  const nodes = G.nodes, n = nodes.length, a = gAlpha;
  const repel = gCfg.repel;
  const linkDist = gCfg.linkDist;
  const linkK = 0.05 + (gCfg.linkK/100)*0.55;
  const centerK = (gCfg.center/100)*0.12;
  for(let i=0;i<n;i++){
    const p = nodes[i];
    for(let j=i+1;j<n;j++){
      const q = nodes[j];
      let dx = p.x-q.x, dy = p.y-q.y;
      let d2 = dx*dx+dy*dy;
      if(d2 < 0.01){ dx = ((i+j)%2? .3 : -.3); dy = .17; d2 = .12; }
      if(d2 > 360000) continue;
      const f = repel*a/d2*0.02;
      const d = Math.sqrt(d2);
      const fx = dx/d*f, fy = dy/d*f;
      p.vx += fx; p.vy += fy; q.vx -= fx; q.vy -= fy;
    }
  }
  const E = GRAPH.edges;
  for(let k=0;k<E.length;k++){
    const e = E[k], s = nodes[e[0]], t = nodes[e[1]];
    let dx = t.x-s.x, dy = t.y-s.y;
    const d = Math.sqrt(dx*dx+dy*dy)||0.1;
    const str = linkK * Math.min(1.4, 0.35+e[2]*3);
    const f = (d-linkDist)/d * str * a * 0.02;
    const fx = dx*f*0.5, fy = dy*f*0.5;
    s.vx += fx; s.vy += fy; t.vx -= fx; t.vy -= fy;
  }
  for(let i=0;i<n;i++){
    const p = nodes[i];
    p.vx -= p.x*centerK*a*0.02; p.vy -= p.y*centerK*a*0.02;
    if(p.fx !== null){ p.x = p.fx; p.y = p.fy; p.vx = 0; p.vy = 0; continue; }
    p.vx *= 0.85; p.vy *= 0.85;
    p.x += p.vx; p.y += p.vy;
  }
  gAlpha *= 0.985;
}

function gS(p){ return [p.x*gView.scale+gView.ox, p.y*gView.scale+gView.oy]; }

function gFit(){
  if(!G) return;
  let minX=1e9, maxX=-1e9, minY=1e9, maxY=-1e9;
  G.nodes.forEach(function(p,i){
    if(GRAPH.nodes[i].n === 0) return;
    minX=Math.min(minX,p.x); maxX=Math.max(maxX,p.x);
    minY=Math.min(minY,p.y); maxY=Math.max(maxY,p.y);
  });
  const gw = Math.max(1,maxX-minX), gh = Math.max(1,maxY-minY), pad = 70;
  gView.scale = Math.min((gW-pad*2)/gw, (gH-pad*2)/gh, 2.6);
  gView.ox = gW/2 - (minX+maxX)/2*gView.scale;
  gView.oy = gH/2 - (minY+maxY)/2*gView.scale;
}

function gMatches(){
  if(!gFilter) return null;
  const s = new Set();
  GRAPH.nodes.forEach(function(nd,i){
    if(nd.n>0 && ((nd.title||"")+" "+(nd.author||"")).toLowerCase().indexOf(gFilter)>=0) s.add(i);
  });
  return s;
}

function gNodeR(){
  return gCfg.nodeR * Math.min(1.7, Math.max(0.75, Math.pow(gView.scale, 0.3)));
}

function gDraw(){
  const ctx = gCtx; if(!ctx) return;
  ctx.clearRect(0,0,gW,gH);
  const dark = document.documentElement.getAttribute("data-theme")==="dark";
  const accRGB = dark? "226,98,79" : "194,59,46";
  const nodeC = dark? "#8c9397" : "#8a9195";
  const edgeRGB = dark? "150,160,166" : "112,122,128";
  const labelC = dark? "#e4e2db" : "#2a3035";
  let hset = null;
  if(gHover !== null){ hset = new Set(gAdj[gHover]); hset.add(gHover); }
  const fset = gMatches();
  const dim = gDim;
  const r = gNodeR();
  ctx.lineCap = "round";
  for(let k=0; gShow.sim && k<GRAPH.edges.length; k++){
    const e = GRAPH.edges[k];
    const s1 = gS(G.nodes[e[0]]), s2 = gS(G.nodes[e[1]]);
    if((s1[0]<0&&s2[0]<0)||(s1[0]>gW&&s2[0]>gW)||(s1[1]<0&&s2[1]<0)||(s1[1]>gH&&s2[1]>gH)) continue;
    const touchesHover = hset && (e[0]===gHover || e[1]===gHover);
    let alpha = 0.15 + Math.min(0.1, e[2]*0.25);
    let color = "rgba("+edgeRGB+",";
    let width = 0.8 + e[2]*2;
    if(hset){
      if(touchesHover){ alpha = 0.8; color = "rgba("+accRGB+","; width += 0.5; }
      else alpha *= (1-0.88*dim);
    } else if(fset){
      if(!(fset.has(e[0]) && fset.has(e[1]))) alpha *= (1-0.85*dim);
    }
    ctx.strokeStyle = color+alpha+")";
    ctx.lineWidth = width;
    ctx.beginPath(); ctx.moveTo(s1[0],s1[1]); ctx.lineTo(s2[0],s2[1]); ctx.stroke();
  }
  if(LIN_RES === null) linResolve();
  for(let k=0;k<LIN_RES.length;k++){
    const e = LIN_RES[k];
    if(!linVisible(e)) continue;
    const s1 = gS(G.nodes[e.s]), s2 = gS(G.nodes[e.t]);
    if((s1[0]<0&&s2[0]<0)||(s1[0]>gW&&s2[0]>gW)||(s1[1]<0&&s2[1]<0)||(s1[1]>gH&&s2[1]>gH)) continue;
    let la = 0.72;
    if(hset){ la = (e.s===gHover||e.t===gHover)? 0.95 : 0.72*(1-0.88*dim); }
    else if(fset){ if(!(fset.has(e.s)||fset.has(e.t))) la = 0.72*(1-0.85*dim); }
    const hov = (gLinHover===k);
    const dash = e.user? [3,4] : (e.type==="dialogue"? [6,5] : null);
    gArrow(ctx, s1[0],s1[1],s2[0],s2[1], r, linColor(e.type), hov? 1 : la, hov? 2.5 : 1.6, dash, e.type!=="dialogue");
  }
  const t0 = 2.3 - (gCfg.text/100)*2.1;
  let lblBase = (gView.scale - t0)/0.7;
  lblBase = Math.max(0, Math.min(1, lblBase));
  ctx.textAlign = "center";
  ctx.font = "10.5px -apple-system,'PingFang SC','Microsoft YaHei','Noto Sans CJK SC',sans-serif";
  for(let i=0;i<GRAPH.nodes.length;i++){
    const nd = GRAPH.nodes[i];
    if(nd.n === 0) continue;
    const s = gS(G.nodes[i]);
    if(s[0]<-60||s[0]>gW+60||s[1]<-60||s[1]>gH+60) continue;
    const isH = hset? hset.has(i) : null;
    const isF = fset? fset.has(i) : null;
    let na = 1;
    if(hset) na = isH? 1 : 1-0.85*dim;
    else if(fset) na = isF? 1 : 1-0.85*dim;
    ctx.globalAlpha = na;
    ctx.fillStyle = (i===gHover || isF)? "rgb("+accRGB+")" : nodeC;
    ctx.beginPath(); ctx.arc(s[0],s[1],r,0,Math.PI*2); ctx.fill();
    if(i === gHover){
      ctx.strokeStyle = "rgba("+accRGB+",0.45)"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(s[0],s[1],r+3,0,Math.PI*2); ctx.stroke();
    }
    if(i === gLinkA && gLinkMode){
      ctx.strokeStyle = "rgb("+accRGB+")"; ctx.lineWidth = 2;
      ctx.setLineDash([3,3]);
      ctx.beginPath(); ctx.arc(s[0],s[1],r+5,0,Math.PI*2); ctx.stroke();
      ctx.setLineDash([]);
    }
    let la = lblBase;
    if(hset && isH) la = Math.max(la, dim);
    if(fset && isF) la = Math.max(la, dim);
    if(la > 0.02){
      ctx.globalAlpha = na*la*0.92;
      ctx.fillStyle = labelC;
      const label = nd.title.length>13? nd.title.slice(0,13)+"…" : nd.title;
      ctx.fillText(label, s[0], s[1]+r+12);
    }
  }
  ctx.globalAlpha = 1;
}

function gStart(){ if(!gRAF) gRAF = requestAnimationFrame(gLoop); }
function gLoop(){
  gRAF = 0;
  if(curTab !== "graph" || !gCanvas || !gCanvas.isConnected) return;
  let active = false;
  if(gAlpha > 0.004){
    gStep(); active = true; gNeedsDraw = true;
    gTick++;
    if(gAutoFit){
      if(gTick % 12 === 0) gFit();
      if(gAlpha < 0.05){ gFit(); gAutoFit = false; }
    }
  }
  const target = (gHover!==null || gFilter)? 1 : 0;
  if(Math.abs(gDim-target) > 0.012){ gDim += (target-gDim)*0.16; gNeedsDraw = true; active = true; }
  else if(gDim !== target){ gDim = target; gNeedsDraw = true; }
  if(gNeedsDraw){ gDraw(); gNeedsDraw = false; }
  if(active || gDrag) gStart();
}

function gResize(){
  if(!gCanvas) return;
  const rect = gCanvas.parentElement.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  gW = rect.width; gH = rect.height;
  gCanvas.width = gW*dpr; gCanvas.height = gH*dpr;
  gCanvas.style.width = gW+"px"; gCanvas.style.height = gH+"px";
  gCtx = gCanvas.getContext("2d");
  gCtx.setTransform(dpr,0,0,dpr,0,0);
  gNeedsDraw = true; gStart();
}

function gFindNode(mx,my){
  const r = gNodeR()+4;
  for(let i=GRAPH.nodes.length-1;i>=0;i--){
    if(GRAPH.nodes[i].n === 0) continue;
    const s = gS(G.nodes[i]);
    const dx = mx-s[0], dy = my-s[1];
    if(dx*dx+dy*dy <= r*r) return i;
  }
  return null;
}

function gWinMove(ev){
  if(curTab !== "graph" || !gCanvas || !gCanvas.isConnected) return;
  const rect = gCanvas.getBoundingClientRect();
  const mx = ev.clientX-rect.left, my = ev.clientY-rect.top;
  if(gDrag && gDrag.kind === "node"){
    if(Math.abs(ev.clientX-gDrag.sx)+Math.abs(ev.clientY-gDrag.sy) > 5) gDrag.moved = true;
    const p = G.nodes[gDrag.id];
    p.fx = (mx-gView.ox)/gView.scale;
    p.fy = (my-gView.oy)/gView.scale;
    gAlpha = Math.max(gAlpha, 0.3);
    if(gTip) gTip.classList.remove("show");
    gStart();
  } else if(gDrag && gDrag.kind === "pan"){
    if(Math.abs(ev.clientX-gDrag.sx)+Math.abs(ev.clientY-gDrag.sy) > 5) gDrag.moved = true;
    gView.ox = gDrag.ox + (ev.clientX-gDrag.sx);
    gView.oy = gDrag.oy + (ev.clientY-gDrag.sy);
    gNeedsDraw = true; gStart();
  } else if(mx>=0 && mx<=gW && my>=0 && my<=gH){
    const hit = gFindNode(mx,my);
    const lin = (hit===null)? gFindLin(mx,my) : null;
    if(hit !== gHover){ gHover = hit; gNeedsDraw = true; gStart(); }
    if(lin !== gLinHover){ gLinHover = lin; gNeedsDraw = true; gStart(); }
    if(hit !== null && gTip){
      const nd = GRAPH.nodes[hit];
      gTip.classList.remove("wide");
      gTip.textContent = nd.title + (nd.author? " · "+nd.author : "") + " · " + nd.n + " 条";
      gTip.style.left = mx+"px"; gTip.style.top = my+"px";
      gTip.classList.add("show");
    } else if(lin !== null && gTip){
      const e = LIN_RES[lin];
      const tt = linTypes()[e.type];
      gTip.classList.add("wide");
      gTip.innerHTML = "<b>"+escapeHtml(e.lf)+" → "+escapeHtml(e.lt)+"</b> · "+(tt? tt.name : e.type)+(e.user? "（我的标注·点击编辑）" : "")+(e.note? "<br>"+escapeHtml(e.note) : "");
      gTip.style.left = mx+"px"; gTip.style.top = my+"px";
      gTip.classList.add("show");
    } else if(gTip) gTip.classList.remove("show");
  } else {
    if(gHover !== null){ gHover = null; gNeedsDraw = true; gStart(); }
    if(gLinHover !== null){ gLinHover = null; gNeedsDraw = true; gStart(); }
    if(gTip) gTip.classList.remove("show");
  }
}

function gSlider(key,label,min,max,val,step){
  return '<div class="gprow"><label>'+label+'<span id="gv_'+key+'">'+val+'</span></label>' +
    '<input type="range" data-g="'+key+'" min="'+min+'" max="'+max+'" step="'+(step||1)+'" value="'+val+'"></div>';
}
function gChk(key,label,color){
  const c = color || linColor(key);
  return '<label class="gchk"><input type="checkbox" data-gs="'+key+'"'+(gShow[key]!==false? ' checked':'')+'><i style="background:'+c+'"></i>'+label+'</label>';
}
function gLegendHTML(){
  if(gLinkMode===1) return '<b>标注模式</b>：点击第一本书（起点）　<span style="opacity:.7">点空白处取消</span>';
  if(gLinkMode===2) return '<b>标注模式</b>：再点击第二本书（终点）　<span style="opacity:.7">点空白处取消</span>';
  let h = '<span class="glchip"><i style="background:var(--border-strong)"></i>用词相似</span>';
  const tts = linTypes();
  for(const k in tts) h += '<span class="glchip"><i style="background:'+linColor(k)+'"></i>'+tts[k].name+'</span>';
  if(userLin.length) h += '<span class="glchip"><i style="background:'+linColor("influence")+';opacity:.5"></i>我的标注×'+userLin.length+'</span>';
  h += '<span style="opacity:.75"> · 彩色箭头悬停看依据 · 点 ✎ 自己标注</span>';
  return h;
}
function gLegendRefresh(){ const el=document.getElementById("gLegend"); if(el) el.innerHTML = gLegendHTML(); }
function gLinkCancel(){
  gLinkMode = 0; gLinkA = null; gLinEdit = null;
  const f = document.getElementById("gLinForm"); if(f) f.classList.remove("open");
  const b = document.getElementById("gLinkBtn"); if(b) b.classList.remove("on");
  gLegendRefresh(); gNeedsDraw = true; gStart();
}
function gLinkOpenForm(a,b,ui){
  gLinEdit = {a:a, b:b, ui:(ui===undefined? null : ui)};
  const f = document.getElementById("gLinForm"); if(!f) return;
  document.getElementById("glBooks").innerHTML =
    '《'+escapeHtml(GRAPH.nodes[a].title)+'》<b> → </b>《'+escapeHtml(GRAPH.nodes[b].title)+'》';
  if(gLinEdit.ui !== null){
    const rec = userLin[gLinEdit.ui];
    document.getElementById("glType").value = rec.type;
    document.getElementById("glNote").value = rec.note||"";
    document.getElementById("glDel").style.display = "";
  } else {
    document.getElementById("glNote").value = "";
    document.getElementById("glDel").style.display = "none";
  }
  f.classList.add("open");
}

function renderGraph(){
  const nBooks = GRAPH.nodes.filter(function(n){ return n.n>0; }).length;
  view.innerHTML =
    '<div class="ph"><h1>图谱</h1><p>'+nBooks+' 本书。灰线连着划线用词相近的书，彩色线是思想脉络：影响、反驳、对话。点右上角的 ✎ 可以自己标注两本书的关系，滚轮缩放，拖动平移，点书名打开那本书。</p></div>' +
    '<div class="graphwrap">' +
      '<canvas id="graphCanvas"></canvas>' +
      '<div class="graphtip" id="graphTip"></div>' +
      '<input class="gfilter" id="gFilterInput" placeholder="筛选书名 / 作者" value="'+escapeHtml(gFilter)+'" autocomplete="off">' +
      '<div class="graphctl">' +
        '<button id="gZoomIn" title="放大">+</button>' +
        '<button id="gZoomOut" title="缩小">−</button>' +
        '<button id="gFitBtn" title="适应窗口">⤢</button>' +
        '<button id="gGear" title="力学参数">≡</button>' +
        '<button id="gLinkBtn" title="标注两本书之间的思想关系">✎</button>' +
        '<button id="gExpLin" title="导出我的标注（JSON）">⇩</button>' +
      '</div>' +
      '<div class="glinform" id="gLinForm">' +
        '<div class="glrow glbooks" id="glBooks"></div>' +
        '<div class="glrow">' +
          '<select id="glType"><option value="influence">影响 / 承继</option><option value="rebuttal">批判 / 反驳</option><option value="dialogue">对话 / 呼应</option></select>' +
          '<button class="minibtn" id="glSwap" title="交换方向">⇄ 方向</button>' +
        '</div>' +
        '<div class="glrow"><input type="text" id="glNote" placeholder="依据 / 备注（可留空）" autocomplete="off"></div>' +
        '<div class="glbtns"><button class="minibtn" id="glDel" style="display:none;color:var(--accent-ink)">删除</button><button class="minibtn" id="glCancel">取消</button><button class="minibtn" id="glSave" style="border-color:var(--accent);color:var(--accent-ink)">保存</button></div>' +
      '</div>' +
      '<div class="gpanel" id="gPanel">' +
        gSlider("repel","斥力",100,3000,gCfg.repel) +
        gSlider("linkDist","连线距离",30,200,gCfg.linkDist) +
        gSlider("linkK","连线强度",0,100,gCfg.linkK) +
        gSlider("center","向心力",0,100,gCfg.center) +
        gSlider("nodeR","节点大小",2,9,gCfg.nodeR,0.1) +
        gSlider("text","文字显示",0,100,gCfg.text) +
        '<div style="border-top:1px solid var(--border); margin:9px 0 6px"></div>' +
        gChk("sim","用词相似连线", "var(--border-strong)") +
        gChk("influence","影响 / 承继", "") +
        gChk("rebuttal","批判 / 反驳", "") +
        gChk("dialogue","对话 / 呼应", "") +
        gChk("mine","我的标注", "") +
        '<button class="minibtn" id="gReseed" style="width:100%;margin-top:5px">重新布局</button>' +
      '</div>' +
      '<div class="graphlegend" id="gLegend"></div>' +
    '</div>';

  gCanvas = document.getElementById("graphCanvas");
  gTip = document.getElementById("graphTip");
  const first = !G;
  if(first) gSeed(); else gAlpha = Math.max(gAlpha, 0.04);
  gResize();
  if(first || !gView.fitted){ gFit(); gView.fitted = true; }

  gCanvas.addEventListener("mousedown", function(ev){
    const rect = gCanvas.getBoundingClientRect();
    const mx = ev.clientX-rect.left, my = ev.clientY-rect.top;
    const hit = gFindNode(mx,my);
    if(hit !== null){
      gDrag = {kind:"node", id:hit, sx:ev.clientX, sy:ev.clientY, moved:false};
      const p = G.nodes[hit];
      p.fx = p.x; p.fy = p.y;
    } else {
      gAutoFit = false;
      gDrag = {kind:"pan", sx:ev.clientX, sy:ev.clientY, ox:gView.ox, oy:gView.oy, moved:false};
    }
    gCanvas.classList.add("dragging");
    gStart();
  });
  gCanvas.addEventListener("click", function(ev){
    if(gSuppressClick){ gSuppressClick = false; return; }
    const rect = gCanvas.getBoundingClientRect();
    const mx = ev.clientX-rect.left, my = ev.clientY-rect.top;
    const hit = gFindNode(mx,my);
    if(gLinkMode){
      if(hit === null){ gLinkCancel(); return; }
      if(gLinkMode === 1){ gLinkA = hit; gLinkMode = 2; gLegendRefresh(); gNeedsDraw = true; gStart(); }
      else if(hit !== gLinkA){ gLinkOpenForm(gLinkA, hit, null); }
      return;
    }
    if(hit !== null && GRAPH.nodes[hit].n > 0){ openBook(hit); return; }
    const lin = gFindLin(mx,my);
    if(lin !== null && LIN_RES[lin].user){ gLinkOpenForm(LIN_RES[lin].s, LIN_RES[lin].t, LIN_RES[lin].ui); }
  });
  gCanvas.addEventListener("wheel", function(ev){
    ev.preventDefault();
    const rect = gCanvas.getBoundingClientRect();
    const mx = ev.clientX-rect.left, my = ev.clientY-rect.top;
    gAutoFit = false;
    const factor = ev.deltaY < 0 ? 1.12 : 1/1.12;
    const wx = (mx-gView.ox)/gView.scale, wy = (my-gView.oy)/gView.scale;
    gView.scale = Math.min(7, Math.max(0.15, gView.scale*factor));
    gView.ox = mx - wx*gView.scale;
    gView.oy = my - wy*gView.scale;
    gNeedsDraw = true; gStart();
  }, {passive:false});
  gCanvas.addEventListener("mouseleave", function(){
    if(!gDrag && gHover !== null){ gHover = null; gNeedsDraw = true; gStart(); if(gTip) gTip.classList.remove("show"); }
  });

  if(!gWinBound){
    gWinBound = true;
    window.addEventListener("mousemove", gWinMove);
    window.addEventListener("mouseup", function(){
      if(!gDrag) return;
      if(gDrag.kind === "node"){
        const p = G.nodes[gDrag.id];
        p.fx = null; p.fy = null;
      }
      gSuppressClick = !!gDrag.moved;
      gDrag = null;
      if(gCanvas) gCanvas.classList.remove("dragging");
      gStart();
    });
    window.addEventListener("resize", function(){ if(curTab==="graph") gResize(); });
  }

  document.getElementById("gZoomIn").addEventListener("click", function(){ gAutoFit=false; gView.scale=Math.min(7,gView.scale*1.25); gNeedsDraw=true; gStart(); });
  document.getElementById("gZoomOut").addEventListener("click", function(){ gAutoFit=false; gView.scale=Math.max(0.15,gView.scale/1.25); gNeedsDraw=true; gStart(); });
  document.getElementById("gFitBtn").addEventListener("click", function(){ gAutoFit=false; gFit(); gNeedsDraw=true; gStart(); });
  document.getElementById("gGear").addEventListener("click", function(){ document.getElementById("gPanel").classList.toggle("open"); });
  document.getElementById("gReseed").addEventListener("click", function(){ gSeed(); gFit(); gStart(); });
  gLegendRefresh();
  document.getElementById("gLinkBtn").addEventListener("click", function(){
    if(gLinkMode){ gLinkCancel(); return; }
    gLinkMode = 1; gLinkA = null;
    this.classList.add("on");
    document.getElementById("gPanel").classList.remove("open");
    gLegendRefresh();
  });
  document.getElementById("gExpLin").addEventListener("click", function(){
    if(!userLin.length){ toast("还没有自己标注的关系（点 ✎ 开始标注）"); return; }
    const payload = {
      exported: new Date().toISOString(),
      count: userLin.length,
      note: "阅读大脑·我的图谱标注。想让它成为正式数据：把 edges 里的条目按 docs/专题格式.md 里「思想脉络」一节的格式，并进数据文件夹的 lineage.json。",
      edges: userLin
    };
    const blob = new Blob([JSON.stringify(payload,null,2)], {type:"application/json"});
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "我的图谱标注_"+ymd()+".json";
    document.body.appendChild(a); a.click();
    setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 400);
    toast("已导出 "+userLin.length+" 条标注");
  });
  document.getElementById("glSwap").addEventListener("click", function(){
    if(!gLinEdit) return;
    const t = gLinEdit.a; gLinEdit.a = gLinEdit.b; gLinEdit.b = t;
    document.getElementById("glBooks").innerHTML =
      '《'+escapeHtml(GRAPH.nodes[gLinEdit.a].title)+'》<b> → </b>《'+escapeHtml(GRAPH.nodes[gLinEdit.b].title)+'》';
  });
  document.getElementById("glCancel").addEventListener("click", gLinkCancel);
  document.getElementById("glSave").addEventListener("click", function(){
    if(!gLinEdit) return;
    const na = GRAPH.nodes[gLinEdit.a], nb = GRAPH.nodes[gLinEdit.b];
    const rec = {
      from_t: na.title, from_a: na.author||"", to_t: nb.title, to_a: nb.author||"",
      type: document.getElementById("glType").value,
      note: document.getElementById("glNote").value.trim(),
      ts: Date.now()
    };
    if(gLinEdit.ui !== null) userLin[gLinEdit.ui] = rec; else userLin.push(rec);
    store.set("rb_userlin", userLin);
    LIN_RES = null;
    toast(gLinEdit.ui !== null ? "标注已更新" : "关系已标注（保存在本地，重建HTML也不会丢）");
    gLinkCancel();
  });
  document.getElementById("glDel").addEventListener("click", function(){
    if(!gLinEdit || gLinEdit.ui === null) return;
    userLin.splice(gLinEdit.ui, 1);
    store.set("rb_userlin", userLin);
    LIN_RES = null;
    toast("标注已删除");
    gLinkCancel();
  });
  document.querySelectorAll('#gPanel input[data-gs]').forEach(function(inp){
    inp.addEventListener("change", function(){
      gShow[inp.dataset.gs] = inp.checked;
      store.set("rb_gshow", gShow);
      gNeedsDraw = true; gStart();
    });
  });
  document.getElementById("gFilterInput").addEventListener("input", function(ev){
    gFilter = ev.target.value.trim().toLowerCase();
    gNeedsDraw = true; gStart();
  });
  document.querySelectorAll('#gPanel input[data-g]').forEach(function(inp){
    inp.addEventListener("input", function(){
      const k = inp.dataset.g;
      gCfg[k] = parseFloat(inp.value);
      const lbl = document.getElementById("gv_"+k);
      if(lbl) lbl.textContent = inp.value;
      gSaveCfg();
      if(k==="repel"||k==="linkDist"||k==="linkK"||k==="center") gAlpha = Math.max(gAlpha, 0.3);
      gNeedsDraw = true; gStart();
    });
  });

  gNeedsDraw = true;
  gStart();
}
