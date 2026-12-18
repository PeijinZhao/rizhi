"use strict";
const RAW = __DATA__;
const GRAPH = __GRAPH__;
const TOPICS_TEMPLATE = __TOPICS_TEMPLATE__;   // 随程序附带的示例专题
const TOPICS_FILE = __TOPICS__;                 // 数据文件夹里的 topics.json（可选，没有就是 null）
const IS_SAMPLE = __SAMPLE__;                   // 现在显示的是不是示例数据
let TOPICS = [];
const LINEAGE = __LINEAGE__;
const MYNOTES_BAKED = __MYNOTES__;
const MYQUESTIONS_BAKED = __MYQUESTIONS__;
const USERDATA = __USERDATA__;

/* ---------- 数据 ---------- */
const BOOKS = RAW.books.map(function(r, i){
  return {i:i, t:r[0], a:r[1]||"", p:r[2]||"", rt:r[3]||"", duration:RAW.durations[i][0], durationSource:RAW.durations[i][1], cover:r[4]||"", st:String(r[5]||""),
          rd:r[6]||"", ld:r[7]||"", bid:r[8]||"", n:0, nth:0, first:"", last:""};
});
const ENTRIES = RAW.entries.map(function(r, i){
  return {i:i, id:r[0], text:r[1], b:r[2], ch:r[3]||"", ts:r[4]||"", th:r[5]||""};
});
ENTRIES.forEach(function(e){
  const b = BOOKS[e.b]; b.n++;
  if(e.th) b.nth++;
  if(e.ts){ if(!b.first || e.ts < b.first) b.first = e.ts; if(!b.last || e.ts > b.last) b.last = e.ts; }
});
const ID_MAP = new Map();
ENTRIES.forEach(function(e){ if(!ID_MAP.has(e.id)) ID_MAP.set(e.id, e); });
const BOOK_ENTRIES = BOOKS.map(function(){ return []; });
ENTRIES.forEach(function(e){ BOOK_ENTRIES[e.b].push(e); });
const REAL_BOOKS = BOOKS.length;

/* 我的笔记、我的问题：两本只存在于本地的虚拟"书" */
const BASE_N = ENTRIES.length;
const MYNOTE_BI = BOOKS.length;
BOOKS.push({i:MYNOTE_BI, t:"我的笔记", a:"", p:"", rt:"", n:0, mine:true});
BOOK_ENTRIES.push([]);
const BAKED = Array.isArray(MYNOTES_BAKED) ? MYNOTES_BAKED : [];
const MYQ_BI = BOOKS.length;
BOOKS.push({i:MYQ_BI, t:"我的问题", a:"", p:"", rt:"", n:0, mine:true, kind:"question"});
BOOK_ENTRIES.push([]);
const MYQ_BAKED = Array.isArray(MYQUESTIONS_BAKED) ? MYQUESTIONS_BAKED : [];
const MYQ_BY_ID = new Map();

/* ---------- 二元组 idf ---------- */
const DF = new Map();
let N_E = 0;
function buildDF(){
  DF.clear();
  ENTRIES.forEach(function(e){
    const t = e.text, seen = new Set();
    for(let j=0;j<t.length-1;j++){
      const b = t.slice(j,j+2);
      if(!seen.has(b)){ seen.add(b); DF.set(b,(DF.get(b)||0)+1); }
    }
  });
  N_E = ENTRIES.length;
}
buildDF();
function idf(b){ const d = DF.get(b)||0; return Math.log(1 + N_E/(1+d)); }

/* ---------- 本地存储 ----------
   收藏、批注、标签、回顾记录等"你的数据"会自动备份到文件夹（见 userdata 模块）；
   换了浏览器、清了缓存时，会从备份里自动恢复。 */
const _mem = {};
const UD_KEYS = ["rb_favs","rb_tags","rb_hlnotes","rb_review","rb_userlin","rb_hist","rb_mynotes","rb_myq","rb_reviewn","rb_topics"];
(function restoreFromBackup(){
  if(!USERDATA || typeof USERDATA !== "object" || !USERDATA.data) return;
  let restored = 0;
  UD_KEYS.forEach(function(k){
    try{
      if(localStorage.getItem(k) === null && USERDATA.data[k] !== undefined){
        localStorage.setItem(k, JSON.stringify(USERDATA.data[k])); restored++;
      }
    }catch(err){}
  });
  if(restored) window.__restored = restored;
})();
const store = {
  get:function(k,d){ try{ const v = localStorage.getItem(k); return v!==null ? JSON.parse(v) : d; }catch(err){ return (k in _mem)? _mem[k] : d; } },
  set:function(k,v){
    try{ localStorage.setItem(k, JSON.stringify(v)); }catch(err){ _mem[k]=v; }
    if(UD_KEYS.indexOf(k) >= 0 && typeof udDirty === "function") udDirty();
  }
};
/* 专题：rb_topics 是数组 = 你自己的专题；是 "template" = 用示例专题；没设置过 = 数据文件夹里的 topics.json，没有就用示例 */
function topicsMode(){
  const v = store.get("rb_topics", null);
  if(Array.isArray(v)) return "own";
  if(v === "template" || !Array.isArray(TOPICS_FILE)) return "template";
  return "file";
}
function loadTopics(){
  const v = store.get("rb_topics", null);
  if(Array.isArray(v)) return v;
  if(v !== "template" && Array.isArray(TOPICS_FILE)) return TOPICS_FILE;
  return Array.isArray(TOPICS_TEMPLATE) ? TOPICS_TEMPLATE : [];
}
function saveTopics(arr){ TOPICS = arr; store.set("rb_topics", arr); }
TOPICS = loadTopics();
let favIds  = store.get("rb_favs", []);
let history = store.get("rb_hist", []);
const favSet = new Set(favIds);
let MYNOTES = store.get("rb_mynotes", []);
let editingNoteId = null;
let MYQUESTIONS = store.get("rb_myq", []);
let qEditMode = null;
let TAGS = store.get("rb_tags", {});        // id -> [标签]
let HLN = store.get("rb_hlnotes", {});      // id -> {t:批注, ts}
let bookShown = 0;

function tagsOf(id){ return Array.isArray(TAGS[id]) ? TAGS[id] : []; }
function setTags(id, arr){
  const clean = [];
  arr.forEach(function(t){ t = String(t).replace(/^#+/,"").trim().slice(0,24); if(t && clean.indexOf(t) < 0) clean.push(t); });
  if(clean.length) TAGS[id] = clean; else delete TAGS[id];
  store.set("rb_tags", TAGS); updateBadges();
}
function allTags(){
  const m = new Map();
  Object.keys(TAGS).forEach(function(id){ if(!ID_MAP.has(id)) return; tagsOf(id).forEach(function(t){ m.set(t, (m.get(t)||0)+1); }); });
  return Array.from(m.entries()).sort(function(a,b){ return b[1]-a[1] || a[0].localeCompare(b[0], "zh"); });
}
function annoOf(id){ const n = HLN[id]; return n && n.t ? n.t : ""; }
function setAnno(id, text){
  text = (text||"").trim();
  if(text) HLN[id] = {t:text, ts:new Date().toISOString()}; else delete HLN[id];
  store.set("rb_hlnotes", HLN); updateBadges();
}
function toggleFav(id){
  if(favSet.has(id)){ favSet.delete(id); favIds = favIds.filter(function(x){ return x!==id; }); store.set("rb_favs", favIds); updateBadges(); return false; }
  favSet.add(id); favIds.unshift(id); store.set("rb_favs", favIds); updateBadges(); return true;
}

/* ---------- 检索 ---------- */
function parseTerms(q){
  return q.trim().split(/[\s,，、;；/|·。.！？!?]+/).filter(Boolean).slice(0,6);
}
function scoreTerm(e, term){
  const t = e.text; let s = 0;
  if(t.indexOf(term) >= 0){
    let cnt=0, p=0;
    while((p = t.indexOf(term,p)) >= 0){ cnt++; p += term.length; }
    s = 1 + Math.min(0.25,(cnt-1)*0.08) + Math.min(0.25, Math.max(0,term.length-2)*0.05);
  } else if(term.length >= 2){
    let hit=0, tot=0;
    for(let j=0;j<term.length-1;j++){
      const b = term.slice(j,j+2), w = idf(b);
      tot += w; if(t.indexOf(b) >= 0) hit += w;
    }
    if(tot > 0){ const r = hit/tot; if(r >= 0.45) s = 0.75*r; }
  }
  if(s < 1){
    // 你写的想法、批注、标签里出现了这个词，也算命中
    if((e.th && e.th.indexOf(term) >= 0) || annoOf(e.id).indexOf(term) >= 0 || tagsOf(e.id).indexOf(term) >= 0) s = Math.max(s, 1);
  }
  if(BOOKS[e.b].t.indexOf(term) >= 0) s += 0.18;
  return s;
}
function runSearch(q){
  const terms = parseTerms(q);
  if(!terms.length) return {terms:[], results:[], bookHits:[]};
  const results = [];
  for(let k=0;k<ENTRIES.length;k++){
    const e = ENTRIES[k];
    let sum=0, hits=0, subAny=false;
    for(const term of terms){
      const s = scoreTerm(e, term);
      if(s>0) hits++;
      if(s>=1) subAny = true;
      sum += s;
    }
    let sc = sum/terms.length;
    if(terms.length>1 && hits===terms.length) sc += 0.12;
    if(sc >= 0.3) results.push({e:e, score:sc, sub:subAny});
  }
  results.sort(function(a,b){ return b.score - a.score || a.e.i - b.e.i; });
  const seen = new Set(), dedup = [];
  for(const r of results){
    const key = r.e.b + "" + r.e.text;
    if(seen.has(key)) continue;
    seen.add(key); dedup.push(r);
  }
  const bookHits = [];
  BOOKS.forEach(function(b,i){
    if(b.mine) return;
    for(const term of terms){ if(b.t.indexOf(term)>=0 || (b.a && b.a.indexOf(term)>=0)){ bookHits.push(i); break; } }
  });
  return {terms:terms, results:dedup, bookHits:bookHits.slice(0,6)};
}

/* ---------- 文本工具 ---------- */
function escapeHtml(s){
  return String(s).replace(/[&<>"']/g, function(c){
    return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];
  });
}
const esc = escapeHtml;
function highlight(text, terms){
  const ranges = [];
  for(const term of (terms||[])){
    if(!term) continue;
    let p = 0;
    while((p = text.indexOf(term,p)) >= 0){ ranges.push([p,p+term.length]); p += term.length; }
  }
  if(!ranges.length) return escapeHtml(text);
  ranges.sort(function(a,b){ return a[0]-b[0] || b[1]-a[1]; });
  const merged = [];
  for(const r of ranges){
    if(merged.length && r[0] <= merged[merged.length-1][1]) merged[merged.length-1][1] = Math.max(merged[merged.length-1][1], r[1]);
    else merged.push([r[0],r[1]]);
  }
  let out = "", pos = 0;
  for(const m of merged){
    out += escapeHtml(text.slice(pos,m[0]));
    out += '<em class="hit">' + escapeHtml(text.slice(m[0],m[1])) + '</em>';
    pos = m[1];
  }
  return out + escapeHtml(text.slice(pos));
}
function wereadUri(id){
  const parts = id.split("-");
  if(parts.length < 4) return null;
  const end = parts.pop(), start = parts.pop(), chap = parts.pop(), book = parts.join("-");
  if(!/^\d+$/.test(end) || !/^\d+$/.test(start)) return null;
  return "weread://bestbookmark?bookId="+encodeURIComponent(book)+"&chapterUid="+chap+"&rangeStart="+start+"&rangeEnd="+end;
}
const view = document.getElementById("view");
const pageEl = document.getElementById("page");
const toastEl = document.getElementById("toast");
let toastTimer = null;
function toast(msg){
  toastEl.textContent = msg; toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function(){ toastEl.classList.remove("show"); }, 1700);
}
function citation(e){
  const b = BOOKS[e.b];
  if(b && b.mine && b.kind === "question"){
    const o = MYQ_BY_ID.get(e.id);
    if(o) return "问：" + o.q + (o.a && o.a.trim() ? "\n答：" + o.a : "") + "\n——我的问题";
    return "「" + e.text + "」——我的问题";
  }
  if(b && b.mine) return "「" + e.text + "」——我的笔记";
  return "「" + e.text + "」——" + (b.a ? b.a + "，" : "") + "《" + b.t + "》";
}
function dateOf(ts){ return ts ? ts.slice(0,10) : ""; }
const WEEK = "日一二三四五六";
function localDay(d){ d = d || new Date(); return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); }
function cnDate(d){ d = d || new Date(); return (d.getMonth()+1)+"月"+d.getDate()+"日　星期"+WEEK[d.getDay()]; }
function durationLabel(seconds){
  if(seconds==null)return "暂无时长";
  const minutes=Math.floor(seconds/60);
  return Math.floor(minutes/60).toLocaleString()+" 小时 "+String(minutes%60).padStart(2,"0")+" 分"+(seconds%60?" "+seconds%60+" 秒":"");
}
function pct(b){ const v = parseInt(b.p, 10); return isNaN(v) ? 0 : Math.max(0, Math.min(100, v)); }
function isFinished(b){ return b.st === "4" || pct(b) >= 100; }   // 微信读书的 readingStatus：4 = 读完，2 = 在读
function hashStr(s){ let h = 2166136261; for(let i=0;i<s.length;i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed){ let s = seed >>> 0 || 1; return function(){ s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; }; }

/* ---------- 封面 ---------- */
const FB_COLORS = ["#2d4a5e","#5c3a35","#3e5548","#6b5a3a","#4a4560","#7a3b2e","#2f4f4f","#5a4a3f","#3b4a6b","#6a4652"];
function coverHTML(b, withProgress){
  const c = FB_COLORS[hashStr(b.t) % FB_COLORS.length];
  const fb = '<div class="fb" style="background:'+c+'"><span class="ft">'+esc(b.t.replace(/[（(].*$/,"").slice(0,18))+'</span><span class="fa">'+esc((b.a||"").slice(0,10))+'</span></div>';
  const img = b.cover ? '<img loading="lazy" referrerpolicy="no-referrer" alt="" src="'+esc(b.cover)+'" onerror="this.remove()">' : '';
  const pg = withProgress && pct(b) ? '<span class="pg"><i style="width:'+pct(b)+'%"></i></span>' : '';
  return '<div class="cover">'+fb+img+pg+'</div>';
}
function bookTile(b, sub){
  return '<button class="bkit" data-act="book" data-b="'+b.i+'" title="'+esc(b.t)+'">' + coverHTML(b, true) +
    '<div class="t">'+esc(b.t)+'</div><div class="s">'+(sub!=null ? sub : esc(b.a||""))+'</div></button>';
}

/* ---------- 划线条目 ---------- */
function hlItem(e, o){
  o = o || {};
  const b = BOOKS[e.b];
  if(b && b.mine && b.kind === "question") return myqEntryCard(e, o.terms);
  if(b && b.mine) return mineCard(e, o.terms);
  const fav = favSet.has(e.id), note = annoOf(e.id), tags = tagsOf(e.id), wr = wereadUri(e.id), terms = o.terms || [];
  let h = '<article class="hl'+(fav?' faved':'')+(o.first?' first':'')+'" data-eid="'+esc(e.id)+'"' +
    (terms.length? ' data-terms="'+esc(terms.join("\u0001"))+'"' : '') +
    (o.showBook===false? ' data-nobook="1"' : '') + (o.tag? ' data-tag="'+o.tag+'"' : '') + '>';
  if(fav) h += '<span class="stamp" title="已收藏">藏</span>';
  h += '<p class="quote">'+highlight(e.text, terms)+'</p>';
  if(e.th) h += '<div class="anno th"><span class="mk" title="读书时写下的想法（来自笔记文件）">想</span>'+highlight(e.th, terms)+'</div>';
  if(note) h += '<div class="anno mine" data-act="anno" title="点一下修改批注"><span class="mk">批</span>'+highlight(note, terms)+'</div>';
  if(tags.length) h += '<div class="tagrow">'+tags.map(function(t){ return '<button data-act="tag-go" data-tag="'+esc(t)+'">#'+esc(t)+'</button>'; }).join("")+'</div>';
  h += '<div class="meta">';
  if(o.tag === "hit") h += '<span class="tagm hit">命中</span>';
  else if(o.tag === "assoc") h += '<span class="tagm" title="字面不完全相同，但用词接近">联想</span>';
  if(o.showBook !== false) h += '<button class="bk" data-act="book" data-b="'+e.b+'">《'+esc(b.t)+'》</button>' + (b.a? '<span>'+esc(b.a)+'</span>' : '');
  if(e.ch && o.showChapter !== false) h += '<span class="dim">'+esc(e.ch)+'</span>';
  if(e.ts) h += '<span class="dim num" title="'+esc(e.ts)+'">'+dateOf(e.ts)+'</span>';
  h += '<span class="acts">' +
    '<button data-act="fav" class="'+(fav?'on':'')+'">'+(fav?'已收藏':'收藏')+'</button>' +
    '<button data-act="anno">'+(note?'改批注':'批注')+'</button>' +
    '<button data-act="tag">标签</button>' +
    '<button data-act="qcard">卡片</button>' +
    '<button data-act="to-space">加入空间</button><button data-act="similar">相似</button>' +
    '<button data-act="copy">复制</button>' +
    (wr? '<a href="'+wr+'" title="在微信读书里打开这一句">原文</a>' : '') +
    '</span></div></article>';
  return h;
}
function hlList(list, o){
  o = o || {};
  return '<div class="hls">' + list.map(function(e, k){ return hlItem(e, Object.assign({}, o, {first:k===0})); }).join("") + '</div>';
}
function refreshHl(el){
  const e = ID_MAP.get(el.dataset.eid);
  if(!e) return;
  if(el.classList.contains("deckitem")){ renderHome(true); return; }
  const terms = el.dataset.terms ? el.dataset.terms.split("\u0001") : [];
  const tmp = document.createElement("div");
  tmp.innerHTML = hlItem(e, {terms:terms, first:el.classList.contains("first"), showBook:!el.dataset.nobook, tag:el.dataset.tag});
  const fresh = tmp.firstElementChild;
  el.replaceWith(fresh);
  return fresh;
}
/* 我的笔记（沿用原有结构） */
function mineCard(e, terms){
  const faved = favSet.has(e.id);
  return '<div class="card mynote" data-eid="'+esc(e.id)+'">' +
    '<p class="quote">' + highlight(e.text, terms||[]) + '</p>' +
    '<div class="meta">' +
      '<span class="mynotetag'+(e.baked?' baked':'')+'">'+(e.baked?'我的笔记（已存档）':'我的笔记')+'</span>' +
      (e.ts ? '<span class="dim" title="'+esc(e.ts)+'">'+dateOf(e.ts)+'</span>' : '') +
      '<span class="spacer"></span>' +
      '<span class="hoveracts">' +
        '<button class="act" data-act="to-space">加入空间</button><button class="act" data-act="copy" title="复制">复制</button>' +
        (e.baked ? '' : ' <button class="act" data-act="note-edit" data-id="'+esc(e.id)+'">编辑</button>') +
        (e.baked ? '' : ' <button class="act" data-act="note-del" data-id="'+esc(e.id)+'">删除</button>') +
      '</span>' +
      '<button class="act'+(faved?' faved':'')+'" data-act="fav">'+(faved?"已收藏":"收藏")+'</button>' +
    '</div></div>';
}
function updateBadges(){
  const fb = document.getElementById("favBadge"); if(fb) fb.textContent = favIds.length || "";
  const ab = document.getElementById("annoBadge");
  if(ab){ let n = 0; ENTRIES.forEach(function(e){ if(e.b < REAL_BOOKS && (e.th || annoOf(e.id))) n++; }); ab.textContent = n || ""; }
  const tb = document.getElementById("tagBadge"); if(tb){ const t = allTags().length; tb.textContent = t || ""; }
}
function updateFavBadge(){ updateBadges(); }

/* ---------- 导出 ---------- */
function ymd(){
  const d = new Date();
  return d.getFullYear()+String(d.getMonth()+1).padStart(2,"0")+String(d.getDate()).padStart(2,"0");
}
function buildMD(list, title){
  const byBook = new Map();
  for(const e of list){ if(!byBook.has(e.b)) byBook.set(e.b, []); byBook.get(e.b).push(e); }
  let md = "# " + title + "\n\n> 导出自「日知」，" + new Date().toLocaleString("zh-CN") + "，共 " + list.length + " 条\n\n";
  for(const pair of byBook){
    const b = BOOKS[pair[0]];
    md += "## 《" + b.t + "》" + (b.a ? " " + b.a : "") + "\n\n";
    for(const e of pair[1]){
      md += "> " + e.text.replace(/\n/g, "\n> ") + "\n";
      if(e.th) md += ">\n> 想法：" + e.th.replace(/\n/g, " ") + "\n";
      const note = annoOf(e.id); if(note) md += ">\n> 批注：" + note.replace(/\n/g, " ") + "\n";
      const bits = [];
      if(e.ch) bits.push(e.ch);
      if(e.ts) bits.push(dateOf(e.ts));
      const tg = tagsOf(e.id); if(tg.length) bits.push(tg.map(function(t){ return "#"+t; }).join(" "));
      if(bits.length) md += ">\n> " + bits.join("　") + "\n";
      md += "\n";
    }
  }
  return md;
}
function downloadBlob(blob, name){
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 600);
}
function downloadMD(md, name){ downloadBlob(new Blob([md], {type:"text/markdown;charset=utf-8"}), name); }
function copyText(txt, okMsg){
  function fallback(){
    const ta = document.createElement("textarea");
    ta.value = txt; ta.style.position="fixed"; ta.style.opacity="0";
    document.body.appendChild(ta); ta.select();
    try{ document.execCommand("copy"); toast(okMsg); }catch(err){ toast("复制失败，请手动选择文本"); }
    ta.remove();
  }
  if(navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(function(){ toast(okMsg); }, fallback);
  else fallback();
}

/* ---------- 路由 ----------
   地址栏 # 后面记着当前页面，浏览器的前进 / 后退可以用。 */
let curTab = "home";
const NAV_OF = {book:"books", topic:"topics", tag:"tags", random:"search"};
const WIDE = {books:1, book:1, insights:1, graph:1, topics:1, topic:1, echo:1};
function navigate(h){
  if(decodeURIComponent(location.hash) === decodeURIComponent(h)) route();
  else location.hash = h;
}
function switchTab(tab){ navigate("#"+tab); }
function openBook(bi){ navigate("#book/"+bi); }
function route(){
  const raw = decodeURIComponent((location.hash || "#home").slice(1)) || "home";
  const slash = raw.indexOf("/");
  const name = slash < 0 ? raw : raw.slice(0, slash);
  const arg = slash < 0 ? "" : raw.slice(slash+1);
  const known = {echo:1, spaces:1,home:1, search:1, books:1, book:1, insights:1, graph:1, topics:1, topic:1, favs:1, annos:1, tags:1, tag:1, notes:1, myq:1, ai:1, history:1, random:1};
  const nm = known[name] ? name : "home";
  curTab = NAV_OF[nm] || nm;
  StudyRoom.routeTo(nm);
  document.querySelectorAll("#nav button").forEach(function(btn){ btn.classList.toggle("on", btn.dataset.tab === curTab); });
  pageEl.className = "page" + (WIDE[nm] ? " wide" : "");
  const qi = document.getElementById("q");
  if(qi && document.activeElement !== qi) qi.value = (nm === "search" && arg) ? arg : "";
  closeSide();
  closeOverlays();
  if(nm !== "graph" && typeof gRAF !== "undefined" && gRAF){ cancelAnimationFrame(gRAF); gRAF = 0; }
  if(nm === "spaces") Studio.render(arg);
  else if(nm === "echo") EchoPage.render(arg);
  else if(nm === "home") renderHome();
  else if(nm === "search"){
    if(arg){ if(arg !== lastQuery || !lastRes){ runQuery(arg); } renderResults(); }
    else renderSearchIntro();
  }
  else if(nm === "random") renderRandom();
  else if(nm === "books") renderBooks();
  else if(nm === "book") renderBookDetail(+arg || 0);
  else if(nm === "insights") renderInsights();
  else if(nm === "graph") renderGraph();
  else if(nm === "topics") renderTopics();
  else if(nm === "topic") renderTopicDetail(Math.min(+arg||0, Math.max(0, TOPICS.length-1)));
  else if(nm === "favs") renderFavs();
  else if(nm === "annos") renderAnnos();
  else if(nm === "tags" || nm === "tag") renderTags(arg);
  else if(nm === "notes") renderMyNotes();
  else if(nm === "myq") renderMyQuestions();
  else if(nm === "ai") renderAI();
  else if(nm === "history") renderHistory();
  document.title = "日知" + (curTab !== "home" ? "　" + (document.querySelector('#nav button.on') ? document.querySelector('#nav button.on').title : "") : "");
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", route);

/* ---------- 侧栏（手机） ---------- */
function openSide(){ document.documentElement.classList.add("sideopen"); }
function closeSide(){ document.documentElement.classList.remove("sideopen"); }
document.getElementById("menuBtn").addEventListener("click", openSide);
document.getElementById("sideMask").addEventListener("click", closeSide);
document.querySelectorAll("#nav button").forEach(function(btn){
  btn.addEventListener("click", function(){ switchTab(btn.dataset.tab); });
});
const topbarEl = document.getElementById("topbar");
window.addEventListener("scroll", function(){ topbarEl.classList.toggle("scrolled", window.scrollY > 4); }, {passive:true});

/* ---------- 弹层 ---------- */
const modalEl = document.getElementById("modal"), modalBox = document.getElementById("modalBox");
function openModal(title, bodyHTML, cls){
  modalBox.className = "dialog" + (cls ? " "+cls : "");
  modalBox.innerHTML = '<div class="dh"><h3>'+title+'</h3><button class="x" data-act="modal-close" aria-label="关闭">✕</button></div><div class="db">'+bodyHTML+'</div>';
  modalEl.classList.add("open");
  return modalBox;
}
function closeModal(){ modalEl.classList.remove("open"); modalBox.innerHTML = ""; }
function closeOverlays(){ closeModal(); if(typeof closePalette === "function") closePalette(); }
modalEl.addEventListener("mousedown", function(ev){ if(ev.target === modalEl) closeModal(); });

function entryCard(e, terms, tag){ return hlItem(e, {terms:terms, tag:tag}); }
