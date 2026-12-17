/* =================================================================
   批注、标签编辑（就地展开）
   ================================================================= */
function insertPoint(art){ return art.querySelector(":scope > .meta") || art.querySelector(":scope > .deck-bar"); }
function closeEditors(except){
  document.querySelectorAll(".editor, .tagedit").forEach(function(x){
    const art = x.closest("[data-eid]");
    if(except && art === except) { x.remove(); return; }
    if(x.classList.contains("tagedit") && art){ x.remove(); refreshHl(art); }
    else x.remove();
    if(art){ art.classList.remove("open"); art.querySelectorAll(".anno.mine").forEach(function(a){ a.style.display = ""; }); }
  });
}
function openAnnoEditor(art){
  closeEditors(art);
  const id = art.dataset.eid, cur = annoOf(id);
  art.classList.add("open");
  art.querySelectorAll(".anno.mine").forEach(function(a){ a.style.display = "none"; });
  const ed = document.createElement("div");
  ed.className = "editor";
  ed.innerHTML = '<textarea placeholder="写下你此刻的想法……" aria-label="批注"></textarea>' +
    '<div class="bar"><span><span class="kbd">⌘</span> <span class="kbd">↵</span> 保存，<span class="kbd">esc</span> 取消</span><span class="spacer"></span>' +
    (cur ? '<button class="minibtn" data-act="anno-del">删除批注</button>' : '') +
    '<button class="minibtn" data-act="anno-cancel">取消</button><button class="btn" style="height:30px" data-act="anno-save">保存批注</button></div>';
  const at = insertPoint(art);
  if(at) art.insertBefore(ed, at); else art.appendChild(ed);
  const ta = ed.querySelector("textarea");
  ta.value = cur; ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
  ta.addEventListener("keydown", function(ev){
    if((ev.metaKey||ev.ctrlKey) && ev.key === "Enter"){ ev.preventDefault(); saveAnnoFrom(art); }
    else if(ev.key === "Escape"){ ev.preventDefault(); ev.stopPropagation(); closeEditors(); refreshHl(art); }
  });
}
function saveAnnoFrom(art, del){
  const ta = art.querySelector(".editor textarea");
  const text = del ? "" : (ta ? ta.value : "");
  setAnno(art.dataset.eid, text);
  toast(text.trim() ? "批注已保存" : "批注已删除");
  const fresh = refreshHl(art);
  if(curTab === "annos" && !text.trim()) renderAnnos();
  return fresh;
}
function tagEditorHTML(id){
  const mine = tagsOf(id);
  const sugg = allTags().map(function(p){ return p[0]; }).filter(function(t){ return mine.indexOf(t) < 0; }).slice(0, 10);
  return mine.map(function(t){ return '<span class="tg">#'+esc(t)+'<button data-act="tag-rm" data-tag="'+esc(t)+'" aria-label="去掉这个标签">×</button></span>'; }).join("") +
    '<input placeholder="'+(mine.length ? '再加一个' : '输入标签，回车添加')+'" aria-label="添加标签">' +
    '<button class="minibtn" data-act="tag-done">完成</button>' +
    (sugg.length ? '<div class="sugg">常用：' + sugg.map(function(t){ return '<button data-act="tag-sugg" data-tag="'+esc(t)+'">#'+esc(t)+'</button>'; }).join("") + '</div>' : '');
}
function openTagEditor(art){
  closeEditors(art);
  art.classList.add("open");
  const box = document.createElement("div");
  box.className = "tagedit";
  const at = insertPoint(art);
  if(at) art.insertBefore(box, at); else art.appendChild(box);
  paintTagEditor(box);
}
function paintTagEditor(box){
  const art = box.closest("[data-eid]"), id = art.dataset.eid;
  box.innerHTML = tagEditorHTML(id);
  const inp = box.querySelector("input");
  inp.focus();
  inp.addEventListener("keydown", function(ev){
    if(ev.isComposing || ev.keyCode === 229) return;
    if(ev.key === "Enter" || ev.key === "," || ev.key === "，"){
      ev.preventDefault();
      const v = inp.value.trim();
      if(v){ setTags(id, tagsOf(id).concat(v.split(/[,，\s]+/))); paintTagEditor(box); }
      else if(ev.key === "Enter"){ box.remove(); art.classList.remove("open"); refreshHl(art); }
    } else if(ev.key === "Backspace" && !inp.value){
      const cur = tagsOf(id); if(cur.length){ setTags(id, cur.slice(0,-1)); paintTagEditor(box); }
    } else if(ev.key === "Escape"){ ev.preventDefault(); ev.stopPropagation(); box.remove(); art.classList.remove("open"); refreshHl(art); }
  });
}

/* =================================================================
   相似的划线（按二元组 idf 余弦）
   ================================================================= */
const GRAM_CACHE = new Map();
function grams(e){
  let g = GRAM_CACHE.get(e.id);
  if(g) return g;
  const m = new Map(), t = e.text;
  for(let j=0;j<t.length-1;j++){
    const b = t.slice(j,j+2);
    if(/[\s，。、；：！？「」“”《》（）,.!?]/.test(b)) continue;
    m.set(b, idf(b));
  }
  let n = 0; m.forEach(function(v){ n += v*v; });
  g = {m:m, norm:Math.sqrt(n) || 1};
  GRAM_CACHE.set(e.id, g);
  return g;
}
function similarTo(e, k){
  const a = grams(e), res = [];
  for(let i=0;i<BASE_N;i++){
    const o = ENTRIES[i];
    if(o.id === e.id || o.text === e.text) continue;
    const b = grams(o);
    const small = a.m.size < b.m.size ? a.m : b.m, big = small === a.m ? b.m : a.m;
    let dot = 0;
    small.forEach(function(v, key){ if(big.has(key)) dot += v*v; });
    if(!dot) continue;
    const s = dot / (a.norm*b.norm);
    if(s > 0.1) res.push([s, o]);
  }
  res.sort(function(x,y){ return y[0]-x[0]; });
  const out = [], perBook = new Map();
  for(const r of res){
    const n = perBook.get(r[1].b) || 0;
    if(n >= (r[1].b === e.b ? 1 : 2)) continue;
    perBook.set(r[1].b, n+1); out.push(r[1]);
    if(out.length >= k) break;
  }
  return out;
}
function openSimilar(e){
  const list = similarTo(e, 10);
  const b = BOOKS[e.b];
  openModal("和这句相近的划线",
    '<p style="font-family:var(--serif);font-size:15px;line-height:1.85;color:var(--muted);margin:0 0 6px">「'+esc(e.text.length > 120 ? e.text.slice(0,120)+"……" : e.text)+'」</p>' +
    '<p style="font-size:12.5px;color:var(--faint);margin:0 0 14px">《'+esc(b.t)+'》</p>' +
    (list.length ? hlList(list) : '<div class="empty">没找到用词相近的句子。</div>'), "wide");
}

/* =================================================================
   书摘卡片
   ================================================================= */
const QC = {style:store.get("rb_qcstyle","paper"), layout:"h", ratio:"45", note:false, e:null};
const QSTYLES = {
  paper:{name:"宣纸", bg:"#f1f3ee", ink:"#1b1f24", sub:"#6c7478", seal:"#c23b2e", sealInk:"#ffffff", note:"#a5301f", frame:"rgba(27,31,36,.13)"},
  night:{name:"夜读", bg:"#14181b", ink:"#e8e5dd", sub:"#8b9296", seal:"#e2624f", sealInk:"#14181b", note:"#ee8676", frame:"rgba(255,255,255,.11)"},
  zhu:{name:"朱笺", bg:"#b33627", ink:"#fbf4ef", sub:"rgba(251,244,239,.74)", seal:"#fbf4ef", sealInk:"#b33627", note:"#fbe4dc", frame:"rgba(255,255,255,.25)"},
  qing:{name:"石青", bg:"#dbe4e7", ink:"#1b3344", sub:"#587080", seal:"#c23b2e", sealInk:"#ffffff", note:"#a5301f", frame:"rgba(27,51,68,.16)"}
};
const NO_START = "，。、；：！？）」』》〉】〕…—·,.;:!?)]}%’”";
const NO_END = "（「『《〈【〔([{‘“";
const VMAP = {"，":"︐","。":"︒","、":"︑","：":"︓","；":"︔","！":"︕","？":"︖","「":"﹁","」":"﹂","『":"﹃","』":"﹄","（":"︵","）":"︶","《":"︽","》":"︾","〈":"︿","〉":"﹀","【":"︻","】":"︼","—":"︱","…":"︙","“":"﹁","”":"﹂","‘":"﹃","’":"﹄","(":"︵",")":"︶","-":"︱"};
const F_SERIF = '"Songti SC","STSong","SimSun","Noto Serif CJK SC","Noto Serif SC","Source Han Serif SC",serif';
const F_KAI = '"Kaiti SC","STKaiti","KaiTi","AR PL UKai CN","Songti SC","SimSun",serif';
function wrapLines(ctx, text, maxW){
  const lines = [];
  text.split(/\n+/).forEach(function(para){
    const toks = para.match(/[A-Za-z0-9’'\-]+|\s+|./gu) || [];
    let line = "";
    toks.forEach(function(tok){
      if(/^\s+$/.test(tok) && !line) return;
      const test = line + tok;
      if(!line || ctx.measureText(test).width <= maxW){ line = test; return; }
      if(NO_START.indexOf(tok[0]) >= 0){ lines.push(line + tok); line = ""; return; }
      let carry = "";
      if(NO_END.indexOf(line.slice(-1)) >= 0){ carry = line.slice(-1); line = line.slice(0,-1); }
      lines.push(line.replace(/\s+$/,""));
      line = carry + (/^\s+$/.test(tok) ? "" : tok);
    });
    if(line) lines.push(line);
  });
  return lines;
}
function vColumns(text, per){
  const cols = [];
  text.split(/\n+/).forEach(function(para){
    const chars = Array.from(para.replace(/\s+/g, " ").trim());
    let col = [];
    chars.forEach(function(c){
      if(col.length >= per){
        if(NO_START.indexOf(c) >= 0){ col.push(c); return; }
        cols.push(col); col = [];
      }
      col.push(c);
    });
    if(col.length) cols.push(col);
  });
  return cols;
}
function drawSeal(ctx, x, y, s, S, ch){
  ctx.fillStyle = S.seal;
  const r = s*0.1;
  ctx.beginPath(); ctx.moveTo(x+r,y); ctx.arcTo(x+s,y,x+s,y+s,r); ctx.arcTo(x+s,y+s,x,y+s,r); ctx.arcTo(x,y+s,x,y,r); ctx.arcTo(x,y,x+s,y,r); ctx.fill();
  ctx.fillStyle = S.sealInk; ctx.font = "700 "+Math.round(s*0.62)+"px "+F_SERIF;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(ch || "知", x+s/2, y+s/2+s*0.03);
  ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
}
function drawCard(){
  const cv = document.getElementById("qcCanvas");
  if(!cv || !QC.e) return;
  const e = QC.e, b = BOOKS[e.b], S = QSTYLES[QC.style] || QSTYLES.paper;
  const W = 1080, H = QC.ratio === "11" ? 1080 : QC.ratio === "916" ? 1920 : 1350;
  cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d");
  ctx.fillStyle = S.bg; ctx.fillRect(0,0,W,H);
  ctx.strokeStyle = S.frame; ctx.lineWidth = 2; ctx.strokeRect(42, 42, W-84, H-84);
  const pad = 116, text = e.text.trim();
  const note = QC.note ? (annoOf(e.id) || e.th || "") : "";
  const title = "《" + b.t.replace(/[（(][^）)]*[）)]\s*$/,"") + "》";
  if(QC.layout === "v"){
    const availH = H - pad*2 - 20, reserve = 150;
    let fs = 66, cols, per, colW;
    for(; fs >= 28; fs -= 2){
      per = Math.max(4, Math.floor(availH / (fs*1.2)));
      cols = vColumns(text, per); colW = fs*1.9;
      if(cols.length*colW <= W - pad*2 - reserve) break;
    }
    ctx.fillStyle = S.ink; ctx.font = fs+"px "+F_SERIF; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const right = W - pad - colW/2;
    cols.forEach(function(col, ci){
      const x = right - ci*colW;
      col.forEach(function(c, ri){
        const ch = VMAP[c] || c, y = pad + 10 + fs*0.6 + ri*fs*1.2;
        if(/[A-Za-z0-9]/.test(c)){ ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI/2); ctx.fillText(c, 0, 0); ctx.restore(); }
        else ctx.fillText(ch, x, y);
      });
    });
    // 左侧落款：书名竖排 + 印
    const sx = pad + 26;
    ctx.fillStyle = S.sub; ctx.font = "30px "+F_SERIF;
    const src = Array.from(title + (b.a ? "　" + b.a.slice(0,12) : ""));
    const sy0 = H - pad - 72 - src.length*36;
    src.forEach(function(c, i){ ctx.fillText(VMAP[c] || c, sx, Math.max(pad+20, sy0) + i*36); });
    ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    drawSeal(ctx, sx - 28, H - pad - 56, 56, S);
  } else {
    drawSeal(ctx, pad, pad, 64, S);
    const maxW = W - pad*2, top = pad + 64 + 64, bottom = H - pad - 120;
    let fs = 60, lines = [], noteLines = [], nfs = 0, total = 0;
    for(; fs >= 28; fs -= 2){
      ctx.font = fs+"px "+F_SERIF; lines = wrapLines(ctx, text, maxW);
      total = lines.length*fs*1.78;
      if(note){ nfs = Math.max(26, Math.round(fs*0.6)); ctx.font = nfs+"px "+F_KAI; noteLines = wrapLines(ctx, note, maxW - 40); total += 50 + noteLines.length*nfs*1.7; }
      if(total <= bottom - top) break;
    }
    let y = top + Math.max(0, (bottom - top - total)/2.4);
    ctx.fillStyle = S.ink; ctx.font = fs+"px "+F_SERIF; ctx.textBaseline = "top";
    lines.forEach(function(l){ ctx.fillText(l, pad, y); y += fs*1.78; });
    if(note){
      y += 30;
      ctx.fillStyle = S.note; ctx.fillRect(pad, y+6, 4, noteLines.length*nfs*1.7 - 14);
      ctx.font = nfs+"px "+F_KAI;
      noteLines.forEach(function(l){ ctx.fillText(l, pad+30, y); y += nfs*1.7; });
    }
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = S.sub; ctx.font = "30px "+F_SERIF;
    const foot = "—— " + title + (b.a ? "　" + b.a.slice(0,18) : "");
    let ft = foot; while(ctx.measureText(ft).width > maxW - 200 && ft.length > 4) ft = ft.slice(0,-2);
    ctx.fillText(ft === foot ? foot : ft + "…", pad, H - pad - 10);
  }
  ctx.fillStyle = S.sub; ctx.font = "22px "+F_SERIF; ctx.textAlign = "right";
  ctx.fillText("日知　" + localDay().replace(/-/g,"."), W - pad, H - 72);
  ctx.textAlign = "left";
}
function openCard(e){
  QC.e = e; QC.note = false;
  QC.layout = e.text.length <= 110 ? QC.layout : "h";
  const hasNote = !!(annoOf(e.id) || e.th);
  openModal("做成书摘卡片",
    '<div class="cardmaker"><div><canvas id="qcCanvas" aria-label="书摘卡片预览"></canvas></div><div class="opts">' +
    '<div class="grp"><h5>配色</h5><div class="swatches">' + Object.keys(QSTYLES).map(function(k){ return '<button data-act="qc-style" data-v="'+k+'" title="'+QSTYLES[k].name+'" aria-label="'+QSTYLES[k].name+'" class="'+(QC.style===k?'on':'')+'" style="background:'+QSTYLES[k].bg+'"></button>'; }).join("") + '</div></div>' +
    '<div class="grp"><h5>排版</h5><div class="seg"><button data-act="qc-layout" data-v="h" class="'+(QC.layout==="h"?'on':'')+'">横排</button><button data-act="qc-layout" data-v="v" class="'+(QC.layout==="v"?'on':'')+'"'+(e.text.length > 160 ? ' disabled title="句子太长，竖排放不下"' : '')+'>竖排</button></div></div>' +
    '<div class="grp"><h5>尺寸</h5><div class="seg"><button data-act="qc-ratio" data-v="45" class="'+(QC.ratio==="45"?'on':'')+'">4:5</button><button data-act="qc-ratio" data-v="11" class="'+(QC.ratio==="11"?'on':'')+'">1:1</button><button data-act="qc-ratio" data-v="916" class="'+(QC.ratio==="916"?'on':'')+'">9:16</button></div></div>' +
    (hasNote ? '<div class="grp"><label class="gchk"><input type="checkbox" id="qcNote">附上我的想法</label></div>' : '') +
    '<div class="grp" style="display:flex;flex-direction:column;gap:8px"><button class="btn" data-act="qc-dl" style="justify-content:center">下载图片</button><button class="btn ghost" data-act="qc-copy" style="justify-content:center">复制图片</button></div>' +
    '</div></div>', "wide");
  const nc = document.getElementById("qcNote");
  if(nc) nc.addEventListener("change", function(){ QC.note = nc.checked; drawCard(); QC.layout === "v" && nc.checked && toast("竖排卡片不附想法，可以换成横排"); });
  drawCard();
}
function qcSeg(act, v){
  document.querySelectorAll('[data-act="'+act+'"]').forEach(function(x){ x.classList.toggle("on", x.dataset.v === v); });
}

/* =================================================================
   命令面板 ⌘K
   ================================================================= */
const palEl = document.getElementById("palette"), palInput = document.getElementById("palInput"), palList = document.getElementById("palList");
let PAL = {items:[], sel:0};
const PAL_NAV = [["spaces","思维空间","siwei mindmap workspace daotu"],["home","今日","jinri today"],["search","检索","jiansuo search"],["books","书库","shuku books"],["insights","洞察","dongcha stats insights"],["graph","图谱","tupu graph"],["topics","专题","zhuanti topics"],["favs","收藏","shoucang favorites"],["annos","想法与批注","xiangfa pizhu notes"],["tags","标签","biaoqian tags"],["notes","我的笔记","biji notes"],["myq","我的问题","wenti questions"],["ai","AI 分析","ai fenxi"],["history","检索历史","lishi history"]];
function palActions(){
  return [
    {t:"随便翻翻", k:"suibian random", ic:"⇄", run:function(){ navigate("#random"); }},
    {t:"静心模式", k:"jingxin zen", ic:"☾", run:function(){ zenEnter(); }},
    {t:"切换深浅色", k:"theme dark light shense", ic:"◐", run:toggleTheme},
    {t:"更新与导入", k:"gengxin tongbu sync weread update", ic:"⟳", run:function(){ openSync(); }},
    {t:"导出全部收藏", k:"daochu export", ic:"⇩", run:function(){ downloadMD(buildMD(favIds.map(function(id){return ID_MAP.get(id);}).filter(Boolean), "我的收藏摘录"), "日知_收藏_"+ymd()+".md"); }},
    {t:"下载我的数据备份", k:"beifen backup export data", ic:"⇩", run:function(){ downloadBlob(new Blob([JSON.stringify(udSnapshot(), null, 1)], {type:"application/json"}), "日知_我的数据备份_"+ymd()+".json"); toast("备份已下载"); }},
    {t:"快捷键", k:"kuaijiejian shortcuts keys", ic:"?", run:openKeys}
  ];
}
function palBuild(q){
  q = q.trim();
  const ql = q.toLowerCase(), items = [];
  const m = function(s){ return !ql || s.toLowerCase().indexOf(ql) >= 0; };
  if(q) items.push({g:"检索", t:"检索「"+q+"」", ic:"⌕", run:function(){ doSearch(q); }});
  PAL_NAV.forEach(function(n){ if(m(n[1]) || m(n[2])) items.push({g:"跳转", t:n[1], ic:"→", run:function(){ switchTab(n[0]); }}); });
  palActions().forEach(function(a){ if(m(a.t) || m(a.k)) items.push({g:"操作", t:a.t, ic:a.ic, run:a.run}); });
  if(q){
    items.push(...Studio.find(ql));
    let nb = 0;
    for(let i=0;i<REAL_BOOKS && nb<8;i++){
      const b = BOOKS[i];
      if(b.t.toLowerCase().indexOf(ql) >= 0 || (b.a||"").toLowerCase().indexOf(ql) >= 0){
        nb++; items.push({g:"书", t:"《"+b.t+"》", sub:(b.a ? b.a+"，" : "")+b.n+" 条", ic:"书", run:(function(bi){ return function(){ openBook(bi); }; })(i)});
      }
    }
    allTags().forEach(function(p){ if(p[0].toLowerCase().indexOf(ql) >= 0) items.push({g:"标签", t:"#"+p[0], sub:p[1]+" 条", ic:"#", run:function(){ navigate("#tag/"+encodeURIComponent(p[0])); }}); });
  }
  return items;
}
function palRender(){
  let h = "", g = null;
  PAL.items.forEach(function(it, i){
    if(it.g !== g){ g = it.g; h += '<div class="grp">'+g+'</div>'; }
    h += '<button class="it'+(i===PAL.sel?' sel':'')+'" data-pi="'+i+'"><span class="ic">'+esc(it.ic||"")+'</span>'+esc(it.t)+(it.sub ? '<small>'+esc(it.sub)+'</small>' : '')+'</button>';
  });
  palList.innerHTML = h || '<div class="empty" style="padding:30px">没有匹配的内容</div>';
  const s = palList.querySelector(".it.sel"); if(s) s.scrollIntoView({block:"nearest"});
}
function openPalette(){
  palEl.classList.add("open"); palInput.value = "";
  PAL.items = palBuild(""); PAL.sel = 0; palRender();
  palInput.focus();
}
function closePalette(){ palEl.classList.remove("open"); }
function palRun(i){ const it = PAL.items[i]; if(!it) return; closePalette(); it.run(); }
palInput.addEventListener("input", function(){ PAL.items = palBuild(palInput.value); PAL.sel = 0; palRender(); });
palInput.addEventListener("keydown", function(ev){
  if(ev.isComposing || ev.keyCode === 229) return;
  if(ev.key === "ArrowDown"){ ev.preventDefault(); PAL.sel = Math.min(PAL.items.length-1, PAL.sel+1); palRender(); }
  else if(ev.key === "ArrowUp"){ ev.preventDefault(); PAL.sel = Math.max(0, PAL.sel-1); palRender(); }
  else if(ev.key === "Enter"){ ev.preventDefault(); palRun(PAL.sel); }
  else if(ev.key === "Escape"){ ev.preventDefault(); closePalette(); }
});
palList.addEventListener("click", function(ev){ const b = ev.target.closest("[data-pi]"); if(b) palRun(+b.dataset.pi); });
palEl.addEventListener("mousedown", function(ev){ if(ev.target === palEl) closePalette(); });
function openKeys(){
  const k = function(){ return Array.prototype.slice.call(arguments).map(function(x){ return '<span class="kbd">'+x+'</span>'; }).join(" "); };
  openModal("快捷键", '<div class="keys">' +
    '<span>'+k("⌘","K")+'</span><span>命令面板：跳转、找书、执行操作</span>' +
    '<span>'+k("/")+'</span><span>跳到检索框</span>' +
    '<span>'+k("H")+'</span><span>今日</span>' +
    '<span>'+k("B")+'</span><span>书库</span>' +
    '<span>'+k("I")+'</span><span>洞察</span>' +
    '<span>'+k("F")+'</span><span>收藏</span>' +
    '<span>'+k("R")+'</span><span>随便翻翻</span>' +
    '<span>'+k("T")+'</span><span>切换深浅色</span>' +
    '<span>'+k("→")+' '+k("空格")+'</span><span>今日回顾：下一条</span>' +
    '<span>'+k("←")+'</span><span>今日回顾：上一条</span>' +
    '<span>'+k("S")+'</span><span>今日回顾：收藏这一条</span>' +
    '<span>'+k("N")+'</span><span>今日回顾：写批注</span>' +
    '<span>'+k("⌘","↵")+'</span><span>保存批注</span>' +
    '<span>'+k("esc")+'</span><span>关闭弹窗、取消编辑</span>' +
    '</div>');
}

/* =================================================================
   点击
   ================================================================= */
document.addEventListener("click", function(ev){
  const go = ev.target.closest("[data-go]");
  if(go){ ev.preventDefault(); navigate("#"+go.dataset.go); return; }
  const el = ev.target.closest("[data-act]");
  if(!el) return;
  const act = el.dataset.act;
  const art = el.closest("[data-eid]");
  const e = art ? ID_MAP.get(art.dataset.eid) : null;
  switch(act){
    case "chip": doSearch(el.dataset.q); break;
    case "book": openBook(+el.dataset.b); break;
    case "author": bkFilter = el.dataset.a; navigate("#books"); break;
    case "tab-books": navigate("#books"); break;
    case "topic": navigate("#topic/"+el.dataset.t); break;
    case "tab-topics": navigate("#topics"); break;
    case "tab-ai": navigate("#ai"); break;
    case "topic-import": { const f = document.getElementById("topicFile"); if(f){ f.value = ""; f.onchange = function(){ if(f.files[0]) importTopicsFile(f.files[0]); }; f.click(); } break; }
    case "topic-export": exportTopics(); break;
    case "topic-clear": confirmTwice(el, "再点一次清空", function(){ saveTopics([]); toast("专题已清空，随时可以恢复示例专题"); renderTopics(); }); break;
    case "topic-restore": confirmTwice(el, "再点一次恢复", function(){ TOPICS = TOPICS_TEMPLATE.slice(); store.set("rb_topics", "template"); toast("已恢复示例专题"); renderTopics(); }); break;
    case "topic-save-ai": { if(window.__aiTopic){ const r = addTopics([window.__aiTopic]); toast(r.replaced ? "已更新同名专题「"+window.__aiTopic.title+"」" : "已存为专题「"+window.__aiTopic.title+"」"); el.disabled = true; el.textContent = "已存为专题"; } break; }
    case "topic-view": topicView = el.dataset.v; store.set("rb_topicview", topicView); renderTopicDetail(+el.dataset.t); break;
    case "topic-md": { const tt = TOPICS[+el.dataset.t]; downloadMD(buildTopicMD(tt), "写作大纲_"+tt.title+"_"+ymd()+".md"); toast("大纲已导出"); break; }
    case "topic-md-copy": { const tt = TOPICS[+el.dataset.t]; copyText(buildTopicMD(tt), "大纲已复制"); break; }
    case "more": shownCount += CHUNK; renderResults(); break;
    case "lucky": if(location.hash === "#random") { renderRandom(); window.scrollTo(0,0); } else navigate("#random"); break;
    case "modal-close": closeModal(); break;
    case "fav": {
      if(!e) break;
      const on = toggleFav(e.id);
      toast(on ? "已收藏" : "已取消收藏");
      if(art.classList.contains("card")){ el.textContent = on ? "已收藏" : "收藏"; el.classList.toggle("faved", on); }
      else if(curTab === "favs" && !on && !art.closest(".dialog")) renderFavs();
      else refreshHl(art);
      break;
    }
    case "copy": if(e) copyText(citation(e), "引文已复制"); break;
    case "anno": if(art && e) openAnnoEditor(art); break;
    case "anno-save": if(art) saveAnnoFrom(art); break;
    case "anno-del": if(art) saveAnnoFrom(art, true); break;
    case "anno-cancel": if(art){ closeEditors(); refreshHl(art); } break;
    case "tag": if(art) openTagEditor(art); break;
    case "tag-rm": { const box = el.closest(".tagedit"); setTags(art.dataset.eid, tagsOf(art.dataset.eid).filter(function(t){ return t !== el.dataset.tag; })); paintTagEditor(box); break; }
    case "tag-sugg": { const box = el.closest(".tagedit"); setTags(art.dataset.eid, tagsOf(art.dataset.eid).concat([el.dataset.tag])); paintTagEditor(box); break; }
    case "tag-done": { const box = el.closest(".tagedit"); const inp = box.querySelector("input"); if(inp && inp.value.trim()) setTags(art.dataset.eid, tagsOf(art.dataset.eid).concat(inp.value.split(/[,，\s]+/))); box.remove(); art.classList.remove("open"); refreshHl(art); break; }
    case "tag-go": closeModal(); navigate("#tag/"+encodeURIComponent(el.dataset.tag)); break;
    case "qcard": if(e) openCard(e); break;
    case "space-topic": Studio.topic(TOPICS[+el.dataset.t]); break;
    case "to-space": if(e) Studio.capture(e); break;
    case "similar": if(e) openSimilar(e); break;
    case "qc-style": QC.style = el.dataset.v; store.set("rb_qcstyle", QC.style); document.querySelectorAll('[data-act="qc-style"]').forEach(function(x){ x.classList.toggle("on", x === el); }); drawCard(); break;
    case "qc-layout": QC.layout = el.dataset.v; qcSeg("qc-layout", QC.layout); drawCard(); break;
    case "qc-ratio": QC.ratio = el.dataset.v; qcSeg("qc-ratio", QC.ratio); drawCard(); break;
    case "qc-dl": { const cv = document.getElementById("qcCanvas"); cv.toBlob(function(bl){ downloadBlob(bl, "书摘_"+BOOKS[QC.e.b].t.slice(0,14)+"_"+ymd()+".png"); toast("图片已下载"); }, "image/png"); break; }
    case "qc-copy": {
      const cv = document.getElementById("qcCanvas");
      cv.toBlob(function(bl){
        try{ navigator.clipboard.write([new ClipboardItem({"image/png":bl})]).then(function(){ toast("图片已复制，可以直接粘贴"); }, function(){ toast("这个浏览器不让复制图片，请用下载"); }); }
        catch(err){ toast("这个浏览器不让复制图片，请用下载"); }
      }, "image/png");
      break;
    }
    case "deck-next": deckStep(1); break;
    case "deck-prev": deckStep(-1); break;
    case "deck-more": deckMore(); break;
    case "recent-more": recentShown += 12; renderHome(); break;
    case "otd-all": otdAll = true; renderHome(); break;
    case "sf-sort": SF.sort = el.dataset.v; shownCount = CHUNK; renderResults(); break;
    case "sf-clear": SF.book = ""; SF.year = ""; SF.tag = ""; SF.annotated = false; SF.fav = false; renderResults(); break;
    case "bk-status": BK.status = el.dataset.v; store.set("rb_bkview", BK); el.parentNode.querySelectorAll("button").forEach(function(x){ x.classList.toggle("on", x === el); }); refreshShelf(); break;
    case "bk-mode": BK.mode = el.dataset.v; store.set("rb_bkview", BK); el.parentNode.querySelectorAll("button").forEach(function(x){ x.classList.toggle("on", x === el); }); refreshShelf(); break;
    case "toc": { const h = document.getElementById("ch-"+el.dataset.k); if(h) h.scrollIntoView({behavior:"smooth", block:"start"}); break; }
    case "book-random": { const l = BOOK_ENTRIES[+el.dataset.b]; if(l.length){ const x = l[Math.floor(Math.random()*l.length)]; openModal("随机一句", hlList([x], {showBook:false})); } break; }
    case "ins-year": insYear = el.dataset.v; renderInsights(); break;
    case "heat-day": showDay(el.dataset.d); break;
    case "day-close": { const b = document.getElementById("dayList"); if(b) b.innerHTML = ""; break; }
    case "anno-mode": annoMode = el.dataset.v; renderAnnos(); break;
    case "export-results": if(lastRes) downloadMD(buildMD(filteredResults().map(function(r){ return r.e; }), "「"+lastQuery+"」检索结果"), "日知_"+lastQuery+"_"+ymd()+".md"); break;
    case "export-favs": downloadMD(buildMD(favIds.map(function(id){ return ID_MAP.get(id); }).filter(Boolean), "我的收藏摘录"), "日知_收藏_"+ymd()+".md"); break;
    case "copy-favs": copyText(favIds.map(function(id){ const x = ID_MAP.get(id); return x ? citation(x) : ""; }).filter(Boolean).join("\n\n"), "全部引文已复制"); break;
    case "export-book": { const bi = +el.dataset.b; downloadMD(buildMD(BOOK_ENTRIES[bi], "《"+BOOKS[bi].t+"》划线全录"), "日知_"+BOOKS[bi].t.slice(0,20)+"_"+ymd()+".md"); break; }
    case "copy-book": { const bi = +el.dataset.b; copyText(buildMD(BOOK_ENTRIES[bi], "《"+BOOKS[bi].t+"》划线全录"), "这本书的划线已复制（Markdown）"); break; }
    case "export-tag": { const t = el.dataset.tag; downloadMD(buildMD(ENTRIES.filter(function(x){ return tagsOf(x.id).indexOf(t) >= 0; }), "#"+t), "日知_"+t+"_"+ymd()+".md"); break; }
    case "hist-del": history.splice(+el.dataset.i, 1); store.set("rb_hist", history); renderHistory(); break;
    case "clear-history": history = []; store.set("rb_hist", history); renderHistory(); toast("检索历史已清空"); break;
    case "open-sync": openSync(); break;
    case "note-edit": startEditNote(el.dataset.id); break;
    case "note-del": delNote(el.dataset.id); break;
    case "notes-md": downloadMD(buildMD(MYNOTES.map(function(n){ return ID_MAP.get(n.id); }).filter(Boolean).concat(BAKED.map(function(n){ return ID_MAP.get(n.id); }).filter(Boolean)), "我的笔记"), "日知_我的笔记_"+ymd()+".md"); break;
    case "notes-json": exportJSON({notes:MYNOTES}, MYNOTES.length, "我的笔记"); break;
    case "myq-answer": startAnswer(el.dataset.id); break;
    case "myq-editq": startEditQ(el.dataset.id); break;
    case "myq-del": delQuestion(el.dataset.id); break;
    case "q-cancel": qEditMode = null; renderMyQuestions(); break;
    case "myq-md": downloadMD(buildQAMD(MYQUESTIONS.concat(MYQ_BAKED)), "日知_我的问题_"+ymd()+".md"); break;
    case "myq-json": exportJSON({questions:MYQUESTIONS}, MYQUESTIONS.length, "我的问题"); break;
  }
});
function exportJSON(obj, n, name){
  if(!n){ toast("还没有内容"); return; }
  downloadBlob(new Blob([JSON.stringify(Object.assign({exported:new Date().toISOString(), count:n}, obj), null, 2)], {type:"application/json"}), name+"_"+ymd()+".json");
  toast("已导出 "+n+" 条");
}
document.addEventListener("keydown", function(ev){
  if(ev.key !== "Enter" && ev.key !== " ") return;
  const r = ev.target.closest && ev.target.closest('.booklist .row[data-act="book"]');
  if(r){ ev.preventDefault(); openBook(+r.dataset.b); }
});

/* ---------- 图表提示 ---------- */
const tipEl = document.getElementById("chartTip");
document.addEventListener("mouseover", function(ev){
  const t = ev.target.closest && ev.target.closest("[data-tip]");
  if(!t){ tipEl.classList.remove("show"); return; }
  tipEl.textContent = t.getAttribute("data-tip"); tipEl.classList.add("show");
});
document.addEventListener("mousemove", function(ev){
  if(!tipEl.classList.contains("show")) return;
  const w = tipEl.offsetWidth;
  tipEl.style.left = Math.min(window.innerWidth - w - 8, Math.max(8, ev.clientX - w/2)) + "px";
  tipEl.style.top = (ev.clientY - 40) + "px";
});

/* =================================================================
   键盘
   ================================================================= */
const qInput = document.getElementById("q");
qInput.addEventListener("keydown", function(ev){
  if(ev.isComposing || ev.keyCode === 229) return;
  if(ev.key === "Enter") doSearch(qInput.value);
  else if(ev.key === "Escape"){ qInput.value = ""; qInput.blur(); }
});
document.getElementById("luckyBtn").addEventListener("click", function(){ navigate("#random"); if(location.hash === "#random") renderRandom(); });
document.addEventListener("keydown", function(ev){
  const html = document.documentElement;
  if(html.classList.contains("zen")){ if(ev.key === "Escape") zenExit(); return; }
  if((ev.metaKey || ev.ctrlKey) && (ev.key === "k" || ev.key === "K")){
    ev.preventDefault();
    if(palEl.classList.contains("open")) closePalette(); else openPalette();
    return;
  }
  const a = document.activeElement, tag = a ? a.tagName : "";
  const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (a && a.isContentEditable);
  if(ev.key === "Escape"){
    if(palEl.classList.contains("open")) closePalette();
    else if(modalEl.classList.contains("open")) closeModal();
    else if(setPanel.classList.contains("open")) setPanel.classList.remove("open");
    else if(document.querySelector(".editor, .tagedit")){ const art = document.querySelector(".editor, .tagedit").closest("[data-eid]"); closeEditors(); if(art) refreshHl(art); }
    return;
  }
  if(typing || ev.metaKey || ev.ctrlKey || ev.altKey) return;
  if(palEl.classList.contains("open") || modalEl.classList.contains("open") || (typeof SYNC !== "undefined" && SYNC.open)) return;
  const k = ev.key;
  const deck = curTab === "home" && document.querySelector(".deckitem");
  if(k === "/"){ ev.preventDefault(); qInput.focus(); qInput.select(); }
  else if(k === "?"){ openKeys(); }
  else if(k === "r" || k === "R"){ navigate("#random"); }
  else if(k === "t" || k === "T"){ toggleTheme(); }
  else if(k === "h" || k === "H"){ switchTab("home"); }
  else if(k === "b" || k === "B"){ switchTab("books"); }
  else if(k === "i" || k === "I"){ switchTab("insights"); }
  else if(k === "f" || k === "F"){ switchTab("favs"); }
  else if(curTab === "home" && (k === "ArrowRight" || k === " " || k === "j")){ ev.preventDefault(); deckStep(1); }
  else if(curTab === "home" && (k === "ArrowLeft" || k === "k")){ ev.preventDefault(); deckStep(-1); }
  else if(deck && (k === "s" || k === "S")){ const on = toggleFav(deck.dataset.eid); toast(on ? "已收藏" : "已取消收藏"); renderHome(true); }
  else if(deck && (k === "n" || k === "N")){ ev.preventDefault(); openAnnoEditor(deck); }
});

/* =================================================================
   外观：深浅色、字体、背景、颜色微调、每日条数
   ================================================================= */
function applyTheme(t){
  document.documentElement.setAttribute("data-theme", t);
  store.set("rb_theme", t);
  applyCustColors();
  if(curTab === "graph" && typeof gNeedsDraw !== "undefined"){ gNeedsDraw = true; gStart(); }
}
function toggleTheme(){ applyTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark"); }
document.getElementById("themeBtn").addEventListener("click", toggleTheme);
const setPanel = document.getElementById("setPanel");
document.getElementById("setBtn").addEventListener("click", function(ev){ ev.stopPropagation(); setPanel.classList.toggle("open"); });
document.addEventListener("click", function(ev){
  if(setPanel.classList.contains("open") && !ev.target.closest(".hdrbtns")) setPanel.classList.remove("open");
});
function applyFont(f){
  if(f) document.documentElement.setAttribute("data-font", f); else document.documentElement.removeAttribute("data-font");
  store.set("rb_font", f||"");
  document.querySelectorAll(".fontopt button").forEach(function(b){ b.classList.toggle("on", (b.dataset.font||"") === (f||"")); });
}
document.querySelectorAll(".fontopt button").forEach(function(b){ b.addEventListener("click", function(){ applyFont(b.dataset.font||""); }); });
function paintReviewN(){
  const n = reviewN();
  document.querySelectorAll("#reviewN button").forEach(function(b){ b.classList.toggle("on", +b.dataset.n === n); });
}
document.querySelectorAll("#reviewN button").forEach(function(b){
  b.addEventListener("click", function(){
    store.set("rb_reviewn", +b.dataset.n); paintReviewN();
    const t = todayDeck();
    if(t.d.cur === 0){ delete t.rv.days[t.today]; store.set("rb_review", t.rv); }
    if(curTab === "home") renderHome();
    toast("每天温习 "+b.dataset.n+" 条，"+(t.d.cur === 0 ? "已换成新的一组" : "明天生效"));
  });
});
const bgLayer = document.getElementById("bgLayer");
const bgDimInput = document.getElementById("bgDim");
function applyBg(){
  const url = store.get("rb_bg",""), dimv = store.get("rb_bgdim", 84);
  bgDimInput.value = dimv;
  document.getElementById("bgDimVal").textContent = dimv+"%";
  document.documentElement.style.setProperty("--bgdim", dimv/100);
  if(url){ bgLayer.style.backgroundImage = "url("+url+")"; bgLayer.classList.add("on"); document.documentElement.classList.add("hasbg"); }
  else { bgLayer.style.backgroundImage = ""; bgLayer.classList.remove("on"); document.documentElement.classList.remove("hasbg"); }
}
document.getElementById("bgUpload").addEventListener("click", function(){ document.getElementById("bgFile").click(); });
document.getElementById("bgFile").addEventListener("change", function(ev){
  const file = ev.target.files && ev.target.files[0];
  if(!file) return;
  if(file.type === "image/gif"){
    const rdg = new FileReader();
    rdg.onload = function(){
      const url = rdg.result;
      if(url.length > 4.4*1024*1024){ toast("GIF 太大（上限约 4MB），换小一点的"); return; }
      try{ localStorage.setItem("rb_bg", JSON.stringify(url)); }catch(e){ toast("GIF 太大，浏览器存不下"); return; }
      applyBg(); toast("动图背景已设置");
    };
    rdg.readAsDataURL(file); ev.target.value = ""; return;
  }
  const rd = new FileReader();
  rd.onload = function(){
    const img = new Image();
    img.onload = function(){
      const maxDim = 1920; let w = img.width, h = img.height;
      if(Math.max(w,h) > maxDim){ const k = maxDim/Math.max(w,h); w = Math.round(w*k); h = Math.round(h*k); }
      const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
      cv.getContext("2d").drawImage(img, 0, 0, w, h);
      let url; try{ url = cv.toDataURL("image/jpeg", 0.82); }catch(e){ toast("图片读取失败"); return; }
      try{ localStorage.setItem("rb_bg", JSON.stringify(url)); }catch(e){ toast("图片太大，浏览器存不下"); return; }
      applyBg(); toast("背景已设置");
    };
    img.onerror = function(){ toast("不支持这种图片格式"); };
    img.src = rd.result;
  };
  rd.readAsDataURL(file); ev.target.value = "";
});
document.getElementById("bgRemove").addEventListener("click", function(){ store.set("rb_bg",""); applyBg(); toast("背景已移除"); });
bgDimInput.addEventListener("input", function(){ store.set("rb_bgdim", +bgDimInput.value); applyBg(); });
window.__cc = store.get("rb_custcolors", {});
function ccMode(){ return document.documentElement.getAttribute("data-theme")==="dark" ? "dark" : "light"; }
function applyCustColors(){
  if(!window.__cc) return;
  const c = window.__cc[ccMode()] || {}, rs = document.documentElement.style;
  if(c.ink) rs.setProperty("--ink", c.ink); else rs.removeProperty("--ink");
  if(c.card){ rs.setProperty("--card", c.card); rs.setProperty("--input-bg", c.card); } else { rs.removeProperty("--card"); rs.removeProperty("--input-bg"); }
  const eff = getComputedStyle(document.documentElement);
  const ip = document.getElementById("inkPick"), cp = document.getElementById("cardPick");
  if(ip) ip.value = (eff.getPropertyValue("--ink").trim() || "#1b1f24");
  if(cp) cp.value = (eff.getPropertyValue("--card").trim() || "#f8f9f6");
}
function ccSet(k, v){ const m = ccMode(); if(!window.__cc[m]) window.__cc[m] = {}; window.__cc[m][k] = v; store.set("rb_custcolors", window.__cc); applyCustColors(); }
document.getElementById("inkPick").addEventListener("input", function(){ ccSet("ink", this.value); });
document.getElementById("cardPick").addEventListener("input", function(){ ccSet("card", this.value); });
document.querySelectorAll("[data-creset]").forEach(function(b){
  b.addEventListener("click", function(){ const m = ccMode(); if(window.__cc[m]) delete window.__cc[m][b.dataset.creset]; store.set("rb_custcolors", window.__cc); applyCustColors(); toast("已恢复默认"); });
});
(function(){
  let t = store.get("rb_theme", null);
  if(!t) t = (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", t);
})();

/* =================================================================
   你的数据：自动备份到文件夹
   收藏、批注、标签、回顾记录、检索历史、图谱标注……改动 3 秒后，
   如果本地服务开着，就写进数据文件夹的 userdata.json。
   ================================================================= */
let udTimer = null;
function udDirty(){ clearTimeout(udTimer); udTimer = setTimeout(pushUserData, 3000); }
function udSnapshot(){
  const data = {};
  UD_KEYS.forEach(function(k){ const v = store.get(k, undefined); if(v !== undefined) data[k] = v; });
  return {v:1, at:new Date().toISOString(), data:data};
}
function pushUserData(){
  if(typeof bridgeConnect !== "function") return;
  bridgeConnect().then(function(ok){
    if(!ok) return;
    const snap = udSnapshot(), sig = String(hashStr(JSON.stringify(snap.data)));
    let last = ""; try{ last = localStorage.getItem("rb_ud_sig") || ""; }catch(err){}
    if(last === sig) return;
    api("POST", "/api/userdata", snap).then(function(r){
      if(r.ok){ try{ localStorage.setItem("rb_ud_sig", sig); }catch(err){} }
    });
  });
}
