/* =================================================================
   今日
   ================================================================= */
function reviewState(){
  const r = store.get("rb_review", null) || {};
  r.days = r.days || {}; r.seen = r.seen || {};
  return r;
}
function reviewN(){ return store.get("rb_reviewn", 5); }
function pickReview(n, exclude, seed){
  const rv = reviewState(), today = Date.parse(localDay());
  const rand = rng(seed);
  const cands = [];
  for(let k=0;k<BASE_N;k++){
    const e = ENTRIES[k], L = e.text.length;
    if(L < 14 || L > 320 || exclude.has(e.id)) continue;
    const seen = rv.seen[e.id];
    let w;
    if(!seen) w = 3;
    else { const days = (today - Date.parse(seen))/86400000; if(days < 21) continue; w = Math.min(3, days/45); }
    if(favSet.has(e.id)) w *= 1.7;
    if(e.th || annoOf(e.id)) w *= 1.4;
    cands.push({e:e, k:Math.pow(rand() || 1e-6, 1/w)});
  }
  cands.sort(function(a,b){ return b.k - a.k; });
  const out = [], books = new Set();
  for(const c of cands){
    if(out.length >= n) break;
    if(books.has(c.e.b)) continue;
    books.add(c.e.b); out.push(c.e.id);
  }
  return out;
}
function todayDeck(){
  const rv = reviewState(), today = localDay();
  let d = rv.days[today];
  if(!d || !Array.isArray(d.ids) || !d.ids.length){
    d = {ids:pickReview(reviewN(), new Set(), hashStr(today)), cur:0, done:0};
    rv.days[today] = d;
    const keys = Object.keys(rv.days).sort();
    while(keys.length > 400) delete rv.days[keys.shift()];
    store.set("rb_review", rv);
  }
  d.ids = d.ids.filter(function(id){ return ID_MAP.has(id); });
  if(d.cur > d.ids.length) d.cur = d.ids.length;
  return {rv:rv, d:d, today:today};
}
function calcStreak(rv){
  let n = 0;
  const day = new Date();
  const done = function(k){ const d = rv.days[k]; return d && d.ids && d.ids.length && d.done >= Math.min(d.ids.length, 3); };
  if(!done(localDay(day))) day.setDate(day.getDate()-1);
  while(done(localDay(day))){ n++; day.setDate(day.getDate()-1); }
  return n;
}
function deckStep(delta){
  const t = todayDeck(), d = t.d;
  if(delta > 0 && d.cur < d.ids.length){
    t.rv.seen[d.ids[d.cur]] = t.today;
    d.cur++; d.done = Math.max(d.done, d.cur);
  } else if(delta < 0 && d.cur > 0) d.cur--;
  store.set("rb_review", t.rv);
  renderHome(true);
}
function deckMore(){
  const t = todayDeck(), d = t.d;
  const more = pickReview(reviewN(), new Set(d.ids), hashStr(t.today) + d.ids.length*7919);
  if(!more.length){ toast("能温习的划线都看过了，过几天再来"); return; }
  d.ids = d.ids.concat(more);
  store.set("rb_review", t.rv);
  renderHome(true);
}
function deckHTML(d){
  const N = d.ids.length;
  if(!N) return '<div class="empty"><span class="big">知</span>还没有可以温习的划线。</div>';
  if(d.cur >= N){
    const st = calcStreak(reviewState());
    return '<div class="deck-done"><div class="bigseal">知</div><div><h3>今天的 '+N+' 条都温习过了</h3>' +
      '<p>'+(st > 1 ? '已经连续 '+st+' 天。' : '')+'明天会换一组新的旧句子。想多看几条，可以再来一组。</p>' +
      '<div style="display:flex;gap:8px;margin-top:16px;flex-wrap:wrap"><button class="btn" data-act="deck-more">再来一组</button><button class="btn ghost" data-act="deck-prev">回看上一条</button><button class="btn ghost" data-go="random">随便翻翻</button></div></div></div>';
  }
  const e = ID_MAP.get(d.ids[d.cur]), b = BOOKS[e.b];
  const fav = favSet.has(e.id), note = annoOf(e.id), tags = tagsOf(e.id);
  let h = '<div class="pips" aria-label="第 '+(d.cur+1)+' 条，共 '+N+' 条">' + d.ids.map(function(_, k){ return '<i class="'+(k < d.cur ? "done" : k === d.cur ? "cur" : "")+'"></i>'; }).join("") + '</div>';
  h += '<article class="deckitem" data-eid="'+esc(e.id)+'">';
  const vertical = window.innerWidth >= 900 && e.text.length <= 68 && /[\u3400-\u9fff]/.test(e.text) && (e.text.match(/\n/g) || []).length <= 2;
  if(vertical){
    h += '<div class="vwrap" style="flex-direction:row-reverse">' +
      '<p class="vq">'+esc(e.text)+'</p>' +
      '<div class="vsrc"><button class="linkbtn" style="writing-mode:vertical-rl;text-decoration:none;font-family:var(--serif);font-size:14px;color:var(--ink-2);letter-spacing:.12em" data-act="book" data-b="'+e.b+'">《'+esc(b.t.replace(/[（(].*$/,""))+'》</button>' +
      (b.a ? '<span>'+esc(b.a.slice(0,14))+'</span>' : '') + (fav ? '<span class="seal" title="已收藏">藏</span>' : '') + '</div></div>';
  } else {
    h += '<div class="page-q'+(e.text.length > 160 ? ' long' : '')+'"><p class="hq">'+esc(e.text)+'</p>' +
      '<div class="src">——<button data-act="book" data-b="'+e.b+'">《'+esc(b.t)+'》</button>'+(b.a ? '　'+esc(b.a) : '')+(e.ch ? '　<span class="dim">'+esc(e.ch)+'</span>' : '')+'</div></div>';
  }
  if(e.th) h += '<div class="anno th"><span class="mk">想</span>'+esc(e.th)+'</div>';
  if(note) h += '<div class="anno mine" data-act="anno" title="点一下修改批注"><span class="mk">批</span>'+esc(note)+'</div>';
  if(tags.length) h += '<div class="tagrow">'+tags.map(function(t){ return '<button data-act="tag-go" data-tag="'+esc(t)+'">#'+esc(t)+'</button>'; }).join("")+'</div>';
  h += '<div class="deck-bar">' +
    '<button class="minibtn'+(fav?' on':'')+'" data-act="fav">'+(fav?'已收藏':'收藏')+'</button>' +
    '<button class="minibtn" data-act="anno">'+(note?'改批注':'写批注')+'</button>' +
    '<button class="minibtn" data-act="tag">标签</button>' +
    '<button class="minibtn" data-act="qcard">做成卡片</button>' +
    '<button class="minibtn" data-act="to-space">加入空间</button><button class="minibtn" data-act="similar">相似的句子</button>' +
    '<span class="nav2"><button class="btn ghost" data-act="deck-prev"'+(d.cur === 0 ? ' disabled style="opacity:.35"' : '')+'>上一条</button>' +
    '<button class="btn" data-act="deck-next">'+(d.cur === N-1 ? '看完了' : '下一条')+'</button></span></div>';
  h += '</article>';
  return h;
}
let recentShown = 6, otdAll = false;
function renderHome(onlyDeck){
  const t = todayDeck();
  const deckEl = document.getElementById("deck");
  if(onlyDeck && deckEl && curTab === "home"){ deckEl.innerHTML = deckHTML(t.d); return; }
  const st = calcStreak(t.rv);
  let h = '<div class="today-head"><h1>今日一页</h1><span class="date">'+cnDate()+'</span>' +
    '<span class="streak">'+(st ? '已连续温习<b>'+st+'</b>天' : '每天温习几句旧划线')+'</span></div>';
  if(IS_SAMPLE) h += '<div class="samplebar"><b>示例数据</b><span>这里是几本公版书的示例划线，日期是编排出来的。换成你自己的笔记：在终端运行 <code>python3 -m rizhi use 你的笔记文件夹</code>。</span></div>';
  h += '<section class="deck" id="deck">'+deckHTML(t.d)+'</section>';

  h += '<div class="rz-daily" id="rzResume"></div>';
  // 那年今日
  const md = t.today.slice(5), yr = t.today.slice(0,4);
  const otd = [];
  for(let k=0;k<BASE_N;k++){ const e = ENTRIES[k]; if(e.ts && e.ts.slice(5,10) === md && e.ts.slice(0,4) < yr) otd.push(e); }
  if(otd.length){
    otd.sort(function(a,b){ return a.ts < b.ts ? 1 : -1; });
    h += '<section class="sec"><h2>那年今日<small>过去几年的这一天，你划下了 '+otd.length+' 句</small></h2>' + hlList(otd.slice(0, otdAll ? 200 : 4)) +
      (!otdAll && otd.length > 4 ? '<div class="morewrap"><button class="minibtn" data-act="otd-all">看全部 '+otd.length+' 句</button></div>' : '') + '</section>';
  }

  // 最近在读
  const recentBooks = BOOKS.slice(0, REAL_BOOKS).filter(function(b){ return b.last; }).sort(function(a,b){ return a.last < b.last ? 1 : -1; }).slice(0,6);
  if(recentBooks.length){
    h += '<section class="sec"><h2>最近在读<button class="more" data-go="books">全部书库</button></h2><div class="shelf-row">' +
      recentBooks.map(function(b){ return bookTile(b, b.n+' 条，最近 '+b.last.slice(5,10)); }).join("") + '</div></section>';
  }

  // 最近划线
  const recent = ENTRIES.slice(0, BASE_N).filter(function(e){ return e.ts; }).sort(function(a,b){ return a.ts < b.ts ? 1 : -1; });
  h += '<section class="sec"><h2>最近划线</h2>' + hlList(recent.slice(0, recentShown)) +
    (recentShown < recent.length ? '<div class="morewrap"><button class="minibtn" data-act="recent-more">再看 12 条</button></div>' : '') + '</section>';
  view.innerHTML = h;
  Studio.resume();
  EchoPage.home();
}

/* =================================================================
   检索
   ================================================================= */
let lastQuery = "", lastRes = null, shownCount = 0;
const CHUNK = 50;
const SF = {book:"", year:"", tag:"", annotated:false, fav:false, sort:"rel"};
function runQuery(q){
  lastQuery = q;
  lastRes = runSearch(q);
  shownCount = CHUNK;
  SF.book = ""; SF.year = ""; SF.tag = ""; SF.annotated = false; SF.fav = false;
  pushHistory(q, lastRes.results.length);
  const qi = document.getElementById("q"); if(qi && document.activeElement !== qi) qi.value = q;
}
function doSearch(q){
  q = (q||"").trim();
  if(!q) return;
  document.getElementById("q").value = q;
  runQuery(q);
  navigate("#search/"+encodeURIComponent(q));
}
function filteredResults(){
  let rs = lastRes.results.filter(function(r){
    const e = r.e;
    if(SF.book !== "" && e.b !== +SF.book) return false;
    if(SF.year && (e.ts||"").slice(0,4) !== SF.year) return false;
    if(SF.tag && tagsOf(e.id).indexOf(SF.tag) < 0) return false;
    if(SF.annotated && !(e.th || annoOf(e.id))) return false;
    if(SF.fav && !favSet.has(e.id)) return false;
    return true;
  });
  if(SF.sort === "new") rs = rs.slice().sort(function(a,b){ return (b.e.ts||"") < (a.e.ts||"") ? -1 : 1; });
  else if(SF.sort === "old") rs = rs.slice().sort(function(a,b){ return (a.e.ts||"9") < (b.e.ts||"9") ? -1 : 1; });
  return rs;
}
function renderSearchIntro(){
  const starters = ["爱情","孤独","死亡","自由","时间","勇气","金钱","幸福","痛苦","命运","记忆","意义"];
  let h = '<div class="ph"><h1>检索</h1></div>' +
    '<p class="intro-lead">在 '+REAL_BOOKS+' 本书、'+BASE_N.toLocaleString()+' 条划线里找一个词。<br>你写过的想法、批注和标签，也会一起被找到。</p>' +
    '<div class="chips">'+starters.map(function(s){ return '<button class="chip" data-act="chip" data-q="'+s+'">'+s+'</button>'; }).join("")+'</div>';
  if(history.length){
    h += '<section class="sec"><h2>最近检索过<button class="more" data-go="history">全部历史</button></h2><div class="chips">' +
      history.slice(0,12).map(function(x){ return '<button class="chip" data-act="chip" data-q="'+esc(x.q)+'">'+esc(x.q)+'<small>'+x.n+'</small></button>'; }).join("") + '</div></section>';
  }
  h += '<section class="sec"><h2>小技巧</h2><div class="hint">' +
    '2 到 4 个字的具体词效果最好；多个词用空格隔开，会优先找同时包含它们的句子。<br>' +
    '带「联想」标记的结果字面不完全一样，但用词接近。<br>' +
    '按 <span class="kbd">/</span> 跳到检索框，<span class="kbd">⌘</span> <span class="kbd">K</span> 打开命令面板，<span class="kbd">R</span> 随便翻翻。</div></section>';
  view.innerHTML = h;
}
function renderResults(){
  if(!lastRes){ renderSearchIntro(); return; }
  const all = lastRes.results, rs = filteredResults();
  let h = '<div class="qhead"><h1>「'+esc(lastQuery)+'」</h1><span class="n">'+rs.length+' 条' +
    (rs.length !== all.length ? '，从 '+all.length+' 条里筛出' : '') + '</span></div>';
  if(lastRes.bookHits.length){
    h += '<div class="facets">' + lastRes.bookHits.map(function(i){
      return '<button class="chip" data-act="book" data-b="'+i+'">书名或作者里有：《'+esc(BOOKS[i].t)+'》</button>';
    }).join("") + '</div>';
  }
  if(all.length){
    const byBook = new Map(), years = new Set();
    all.forEach(function(r){ byBook.set(r.e.b, (byBook.get(r.e.b)||0)+1); if(r.e.ts) years.add(r.e.ts.slice(0,4)); });
    const books = Array.from(byBook.entries()).filter(function(p){ return p[0] < REAL_BOOKS; }).sort(function(a,b){ return b[1]-a[1]; });
    const tags = allTags();
    h += '<div class="filters">' +
      '<select class="sel" data-sf="book" aria-label="按书筛选"><option value="">全部书（'+books.length+'）</option>' +
        books.slice(0,60).map(function(p){ return '<option value="'+p[0]+'"'+(String(p[0])===SF.book?' selected':'')+'>《'+esc(BOOKS[p[0]].t.slice(0,22))+'》 '+p[1]+'</option>'; }).join("") + '</select>' +
      '<select class="sel" data-sf="year" aria-label="按年份筛选"><option value="">全部年份</option>' +
        Array.from(years).sort().reverse().map(function(y){ return '<option'+(y===SF.year?' selected':'')+'>'+y+'</option>'; }).join("") + '</select>' +
      (tags.length ? '<select class="sel" data-sf="tag" aria-label="按标签筛选"><option value="">全部标签</option>' + tags.map(function(p){ return '<option'+(p[0]===SF.tag?' selected':'')+' value="'+esc(p[0])+'">#'+esc(p[0])+'</option>'; }).join("") + '</select>' : '') +
      '<label class="ck"><input type="checkbox" data-sf="annotated"'+(SF.annotated?' checked':'')+'>有想法或批注</label>' +
      '<label class="ck"><input type="checkbox" data-sf="fav"'+(SF.fav?' checked':'')+'>已收藏</label>' +
      '<span class="spacer"></span>' +
      '<span class="seg">' + [["rel","相关"],["new","最新"],["old","最早"]].map(function(p){ return '<button data-act="sf-sort" data-v="'+p[0]+'" class="'+(SF.sort===p[0]?'on':'')+'">'+p[1]+'</button>'; }).join("") + '</span>' +
      '<button class="minibtn" data-act="export-results">导出</button>' +
    '</div>';
  }
  if(!rs.length){
    h += all.length
      ? '<div class="empty"><span class="big">筛</span>筛选条件下没有结果。<br><button class="linkbtn" data-act="sf-clear">清除筛选</button></div>'
      : '<div class="empty"><span class="big">无</span>没有找到相关划线。<br>换个更具体的词试试，2 到 4 个字效果最好；也可以分别检索几个近义词。</div>';
  } else {
    const upto = Math.min(shownCount, rs.length);
    h += '<div class="hls">';
    for(let k=0;k<upto;k++) h += hlItem(rs[k].e, {terms:lastRes.terms, tag:rs[k].sub ? "hit" : "assoc", first:k===0});
    h += '</div>';
    if(upto < rs.length) h += '<div class="morewrap"><button class="minibtn" data-act="more">再看 '+Math.min(CHUNK, rs.length-upto)+' 条（还有 '+(rs.length-upto)+' 条）</button></div>';
  }
  view.innerHTML = h;
}
document.addEventListener("change", function(ev){
  const t = ev.target;
  if(t.dataset && t.dataset.sf){
    SF[t.dataset.sf] = t.type === "checkbox" ? t.checked : t.value;
    shownCount = CHUNK; renderResults();
  }
});

function renderRandom(){
  const picks = [], used = new Set();
  while(picks.length < 12 && used.size < BASE_N){
    const i = Math.floor(Math.random()*BASE_N);
    if(used.has(i)) continue;
    used.add(i); picks.push(ENTRIES[i]);
  }
  view.innerHTML = '<div class="ph"><div class="row"><h1>随便翻翻</h1><span class="acts"><button class="btn" data-act="lucky">再翻一批</button></span></div><p>从所有划线里随手抽出 12 句。</p></div>' + hlList(picks);
}

/* =================================================================
   书库
   ================================================================= */
let BK = Object.assign({sort:"recent", status:"all", mode:"grid"}, store.get("rb_bkview", {}));
let bkFilter = "";
function sortedBooks(){
  let list = BOOKS.slice(0, REAL_BOOKS);
  if(BK.status === "reading") list = list.filter(function(b){ return !isFinished(b); });
  else if(BK.status === "done") list = list.filter(isFinished);
  if(bkFilter){ const f = bkFilter.toLowerCase(); list = list.filter(function(b){ return b.t.toLowerCase().indexOf(f) >= 0 || (b.a||"").toLowerCase().indexOf(f) >= 0; }); }
  const by = {
    recent:function(a,b){ return (b.last||b.ld||"") < (a.last||a.ld||"") ? -1 : (b.last||b.ld||"") > (a.last||a.ld||"") ? 1 : 0; },
    count:function(a,b){ return b.n - a.n; },
    title:function(a,b){ return a.t.localeCompare(b.t, "zh"); },
    author:function(a,b){ return (a.a||"").localeCompare(b.a||"", "zh"); },
    progress:function(a,b){ return pct(b) - pct(a); },
    read:function(a,b){ return (b.ld||"") < (a.ld||"") ? -1 : (b.ld||"") > (a.ld||"") ? 1 : 0; }
  }[BK.sort] || function(){ return 0; };
  return list.sort(by);
}
function shelfHTML(){
  const list = sortedBooks();
  if(!list.length) return '<div class="empty"><span class="big">书</span>没有符合条件的书。</div>';
  if(BK.mode === "list"){
    const maxN = Math.max.apply(null, list.map(function(b){ return b.n; }).concat([1]));
    return '<div class="booklist">' + list.map(function(b){
      return '<div class="row" data-act="book" data-b="'+b.i+'" role="button" tabindex="0">' + coverHTML(b) +
        '<div style="min-width:0"><div class="t">'+esc(b.t)+'</div><div class="a">'+esc(b.a||"")+'</div></div>' +
        '<div class="bar-sm" title="'+b.n+' 条划线"><i style="width:'+(b.n/maxN*100)+'%"></i></div>' +
        '<div class="n">'+b.n+' 条</div><div class="d">'+(b.last ? b.last.slice(0,10) : (b.ld||""))+'</div></div>';
    }).join("") + '</div>';
  }
  return '<div class="shelf">' + list.map(function(b){
    const sub = BK.sort === "progress" ? (b.p || "未记录进度") : BK.sort === "read" ? (b.ld ? "读于 "+b.ld : esc(b.a||"")) : (b.n + " 条划线");
    return bookTile(b, sub);
  }).join("") + '</div>';
}
function renderBooks(){
  const total = REAL_BOOKS, done = BOOKS.slice(0, REAL_BOOKS).filter(isFinished).length;
  let h = '<div class="ph"><h1>书库</h1><p>'+total+' 本书，其中 '+done+' 本读完了。</p></div>';
  h += '<div class="toolbar">' +
    '<input class="field" id="bookFilter" placeholder="找书名或作者" value="'+esc(bkFilter)+'" autocomplete="off">' +
    '<select class="sel" id="bkSort" aria-label="排序">' + [["recent","最近划线"],["count","划线最多"],["read","最近阅读"],["progress","阅读进度"],["title","书名"],["author","作者"]].map(function(p){ return '<option value="'+p[0]+'"'+(BK.sort===p[0]?' selected':'')+'>'+p[1]+'</option>'; }).join("") + '</select>' +
    '<span class="seg">' + [["all","全部"],["reading","在读"],["done","读完"]].map(function(p){ return '<button data-act="bk-status" data-v="'+p[0]+'" class="'+(BK.status===p[0]?'on':'')+'">'+p[1]+'</button>'; }).join("") + '</span>' +
    '<span class="seg">' + [["grid","封面"],["list","列表"]].map(function(p){ return '<button data-act="bk-mode" data-v="'+p[0]+'" class="'+(BK.mode===p[0]?'on':'')+'">'+p[1]+'</button>'; }).join("") + '</span>' +
    '<span class="count" id="bkCount"></span></div><div id="shelfBox"></div>';
  view.innerHTML = h;
  refreshShelf();
  const bf = document.getElementById("bookFilter");
  bf.addEventListener("input", function(){ bkFilter = bf.value.trim(); clearTimeout(bf._t); bf._t = setTimeout(refreshShelf, 120); });
  document.getElementById("bkSort").addEventListener("change", function(){ BK.sort = this.value; store.set("rb_bkview", BK); refreshShelf(); });
}
function refreshShelf(){
  const box = document.getElementById("shelfBox"); if(!box) return;
  box.innerHTML = shelfHTML();
  const c = document.getElementById("bkCount"); if(c) c.textContent = sortedBooks().length + " 本";
}

/* ---------- 一本书 ---------- */
function relatedBooks(bi, k){
  const w = new Map();
  (GRAPH.edges||[]).forEach(function(e){
    if(e[0] === bi) w.set(e[1], Math.max(w.get(e[1])||0, e[2]));
    else if(e[1] === bi) w.set(e[0], Math.max(w.get(e[0])||0, e[2]));
  });
  return Array.from(w.entries()).filter(function(p){ return p[0] < REAL_BOOKS && GRAPH.nodes[p[0]] && BOOKS[p[0]] && BOOKS[p[0]].t === GRAPH.nodes[p[0]].title; })
    .sort(function(a,b){ return b[1]-a[1]; }).slice(0, k).map(function(p){ return p[0]; });
}
function bookChapters(list){
  const chs = [], idx = new Map();
  list.forEach(function(e){
    const key = e.ch || "（未分章节）";
    if(!idx.has(key)){ idx.set(key, chs.length); chs.push({t:key, items:[]}); }
    chs[idx.get(key)].items.push(e);
  });
  return chs;
}
let curBook = -1;
function renderBookDetail(bi){
  const b = BOOKS[bi];
  if(!b || b.mine){ navigate("#books"); return; }
  curBook = bi;
  const list = BOOK_ENTRIES[bi];
  const nNote = list.filter(function(e){ return annoOf(e.id); }).length;
  const chs = bookChapters(list);
  let h = '<div class="backrow"><button class="linkbtn" data-go="books">返回书库</button></div>';
  h += '<header class="bookhead">' + coverHTML(b, true) + '<div><h1>'+esc(b.t)+'</h1>' + (b.a ? '<div class="au">'+esc(b.a)+'</div>' : '') +
    '<div class="facts">' +
      '<span><b>'+b.n+'</b>条划线</span>' +
      (b.nth ? '<span><b>'+b.nth+'</b>条想法</span>' : '') +
      (nNote ? '<span><b>'+nNote+'</b>条批注</span>' : '') +
      (b.p ? '<span><b>'+esc(b.p)+'</b>读到</span>' : '') +
      ('<span><b>'+durationLabel(b.duration)+'</b>阅读时长 · '+esc(b.durationSource)+'</span>') +
      (b.first ? '<span><b>'+b.first.slice(0,10)+'</b>第一次划线</span>' : '') +
      (b.last && b.last.slice(0,10) !== (b.first||"").slice(0,10) ? '<span><b>'+b.last.slice(0,10)+'</b>最近一次</span>' : '') +
    '</div>' +
    '<div class="acts"><input class="field" id="inBook" placeholder="在这本书里找" autocomplete="off" style="width:190px">' +
      '<button class="minibtn" data-act="book-random" data-b="'+bi+'">随机一句</button>' +
      '<button class="minibtn" data-act="copy-book" data-b="'+bi+'">复制全部</button>' +
      '<button class="minibtn" data-act="export-book" data-b="'+bi+'">导出 Markdown</button></div>' +
    '</div></header>';
  h += '<div class="bookbody"><div id="bookMain">' + bookMainHTML(chs, "") + '</div>';
  h += '<aside class="toc" aria-label="章节目录"><h4>章节　'+chs.length+'</h4>' +
    chs.map(function(c, k){ return '<button data-act="toc" data-k="'+k+'"><span>'+esc(c.t)+'</span><span class="c">'+c.items.length+'</span></button>'; }).join("") + '</aside></div>';
  const rel = relatedBooks(bi, 8);
  if(rel.length){
    h += '<section class="sec"><h2>用词相近的书<small>根据划线用词的相似度</small></h2><div class="shelf-row">' + rel.slice(0,6).map(function(i){ return bookTile(BOOKS[i], BOOKS[i].n+' 条划线'); }).join("") + '</div></section>';
  }
  view.innerHTML = h;
  const ib = document.getElementById("inBook");
  ib.addEventListener("input", function(){
    clearTimeout(ib._t);
    ib._t = setTimeout(function(){
      const f = ib.value.trim();
      const sub = f ? list.filter(function(e){ return e.text.indexOf(f) >= 0 || (e.th||"").indexOf(f) >= 0 || annoOf(e.id).indexOf(f) >= 0; }) : list;
      document.getElementById("bookMain").innerHTML = sub.length ? bookMainHTML(bookChapters(sub), f) : '<div class="empty"><span class="big">无</span>这本书里没有「'+esc(f)+'」。</div>';
    }, 150);
  });
}
function bookMainHTML(chs, f){
  const terms = f ? [f] : [];
  return chs.map(function(c, k){
    return '<h3 class="chap" id="ch-'+k+'">'+esc(c.t)+'<small>'+c.items.length+'</small></h3>' +
      c.items.map(function(e, j){ return hlItem(e, {terms:terms, showBook:false, showChapter:false, first:j===0}); }).join("");
  }).join("");
}

/* =================================================================
   洞察
   ================================================================= */
let INS = null, insYear = "";
function insData(){
  if(INS) return INS;
  const days = new Map(), months = new Map(), hours = new Array(24).fill(0), years = new Map();
  for(let k=0;k<BASE_N;k++){
    const e = ENTRIES[k]; if(!e.ts) continue;
    const d = e.ts.slice(0,10), m = e.ts.slice(0,7), y = e.ts.slice(0,4), hr = parseInt(e.ts.slice(11,13), 10);
    days.set(d, (days.get(d)||0)+1);
    months.set(m, (months.get(m)||0)+1);
    if(!isNaN(hr)) hours[hr]++;
    if(!years.has(y)) years.set(y, {n:0, books:new Set(), days:new Set()});
    const yy = years.get(y); yy.n++; yy.books.add(e.b); yy.days.add(d);
  }
  const sortedDays = Array.from(days.keys()).sort();
  let longest = 0, run = 0, prev = null;
  sortedDays.forEach(function(d){
    const t = Date.parse(d);
    run = (prev !== null && t - prev === 86400000) ? run + 1 : 1;
    if(run > longest) longest = run;
    prev = t;
  });
  const authors = new Map();
  BOOKS.slice(0, REAL_BOOKS).forEach(function(b){
    const a = normAuthor(b.a); if(!a || !b.n) return;
    if(!authors.has(a)) authors.set(a, {n:0, books:0}); const x = authors.get(a); x.n += b.n; x.books++;
  });
  const unique=new Map();
  BOOKS.slice(0,REAL_BOOKS).forEach(b=>{
    const key=b.bid||'file:'+b.i, prior=unique.get(key);
    if(!prior || (b.duration??-1)>(prior.duration??-1))unique.set(key,b);
  });
  const times=[...unique.values()].sort((a,b)=>(b.duration??-1)-(a.duration??-1));
  const recorded=times.filter(b=>b.duration!==null);
  const seconds=recorded.reduce((n,b)=>n+b.duration,0);
  let nAnno = 0, nTh = 0; for(let k=0;k<BASE_N;k++){ if(ENTRIES[k].th) nTh++; if(annoOf(ENTRIES[k].id)) nAnno++; }
  INS = {days:days, months:months, hours:hours, years:years, longest:longest, authors:authors, times,recorded,seconds, nTh:nTh, nAnno:nAnno,
         first:sortedDays[0]||"", activeDays:sortedDays.length};
  return INS;
}
function renderInsights(){
  INS = null;
  const D = insData();
  const yearsList = Array.from(D.years.keys()).sort().reverse();
  if(!insYear || !D.years.has(insYear)) insYear = yearsList[0] || String(new Date().getFullYear());
  const booksRead = BOOKS.slice(0, REAL_BOOKS).filter(function(b){ return b.n; }).length;
  let h = '<div class="ph"><h1>洞察</h1><p>'+(D.first ? '从 '+D.first.slice(0,4)+' 年 '+(+D.first.slice(5,7))+' 月第一次划线到今天，你留下的阅读痕迹。' : '你的阅读痕迹。')+'</p></div>';
  h += '<div class="kpis">' +
    kpi(booksRead.toLocaleString(), "本书留下了划线") +
    kpi(BASE_N.toLocaleString(), "条划线") +
    kpi((D.nTh + D.nAnno).toLocaleString(), "条想法和批注") +
    kpi(D.activeDays.toLocaleString(), "天里划过线") +
    kpi(D.longest + " 天", "最长连续划线") +
    kpi(D.recorded.length?durationLabel(D.seconds):"暂无记录", "已记录时长 · 全库") + '</div>';
  const missing=D.times.length-D.recorded.length, recovered=D.times.filter(b=>b.durationSource==='历史备份').length;
  h+='<details class="duration-audit"><summary>时长明细　'+D.recorded.length+' / '+D.times.length+' 本有记录'+(missing?' · '+missing+' 本未知':'')+(recovered?' · '+recovered+' 本来自备份':'')+'</summary>'+
     '<p>按已导入图书的累计时长统计，同一书籍 ID 只计一次。未知项不参与加总。此数值不随划线日历年份改变，也不代表微信读书账号总时长。</p>'+
     '<div class="duration-tools"><select aria-label="按来源筛选" id="rtPick"><option>全部</option><option>未知</option><option>历史备份</option><option>笔记</option><option>微信进度</option></select><input id="rtFind" type="search" placeholder="查找书名或作者"><button class="minibtn" data-act="open-sync">更新与导入</button></div><div id="rtRows"></div></details>';
  h += '<section class="sec"><h2>划线日历<small>颜色越深，那天划得越多；点一下格子看那天的句子</small><span class="more" style="margin-left:auto"><span class="seg">' +
    yearsList.slice(0,6).map(function(y){ return '<button data-act="ins-year" data-v="'+y+'" class="'+(y===insYear?'on':'')+'">'+y+'</button>'; }).join("") + '</span></span></h2>' +
    '<div class="chartbox">'+heatSVG(insYear, D.days)+'</div>' +
    '<div class="heatlegend">少<i style="background:var(--heat0)"></i><i style="background:var(--heat1)"></i><i style="background:var(--heat2)"></i><i style="background:var(--heat3)"></i><i style="background:var(--heat4)"></i>多</div>' +
    '<div id="dayList"></div></section>';
  // 每月
  const now = new Date(), mlist = [];
  for(let k=23;k>=0;k--){ const d = new Date(now.getFullYear(), now.getMonth()-k, 1); mlist.push(d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")); }
  const mMax = Math.max.apply(null, mlist.map(function(m){ return D.months.get(m)||0; }).concat([1]));
  const hMax = Math.max.apply(null, D.hours.concat([1]));
  const peakH = D.hours.indexOf(hMax);
  h += '<div class="two"><section class="sec"><h2>每月划线<small>最近两年</small></h2>' +
    '<div class="bars" role="img" aria-label="最近 24 个月每月划线数">' + mlist.map(function(m){ const v = D.months.get(m)||0;
      return '<div class="b" data-tip="'+m.slice(0,4)+' 年 '+(+m.slice(5))+' 月：'+v+' 条"><i style="height:'+(v/mMax*100)+'%"></i></div>'; }).join("") + '</div>' +
    '<div class="axis">' + mlist.map(function(m, k){ const mo = +m.slice(5); return '<span>'+(mo===1 ? m.slice(0,4) : (k%3===0 ? mo+'月' : ''))+'</span>'; }).join("") + '</div></section>';
  h += '<section class="sec"><h2>一天里的什么时候<small>'+(hMax > 1 ? '最常在 '+peakH+' 点到 '+(peakH+1)+' 点之间' : '')+'</small></h2>' +
    '<div class="bars zhu" role="img" aria-label="一天 24 小时的划线分布">' + D.hours.map(function(v, hr){
      return '<div class="b" data-tip="'+hr+':00 到 '+(hr+1)+':00：'+v+' 条"><i style="height:'+(v/hMax*100)+'%"></i></div>'; }).join("") + '</div>' +
    '<div class="axis">' + D.hours.map(function(_, hr){ return '<span>'+(hr%6===0 ? hr+'点' : '')+'</span>'; }).join("") + '</div></section></div>';
  // 排行
  const topBooks = BOOKS.slice(0, REAL_BOOKS).slice().sort(function(a,b){ return b.n-a.n; }).slice(0,10);
  const bMax = topBooks.length ? topBooks[0].n : 1;
  const topAuthors = Array.from(D.authors.entries()).sort(function(a,b){ return b[1].n - a[1].n; }).slice(0,10);
  const aMax = topAuthors.length ? topAuthors[0][1].n : 1;
  h += '<div class="two"><section class="sec"><h2>划线最多的书</h2><ol class="rank">' + topBooks.map(function(b){
      return '<li><button class="nm" data-act="book" data-b="'+b.i+'">《'+esc(b.t)+'》</button><span class="v">'+b.n+'</span><div class="bar-sm"><i style="width:'+(b.n/bMax*100)+'%"></i></div></li>'; }).join("") + '</ol></section>' +
    '<section class="sec"><h2>最常读的作者</h2><ol class="rank">' + topAuthors.map(function(p){
      return '<li><button class="nm" data-act="author" data-a="'+esc(p[0])+'" title="在书库里看这位作者的书">'+esc(p[0])+'<span class="dim">　'+p[1].books+' 本</span></button><span class="v">'+p[1].n+'</span><div class="bar-sm"><i style="width:'+(p[1].n/aMax*100)+'%"></i></div></li>'; }).join("") + '</ol></section></div>';
  // 每年
  h += '<section class="sec"><h2>每一年</h2><div class="yrsum">' + Array.from(D.years.keys()).sort().map(function(y){
    const x = D.years.get(y);
    return '<div><b>'+y+'</b><span>'+x.n.toLocaleString()+' 条划线</span><span>'+x.books.size+' 本书，'+x.days.size+' 天</span></div>'; }).join("") + '</div></section>';
  view.innerHTML = h;
  const rows=document.getElementById("rtRows"),pick=document.getElementById("rtPick"),find=document.getElementById("rtFind");
  function renderTimes(){
    const q=find.value.toLowerCase().trim();
    const list=D.times.filter(b=>(pick.value==="全部"||(pick.value==="未知"?b.duration==null:b.durationSource===pick.value))&&(b.t+" "+b.a).toLowerCase().includes(q));
    rows.innerHTML=list.map(b=>'<button data-act="book" data-b="'+b.i+'"><span>'+esc(b.t)+'</span><small>'+esc(b.durationSource)+'</small><strong>'+durationLabel(b.duration)+'</strong></button>').join('')||'<p>没有匹配的书籍</p>';
  }
  find.oninput=pick.onchange=renderTimes;renderTimes();
}
function normAuthor(a){
  return (a||"").replace(/^\s*[\[【(（〔][^\]】)）〕]{1,6}[\]】)）〕]\s*/,"").replace(/\s*(著|编著|编|译|等|主编)\s*$/,"").trim();
}
function kpi(v, l){ return '<div class="kpi"><b>'+v+'</b><span>'+l+'</span></div>'; }
function heatSVG(year, days){
  const y = +year, start = new Date(y, 0, 1), end = new Date(y, 11, 31);
  const startDow = (start.getDay()+6)%7;   // 周一 = 0
  const vals = [];
  for(const d = new Date(start); d <= end; d.setDate(d.getDate()+1)){ const k = localDay(d); const v = days.get(k)||0; if(v) vals.push(v); }
  vals.sort(function(a,b){ return a-b; });
  const q = function(p){ return vals.length ? vals[Math.min(vals.length-1, Math.floor(p*vals.length))] : 1; };
  const t1 = q(.25), t2 = q(.5), t3 = q(.8);
  const lvl = function(v){ return !v ? 0 : v <= t1 ? 1 : v <= t2 ? 2 : v <= t3 ? 3 : 4; };
  const S = 15, C = 12, L = 26, T = 20;
  const weeks = Math.ceil((startDow + 366)/7);
  let rects = "", months = "";
  let lastMonth = -1;
  for(const d = new Date(start); d <= end; d.setDate(d.getDate()+1)){
    const idx = Math.round((d - start)/86400000) + startDow;
    const col = Math.floor(idx/7), row = idx%7;
    const k = localDay(d), v = days.get(k)||0;
    rects += '<rect class="c" x="'+(L+col*S)+'" y="'+(T+row*S)+'" width="'+C+'" height="'+C+'" style="fill:var(--heat'+lvl(v)+')'+(v ? ';cursor:pointer' : '')+'" data-d="'+k+'" data-tip="'+(d.getMonth()+1)+'月'+d.getDate()+'日 星期'+WEEK[d.getDay()]+'：'+(v ? v+' 条' : '没有划线')+'"'+(v ? ' data-act="heat-day"' : '')+'></rect>';
    if(d.getMonth() !== lastMonth && d.getDate() <= 7){ lastMonth = d.getMonth(); months += '<text x="'+(L+col*S)+'" y="12">'+(d.getMonth()+1)+'月</text>'; }
  }
  const W = L + weeks*S, H = T + 7*S;
  const wd = '<text x="0" y="'+(T+0*S+10)+'">一</text><text x="0" y="'+(T+2*S+10)+'">三</text><text x="0" y="'+(T+4*S+10)+'">五</text><text x="0" y="'+(T+6*S+10)+'">日</text>';
  return '<svg class="heat" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+year+' 年每日划线日历">'+months+wd+rects+'</svg>';
}
function showDay(day){
  const list = [];
  for(let k=0;k<BASE_N;k++){ if((ENTRIES[k].ts||"").slice(0,10) === day) list.push(ENTRIES[k]); }
  const box = document.getElementById("dayList"); if(!box) return;
  const d = new Date(day+"T00:00:00");
  box.innerHTML = '<div class="sec" style="margin-top:28px"><h2>'+(d.getFullYear())+' 年 '+(d.getMonth()+1)+' 月 '+d.getDate()+' 日<small>'+list.length+' 条</small><button class="more" data-act="day-close">收起</button></h2>' + hlList(list) + '</div>';
  box.scrollIntoView({behavior:"smooth", block:"start"});
}

/* =================================================================
   想法与批注、标签、收藏、历史
   ================================================================= */
let annoMode = "all";
function renderAnnos(){
  const list = [];
  for(let k=0;k<BASE_N;k++){
    const e = ENTRIES[k], mine = annoOf(e.id);
    if(annoMode === "th" ? e.th : annoMode === "mine" ? mine : (e.th || mine)) list.push(e);
  }
  list.sort(function(a,b){
    const ta = (HLN[a.id] && HLN[a.id].ts) || a.ts || "", tb = (HLN[b.id] && HLN[b.id].ts) || b.ts || "";
    return ta < tb ? 1 : -1;
  });
  let h = '<div class="ph"><div class="row"><h1>想法与批注</h1><span class="acts"><span class="seg">' +
    [["all","全部"],["th","读书时的想法"],["mine","在这里写的批注"]].map(function(p){ return '<button data-act="anno-mode" data-v="'+p[0]+'" class="'+(annoMode===p[0]?'on':'')+'">'+p[1]+'</button>'; }).join("") +
    '</span></span></div><p>划线旁边你自己的话。楷体青色是读书时写下的想法（来自笔记文件），楷体朱色是在这里写的批注。</p></div>';
  h += list.length ? hlList(list.slice(0, 300)) : '<div class="empty"><span class="big">批</span>还没有批注。<br>在任何一条划线下点「批注」，写下你当时的想法。</div>';
  view.innerHTML = h;
}
function renderTags(sel){
  const tags = allTags();
  let h = '<div class="ph"><h1>标签</h1><p>给划线打上你自己的分类，比如 #写作素材、#人生建议。在任何一条划线下点「标签」就能加。</p></div>';
  if(!tags.length){ view.innerHTML = h + '<div class="empty"><span class="big">#</span>还没有标签。</div>'; return; }
  h += '<div class="tagcloud">' + tags.map(function(p){ return '<button data-act="tag-go" data-tag="'+esc(p[0])+'" class="'+(p[0]===sel?'on':'')+'">#'+esc(p[0])+'<small>'+p[1]+'</small></button>'; }).join("") + '</div>';
  if(sel){
    const list = ENTRIES.filter(function(e){ return tagsOf(e.id).indexOf(sel) >= 0; }).sort(function(a,b){ return (a.ts||"") < (b.ts||"") ? 1 : -1; });
    h += '<div class="viewhead"><span class="t">#'+esc(sel)+'，'+list.length+' 条</span><span class="acts"><button class="minibtn" data-act="export-tag" data-tag="'+esc(sel)+'">导出 Markdown</button></span></div>' + hlList(list);
  }
  view.innerHTML = h;
}
function renderFavs(){
  const list = favIds.map(function(id){ return ID_MAP.get(id); }).filter(Boolean);
  let h = '<div class="ph"><div class="row"><h1>收藏</h1>' + (list.length ? '<span class="acts"><button class="minibtn" data-act="copy-favs">复制全部引文</button><button class="minibtn" data-act="export-favs">导出 Markdown</button></span>' : '') + '</div>' +
    '<p>'+(list.length ? list.length+' 句打动过你的话，最近收藏的在前。' : '')+'</p></div>';
  h += list.length ? hlList(list) : '<div class="empty"><span class="big">藏</span>还没有收藏。<br>在任何一条划线下点「收藏」，它会盖上一枚小印，出现在这里。</div>';
  view.innerHTML = h;
}
function renderHistory(){
  let h = '<div class="ph"><div class="row"><h1>检索历史</h1>' + (history.length ? '<span class="acts"><button class="minibtn" data-act="clear-history">清空</button></span>' : '') + '</div><p>'+(history.length ? '最近 '+history.length+' 次检索，点一下重新检索。' : '')+'</p></div>';
  if(!history.length){ view.innerHTML = h + '<div class="empty"><span class="big">史</span>还没有检索过。</div>'; return; }
  history.forEach(function(x, i){
    const d = new Date(x.t);
    const tstr = (d.getMonth()+1)+"月"+d.getDate()+"日 "+String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0");
    h += '<div class="histrow"><button class="hq" data-act="chip" data-q="'+esc(x.q)+'">'+esc(x.q)+'</button><span class="hn">'+x.n+' 条</span><span class="ht">'+tstr+'</span><button class="hx" data-act="hist-del" data-i="'+i+'" aria-label="删除这条记录">✕</button></div>';
  });
  view.innerHTML = h;
}
function pushHistory(q, n){
  history = history.filter(function(h){ return h.q !== q; });
  history.unshift({q:q, t:Date.now(), n:n});
  if(history.length > 100) history.length = 100;
  store.set("rb_hist", history);
}
function renderChips(){}
