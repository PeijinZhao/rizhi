
/* 回声 · 页面
   输入一个主题，把跨书、跨年份的相关划线收齐，找出反复出现的意思，再写下「我现在怎么看」。
   计算全部交给 EchoCore；这里只管界面和存取。
   存取和思维空间一样：先暂存在浏览器，本地服务连上后补存。「我现在怎么看」只追加，不覆盖。 */
const EchoPage = (() => {
  const CACHE = "rizhi_echo_v1";
  const STARTERS = ["爱情", "孤独", "死亡", "自由", "时间", "勇气", "金钱", "幸福", "痛苦", "命运", "记忆", "意义"];
  const MONTH = 30 * 24 * 3600 * 1000;
  const cached = store.get(CACHE, null) || {};
  const S = {
    rev: cached.rev || 0,
    themes: Array.isArray(cached.themes) ? cached.themes : [],
    reflections: Array.isArray(cached.reflections) ? cached.reflections : [],
    pendingThemes: !!cached.pendingThemes,
    pendingRefl: Array.isArray(cached.pendingRefl) ? cached.pendingRefl : [],
  };
  let status = "正在连接…", loaded = false, tried = false, timer = 0, conflict = false;
  let ui = {name: "", month: null, open: new Set(), target: "", replaces: null, draft: "", loose: 50, filter: ""};
  let last = null;      // 最近一次计算结果，供按钮使用
  let ai = {name: "", busy: false, msg: "", groups: []};   // 按意思归组的建议，只在这次打开页面期间保留

  /* ---------- 工具 ---------- */
  const rid = (p, n) => p + Array.from(crypto.getRandomValues(new Uint8Array(n)), x => "abcdefghijklmnopqrstuvwxyz0123456789"[x % 36]).join("");
  const today = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const ymd = iso => { const d = new Date(iso); return isNaN(d) ? String(iso).slice(0, 10) : d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const cnMonth = m => +m.slice(0, 4) + " 年 " + +m.slice(5, 7) + " 月";
  const short = (t, n) => (t.length > n ? t.slice(0, n) + "……" : t);
  const theme = name => S.themes.find(t => t.name === name);
  const btn = (act, text, extra = "") => '<button type="button" class="echo-link" data-echo="' + act + '" ' + extra + ">" + text + "</button>";

  function entries() {
    const out = [];
    for (let i = 0; i < BASE_N; i++) {
      const e = ENTRIES[i];
      if (e.b < REAL_BOOKS) out.push({id: e.id, text: e.text, b: e.b, ts: e.ts, th: e.th, note: annoOf(e.id)});
    }
    return out;
  }
  // 二字片段 idf 余弦，和「相似的句子」用的是同一套
  function sim(a, b) {
    const x = grams(a), y = grams(b);
    const small = x.m.size < y.m.size ? x.m : y.m, big = small === x.m ? y.m : x.m;
    let dot = 0;
    small.forEach((v, k) => { if (big.has(k)) dot += v * v; });
    return dot ? dot / (x.norm * y.norm) : 0;
  }

  /* ---------- 「我现在怎么看」的修改链 ---------- */
  function chains(name) {
    const mine = S.reflections.filter(r => r.theme === name);
    const replaced = new Set(mine.map(r => r.replaces).filter(Boolean));
    const byId = new Map(mine.map(r => [r.id, r]));
    return mine.filter(r => !replaced.has(r.id) && r.body.trim()).map(r => {
      const older = [];
      for (let p = byId.get(r.replaces); p; p = byId.get(p.replaces)) older.push(p);
      return {r, older, first: older.length ? older[older.length - 1].created : r.created};
    }).sort((a, b) => (a.r.created < b.r.created ? 1 : -1));
  }

  /* ---------- 存取 ---------- */
  function cache() {
    store.set(CACHE, {rev: S.rev, themes: S.themes, reflections: S.reflections,
      pendingThemes: S.pendingThemes, pendingRefl: S.pendingRefl});
  }
  function report(t) {
    status = t;
    const el = document.getElementById("echoStatus");
    if (el) el.textContent = t;
  }
  function saveThemes() {
    S.pendingThemes = true;
    cache();
    clearTimeout(timer);
    timer = setTimeout(flush, 600);
  }
  async function connect() {
    const r = await api("GET", "/api/echo");
    if (!r.ok) { report(S.pendingThemes || S.pendingRefl.length ? "已暂存在浏览器，本地服务连上后会自动保存。" : "没连上本机服务，先存在这个浏览器里"); return; }
    const known = new Set(r.data.reflections.map(x => x.id));
    S.reflections = r.data.reflections.concat(S.pendingRefl.filter(x => !known.has(x.id)));
    if (!S.pendingThemes) { S.rev = r.data.rev; S.themes = r.data.themes; }
    else if (S.rev !== r.data.rev) { conflict = true; askConflict(r.data); }
    loaded = true;
    cache();
    await flush();
    if (curTab === "echo") render(ui.name, true);
  }
  async function flush() {
    if (S.pendingRefl.length) {
      const r = await api("POST", "/api/echo/reflections", {items: S.pendingRefl.slice(0, 200)});
      if (r.ok) {
        const done = new Set(r.data.ids);
        S.pendingRefl = S.pendingRefl.filter(x => !done.has(x.id));
      } else if (r.status === 400) {
        report("有一条记录没存进去：" + (r.data.error || "格式不对"));
        return;
      }
    }
    if (S.pendingThemes && !conflict) {
      const r = await api("POST", "/api/echo/themes", {rev: S.rev, themes: S.themes});
      if (r.ok) { S.rev = r.data.rev; S.pendingThemes = false; }
      else if (r.status === 409) { conflict = true; const fresh = await api("GET", "/api/echo"); if (fresh.ok) askConflict(fresh.data); }
      else if (r.status === 400) { report("主题设置没存进去：" + (r.data.error || "格式不对")); return; }
    }
    cache();
    if (conflict) report("版本冲突 · 请处理");
    else if (S.pendingThemes || S.pendingRefl.length) report("已暂存在浏览器，本地服务连上后会自动保存。");
    else report("已保存至本机");
  }
  function askConflict(server) {
    const box = openModal("另一个窗口改过回声的主题",
      '<p class="echo-note">这台电脑上另一个打开着的日知页面也改过主题设置。要保留哪一边？「我现在怎么看」两边都会留着，不受影响。</p>' +
      '<div class="echo-actions"><button class="minibtn primary" data-pick="mine">用我这边的</button><button class="minibtn" data-pick="theirs">用那边的</button></div>');
    (box || document).querySelectorAll("[data-pick]").forEach(b => b.onclick = () => {
      if (b.dataset.pick === "mine") S.rev = server.rev;
      else { S.rev = server.rev; S.themes = server.themes; S.pendingThemes = false; }
      conflict = false;
      closeModal();
      cache();
      flush().then(() => curTab === "echo" && render(ui.name, true));
    });
  }
  // 有没存进去的内容，或者正在看回声却还没连上本地服务：每 20 秒试一次
  setInterval(() => {
    const pending = S.pendingThemes || S.pendingRefl.length;
    if (document.hidden || (!pending && (loaded || curTab !== "echo"))) return;
    bridgeConnect(true).then(ok => ok && (loaded ? flush() : connect()));
  }, 20000);

  function ask(title, html, onOk, okText = "确定") {
    const box = openModal(title, html + '<div class="echo-actions"><button class="minibtn primary" data-ok>' + okText +
      '</button><button class="minibtn" data-act="modal-close">取消</button></div>');
    const input = box.querySelector("input");
    const ok = () => { const v = input ? input.value : ""; closeModal(); onOk(v); };
    box.querySelector("[data-ok]").onclick = ok;
    if (input) {
      input.focus();
      input.select();
      input.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); ok(); } };
    }
  }

  /* ---------- 主题设置的修改 ---------- */
  function ensure(name) {
    let t = theme(name);
    if (!t) {
      t = {name, terms: [name], exclude_terms: [], excluded: [], motifs: [], opened: []};
      S.themes.unshift(t);
    }
    if (!t.opened.includes(today())) { t.opened.push(today()); saveThemes(); }
    return t;
  }
  function addReflection(body) {
    const t = theme(ui.name);
    const motif = ui.target && t.motifs.find(m => m.id === ui.target);
    const r = {id: rid("r", 16), theme: ui.name, motif: motif ? motif.id : "", body: body.trim(),
      refs: motif ? motif.ids.slice(0, 50) : [], replaces: ui.replaces, created: new Date().toISOString()};
    S.reflections.push(r);
    S.pendingRefl.push(r);
    cache();
    flush();
  }
  function confirmGroup(key, extra) {
    // 把自动分出的组（或一条散落的划线）变成你确认过的母题
    const t = theme(ui.name);
    const auto = last.auto.find(g => g.key === key);
    if (!auto) return t.motifs.find(m => m.id === key);
    const m = {id: rid("m", 8), label: auto.label, ids: auto.items.map(h => h.e.id), source: "lexical"};
    Object.assign(m, extra || {});
    t.motifs.push(m);
    return m;
  }
  function detach(t, id) {
    for (const m of t.motifs) if (m.ids.includes(id)) { m.ids = m.ids.filter(x => x !== id); m.source = "manual"; }
    t.motifs = t.motifs.filter(m => m.ids.length);
  }
  function moveTo(id, key) {
    // 先找到目标组，再从别的组里拿出来；放回它本来所在的组什么也不做
    const t = theme(ui.name);
    let m;
    if (key === "new") m = {id: rid("m", 8), label: "新的一组", ids: [], source: "manual"};
    else {
      m = confirmGroup(key);
      if (!m) return;
      if (m.ids.includes(id)) return render(ui.name, true);
    }
    for (const o of t.motifs) if (o !== m && o.ids.includes(id)) { o.ids = o.ids.filter(x => x !== id); o.source = "manual"; }
    t.motifs = t.motifs.filter(o => o === m || o.ids.length);
    if (key === "new") t.motifs.push(m);
    m.ids.push(id);
    m.source = "manual";
    saveThemes();
    render(ui.name, true);
  }

  /* ---------- 画面 ---------- */
  function render(arg, keep) {
    if (!tried) { tried = true; connect(); }
    const name = (arg || "").trim();
    if (!keep || name !== ui.name) ui = {name, month: null, open: new Set(), target: "", replaces: null, draft: "", loose: 50, filter: ""};
    if (!name) return renderIndex();
    renderTheme(ensure(name));
  }

  function renderIndex() {
    const all = entries();
    const counts = STARTERS.map(s => [s, EchoCore.collect(all, {name: s}).length]).filter(x => x[1]).sort((a, b) => b[1] - a[1]);
    let h = '<div class="ph"><h1>回声</h1></div>' +
      '<p class="intro-lead">输入一个主题，看看这些年你反复在划什么。</p>' +
      '<form class="echo-start" id="echoStart"><input id="echoQ" maxlength="40" autocomplete="off" placeholder="比如：爱情、孤独、自由" aria-label="主题">' +
      '<button class="minibtn primary">开始</button></form>';
    if (S.themes.length) {
      h += '<section class="sec"><h2>你的主题</h2><div class="echo-themes">' + S.themes.map(t => {
        const n = EchoCore.collect(all, t).length, said = chains(t.name).length;
        const seen = t.opened.length ? t.opened[t.opened.length - 1] : "";
        return '<button data-go="echo/' + esc(encodeURIComponent(t.name)) + '"><b>' + esc(t.name) + '</b><small>' + n + ' 条划线 · ' +
          (said ? said + ' 句我现在怎么看' : '还没写过') + (seen ? ' · 上次打开 ' + seen : '') + '</small></button>';
      }).join("") + '</div></section>';
    }
    if (counts.length) {
      h += '<section class="sec"><h2>可以从这些开始</h2><div class="chips">' + counts.map(([s, n]) =>
        '<button class="chip" data-go="echo/' + encodeURIComponent(s) + '">' + s + '<small>' + n + '</small></button>').join("") + '</div></section>';
    }
    view.innerHTML = h;
    document.getElementById("echoStart").onsubmit = ev => {
      ev.preventDefault();
      const q = document.getElementById("echoQ").value.trim();
      if (q) navigate("#echo/" + encodeURIComponent(q));
    };
  }

  function chart(series) {
    if (!series.length) return "";
    let bars = series;
    if (innerWidth < 600 && series.length > 36) {
      bars = [];
      for (const m of series) {
        const q = m.month.slice(0, 5) + "Q" + (Math.floor((+m.month.slice(5, 7) - 1) / 3) + 1);
        const b = bars[bars.length - 1];
        if (b && b.label === q) { b.n += m.n; b.total += m.total; b.months.push(m.month); }
        else bars.push({label: q, n: m.n, total: m.total, months: [m.month]});
      }
      bars.forEach(b => b.share = b.total ? b.n / b.total : 0);
    } else bars = series.map(m => ({label: m.month, n: m.n, total: m.total, share: m.share, months: [m.month]}));
    const W = 720, H = innerWidth < 600 ? 96 : 120, top = 8, base = H - 18, w = W / bars.length;
    const maxN = Math.max(1, ...bars.map(b => b.n)), maxS = Math.max(0.0001, ...bars.map(b => b.share));
    const y = (v, max) => base - (base - top) * v / max;
    let svg = '<svg class="echo-chart" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="每月划线条数和占比">';
    bars.forEach((b, i) => {
      const on = ui.month && b.months.some(m => ui.month.includes(m));
      const label = (b.months.length > 1 ? b.label.replace("Q", " 年第 ") + " 季度" : cnMonth(b.label)) + "：" + b.n + " 条，占当月 " + (b.share * 100).toFixed(1) + "%";
      svg += '<g data-echo="month" data-months="' + b.months.join(",") + '"><title>' + label + '</title>' +
        '<rect class="hit" x="' + (i * w).toFixed(1) + '" y="0" width="' + w.toFixed(1) + '" height="' + base + '"></rect>' +
        (b.n ? '<rect class="bar' + (on ? " on" : "") + '" x="' + (i * w + w * 0.15).toFixed(1) + '" y="' + y(b.n, maxN).toFixed(1) +
          '" width="' + Math.max(1, w * 0.7).toFixed(1) + '" height="' + (base - y(b.n, maxN)).toFixed(1) + '"></rect>' : '') + '</g>';
      if (b.months[0].endsWith("-01") || (b.months.length > 1 && b.label.endsWith("Q1")) || i === 0)
        svg += '<text x="' + (i * w + 1).toFixed(1) + '" y="' + (H - 4) + '">' + b.label.slice(0, 4) + '</text>';
    });
    svg += '<path class="share" d="' + bars.map((b, i) => (i ? "L" : "M") + (i * w + w / 2).toFixed(1) + " " + y(b.share, maxS).toFixed(1)).join("") + '"></path>';
    svg += '<line x1="0" x2="' + W + '" y1="' + base + '" y2="' + base + '"></line></svg>';
    return '<div class="echo-chartwrap">' + svg + '<p class="echo-legend"><i class="lg-bar"></i>每月条数　<i class="lg-line"></i>占当月全部划线的比例</p></div>';
  }

  function quote(h, groups) {
    const b = BOOKS[h.e.b];
    return '<div class="echo-q" draggable="true" data-eid="' + esc(h.e.id) + '"><p>' + esc(short(h.e.text, 140)) + '</p>' +
      '<small><button class="echo-link" data-act="book" data-b="' + h.e.b + '">《' + esc(b.t) + '》</button>' + (h.e.ts ? ' ' + h.e.ts.slice(0, 7) : '') +
      (groups ? '　' + btn("move", "归到…") + btn("drop", "不相关") : '') + '</small></div>';
  }

  function motifCard(g) {
    const open = ui.open.has(g.key), items = open ? g.items : pick3(g.items);
    const d = g.info, mark = d.echo ? "◆" : "◇", kind = d.echo ? "回声" : "同一时期";
    return '<article class="echo-motif' + (d.echo ? " echo" : "") + (g.mine ? " mine" : "") + '" data-key="' + esc(g.key) + '">' +
      '<header><span class="mk" aria-hidden="true">' + mark + '</span><b>' + esc(g.label) + '</b><small>' + kind + ' · ' + d.books + ' 本书' +
      (d.first ? ' · ' + d.first.slice(0, 7) + ' → ' + d.last.slice(0, 7) : '') + (g.mine ? ' · 已确认' : '') + '</small></header>' +
      items.map(h => quote(h, true)).join("") +
      '<footer>' + (g.items.length > 3 ? btn("expand", open ? "收起" : "展开全部 " + g.items.length + " 条") : '') +
      (g.mine ? '' : btn("keep", "确认这一组")) + btn("rename", "改名") + btn("merge", "合并") +
      (g.mine ? btn("split", "拆掉") : '') + btn("write", "写一句") + '</footer></article>';
  }
  function pick3(items) {
    if (items.length <= 3) return items;
    return [items[0], items[Math.floor(items.length / 2)], items[items.length - 1]];
  }

  function compute(t) {
    const all = entries();
    const hits = EchoCore.collect(all, t);
    const series = EchoCore.monthly(hits, all);
    const share = new Map(series.map(m => [m.month, m.share]));
    const byId = new Map(hits.map(h => [h.e.id, h]));
    const confirmed = t.motifs.map(m => ({key: m.id, mine: true, label: m.label, m,
      items: m.ids.map(id => byId.get(id)).filter(Boolean)})).filter(g => g.items.length);
    const res = EchoCore.motifs(hits, sim, {confirmed: t.motifs, share});
    const terms = t.terms.length ? t.terms : [t.name];
    const auto = res.groups.map(items => {
      const info = EchoCore.describe(items, idf, terms);
      return {key: "auto:" + items[0].e.id, mine: false, label: info.label, items, info};
    }).sort((a, b) => b.info.score - a.info.score);
    confirmed.forEach(g => g.info = EchoCore.describe(g.items, idf, terms));
    const books = new Set(hits.map(h => h.e.b)).size;
    return {hits, series, confirmed, auto, loose: res.loose, truncated: res.truncated, books,
      own: EchoCore.ownWords(hits), suggest: EchoCore.suggestTerms(hits, idf, t)};
  }

  function renderTheme(t) {
    const c = last = compute(t);
    const dated = c.hits.filter(h => h.e.ts);
    const peak = EchoCore.peakMonth(c.series);
    let h = '<div class="echo-head"><h1>' + esc(t.name) + '</h1><span class="echo-status" id="echoStatus">' + esc(status) + '</span>' +
      '<span class="spacer"></span>' + (c.hits.length ? btn("export", "导出") + btn("space", "存进思维空间") : '') + btn("forget", "从列表移除") + '</div>';
    h += '<div class="echo-terms"><span class="lbl">主题词</span>' + t.terms.map(w => '<span class="echo-tag">' + esc(w) +
      '<button data-echo="untrm" data-w="' + esc(w) + '" aria-label="删除主题词 ' + esc(w) + '">×</button></span>').join("") +
      '<input id="echoAddTerm" maxlength="12" placeholder="+ 添加" aria-label="添加主题词">' +
      '<span class="lbl">排除</span>' + t.exclude_terms.map(w => '<span class="echo-tag ex">' + esc(w) +
      '<button data-echo="unex" data-w="' + esc(w) + '" aria-label="删除排除词 ' + esc(w) + '">×</button></span>').join("") +
      '<input id="echoAddEx" maxlength="12" placeholder="+ 排除" aria-label="添加排除词"></div>';
    if (c.suggest.length) h += '<div class="echo-suggest"><span class="lbl">建议</span>' + c.suggest.map(s =>
      '<button class="chip" data-echo="addterm" data-w="' + esc(s.term) + '" title="点一下加入主题词；右键加入排除词">' + esc(s.term) + '<small>' + s.n + '</small></button>').join("") + '</div>';
    if (!c.hits.length) {
      h += '<p class="echo-empty">书库里没有提到「' + esc(t.name) + '」的划线。换一个更常见的说法试试，比如用「孤独」代替「孤单」。</p>';
      view.innerHTML = h + reflectBox(t);
      return;
    }
    h += '<p class="echo-stats">' + c.hits.length + ' 条 · ' + c.books + ' 本书' +
      (dated.length ? ' · ' + dated[0].e.ts.slice(0, 7) + ' 至 ' + dated[dated.length - 1].e.ts.slice(0, 7) : '') +
      (peak && peak.share ? ' · 占比最高：' + cnMonth(peak.month) : '') + '</p>' + chart(c.series);
    let main = "";
    if (ui.month) {
      const list = c.hits.filter(x => ui.month.includes((x.e.ts || "").slice(0, 7)));
      main = '<div class="echo-monthbar">' + (ui.month.length > 1 ? ui.month[0] + ' 至 ' + ui.month[ui.month.length - 1] : cnMonth(ui.month[0])) +
        ' · ' + list.length + ' 条 ' + btn("month", "取消", 'data-months=""') + '</div>' + list.map(x => quote(x, true)).join("");
    } else {
      const groups = c.confirmed.concat(c.auto);
      main = aiBlock(c);
      main += groups.length ? groups.map(motifCard).join("") :
        '<p class="echo-empty">这些划线用词各不相同，暂时归不成组。可以手动归组，或点「按意思再分一次组」。</p>';
      if (c.truncated) main += '<p class="echo-note">命中太多，自动归组只看了占比最高的那些月份里的 600 条。</p>';
      if (c.loose.length) {
        const f = ui.filter.trim().toLowerCase();
        const list = f ? c.loose.filter(x => x.e.text.toLowerCase().includes(f) || BOOKS[x.e.b].t.toLowerCase().includes(f)) : c.loose;
        main += '<details class="echo-loose"' + (ui.looseOpen || f || !groups.length ? " open" : "") + '><summary>未归组 ' + c.loose.length +
          ' 条（可以拖进上面任一组，或点「归到…」）</summary>' +
          '<input id="echoFilter" class="echo-filter" type="search" placeholder="在这些划线里找：一个词或书名" aria-label="在未归组的划线里找" value="' + esc(ui.filter) + '">' +
          (f ? '<p class="echo-note">找到 ' + list.length + ' 条</p>' : '') +
          list.slice(0, ui.loose).map(x => quote(x, true)).join("") +
          (list.length > ui.loose ? '<div class="morewrap">' + btn("more", "再显示 50 条") + '</div>' : '') + '</details>';
      }
    }
    const side = '<h3>你写过的</h3>' + (c.own.length ? c.own.map(x => '<div class="echo-own"><small>' + (x.e.ts ? x.e.ts.slice(0, 10) : '') +
      ' 《' + esc(BOOKS[x.e.b].t) + '》</small><p class="src">' + esc(short(x.e.text, 60)) + '</p>' +
      (x.e.th ? '<p>' + esc(x.e.th) + '</p>' : '') + (x.e.note ? '<p>' + esc(x.e.note) + '</p>' : '') + '</div>').join("") :
      '<p class="echo-empty">这个主题下你还没写过想法。底下那个框，就是写第一句的地方。</p>');
    view.innerHTML = h + '<div class="echo-cols"><div class="echo-main">' + main + '</div><aside class="echo-side">' + side + '</aside></div>' + reflectBox(t);
  }

  /* ---------- 按意思再分一次组（可选） ---------- */
  function aiBlock(c) {
    if (!store.get("rb_apikey", "")) return "";
    const mine = ai.name === ui.name;
    let h = '<div class="echo-ai">' + (ai.busy && mine ? '<span class="echo-note"><span class="spin"></span>正在请 Claude 按意思分组…</span>' :
      btn("ai", "按意思再分一次组")) + (mine && ai.msg ? '<span class="echo-note">' + esc(ai.msg) + '</span>' : '') + '</div>';
    if (!mine) return h;
    const byId = new Map(c.hits.map(x => [x.e.id, x]));
    for (const [i, g] of ai.groups.entries()) {
      const items = g.ids.map(id => byId.get(id)).filter(Boolean);
      if (items.length < 2) continue;
      const d = EchoCore.describe(items, idf, theme(ui.name).terms);
      h += '<article class="echo-motif ai" data-ai="' + i + '"><header><span class="mk" aria-hidden="true">✦</span><b>' + esc(g.label) +
        '</b><small>建议 · ' + d.books + ' 本书' + (d.first ? ' · ' + d.first.slice(0, 7) + ' → ' + d.last.slice(0, 7) : '') + '</small></header>' +
        (g.why ? '<p class="echo-why">' + esc(g.why) + '</p>' : '') + pick3(items).map(x => quote(x, false)).join("") +
        '<footer>' + btn("aiok", "接受", 'data-i="' + i + '"') + btn("aino", "忽略", 'data-i="' + i + '"') +
        (items.length > 3 ? '<small class="echo-note">共 ' + items.length + ' 条</small>' : '') + '</footer></article>';
    }
    return h;
  }
  function runAI() {
    const t = theme(ui.name), key = store.get("rb_apikey", "");
    if (!key || !last || ai.busy) return;
    const lines = EchoCore.aiLines(last.hits, b => BOOKS[b].t, t.motifs, 300);
    if (lines.length < 2) { toast("至少要有 2 条划线才能分组"); return; }
    ask("按意思再分一次组", '<p class="echo-note">将把 ' + lines.length + ' 条划线原文发给 Anthropic，不包含你写的想法和批注。</p>', async () => {
      const name = ui.name;
      ai = {name, busy: true, msg: "", groups: []};
      render(name, true);
      let msg = "", groups = [];
      try {
        const resp = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-api-key": key,
            "anthropic-version": "2023-06-01",
            "anthropic-dangerous-direct-browser-access": "true"
          },
          body: JSON.stringify({model: AI_MODEL, max_tokens: 4000, messages: [{role: "user", content: EchoCore.aiPrompt(name, lines)}]})
        });
        const data = await resp.json();
        if (!resp.ok) msg = "请求失败：" + (data.error && data.error.message ? data.error.message : resp.status);
        else {
          const text = (data.content && data.content[0] && data.content[0].text) || "";
          const got = EchoCore.aiGroups(text, lines.map(x => x.id));
          if (!got) msg = "Claude 返回的格式不对，这次的结果没有采用。";
          else if (!got.length) msg = "Claude 没有找到意思相同的组。";
          else { groups = got; msg = "下面 " + got.length + " 组是建议，接受后才会变成你的母题。"; }
        }
      } catch (e) { msg = "没连上 Anthropic：" + e.message; }
      ai = {name, busy: false, msg, groups};
      if (curTab === "echo" && ui.name === name) render(name, true);
    }, "发送");
  }
  function acceptAI(i) {
    const g = ai.groups[i], t = theme(ui.name);
    if (!g) return;
    const ids = g.ids.filter(id => last.hits.some(x => x.e.id === id));
    ids.forEach(id => detach(t, id));
    t.motifs.push({id: rid("m", 8), label: g.label, ids, source: "ai"});
    ai.groups.splice(i, 1);
    if (!ai.groups.length) ai.msg = "";
    saveThemes();
  }

  /* ---------- 导出、存进思维空间 ---------- */
  function cite(x) { return {text: x.e.text, book: BOOKS[x.e.b].t, date: (x.e.ts || "").slice(0, 10)}; }
  function statsLine(c) {
    const dated = c.hits.filter(x => x.e.ts);
    return c.hits.length + " 条划线 · " + c.books + " 本书" + (dated.length ? " · " + dated[0].e.ts.slice(0, 7) + " 至 " + dated[dated.length - 1].e.ts.slice(0, 7) : "");
  }
  function exportMd() {
    const t = theme(ui.name), c = last;
    const label = id => { const m = t.motifs.find(x => x.id === id); return m ? m.label : ""; };
    const md = EchoCore.exportMarkdown({name: t.name, terms: t.terms, exclude: t.exclude_terms, stats: statsLine(c), date: today(),
      groups: c.confirmed.concat(c.auto).map(g => ({label: g.label, auto: !g.mine, books: g.info.books,
        first: g.info.first ? g.info.first.slice(0, 7) : "", last: g.info.last ? g.info.last.slice(0, 7) : "", items: g.items.map(cite)})),
      reflections: chains(t.name).map(x => ({created: x.r.created, body: x.r.body, motif: label(x.r.motif),
        older: x.older.map(o => ({created: o.created, body: o.body}))}))});
    copyText(md, "已复制为 Markdown");
  }
  function toSpace() {
    const t = theme(ui.name), c = last;
    const label = id => { const m = t.motifs.find(x => x.id === id); return m ? m.label : ""; };
    const motifs = c.confirmed.map(g => ({label: g.label, ids: g.items.map(x => x.e.id), books: g.info.books,
      first: g.info.first ? g.info.first.slice(0, 7) : "", last: g.info.last ? g.info.last.slice(0, 7) : ""}));
    const reflections = chains(t.name).map(x => ({created: x.r.created, body: x.r.body, motif: label(x.r.motif)}));
    if (!motifs.length && !reflections.length) {
      toast("先确认一组母题，或写一句「我现在怎么看」，再存进思维空间");
      return;
    }
    Studio.fromEcho({title: t.name, summary: "来自回声：" + statsLine(c) + "。主题词：" + t.terms.join("、") + "。", motifs, reflections});
  }

  function reflectBox(t) {
    const list = chains(t.name);
    const motif = ui.target && t.motifs.find(m => m.id === ui.target);
    const scoped = list.filter(x => (x.r.motif || "") === (motif ? motif.id : ""));
    const old = scoped.filter(x => Date.now() - new Date(x.first) >= MONTH).sort((a, b) => (a.first < b.first ? -1 : 1))[0];
    let h = '<section class="echo-reflect" id="echoReflect"><h2>我现在怎么看</h2>' +
      (motif ? '<p class="echo-target">针对：' + esc(motif.label) + ' ' + btn("target", "改成整个主题", 'data-key=""') + '</p>' : '') +
      (ui.replaces ? '<p class="echo-target">正在修改一条旧的记录，存下后旧的那条仍会保留在修改历史里。' + btn("cancel", "不改了") + '</p>' : '') +
      (old && !ui.replaces ? '<p class="echo-then">' + ymd(old.first) + ' 你写：「' + esc(short(old.r.body, 120)) + '」 现在还这么看吗？</p>' : '') +
      '<div class="echo-write"><textarea id="echoText" rows="3" maxlength="1000" placeholder="写一句，可以很短" aria-label="我现在怎么看">' + esc(ui.draft) + '</textarea>' +
      '<button class="minibtn primary" data-echo="save">存下</button></div>';
    if (list.length) h += '<ol class="echo-history">' + list.map(x => {
      const m = x.r.motif && t.motifs.find(mm => mm.id === x.r.motif);
      return '<li><small>' + ymd(x.r.created) + (m ? ' · ' + esc(m.label) : '') + '</small><p>' + esc(x.r.body) + '</p>' +
        (x.older.length ? '<details><summary>改过 ' + x.older.length + ' 次</summary>' + x.older.map(o => '<p class="old"><small>' + ymd(o.created) + '</small> ' + esc(o.body) + '</p>').join("") + '</details>' : '') +
        '<span>' + btn("edit", "修改", 'data-id="' + x.r.id + '"') + btn("withdraw", "撤回", 'data-id="' + x.r.id + '"') + '</span></li>';
    }).join("") + '</ol>';
    return h + '</section>';
  }

  function chooseGroup(title, exclude, onPick, allowNew) {
    const groups = last.confirmed.concat(last.auto).filter(g => g.key !== exclude);
    const box = openModal(title, '<div class="echo-pick">' + groups.map(g => '<button class="minibtn" data-key="' + esc(g.key) + '">' + esc(g.label) +
      '<small>' + g.items.length + ' 条</small></button>').join("") + (allowNew ? '<button class="minibtn" data-key="new">新建一组</button>' : '') +
      (groups.length || allowNew ? '' : '<p class="echo-note">还没有别的组。</p>') + '</div>');
    (box || document).querySelectorAll(".echo-pick [data-key]").forEach(b => b.onclick = () => { closeModal(); onPick(b.dataset.key); });
  }

  /* ---------- 交互 ---------- */
  function onClick(ev) {
    const el = ev.target.closest("[data-echo]");
    if (!el || curTab !== "echo") return;
    const t = theme(ui.name), act = el.dataset.echo;
    const card = el.closest("[data-key]"), key = card && card.dataset.key;
    const q = el.closest("[data-eid]"), eid = q && q.dataset.eid;
    ev.preventDefault();
    switch (act) {
      case "month": {
        const ms = el.dataset.months ? el.dataset.months.split(",") : null;
        ui.month = ms && ui.month && ui.month.join() === ms.join() ? null : ms;
        return render(ui.name, true);
      }
      case "addterm": if (!t.terms.includes(el.dataset.w)) t.terms.push(el.dataset.w); break;
      case "untrm": t.terms = t.terms.filter(w => w !== el.dataset.w); break;
      case "unex": t.exclude_terms = t.exclude_terms.filter(w => w !== el.dataset.w); break;
      case "drop": detach(t, eid); t.excluded.push(eid); toast("已剔除，这条不再出现在这个主题里"); break;
      case "move": return chooseGroup("归到哪一组", null, k => moveTo(eid, k), true);
      case "expand": ui.open.has(key) ? ui.open.delete(key) : ui.open.add(key); return render(ui.name, true);
      case "keep": confirmGroup(key); toast("已确认这一组"); break;
      case "rename": {
        const g = last.confirmed.concat(last.auto).find(x => x.key === key);
        return ask("给这一组起个名字", '<input class="echo-input" maxlength="40" aria-label="组名" value="' + esc(g ? g.label : "") + '">', v => {
          if (!v.trim()) return;
          const m = confirmGroup(key);
          m.label = v.trim().slice(0, 40);
          m.source = "manual";
          saveThemes();
          render(ui.name, true);
        }, "改名");
      }
      case "merge": return chooseGroup("和哪一组合并", key, k => {
        const a = confirmGroup(key), b = confirmGroup(k);
        for (const id of b.ids) if (!a.ids.includes(id)) a.ids.push(id);
        a.source = "manual";
        theme(ui.name).motifs = theme(ui.name).motifs.filter(m => m !== b);
        saveThemes();
        render(ui.name, true);
      }, false);
      case "split": t.motifs = t.motifs.filter(m => m.id !== key); break;
      case "write": {
        const m = confirmGroup(key);
        ui.target = m.id;
        saveThemes();
        render(ui.name, true);
        const ta = document.getElementById("echoText");
        if (ta) { ta.scrollIntoView({block: "center"}); ta.focus(); }
        return;
      }
      case "target": ui.target = ""; return render(ui.name, true);
      case "ai": return runAI();
      case "aiok": acceptAI(+el.dataset.i); toast("已接受，这一组成了你的母题"); break;
      case "aino": ai.groups.splice(+el.dataset.i, 1); if (!ai.groups.length) ai.msg = ""; return render(ui.name, true);
      case "export": return exportMd();
      case "space": return toSpace();
      case "more": ui.loose += 50; ui.looseOpen = true; return render(ui.name, true);
      case "forget":
        return ask("从列表移除", '<p class="echo-note">把「' + esc(ui.name) + '」从回声的主题列表里移除？写过的「我现在怎么看」不会被删除，重新打开这个主题时还在。</p>', () => {
          S.themes = S.themes.filter(x => x !== t);
          saveThemes();
          navigate("#echo");
        }, "移除");
      case "save": {
        const ta = document.getElementById("echoText"), body = ta ? ta.value.trim() : "";
        if (!body) { toast("先写一句"); return; }
        addReflection(body);
        ui.draft = "";
        ui.replaces = null;
        toast("已存下。过一阵子再来看，它会出现在这里。");
        return render(ui.name, true);
      }
      case "edit": {
        const r = S.reflections.find(x => x.id === el.dataset.id);
        ui.replaces = r.id;
        ui.target = r.motif || "";
        ui.draft = r.body;
        render(ui.name, true);
        const ta = document.getElementById("echoText");
        if (ta) { ta.focus(); ta.scrollIntoView({block: "center"}); }
        return;
      }
      case "cancel": ui.replaces = null; ui.draft = ""; return render(ui.name, true);
      case "withdraw": {
        const r = S.reflections.find(x => x.id === el.dataset.id);
        return ask("撤回这一条", '<p class="echo-note">它不会再显示，但会留在数据里。</p>', () => {
          const w = {id: rid("r", 16), theme: r.theme, motif: r.motif, body: "", refs: [], replaces: r.id, created: new Date().toISOString()};
          S.reflections.push(w);
          S.pendingRefl.push(w);
          cache();
          flush();
          render(ui.name, true);
        }, "撤回");
      }
      default: return;
    }
    saveThemes();
    render(ui.name, true);
  }

  function addWord(input, list) {
    const w = input.value.trim().slice(0, 12);
    if (!w) return;
    const t = theme(ui.name);
    if (!t[list].includes(w)) t[list].push(w);
    saveThemes();
    render(ui.name, true);
    const again = document.getElementById(input.id);
    if (again) again.focus();
  }

  view.addEventListener("click", onClick);
  view.addEventListener("keydown", ev => {
    if (curTab !== "echo") return;
    if (ev.key === "Enter" && (ev.target.id === "echoAddTerm" || ev.target.id === "echoAddEx")) {
      ev.preventDefault();
      addWord(ev.target, ev.target.id === "echoAddTerm" ? "terms" : "exclude_terms");
    }
    if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey) && ev.target.id === "echoText") {
      ev.preventDefault();
      document.querySelector('[data-echo="save"]').click();
    }
  });
  let filterTimer = 0;
  view.addEventListener("input", ev => {
    if (ev.target.id === "echoText") ui.draft = ev.target.value;
    if (ev.target.id === "echoFilter" && curTab === "echo") {
      ui.filter = ev.target.value;
      clearTimeout(filterTimer);
      filterTimer = setTimeout(() => {
        const y = scrollY;
        render(ui.name, true);
        scrollTo(0, y);
        const f = document.getElementById("echoFilter");
        if (f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); }
      }, 200);
    }
  });
  view.addEventListener("contextmenu", ev => {
    const el = ev.target.closest('[data-echo="addterm"]');
    if (!el || curTab !== "echo") return;
    ev.preventDefault();
    const t = theme(ui.name);
    if (!t.exclude_terms.includes(el.dataset.w)) t.exclude_terms.push(el.dataset.w);
    toast("已加入排除词：" + el.dataset.w);
    saveThemes();
    render(ui.name, true);
  });
  // 拖一条划线到某一组上，等于「归到…」
  view.addEventListener("dragstart", ev => {
    const q = ev.target.closest && ev.target.closest(".echo-q");
    if (!q || curTab !== "echo") return;
    ev.dataTransfer.setData("text/plain", q.dataset.eid);
  });
  view.addEventListener("dragover", ev => { if (curTab === "echo" && ev.target.closest(".echo-motif[data-key]")) ev.preventDefault(); });
  view.addEventListener("drop", ev => {
    const card = curTab === "echo" && ev.target.closest(".echo-motif[data-key]");
    if (!card) return;
    ev.preventDefault();
    const id = ev.dataTransfer.getData("text/plain");
    if (id && last && last.hits.some(h => h.e.id === id)) moveTo(id, card.dataset.key);
  });

  /* ---------- 首页入口 ---------- */
  function home() {
    const block = document.getElementById("rzResume");
    const sec = block && block.querySelector("section");
    if (!sec) return;
    let item = "";
    const due = S.themes.map(t => [t, chains(t.name)[0]]).filter(([, c]) => c && Date.now() - new Date(c.r.created) >= MONTH);
    if (due.length) {
      const [t, c] = due[0];
      item = '<button data-go="echo/' + esc(encodeURIComponent(t.name)) + '"><span>回声 · ' + esc(t.name) + '：上次你说「' + esc(short(c.r.body, 24)) +
        '」现在呢？</span><small>' + ymd(c.r.created) + '</small></button>';
    } else if (!S.themes.length) {
      item = '<button data-go="echo"><span>试试回声：看看你这些年反复在划什么</span><small>↗</small></button>';
    }
    if (item) sec.insertAdjacentHTML("beforeend", item);
  }

  return {render, home, flush};
})();
