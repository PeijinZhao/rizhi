/* ---------- 同步中心：扫码登录微信读书 · 一键更新 · 一键并入 ----------
   检索台是本地文件；它通过隐藏 iframe（本机 127.0.0.1 上的 bridge.html）和
   rizhi/server.py 说话。服务没开时，这里只会显示怎么开启。 */
/*__QRLIB__*/
const RB_ORIGIN = "http://127.0.0.1:__PORT__";
const RB_LOADED = Date.now();
const SYNC = {open:false, conn:"idle", st:null, login:null, job:null, jobT:null, full:false, busy:"", msg:""};
let bridgeFrame = null, bridgeHold = null, bridgeSeq = 0;
const bridgeWait = new Map();
window.addEventListener("message", function(ev){
  const d = ev.data;
  if(!d || !d.rb || !bridgeFrame || ev.source !== bridgeFrame.contentWindow) return;
  if(d.ready){ if(bridgeHold) bridgeHold.res(true); return; }
  const w = bridgeWait.get(d.id);
  if(w){ bridgeWait.delete(d.id); w(d.res); }
});
function bridgeConnect(force){
  if(SYNC.conn === "online" && !force) return Promise.resolve(true);
  if(SYNC.conn === "offline" && !force) return Promise.resolve(false);
  if(SYNC.conn === "connecting" && bridgeHold) return bridgeHold.p;
  if(bridgeFrame){ bridgeFrame.remove(); bridgeFrame = null; }
  SYNC.conn = "connecting";
  let res; const p = new Promise(function(r){ res = r; });
  bridgeHold = {p:p, res:res};
  bridgeFrame = document.createElement("iframe");
  bridgeFrame.style.cssText = "display:none";
  bridgeFrame.src = RB_ORIGIN + "/bridge.html?t=" + Date.now();
  document.body.appendChild(bridgeFrame);
  const to = setTimeout(function(){ res(false); }, 2500);
  return p.then(function(ok){ clearTimeout(to); SYNC.conn = ok ? "online" : "offline"; return ok; });
}
function api(method, path, body){
  return bridgeConnect().then(function(ok){
    if(!ok) return {ok:false, status:0, data:{error:"offline"}};
    return new Promise(function(resolve){
      const id = "m" + (++bridgeSeq);
      bridgeWait.set(id, resolve);
      bridgeFrame.contentWindow.postMessage({rb:1, id:id, method:method, path:path, body:body, spaceKey:path.startsWith("/api/spaces") ? __SPACE_KEY__ : ""}, RB_ORIGIN);
      setTimeout(function(){
        if(bridgeWait.has(id)){ bridgeWait.delete(id); SYNC.conn = "offline"; resolve({ok:false, status:0, data:{error:"timeout"}}); }
      }, 90000);
    });
  });
}
function syncDot(){
  const d = document.getElementById("syncDot"); if(!d) return;
  let c = "";
  if(SYNC.job && SYNC.job.status === "running") c = "busy";
  else if(SYNC.conn === "online") c = "on";
  d.className = "sdot " + c;
  const lb = document.getElementById("syncLabel");
  if(lb) lb.textContent = c === "busy" ? "正在更新……" : c === "on" ? "更新与导入" : "更新与导入";
  const b = document.getElementById("syncBtn");
  if(b) b.title = SYNC.conn !== "online" ? "本地服务未开启（点开看看怎么开）" : "本地服务已连接";
}
function ago(iso){
  if(!iso) return "";
  const t = new Date(iso).getTime(); if(isNaN(t)) return "";
  const s = (Date.now() - t)/1000;
  if(s < 90) return "刚刚";
  if(s < 3600) return Math.round(s/60) + " 分钟前";
  if(s < 86400) return Math.round(s/3600) + " 小时前";
  if(s < 86400*30) return Math.round(s/86400) + " 天前";
  return iso.slice(0,10);
}
function refreshStatus(check){
  return api("GET", "/api/status" + (check ? "?check=1" : "")).then(function(r){
    if(r.ok){
      SYNC.st = r.data;
      const j = r.data.job;
      // 只显示正在跑的、或这次打开页面之后完成的任务；更早的结果不再提示
      if(j && (j.status === "running" || (j.finished && new Date(j.finished).getTime() > RB_LOADED - 5000))) SYNC.job = j;
      if(SYNC.job && SYNC.job.status === "running") jobPoll();
    }
    syncDot(); if(SYNC.open) renderSync();
  });
}
function openSync(){
  SYNC.open = true;
  document.documentElement.classList.add("syncopen");
  renderSync();
  bridgeConnect(SYNC.conn !== "online").then(function(){ return refreshStatus(true); }).then(function(){
    if(SYNC.login && SYNC.login.state === "paused"){ SYNC.login.state = "waiting"; loginPoll(); }
  });
}
function closeSync(){
  SYNC.open = false;
  document.documentElement.classList.remove("syncopen");
  if(SYNC.login && SYNC.login.state === "waiting") SYNC.login.state = "paused";
}

/* ---- 扫码登录 ---- */
function loginStart(){
  SYNC.login = {state:"loading"}; renderSync();
  api("POST", "/api/login/start").then(function(r){
    if(!r.ok){ SYNC.login = {state:"error", err:(r.data && r.data.error) || "网络不通"}; renderSync(); return; }
    SYNC.login = {uid:r.data.uid, qr:r.data.qr, state:"waiting", otp:"", born:Date.now()};
    renderSync(); loginPoll();
  });
}
function loginPoll(){
  const L = SYNC.login;
  if(!L || L.inflight || !L.uid) return;
  if(Date.now() - L.born > 5*60*1000){ L.state = "expired"; renderSync(); return; }
  L.inflight = true;
  api("POST", "/api/login/poll", {uid:L.uid, otp:L.otp || ""}).then(function(r){
    L.inflight = false;
    if(SYNC.login !== L) return;
    const s = r.ok ? (r.data.state || "waiting") : "neterr";
    if(s === "ok"){ SYNC.login = null; toast("登录成功：" + ((r.data.user||{}).name || "")); refreshStatus(false); return; }
    if(s === "need_otp"){ L.state = "need_otp"; L.otp = ""; renderSync(); focusOtp(); return; }
    if(s === "otp_wrong"){ L.state = "need_otp"; L.otp = ""; L.otpErr = "验证码不对，再输一次"; renderSync(); focusOtp(); return; }
    if(s === "expired" || s === "otp_expired"){ L.state = "expired"; renderSync(); return; }
    if(s === "neterr"){ L.state = "error"; L.err = "连不上本地服务"; renderSync(); return; }
    if(L.state === "paused" || !SYNC.open){ L.state = "paused"; return; }
    setTimeout(loginPoll, 400);
  });
}
function focusOtp(){ setTimeout(function(){ const i = document.querySelector(".sd-otp input"); if(i) i.focus(); }, 30); }
function drawQR(){
  const L = SYNC.login, cv = document.getElementById("sdQR");
  if(!L || !L.qr || !cv) return;
  const m = rbQR(L.qr), q = 0, s = Math.floor(172*2/m.size);
  cv.width = cv.height = m.size*s;
  const g = cv.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0,0,cv.width,cv.height); g.fillStyle = "#111";
  for(let y=0;y<m.size;y++) for(let x=0;x<m.size;x++) if(m.get(x,y)) g.fillRect((x+q)*s,(y+q)*s,s,s);
}

/* ---- 一键更新 ---- */
function startUpdate(fetchRemote, times=false){
  SYNC.busy = "update"; renderSync();
  api("POST", "/api/update", {fetch:fetchRemote, full:SYNC.full,times:times}).then(function(r){
    SYNC.busy = "";
    if(!r.ok){
      if(r.data && r.data.error === "login"){ toast("先扫码登录微信读书"); if(SYNC.st) SYNC.st.logged_in = false; }
      else toast("没能开始：" + ((r.data && r.data.error) || "本地服务没响应"));
      renderSync(); return;
    }
    SYNC.job = r.data.job; syncDot(); renderSync(); jobPoll();
  });
}
function jobPoll(){
  if(SYNC.jobT) return;
  SYNC.jobT = setInterval(function(){
    api("GET", "/api/job").then(function(r){
      if(!r.ok) return;
      SYNC.job = r.data.job;
      if(!SYNC.job || SYNC.job.status !== "running"){
        clearInterval(SYNC.jobT); SYNC.jobT = null;
        if(SYNC.job && SYNC.job.status === "done") toast("更新完成，点「载入新数据」查看");
        if(SYNC.job && SYNC.job.error === "login" && SYNC.st) SYNC.st.logged_in = false;
        refreshStatus(false);
      }
      syncDot(); if(SYNC.open) renderSync();
    });
  }, 900);
}

/* ---- 一键并入 ---- */
function importLocal(){
  if(!MYNOTES.length && !MYQUESTIONS.length){ toast("没有需要并入的内容"); return; }
  SYNC.busy = "import"; renderSync();
  api("POST", "/api/import", {notes:MYNOTES, questions:MYQUESTIONS}).then(function(r){
    SYNC.busy = "";
    if(!r.ok){ toast("并入失败：" + ((r.data && r.data.error) || "本地服务没响应")); renderSync(); return; }
    const nid = new Set(r.data.note_ids || []), qid = new Set(r.data.question_ids || []);
    MYNOTES = MYNOTES.filter(function(n){ return !nid.has(n.id); });
    MYQUESTIONS = MYQUESTIONS.filter(function(q){ return !qid.has(q.id); });
    store.set("rb_mynotes", MYNOTES); store.set("rb_myq", MYQUESTIONS);
    SYNC.msg = "已并入 " + nid.size + " 条笔记、" + qid.size + " 个问题，正在重新载入…";
    renderSync();
    setTimeout(function(){ location.reload(); }, 900);
  });
}

/* ---- 渲染 ---- */
const STEP_IC = {pending:"○", done:"✓", skipped:"–", error:"✕"};
function renderSync(){
  const el = document.getElementById("syncBody"); if(!el) return;
  const st = SYNC.st || {}, job = SYNC.job, running = job && job.status === "running";
  let h = '<div class="sd-head"><h3>更新与导入</h3>';
  const lu = st.last_update && st.last_update.at;
  h += '<span class="sd-sub">' + (lu ? "上次更新 " + ago(lu) : "") + '</span>';
  h += '<button class="sd-x" data-sact="close" title="关闭（Esc）">✕</button></div>';

  if(SYNC.conn === "connecting" && !SYNC.st){
    h += '<div class="sd-card"><span class="sd-spin"></span>&nbsp; 正在连接本地服务…</div>';
    el.innerHTML = h; return;
  }
  if(SYNC.conn !== "online"){
    h += '<div class="sd-card sd-off"><h4>本地服务没有开启</h4>' +
      '<div style="font-size:13.5px">检索台不开服务也能用。想在页面里重建数据、自动备份你的收藏和批注，需要在你电脑上开一个小服务（只监听本机，不上传任何东西）。</div>' +
      '<ol><li>打开终端，进入日知的文件夹，运行 <code>python3 -m rizhi</code>（Windows 上是 <code>py -m rizhi</code>）</li>' +
      '<li>或者双击文件夹里的 <b>start-mac.command</b> / <b>start-windows.bat</b> / <b>start-linux.sh</b></li>' +
      '<li>它会重新打开这个页面，左下角的小圆点变绿就连上了</li></ol>' +
      '<div style="margin-top:12px"><button class="minibtn" data-sact="retry">我已经开了，重新连接</button></div></div>';
    h += importCard(false);
    el.innerHTML = h; return;
  }

  // 笔记文件夹
  h += '<div class="sd-card"><h4>笔记文件夹' + (st.sample ? '<span class="sd-tag">示例数据</span>' : '') + '</h4>' +
    '<div class="sd-path">' + escapeHtml(st.vault || "") + (st.vault_ok === false ? ' <b style="color:var(--accent)">（找不到这个文件夹）</b>' : '') + '</div>';
  if(!running){
    h += '<button class="sd-go" data-sact="localonly" ' + (SYNC.busy === "update" ? "disabled" : "") + '>' +
      (SYNC.busy === "update" && !SYNC.fetching ? '<span class="sd-spin" style="border-top-color:#fff"></span>' : "重新读取笔记并重建") + '</button>';
  }
  h += '<div class="sd-note">' + (st.sample
    ? '现在显示的是示例数据。换成你自己的笔记：在终端运行 <code>python3 -m rizhi use 你的笔记文件夹</code>。'
    : '文件夹里新增或改了笔记以后，点上面的按钮。换文件夹：<code>python3 -m rizhi use 新文件夹</code>。') + '</div>';
  h += '</div>';

  // 微信读书（实验性）
  h += '<div class="sd-card"><h4>微信读书同步<span class="sd-tag">实验性</span></h4>';
  if(!store.get("rb_weread_ok", false)){
    h += '<div class="sd-note" style="margin-top:0">扫码登录微信读书后，可以把新划线直接拉进笔记文件夹，不用经过 Obsidian。</div>' +
      '<div class="sd-risk">用的是微信读书网页版和它给 AI 工具开放的接口，都不是公开承诺长期稳定的接口：随时可能改版失效，也不能排除账号受限的可能。登录信息只保存在你这台电脑上。本项目与微信读书、腾讯无关。</div>' +
      '<button class="sd-go ghost" data-sact="weread-ok">我了解风险，启用</button>';
  } else if(st.sample){
    h += '<div class="sd-note" style="margin-top:0">同步下来的笔记要存进你自己的笔记文件夹。先在终端运行 <code>python3 -m rizhi use 一个文件夹</code>（可以是空文件夹），再回来登录。</div>';
  } else {
    if(st.logged_in && !SYNC.login){
      const u = st.user || {};
      h += '<div class="sd-row"><div class="sd-avatar" style="' + (u.avatar ? 'background-image:url(' + escapeHtml(u.avatar) + ')' : '') + '">' + (u.avatar ? "" : "读") + '</div>' +
        '<div><div class="sd-name">' + escapeHtml(u.name || "已登录") + '</div><div class="sd-meta">已登录' +
        (st.last_sync ? ' · 上次拉取 ' + ago(st.last_sync) : '') + '</div></div>' +
        '<span class="spacer" style="flex:1"></span><button class="sd-link" data-sact="logout">退出</button></div>';
      if(!running){
        h += '<div style="margin-top:14px"><button class="sd-go" data-sact="update" ' + (SYNC.busy === "update" ? "disabled" : "") + '>' +
          (SYNC.busy === "update" && SYNC.fetching ? '<span class="sd-spin" style="border-top-color:#fff"></span>' : "拉取新划线并重建") + '</button></div>' +
          '<div style="margin-top:10px"><button class="sd-go ghost" data-sact="time-only" '+(SYNC.busy?"disabled":"")+'>只核对阅读时长</button></div>'+
          '<div class="sd-note">逐本查询已导入书籍的累计时长，可能需要几分钟。不会覆盖原始笔记。</div>'+
          '<div class="sd-opts"><label><input type="checkbox" data-sact="full" ' + (SYNC.full ? "checked" : "") + '> 全部重新拉取（慢，一般不用）</label></div>';
      }
    } else {
      h += loginBlock(st);
    }
    h += '<div class="sd-note"><button class="sd-link" data-sact="weread-off">不用这个功能了</button></div>';
  }
  h += '</div>';

  if(job) h += '<div class="sd-card"><h4>' + (running ? "正在更新" : "上一次更新") + '</h4>' + jobBlock(job) + '</div>';

  h += importCard(true);
  el.innerHTML = h;
  drawQR();
}
function loginBlock(st){
  const L = SYNC.login;
  if(!L){
    return (st.expired ? '<div class="sd-err" style="margin-bottom:10px">登录已过期，重新扫一下就好。</div>' : '') +
      '<div class="sd-note" style="margin:0 0 12px">用手机微信扫码登录后，就能一键把新划线拉进来。登录信息只保存在这台电脑上。</div>' +
      '<button class="sd-go ghost" data-sact="login">显示登录二维码</button>';
  }
  if(L.state === "loading") return '<div class="sd-qr"><div class="sd-qrbox"><div class="sd-qrover"><span class="sd-spin"></span></div></div></div>';
  if(L.state === "error") return '<div class="sd-err">拿不到二维码：' + escapeHtml(L.err || "") + '</div><div style="margin-top:10px"><button class="minibtn" data-sact="login">重试</button></div>';
  if(L.state === "need_otp"){
    return '<div class="sd-qr"><div class="sd-qrhint">手机上显示了一个 <b>4 位验证码</b>，输在这里：</div>' +
      '<div class="sd-otp">' + [0,1,2,3].map(function(i){ return '<input inputmode="numeric" maxlength="1" data-otp="'+i+'">'; }).join("") + '</div>' +
      (L.otpErr ? '<div class="sd-err">' + escapeHtml(L.otpErr) + '</div>' : '') +
      '<button class="sd-link" data-sact="login-cancel">取消</button></div>';
  }
  const expired = L.state === "expired";
  return '<div class="sd-qr"><div class="sd-qrbox"><canvas id="sdQR"></canvas>' +
    (expired ? '<div class="sd-qrover" data-sact="login">二维码已过期<b>点击刷新</b></div>' : '') + '</div>' +
    '<div class="sd-qrhint">打开手机<b>微信</b>扫一扫，在手机上点「确认登录」' +
    '<small>扫完这里会自动继续，不用点任何东西</small></div>' +
    '<button class="sd-link" data-sact="login-cancel">取消</button></div>';
}
function jobBlock(job){
  let h = '<ul class="sd-steps">';
  job.steps.forEach(function(s){
    const ic = s.status === "running" ? '<span class="sd-spin"></span>' : (STEP_IC[s.status] || "○");
    h += '<li class="' + s.status + '"><span class="ic">' + ic + '</span><span>' + escapeHtml(s.label) +
      (s.detail ? '<span class="dt">' + escapeHtml(s.detail) + '</span>' : '');
    if(s.key === "fetch" && s.status === "running" && job.progress && job.progress.total){
      h += '<div class="sd-bar"><i style="width:' + Math.round(100*job.progress.done/job.progress.total) + '%"></i></div>';
    }
    h += '</span></li>';
  });
  h += '</ul>';
  if(job.status==="done" && job.kind==="times"){
    h += '<div class="sd-done">'+escapeHtml(job.summary.timeMessage)+'<button class="sd-go" data-sact="reload">载入新数据</button></div>';
  } else if(job.status === "done"){
    const sm = job.summary || {}, f = sm.fetch || {};
    const upd = (f.updated || []);
    const head = sm.entries_added ? "新增 " + sm.entries_added + " 条划线" : (sm.entries_removed ? "" : "已是最新");
    h += '<div class="sd-done"><b>' + (head || "少了 " + sm.entries_removed + " 条划线") + '</b>' +
      (sm.entries_added && sm.entries_removed ? '<div class="sd-meta">另有 ' + sm.entries_removed + ' 条不见了（多半是在微信读书里删掉或改过的划线）</div>' : '') +
      ((f.failed || []).length ? '<div class="sd-meta">' + f.failed.length + ' 本书这次没拉到划线，本地文件没动，展开日志能看到书名</div>' : '') +
      '<div class="sd-meta">现在一共 ' + (sm.entries_total || 0).toLocaleString() + ' 条 · ' + ago(job.finished) + '完成</div>';
    if(upd.length) h += '<ul>' + upd.slice(0,8).map(function(t){ return '<li>《' + escapeHtml(t) + '》</li>'; }).join("") +
      (upd.length > 8 ? '<li>…等 ' + upd.length + ' 本</li>' : '') + '</ul>';
    h += '<div style="margin-top:12px"><button class="sd-go" data-sact="reload">载入新数据</button></div></div>';
  } else if(job.status === "error"){
    h += '<div class="sd-done" style="background:var(--tag-bg)"><b>' + (job.error === "login" ? "登录过期了" : "没有完成") + '</b>' +
      '<div class="sd-meta">' + (job.error === "login" ? "在上面重新扫码后再试一次。" : "之前的数据没有被覆盖，可以展开日志看看原因。") + '</div></div>';
  }
  if(job.log && job.log.length){
    h += '<details' + (job.status === "error" && job.error !== "login" ? " open" : "") + '><summary>运行日志</summary><pre>' + escapeHtml(job.log.join("\n")) + '</pre></details>';
  }
  return h;
}
function importCard(online){
  const nN = MYNOTES.length, nQ = MYQUESTIONS.length;
  let h = '<div class="sd-card"><h4>并入我的笔记</h4>';
  h += '<div class="sd-imp"><div><b>' + nN + '</b><span>条笔记</span></div><div><b>' + nQ + '</b><span>个问题</span></div></div>';
  if(SYNC.msg){ h += '<div class="sd-meta">' + escapeHtml(SYNC.msg) + '</div></div>'; return h; }
  if(!nN && !nQ){
    h += '<div class="sd-note" style="margin-top:0">浏览器里写的笔记和问题都已经存进正式数据了 ✓</div></div>';
    return h;
  }
  h += '<div class="sd-note" style="margin-top:0">这些目前只存在这台电脑的浏览器里。并入后会写进数据文件夹（<code>data/</code>），换浏览器、清缓存都不会丢。</div>';
  h += online
    ? '<div style="margin-top:12px"><button class="sd-go ghost" data-sact="import" ' + (SYNC.busy === "import" ? "disabled" : "") + '>' +
      (SYNC.busy === "import" ? '<span class="sd-spin"></span>' : "一键并入") + '</button></div>'
    : '<div class="sd-note">开启本地服务后可一键并入；也可以在「我的笔记」「我的问题」页签里导出 JSON。</div>';
  return h + '</div>';
}
(function(){
  const drawer = document.getElementById("syncDrawer");
  document.getElementById("syncBtn").addEventListener("click", openSync);
  document.getElementById("syncMask").addEventListener("click", closeSync);
  document.addEventListener("keydown", function(ev){ if(ev.key === "Escape" && SYNC.open) closeSync(); });
  drawer.addEventListener("click", function(ev){
    const t = ev.target.closest("[data-sact]"); if(!t) return;
    const a = t.dataset.sact;
    if(a === "close") closeSync();
    else if(a === "retry"){ SYNC.st = null; renderSync(); bridgeConnect(true).then(function(){ return refreshStatus(true); }).then(renderSync); }
    else if(a === "login") loginStart();
    else if(a === "login-cancel"){ SYNC.login = null; renderSync(); }
    else if(a === "logout"){ api("POST", "/api/logout").then(function(){ toast("已退出微信读书"); refreshStatus(false); }); }
    else if(a === "time-only"){ SYNC.fetching=true;startUpdate(true,true); }
    else if(a === "update"){ SYNC.fetching = true; startUpdate(true); }
    else if(a === "localonly"){ SYNC.fetching = false; startUpdate(false); }
    else if(a === "weread-ok"){ store.set("rb_weread_ok", true); renderSync(); }
    else if(a === "weread-off"){ store.set("rb_weread_ok", false); if(SYNC.st && SYNC.st.logged_in) api("POST", "/api/logout").then(function(){ refreshStatus(false); }); renderSync(); }
    else if(a === "reload") location.reload();
    else if(a === "import") importLocal();
  });
  drawer.addEventListener("change", function(ev){
    if(ev.target.dataset.sact === "full") SYNC.full = ev.target.checked;
  });
  drawer.addEventListener("input", function(ev){
    const t = ev.target; if(t.dataset.otp === undefined) return;
    t.value = t.value.replace(/\D/g, "").slice(-1);
    const all = Array.from(drawer.querySelectorAll(".sd-otp input"));
    if(t.value && all[+t.dataset.otp + 1]) all[+t.dataset.otp + 1].focus();
    const code = all.map(function(i){ return i.value; }).join("");
    if(code.length === 4 && SYNC.login){
      SYNC.login.otp = code; SYNC.login.otpErr = ""; SYNC.login.state = "waiting";
      renderSync(); loginPoll();
    }
  });
  drawer.addEventListener("keydown", function(ev){
    const t = ev.target; if(t.dataset.otp === undefined || ev.key !== "Backspace" || t.value) return;
    const prev = drawer.querySelectorAll(".sd-otp input")[+t.dataset.otp - 1]; if(prev){ prev.focus(); prev.value = ""; }
  });
  // 打开页面时悄悄看一眼服务在不在，只用来点亮右上角的小圆点
  setTimeout(function(){ bridgeConnect().then(function(ok){ if(ok) refreshStatus(false); else syncDot(); }); }, 700);
})();
