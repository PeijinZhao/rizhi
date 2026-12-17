/* ---------- topics (专题) ---------- */
const TOPIC_PAL = {light:["#c8402f","#2f6fa8","#d39a1c","#2e8b57","#8a55b8"], dark:["#e2624f","#5a9ad6","#c4902c","#36a06c","#a885e0"]};
const TOPIC_COLORS = TOPIC_PAL.light;
function topicColor(si){
  const dark = document.documentElement.getAttribute("data-theme") === "dark";
  const p = dark ? TOPIC_PAL.dark : TOPIC_PAL.light;
  return si < p.length ? p[si] : (dark ? "#6b7276" : "#a3a9ab");
}
function topicToolbar(){
  return '<div class="topictools">' +
    '<button class="minibtn" data-act="topic-import">导入 JSON</button>' +
    (TOPICS.length ? '<button class="minibtn" data-act="topic-export">导出 JSON</button>' : '') +
    (topicsMode() !== "template" ? '<button class="minibtn" data-act="topic-restore">恢复示例专题</button>' : '') +
    (TOPICS.length ? '<button class="minibtn" data-act="topic-clear">清空</button>' : '') +
    '<input type="file" id="topicFile" accept=".json,application/json" hidden></div>';
}
function renderTopics(){
  const mode = topicsMode();
  let html = '<div class="ph"><div class="row"><h1>专题</h1><span class="acts">' + topicToolbar() + '</span></div>';
  if(!TOPICS.length){
    view.innerHTML = html + '</div><div class="empty"><span class="big">◌</span>还没有专题。<br>' +
      '可以在「AI 分析」里输入一个主题词，分析完点「存为专题」；也可以导入一个专题 JSON 文件（格式见项目文档 docs/专题格式.md）。' +
      '<div style="margin-top:16px"><button class="minibtn" data-act="tab-ai">去 AI 分析</button></div></div>';
    return;
  }
  html += '<p>'+TOPICS.length+' 个主题。把相关的划线按观点归成几种倾向，并配上反方书单（反方书单是 AI 的建议，不一定在你的书库里）。</p></div>';
  if(mode === "template"){
    html += '<div class="tplnote">这是随程序附带的示例专题：作者用自己读过的书整理出来的，每条摘录都标了书名和作者。' +
      '你可以点「清空」，然后导入自己的专题，或者在「AI 分析」里生成后存为专题。</div>';
  }
  html += '<div class="topicgrid">';
  TOPICS.forEach(function(t,ti){
    html += '<div class="topiccard" data-act="topic" data-t="'+ti+'">' +
      '<div class="tt">'+escapeHtml(t.title)+'</div>' +
      '<div class="td">'+t.stances.length+' 种倾向 · 约 '+t.n+' 条相关划线</div>' +
      '<div class="stancebar">' + t.stances.map(function(s,si){
        return '<i style="width:'+s.pct+'%;background:'+topicColor(si)+'"></i>';
      }).join("") + '</div>' +
      '</div>';
  });
  html += '</div>';
  view.innerHTML = html;
}
let topicView = store.get("rb_topicview", "card");
let mmCollapsed = {};
let mmView = {ti:-1, k:1, tx:0, ty:0};

function topicHeadHTML(t, ti){
  const modes = [["card","卡片"],["map","导图"],["outline","大纲"]];
  let tg = '<span class="viewtoggle">';
  modes.forEach(function(m){
    tg += '<button data-act="topic-view" data-t="'+ti+'" data-v="'+m[0]+'" class="'+(topicView===m[0]?'on':'')+'">'+m[1]+'</button>';
  });
  tg += '</span><button class="minibtn" data-act="space-topic" data-t="'+ti+'">转为可编辑导图</button>';
  return '<div class="backrow"><button class="linkbtn" data-act="tab-topics">返回专题</button></div>' +
    '<div class="ph"><div class="row"><h1>'+escapeHtml(t.title)+'</h1><span class="acts">'+tg+'</span></div><p>约 '+t.n+' 条相关划线，归成 '+t.stances.length+' 种倾向。</p></div>';
}

function topicCardsHTML(t){
  let html = '';
  t.stances.forEach(function(s, si){
    const color = topicColor(si);
    html += '<div class="stance">' +
      '<div class="shead"><span class="sdot" style="background:'+color+'"></span><span class="stitle">'+escapeHtml(s.label)+'</span><span class="spct">约 '+s.pct+'%</span></div>' +
      '<p class="sabs">'+escapeHtml(s.summary)+'</p>';
    (s.quotes||[]).forEach(function(q){
      html += '<p class="squote">「'+escapeHtml(q.text)+'」 <b>——'+escapeHtml(q.book)+(q.author?'·'+escapeHtml(q.author):'')+'</b></p>';
    });
    if(s.counter){
      html += '<div class="counterbox">' +
        '<div class="clabel"><span class="aitag">AI建议 · 非本地库</span>反方视角</div>' +
        '<p class="cbook"><b>'+escapeHtml(s.counter.book)+'</b>'+(s.counter.author?' — '+escapeHtml(s.counter.author):'')+'</p>' +
        '<p class="cdesc">'+escapeHtml(s.counter.desc)+'</p>' +
        '</div>';
    }
    html += '</div>';
  });
  return html;
}

const CNUM = "一二三四五六七八九十";
function buildTopicMD(t){
  let md = "# 「"+t.title+"」写作大纲\n\n";
  md += "> 基于 "+t.n+" 条相关划线，归纳出 "+t.stances.length+" 种立场 · 导出自「日知」 "+new Date().toLocaleDateString("zh-CN")+"\n";
  md += "> 反方书目为 AI 建议，引用请自行核实译本措辞\n\n";
  t.stances.forEach(function(s, si){
    md += "## "+(CNUM[si]||si+1)+"、"+s.label+"（约占 "+s.pct+"%）\n\n";
    md += s.summary+"\n\n";
    if((s.quotes||[]).length){
      md += "**划线证据**：\n\n";
      s.quotes.forEach(function(q){
        md += "> 「"+q.text+"」 ——《"+q.book+"》"+(q.author? " "+q.author : "")+"\n\n";
      });
    }
    if(s.counter){
      md += "**反方视角（AI建议）**：《"+s.counter.book+"》"+(s.counter.author? " — "+s.counter.author : "")+"\n\n";
      md += s.counter.desc+"\n\n";
    }
    md += "**我的话**：（这里留给你自己）\n\n";
  });
  return md;
}

function topicOutlineHTML(t, ti){
  let html = '<div class="outlinebox">';
  html += '<div class="oacts"><button class="minibtn" data-act="topic-md" data-t="'+ti+'">⇩ 导出写作大纲 (.md)</button>' +
          '<button class="minibtn" data-act="topic-md-copy" data-t="'+ti+'">复制大纲</button></div>';
  t.stances.forEach(function(s, si){
    const color = topicColor(si);
    html += '<div class="outline-stance">' +
      '<h4><span class="odot" style="background:'+color+'"></span>'+(CNUM[si]||si+1)+'、'+escapeHtml(s.label)+'<span class="opct">约 '+s.pct+'%</span></h4>' +
      '<p class="osum">'+escapeHtml(s.summary)+'</p>';
    (s.quotes||[]).forEach(function(q){
      html += '<p class="oq">「'+escapeHtml(q.text)+'」 <b>——'+escapeHtml(q.book)+(q.author?'·'+escapeHtml(q.author):'')+'</b></p>';
    });
    if(s.counter){
      html += '<p class="oc">⇄ 反方（AI建议）：《'+escapeHtml(s.counter.book)+'》'+(s.counter.author?' — '+escapeHtml(s.counter.author):'')+' · '+escapeHtml(s.counter.desc)+'</p>';
    }
    html += '</div>';
  });
  html += '</div>';
  return html;
}

/* ---- mind map ---- */
function mmLayout(t, ti){
  const collapsed = mmCollapsed[ti] || (mmCollapsed[ti] = {});
  const nodes = [], links = [];
  const stW = 218, stH = 52, qW = 300, qH = 82, chGap = 12, stGap = 34, X1 = 320, X2 = 380;
  const rootW = Math.max(140, t.title.length*26+70), rootH = 56;
  nodes.push({kind:"root", x:-rootW/2, y:-rootH/2, w:rootW, h:rootH, si:-1});
  const items = t.stances.map(function(s, si){
    const nCh = collapsed[si]? 0 : ((s.quotes||[]).length + (s.counter? 1 : 0));
    const chH = nCh? nCh*(qH+chGap)-chGap : 0;
    return {si:si, nCh:nCh, h:Math.max(stH, chH)};
  });
  const sideArr = {"1":[], "-1":[]}, sideH = {"1":0, "-1":0};
  items.forEach(function(it){
    const sgn = sideH["1"] <= sideH["-1"] ? 1 : -1;
    sideArr[String(sgn)].push(it);
    sideH[String(sgn)] += it.h + stGap;
  });
  [1,-1].forEach(function(sgn){
    const arr = sideArr[String(sgn)];
    const tot = Math.max(0, sideH[String(sgn)] - stGap);
    let y = -tot/2;
    arr.forEach(function(it){
      const s = t.stances[it.si];
      const cy = y + it.h/2;
      const sx = sgn>0 ? X1 : -X1-stW;
      nodes.push({kind:"stance", x:sx, y:cy-stH/2, w:stW, h:stH, si:it.si, collapsed:!!collapsed[it.si], nCh:(s.quotes||[]).length+(s.counter?1:0)});
      links.push({x1:sgn>0? rootW/2 : -rootW/2, y1:0, x2:sgn>0? sx : sx+stW, y2:cy, si:it.si, dash:false});
      if(!collapsed[it.si]){
        const kids = (s.quotes||[]).map(function(q){ return {kind:"quote", q:q}; });
        if(s.counter) kids.push({kind:"counter", c:s.counter});
        const chTot = kids.length? kids.length*(qH+chGap)-chGap : 0;
        let ky = cy - chTot/2;
        kids.forEach(function(kid){
          const kx = sgn>0 ? sx+stW+ (X2-stW) : sx - (X2-stW) - qW;
          const kcy = ky + qH/2;
          nodes.push({kind:kid.kind, x:kx, y:ky, w:qW, h:qH, si:it.si, q:kid.q, c:kid.c});
          links.push({x1:sgn>0? sx+stW : sx, y1:cy, x2:sgn>0? kx : kx+qW, y2:kcy, si:it.si, dash:kid.kind==="counter"});
          ky += qH+chGap;
        });
      }
      y += it.h + stGap;
    });
  });
  return {nodes:nodes, links:links};
}

function mmNodeHTML(nd, t){
  const color = nd.si>=0 ? TOPIC_COLORS[nd.si%TOPIC_COLORS.length] : "";
  const st = 'left:'+nd.x+'px;top:'+nd.y+'px;width:'+nd.w+'px;height:'+nd.h+'px;';
  if(nd.kind==="root")
    return '<div class="mindnode mroot" style="'+st+'">'+escapeHtml(t.title)+'</div>';
  if(nd.kind==="stance"){
    const s = t.stances[nd.si];
    return '<div class="mindnode mstance" data-mmsi="'+nd.si+'" style="'+st+'border-color:'+color+'">' +
      '<span class="sdot" style="background:'+color+';width:9px;height:9px;border-radius:3px;flex:none"></span>' +
      '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+escapeHtml(s.label)+'</span>' +
      '<span class="mpct">'+s.pct+'%</span>' +
      '<span class="mfold">'+(nd.collapsed? "▸ "+nd.nCh : "▾")+'</span></div>';
  }
  if(nd.kind==="quote")
    return '<div class="mindnode mquote" data-mmq="'+escapeHtml(nd.q.text).replace(/"/g,"&quot;")+'" style="'+st+'">' +
      '<div class="mq">「'+escapeHtml(nd.q.text)+'」</div>' +
      '<div class="msrc">——《'+escapeHtml(nd.q.book)+'》'+(nd.q.author? '·'+escapeHtml(nd.q.author) : '')+'</div></div>';
  return '<div class="mindnode mcounter" style="'+st+'">' +
    '<div class="mclabel">AI建议反方 · 非本地库</div>' +
    '<div class="mcb"><b>《'+escapeHtml(nd.c.book)+'》</b>'+(nd.c.author? ' '+escapeHtml(nd.c.author) : '')+'</div>' +
    '<div class="mcdesc">'+escapeHtml(nd.c.desc)+'</div></div>';
}

function mmApply(){
  const cv = document.getElementById("mindCanvas");
  if(cv) cv.style.transform = "translate("+mmView.tx+"px,"+mmView.ty+"px) scale("+mmView.k+")";
}

function mmFit(ti){
  const wrap = document.getElementById("mindWrap");
  if(!wrap) return;
  const L = mmLayout(TOPICS[ti], ti);
  let minX=1e9,maxX=-1e9,minY=1e9,maxY=-1e9;
  L.nodes.forEach(function(n){
    minX=Math.min(minX,n.x); maxX=Math.max(maxX,n.x+n.w);
    minY=Math.min(minY,n.y); maxY=Math.max(maxY,n.y+n.h);
  });
  const W = wrap.clientWidth, H = wrap.clientHeight, pad = 36;
  mmView.k = Math.min((W-pad*2)/(maxX-minX), (H-pad*2)/(maxY-minY), 1);
  mmView.tx = W/2 - (minX+maxX)/2*mmView.k;
  mmView.ty = H/2 - (minY+maxY)/2*mmView.k;
  mmApply();
}

function mmRender(ti){
  const t = TOPICS[ti];
  const wrap = document.getElementById("mindWrap");
  if(!wrap) return;
  const L = mmLayout(t, ti);
  let svg = '<svg class="mindsvg" width="10" height="10">';
  L.links.forEach(function(lk){
    const color = TOPIC_COLORS[lk.si%TOPIC_COLORS.length];
    const mx = (lk.x1+lk.x2)/2;
    svg += '<path d="M'+lk.x1+' '+lk.y1+' C'+mx+' '+lk.y1+', '+mx+' '+lk.y2+', '+lk.x2+' '+lk.y2+'" fill="none" stroke="'+color+'" stroke-width="1.8" stroke-opacity="0.55"'+(lk.dash? ' stroke-dasharray="5 4"' : '')+'/>';
  });
  svg += '</svg>';
  let inner = '<div class="mindcanvas" id="mindCanvas">'+svg;
  L.nodes.forEach(function(nd){ inner += mmNodeHTML(nd, t); });
  inner += '</div>';
  inner += '<div class="graphctl">' +
    '<button id="mmZoomIn" title="放大">+</button>' +
    '<button id="mmZoomOut" title="缩小">−</button>' +
    '<button id="mmFitBtn" title="适应窗口">⤢</button>' +
  '</div>';
  inner += '<div class="graphlegend">点击立场节点折叠/展开 · 点击摘录跳转检索 · 拖动平移 · 滚轮缩放 · 虚线=AI反方建议</div>';
  wrap.innerHTML = inner;
  mmApply();

  document.getElementById("mmZoomIn").addEventListener("click", function(){ mmView.k=Math.min(2.5,mmView.k*1.22); mmApply(); });
  document.getElementById("mmZoomOut").addEventListener("click", function(){ mmView.k=Math.max(0.2,mmView.k/1.22); mmApply(); });
  document.getElementById("mmFitBtn").addEventListener("click", function(){ mmFit(ti); });

  let drag = null;
  wrap.addEventListener("mousedown", function(ev){
    drag = {sx:ev.clientX, sy:ev.clientY, tx:mmView.tx, ty:mmView.ty, moved:false, target:ev.target};
    wrap.classList.add("dragging");
    ev.preventDefault();
  });
  window.addEventListener("mousemove", function(ev){
    if(!drag) return;
    const dx = ev.clientX-drag.sx, dy = ev.clientY-drag.sy;
    if(Math.abs(dx)+Math.abs(dy) > 5) drag.moved = true;
    if(drag.moved){ mmView.tx = drag.tx+dx; mmView.ty = drag.ty+dy; mmApply(); }
  });
  window.addEventListener("mouseup", function(ev){
    if(!drag) return;
    const wasMoved = drag.moved, target = drag.target;
    drag = null;
    wrap.classList.remove("dragging");
    if(wasMoved) return;
    const stanceEl = target.closest ? target.closest(".mindnode.mstance") : null;
    if(stanceEl && wrap.contains(stanceEl)){
      const si = +stanceEl.dataset.mmsi;
      const coll = mmCollapsed[ti] || (mmCollapsed[ti] = {});
      if(coll[si]) delete coll[si]; else coll[si] = true;
      mmRender(ti);
      return;
    }
    const quoteEl = target.closest ? target.closest(".mindnode.mquote") : null;
    if(quoteEl && wrap.contains(quoteEl)){
      doSearch(quoteEl.dataset.mmq || "");
    }
  });
  wrap.addEventListener("wheel", function(ev){
    ev.preventDefault();
    const rect = wrap.getBoundingClientRect();
    const mx = ev.clientX-rect.left, my = ev.clientY-rect.top;
    const factor = ev.deltaY < 0 ? 1.13 : 1/1.13;
    const wx = (mx-mmView.tx)/mmView.k, wy = (my-mmView.ty)/mmView.k;
    mmView.k = Math.min(2.5, Math.max(0.2, mmView.k*factor));
    mmView.tx = mx - wx*mmView.k;
    mmView.ty = my - wy*mmView.k;
    mmApply();
  }, {passive:false});
}

function renderTopicDetail(ti){
  const t = TOPICS[ti];
  let html = topicHeadHTML(t, ti);
  if(topicView === "map"){
    html += '<div class="mindwrap" id="mindWrap"></div>';
    view.innerHTML = html;
    const fresh = (mmView.ti !== ti);
    mmView.ti = ti;
    mmRender(ti);
    if(fresh) mmFit(ti);
  } else if(topicView === "outline"){
    view.innerHTML = html + topicOutlineHTML(t, ti);
  } else {
    view.innerHTML = html + topicCardsHTML(t);
  }
}

/* ---- 专题的导入 / 导出 / 清空 / 恢复 ---- */
function cleanTopic(t){
  if(!t || typeof t !== "object") return null;
  const title = String(t.title || t.name || "").trim().slice(0, 40);
  if(!title || !Array.isArray(t.stances)) return null;
  const str = function(v, n){ return v == null ? "" : String(v).slice(0, n || 2000); };
  const stances = t.stances.filter(function(s){ return s && typeof s === "object" && (s.label || s.summary); }).slice(0, 8).map(function(s){
    const out = {label:str(s.label, 60), pct:Math.max(0, Math.min(100, Math.round(+s.pct || 0))), summary:str(s.summary),
      quotes:(Array.isArray(s.quotes) ? s.quotes : []).filter(function(q){ return q && q.text; }).slice(0, 12).map(function(q){
        return {text:str(q.text), book:str(q.book, 120), author:str(q.author, 80)};
      })};
    if(s.counter && s.counter.book) out.counter = {book:str(s.counter.book, 120), author:str(s.counter.author, 80), desc:str(s.counter.desc)};
    return out;
  });
  if(!stances.length) return null;
  const nq = stances.reduce(function(a, s){ return a + s.quotes.length; }, 0);
  const o = {title:title, n:Math.max(+t.n || 0, nq), stances:stances};
  if(t.source) o.source = str(t.source, 20);
  if(t.created) o.created = str(t.created, 30);
  return o;
}
function addTopics(list){
  const cur = TOPICS.slice(), byTitle = new Map(cur.map(function(t, i){ return [t.title, i]; }));
  let added = 0, replaced = 0;
  list.forEach(function(t){
    const c = cleanTopic(t); if(!c) return;
    if(byTitle.has(c.title)){ cur[byTitle.get(c.title)] = c; replaced++; }
    else { byTitle.set(c.title, cur.length); cur.push(c); added++; }
  });
  if(added || replaced) saveTopics(cur);
  return {added:added, replaced:replaced};
}
function importTopicsFile(file){
  const fr = new FileReader();
  fr.onload = function(){
    let data;
    try{ data = JSON.parse(fr.result); }catch(err){ toast("这个文件不是合法的 JSON"); return; }
    const list = Array.isArray(data) ? data : (data && Array.isArray(data.topics) ? data.topics : (data && data.stances ? [data] : null));
    if(!list){ toast("没找到专题：文件应该是一个专题数组，或者 {\"topics\": [...]}"); return; }
    const r = addTopics(list);
    if(!r.added && !r.replaced){ toast("没有可用的专题，检查一下格式（见 docs/专题格式.md）"); return; }
    toast("导入了 " + r.added + " 个专题" + (r.replaced ? "，替换了 " + r.replaced + " 个同名专题" : ""));
    renderTopics();
  };
  fr.readAsText(file, "utf-8");
}
function exportTopics(){
  downloadBlob(new Blob([JSON.stringify({version:1, topics:TOPICS}, null, 1)], {type:"application/json"}), "日知专题_" + ymd() + ".json");
}
/* 危险操作点两次：第一次按钮变成“再点一次……”，3 秒内再点才执行 */
function confirmTwice(btn, label, fn){
  if(btn.dataset.armed){ fn(); return; }
  const old = btn.textContent;
  btn.dataset.armed = "1"; btn.textContent = label; btn.classList.add("warn");
  setTimeout(function(){ if(btn.isConnected){ delete btn.dataset.armed; btn.textContent = old; btn.classList.remove("warn"); } }, 3200);
}
