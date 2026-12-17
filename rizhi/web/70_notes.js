/* ---------- 我的笔记 ---------- */
function allNotes(){
  const out = [];
  MYNOTES.forEach(function(n){ out.push({id:n.id, text:n.text, ts:n.ts||"", baked:false}); });
  BAKED.forEach(function(n){ out.push({id:n.id, text:n.text, ts:n.ts||"", baked:true}); });
  return out;
}
function resyncLocal(){
  ENTRIES.length = BASE_N;
  BOOK_ENTRIES[MYNOTE_BI] = []; BOOKS[MYNOTE_BI].n = 0;
  BOOK_ENTRIES[MYQ_BI] = []; BOOKS[MYQ_BI].n = 0;
  MYQ_BY_ID.clear();
  allNotes().forEach(function(n){
    const e = {i:ENTRIES.length, id:n.id, text:n.text, b:MYNOTE_BI, ch:"", ts:n.ts, mine:true, baked:n.baked};
    ENTRIES.push(e); BOOK_ENTRIES[MYNOTE_BI].push(e); BOOKS[MYNOTE_BI].n++;
  });
  allQuestions().forEach(function(q){
    MYQ_BY_ID.set(q.id, q);
    const txt = q.q + (q.a && q.a.trim() ? "\n" + q.a : "");
    const e = {i:ENTRIES.length, id:q.id, text:txt, b:MYQ_BI, ch:"", ts:q.qTs||"", mine:true, myq:true, baked:q.baked};
    ENTRIES.push(e); BOOK_ENTRIES[MYQ_BI].push(e); BOOKS[MYQ_BI].n++;
  });
  ID_MAP.clear();
  ENTRIES.forEach(function(e){ if(!ID_MAP.has(e.id)) ID_MAP.set(e.id, e); });
  buildDF();
}
function commitNote(text){
  text = (text||"").trim();
  if(!text){ toast("先写点什么"); return; }
  if(editingNoteId){
    const n = MYNOTES.find(function(x){ return x.id===editingNoteId; });
    if(n){ n.text = text; n.editedTs = new Date().toISOString(); }
    editingNoteId = null;
    store.set("rb_mynotes", MYNOTES); resyncLocal(); renderMyNotes(); toast("已保存修改");
  } else {
    MYNOTES.unshift({id:"mynote-"+Date.now()+"-"+Math.floor(Math.random()*1e6), text:text, ts:new Date().toISOString()});
    store.set("rb_mynotes", MYNOTES); resyncLocal(); renderMyNotes(); toast("已添加到我的笔记");
  }
}
function startEditNote(id){
  if(!MYNOTES.some(function(x){ return x.id===id; })){ toast("这条已并入的笔记如需修改，请告诉我"); return; }
  editingNoteId = id;
  switchTab("notes");
}
function delNote(id){
  const i = MYNOTES.findIndex(function(x){ return x.id===id; });
  if(i<0) return;
  MYNOTES.splice(i,1);
  store.set("rb_mynotes", MYNOTES);
  if(favSet.has(id)){ favSet.delete(id); favIds = favIds.filter(function(x){ return x!==id; }); store.set("rb_favs", favIds); }
  if(editingNoteId===id) editingNoteId = null;
  resyncLocal(); updateFavBadge();
  if(curTab==="notes") renderMyNotes(); else if(curTab==="favs") renderFavs();
  toast("已删除");
}
function renderMyNotes(){
  const localEs = MYNOTES.map(function(n){ return ID_MAP.get(n.id); }).filter(Boolean);
  const bakedEs = BAKED.map(function(n){ return ID_MAP.get(n.id); }).filter(Boolean);
  const total = localEs.length + bakedEs.length;
  let html = '<div class="ph"><h1>我的笔记</h1><button class="minibtn" data-go="spaces">打开思维空间 · 结构化笔记 ↗</button><div id="spaceNotes"></div><p>不属于任何一本书、你自己写下的句子。它们也能被检索、收藏和导出。</p></div><div class="viewhead"><span class="t">共 '+total+' 条'+(bakedEs.length?('，其中 '+bakedEs.length+' 条已存进文件夹'):'')+'</span>';
  if(localEs.length) html += '<div class="acts"><button class="minibtn" data-act="notes-md">导出 Markdown</button><button class="minibtn" data-act="open-sync">一键并入正式数据</button><button class="minibtn" data-act="notes-json">导出 JSON</button></div>';
  html += '</div>';
  html += '<div class="noteadd">' +
    '<textarea id="noteInput" rows="2" placeholder="写下你自己的一句话，比如：哲学不是让人拥有更多答案，而是让人失去那些不配称为答案的东西。"></textarea>' +
    '<div class="noteaddbar"><span class="notehint" id="noteEditHint"></span><span class="spacer"></span>' +
    '<button class="minibtn" id="noteCancelBtn" style="display:none">取消编辑</button>' +
    '<button class="minibtn" id="noteAddBtn" style="border-color:var(--accent);color:var(--accent-ink)">添加</button></div>' +
  '</div>';
  if(!total){
    html += '<div class="empty"><span class="big">✎</span>还没有自己的笔记。<br>在上面写一句你想留下的话，它会和你的划线一起被检索、收藏、导出。</div>';
  } else {
    localEs.concat(bakedEs).forEach(function(e){ html += entryCard(e, [], null); });
  }
  view.innerHTML = html;

  Studio.notesIndex();
  const ta = document.getElementById("noteInput");
  const addBtn = document.getElementById("noteAddBtn");
  const cancelBtn = document.getElementById("noteCancelBtn");
  if(editingNoteId){
    const n = MYNOTES.find(function(x){ return x.id===editingNoteId; });
    if(n){
      ta.value = n.text; addBtn.textContent = "保存修改";
      cancelBtn.style.display = "";
      document.getElementById("noteEditHint").textContent = "正在编辑一条笔记";
      ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
    } else editingNoteId = null;
  }
  addBtn.addEventListener("click", function(){ commitNote(ta.value); });
  cancelBtn.addEventListener("click", function(){ editingNoteId = null; renderMyNotes(); });
  ta.addEventListener("keydown", function(ev){
    if((ev.metaKey||ev.ctrlKey) && ev.key === "Enter"){ ev.preventDefault(); commitNote(ta.value); }
  });
}

/* ---------- 我的问题 ---------- */
function allQuestions(){
  const out = [];
  MYQUESTIONS.forEach(function(q){ out.push({id:q.id, q:q.q, a:q.a||"", qTs:q.qTs||"", aTs:q.aTs||"", baked:false}); });
  MYQ_BAKED.forEach(function(q){ out.push({id:q.id, q:q.q, a:q.a||"", qTs:q.qTs||"", aTs:q.aTs||"", baked:true}); });
  return out;
}
function myqEntryCard(e, terms){
  const o = MYQ_BY_ID.get(e.id);
  if(!o) return "";
  const faved = favSet.has(e.id);
  const answered = !!(o.a && o.a.trim());
  let tag;
  if(o.baked) tag = '<span class="myqtag baked">我的问题 · 已存档</span>';
  else if(answered) tag = '<span class="myqtag">我的问题 · 已回答</span>';
  else tag = '<span class="myqtag wait">我的问题 · 待回答</span>';
  return '<div class="card myq'+(answered?" answered":"")+'" data-eid="'+escapeHtml(e.id)+'">' +
    '<div class="qline"><span class="qmark">问</span><p class="quote qtext">'+highlight(o.q, terms||[])+'</p></div>' +
    (answered
      ? '<div class="aline"><span class="amark">答</span><p class="quote atext">'+highlight(o.a, terms||[])+'</p></div>'
      : '<div class="aempty">还没有回答 —— 想到了随时回来补上。</div>') +
    '<div class="meta">' +
      tag +
      (o.qTs ? '<span class="dim" title="'+escapeHtml(o.qTs)+'">'+dateOf(o.qTs)+'</span>' : '') +
      '<span class="spacer"></span>' +
      '<span class="hoveracts">' +
        '<button class="act" data-act="to-space">加入空间</button><button class="act" data-act="copy" title="复制">⧉</button>' +
        (o.baked ? '' : '<button class="act" data-act="myq-answer" data-id="'+escapeHtml(e.id)+'" title="'+(answered?"编辑回答":"回答")+'">'+(answered?"✎答":"答")+'</button>') +
        (o.baked ? '' : '<button class="act" data-act="myq-editq" data-id="'+escapeHtml(e.id)+'" title="编辑问题">✎问</button>') +
        (o.baked ? '' : '<button class="act" data-act="myq-del" data-id="'+escapeHtml(e.id)+'" title="删除">✕</button>') +
      '</span>' +
      '<button class="act'+(faved?" faved":"")+'" data-act="fav" title="收藏">'+(faved?"★":"☆")+'</button>' +
    '</div></div>';
}
function nowISO(){ return new Date().toISOString(); }
function addQuestion(text){
  text = (text||"").trim();
  if(!text){ toast("先写下一个问题"); return; }
  MYQUESTIONS.unshift({id:"myq-"+Date.now()+"-"+Math.floor(Math.random()*1e6), q:text, a:"", qTs:nowISO(), aTs:""});
  store.set("rb_myq", MYQUESTIONS); qEditMode = null; resyncLocal(); renderMyQuestions(); toast("问题已记下");
}
function saveAnswer(id, text){
  const q = MYQUESTIONS.find(function(x){ return x.id===id; });
  if(!q) return;
  q.a = (text||"").trim(); q.aTs = nowISO();
  store.set("rb_myq", MYQUESTIONS); qEditMode = null; resyncLocal(); renderMyQuestions();
  toast(q.a ? "回答已存档" : "回答已清空");
}
function editQuestionText(id, text){
  text = (text||"").trim();
  if(!text){ toast("问题不能为空"); return; }
  const q = MYQUESTIONS.find(function(x){ return x.id===id; });
  if(!q) return;
  q.q = text;
  store.set("rb_myq", MYQUESTIONS); qEditMode = null; resyncLocal(); renderMyQuestions(); toast("问题已修改");
}
function startAnswer(id){
  if(!MYQUESTIONS.some(function(x){ return x.id===id; })){ toast("已存档的问题如需改动，请告诉我"); return; }
  qEditMode = {kind:"answer", id:id}; switchTab("myq");
}
function startEditQ(id){
  if(!MYQUESTIONS.some(function(x){ return x.id===id; })){ toast("已存档的问题如需改动，请告诉我"); return; }
  qEditMode = {kind:"editq", id:id}; switchTab("myq");
}
function delQuestion(id){
  const i = MYQUESTIONS.findIndex(function(x){ return x.id===id; });
  if(i<0) return;
  MYQUESTIONS.splice(i,1);
  store.set("rb_myq", MYQUESTIONS);
  if(favSet.has(id)){ favSet.delete(id); favIds = favIds.filter(function(x){ return x!==id; }); store.set("rb_favs", favIds); }
  if(qEditMode && qEditMode.id===id) qEditMode = null;
  resyncLocal(); updateFavBadge();
  if(curTab==="myq") renderMyQuestions(); else if(curTab==="favs") renderFavs();
  toast("已删除");
}
function buildQAMD(list){
  let md = "# 我的问题\n\n> 导出自「日知」 " + new Date().toLocaleDateString("zh-CN") + " · 共 " + list.length + " 个\n\n";
  list.forEach(function(o, i){
    md += "## " + (i+1) + ". " + o.q + "\n\n";
    md += (o.a && o.a.trim()) ? (o.a + "\n\n") : "*（待回答）*\n\n";
  });
  return md;
}
function renderMyQuestions(){
  const localEs = MYQUESTIONS.map(function(q){ return ID_MAP.get(q.id); }).filter(Boolean);
  const bakedEs = MYQ_BAKED.map(function(q){ return ID_MAP.get(q.id); }).filter(Boolean);
  const total = localEs.length + bakedEs.length;
  const answered = MYQUESTIONS.filter(function(q){ return q.a && q.a.trim(); }).length
                 + MYQ_BAKED.filter(function(q){ return q.a && q.a.trim(); }).length;
  let html = '<div class="ph"><h1>我的问题</h1><p>写下你想反复追问的问题，想到答案了再回来回答。</p></div><div class="viewhead"><span class="t">共 '+total+' 个'+(total?('，'+answered+' 个已回答'):'')+'</span>';
  if(MYQUESTIONS.length) html += '<div class="acts"><button class="minibtn" data-act="myq-md">导出 Markdown</button><button class="minibtn" data-act="open-sync">一键并入正式数据</button><button class="minibtn" data-act="myq-json">导出 JSON</button></div>';
  html += '</div>';

  // adaptive editor box
  html += '<div class="qeditbox">';
  if(qEditMode && qEditMode.kind === "answer"){
    const q = MYQUESTIONS.find(function(x){ return x.id===qEditMode.id; });
    html += '<div class="qctx">回答：<b>'+escapeHtml(q?q.q:"")+'</b></div>' +
      '<textarea id="qInput" rows="4" placeholder="写下你此刻的回答…（想法会变，日后也能再编辑）"></textarea>' +
      '<div class="qeditbar"><span class="notehint">正在回答一个问题</span><span class="spacer"></span>' +
      '<button class="minibtn" data-act="q-cancel">取消</button>' +
      '<button class="minibtn" id="qSaveBtn" style="border-color:var(--accent);color:var(--accent-ink)">保存回答</button></div>';
  } else if(qEditMode && qEditMode.kind === "editq"){
    html += '<div class="qctx">修改问题</div>' +
      '<textarea id="qInput" rows="2"></textarea>' +
      '<div class="qeditbar"><span class="notehint">正在编辑问题</span><span class="spacer"></span>' +
      '<button class="minibtn" data-act="q-cancel">取消</button>' +
      '<button class="minibtn" id="qSaveBtn" style="border-color:var(--accent);color:var(--accent-ink)">保存修改</button></div>';
  } else {
    html += '<textarea id="qInput" rows="2" placeholder="写下一个你想不断追问的问题，比如：如果世界只建立在物理和化学规则之上，人有没有可能获得一个永远不会被挑战的答案？"></textarea>' +
      '<div class="qeditbar"><span class="spacer"></span>' +
      '<button class="minibtn" id="qSaveBtn" style="border-color:var(--accent);color:var(--accent-ink)">添加问题</button></div>';
  }
  html += '</div>';

  if(!total){
    html += '<div class="empty"><span class="big">?</span>还没有问题。<br>先写下一个你想不断追问的问题，日后想到答案了，再回来回答、存档。</div>';
  } else {
    localEs.concat(bakedEs).forEach(function(e){ html += myqEntryCard(e, []); });
  }
  view.innerHTML = html;

  const ta = document.getElementById("qInput");
  const saveBtn = document.getElementById("qSaveBtn");
  if(qEditMode && qEditMode.kind === "answer"){
    const q = MYQUESTIONS.find(function(x){ return x.id===qEditMode.id; });
    if(q){ ta.value = q.a || ""; ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
    saveBtn.addEventListener("click", function(){ saveAnswer(qEditMode.id, ta.value); });
  } else if(qEditMode && qEditMode.kind === "editq"){
    const q = MYQUESTIONS.find(function(x){ return x.id===qEditMode.id; });
    if(q){ ta.value = q.q; ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
    saveBtn.addEventListener("click", function(){ editQuestionText(qEditMode.id, ta.value); });
  } else {
    saveBtn.addEventListener("click", function(){ addQuestion(ta.value); });
  }
  ta.addEventListener("keydown", function(ev){
    if((ev.metaKey||ev.ctrlKey) && ev.key === "Enter"){ ev.preventDefault(); saveBtn.click(); }
  });
}
