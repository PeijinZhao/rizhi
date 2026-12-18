
/* 回声 · 计算核心
   纯函数：不碰页面，不读全局变量，需要的东西都从参数传进来，所以能单独在 Node 里测试。
   划线的形状：{id, text, b（书序号）, ts（时间）, th（读书时写的想法）, note（在日知里写的批注）} */
const EchoCore = (() => {
  const WORD = /^[\p{L}\p{N}]+$/u;          // 只要汉字、字母、数字组成的片段
  const STOP = /[的了是在我你他她它这那]/;     // 含这些字的片段太常见，不拿来建议或起名
  const FILLER = /[不也都就会个还又才很太再却但而]/;   // 建议近义词时再多挡掉这些虚字

  const norm = s => String(s || "").trim().toLowerCase();
  const uniq = a => [...new Set(a)];
  const when = h => h.e.ts || "9999";        // 没有时间的排到最后
  const byTime = (a, b) => (when(a) < when(b) ? -1 : when(a) > when(b) ? 1 : a.e.id < b.e.id ? -1 : 1);
  const monthOf = ts => /^\d{4}-\d{2}/.test(ts || "") ? ts.slice(0, 7) : "";

  function monthsBetween(a, b) {
    const [y1, m1] = a.slice(0, 7).split("-").map(Number);
    const [y2, m2] = b.slice(0, 7).split("-").map(Number);
    return (y2 - y1) * 12 + (m2 - m1);
  }

  function bigrams(text) {
    const t = norm(text), out = new Set();
    for (let i = 0; i + 2 <= t.length; i++) {
      const g = t.slice(i, i + 2);
      if (WORD.test(g) && !STOP.test(g)) out.add(g);
    }
    return out;
  }

  // 主题词和它沾边的片段（互相包含）不拿来建议、也不拿来起名
  const overlaps = (g, words) => words.some(w => w.includes(g) || g.includes(w));

  /* 1. 收集：先把排除词抹掉，再找主题词。这样「可爱」「爱好」不会因为含「爱」被收进来。 */
  function collect(entries, theme) {
    const terms = uniq((theme.terms && theme.terms.length ? theme.terms : [theme.name]).map(norm)).filter(Boolean);
    const excludes = uniq((theme.exclude_terms || []).map(norm)).filter(Boolean)
      .sort((a, b) => b.length - a.length);
    const skip = new Set(theme.excluded || []);
    const hits = [];
    for (const e of entries) {
      if (skip.has(e.id)) continue;
      let t = norm([e.text, e.th, e.note].filter(Boolean).join("\n"));
      for (const x of excludes) t = t.split(x).join(" ");
      const matched = terms.filter(w => t.includes(w));
      if (matched.length) hits.push({e, matched});
    }
    return hits.sort(byTime);
  }

  /* 2. 建议近义词：在命中的划线里比在全库里明显更常见的两字片段。
     idf(g) = ln(1 + N/(1+df))，所以 e^idf − 1 ≈ N/(1+df)，乘上命中里的占比就是「高出全库多少倍」。
     「一个」「自己」这种到处都有的词倍数接近 1，不会被建议。 */
  function suggestTerms(hits, idf, theme, k = 12) {
    const have = [theme.name, ...(theme.terms || []), ...(theme.exclude_terms || [])].map(norm).filter(Boolean);
    const count = new Map();
    for (const {e} of hits) for (const g of bigrams(e.text)) count.set(g, (count.get(g) || 0) + 1);
    const out = [];
    for (const [g, n] of count) {
      if (n < 3 || overlaps(g, have) || FILLER.test(g)) continue;
      const lift = n / hits.length * Math.expm1(idf(g));
      if (lift < 2) continue;
      out.push({term: g, n, score: n * Math.log(lift)});
    }
    out.sort((a, b) => b.score - a.score || (a.term < b.term ? -1 : 1));
    return out.slice(0, k);
  }

  /* 3. 每月分布：从全库最早一个月到最近一个月逐月输出，没有划线的月份也在。 */
  function monthly(hits, entries) {
    const total = new Map(), n = new Map();
    for (const e of entries) {
      const m = monthOf(e.ts);
      if (m) total.set(m, (total.get(m) || 0) + 1);
    }
    for (const {e} of hits) {
      const m = monthOf(e.ts);
      if (m) n.set(m, (n.get(m) || 0) + 1);
    }
    if (!total.size) return [];
    const months = [...total.keys()].sort();
    let [y, m] = months[0].split("-").map(Number);
    const [ly, lm] = months[months.length - 1].split("-").map(Number);
    const out = [];
    while (y < ly || (y === ly && m <= lm)) {
      const key = y + "-" + String(m).padStart(2, "0");
      const t = total.get(key) || 0, c = n.get(key) || 0;
      out.push({month: key, n: c, total: t, share: t ? c / t : 0});
      if (++m > 12) { m = 1; y++; }
    }
    return out;
  }

  /* 4. 母题：贪心归组。每次取邻居最多的句子当领头，把和它够像、和组里其他句子平均也够像的收进来。
        sim(a, b) 由页面传入（二字片段 idf 余弦）。同样的输入永远得到同样的分组。 */
  function motifs(hits, sim, opts = {}) {
    const tau = opts.tau ?? 0.22, cap = opts.cap ?? 30, limit = opts.limit ?? 600;
    const taken = new Set((opts.confirmed || []).flatMap(m => m.ids));
    let pool = hits.filter(h => !taken.has(h.e.id));
    let truncated = false;
    if (pool.length > limit) {
      const share = opts.share || new Map();
      pool = pool.slice().sort((a, b) => (share.get(monthOf(b.e.ts)) || 0) - (share.get(monthOf(a.e.ts)) || 0)
        || byTime(a, b)).slice(0, limit).sort(byTime);
      truncated = true;
    }
    const n = pool.length, M = new Float32Array(n * n), nb = Array.from({length: n}, () => []);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const s = sim(pool[i].e, pool[j].e);
      M[i * n + j] = M[j * n + i] = s;
      if (s >= tau) { nb[i].push(j); nb[j].push(i); }
    }
    const used = new Uint8Array(n), groups = [];
    const free = i => nb[i].filter(j => !used[j]).length;
    for (;;) {
      let lead = -1, degree = 0;
      for (let i = 0; i < n; i++) {
        if (used[i]) continue;
        const d = free(i);
        if (d > degree || (d === degree && d > 0 && pool[i].e.id < pool[lead].e.id)) { lead = i; degree = d; }
      }
      if (lead < 0 || !degree) break;
      const members = [lead];
      used[lead] = 1;
      const candidates = nb[lead].filter(j => !used[j])
        .sort((a, b) => M[lead * n + b] - M[lead * n + a] || (pool[a].e.id < pool[b].e.id ? -1 : 1));
      for (const j of candidates) {
        if (members.length >= cap) break;
        const avg = members.reduce((s, x) => s + M[x * n + j], 0) / members.length;
        if (avg >= 0.8 * tau) { members.push(j); used[j] = 1; }
      }
      if (members.length >= 2) groups.push(members.map(i => pool[i]).sort(byTime));
    }
    const grouped = new Set(groups.flat().map(h => h.e.id));
    return {groups, loose: hits.filter(h => !taken.has(h.e.id) && !grouped.has(h.e.id)), truncated};
  }

  /* 5. 给一组打分、起名：跨的书越多、时间越长，越像「回声」。 */
  function describe(items, idf, themeTerms = []) {
    const ts = items.map(h => h.e.ts).filter(t => monthOf(t)).sort();
    const first = ts[0] || "", last = ts[ts.length - 1] || "";
    const books = new Set(items.map(h => h.e.b)).size;
    const spanMonths = first ? monthsBetween(first, last) : 0;
    const words = themeTerms.map(norm).filter(Boolean);
    const weight = new Map();
    for (const {e} of items) for (const g of bigrams(e.text)) {
      if (!overlaps(g, words)) weight.set(g, (weight.get(g) || 0) + idf(g));
    }
    const ranked = [...weight].filter(([, w]) => w > 0)
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([g]) => g);
    const top = ranked[0], second = ranked.find(g => top && ![...g].some(ch => top.includes(ch)));
    return {
      books, spanMonths, first: first.slice(0, 10), last: last.slice(0, 10),
      score: books * Math.log2(1 + spanMonths),
      echo: books >= 3 && spanMonths >= 12,
      label: shared(items, idf, words) || [top, second].filter(Boolean).join("·") || "未命名",
    };
  }
  // 起名优先用几条划线里真正共有的一段话（2～8 个字，越多条共有越好，其次越长越好）
  const HAN = /\p{Script=Han}/u;
  function shared(items, idf, words) {
    if (items.length < 2) return "";
    const seen = new Map();
    items.forEach(({e}, i) => {
      const parts = norm(e.text).split(/[^\p{L}\p{N}]+/u);
      const add = s => { let set = seen.get(s); if (!set) seen.set(s, set = new Set()); set.add(i); };
      for (const part of parts) {
        if (!HAN.test(part)) { if (part.length >= 4 && part.length <= 16) add(part); continue; }   // 外文按整个词算
        for (let a = 0; a < part.length - 1; a++) for (let len = 2; len <= 8 && a + len <= part.length; len++) add(part.slice(a, a + len));
      }
    });
    let best = null;
    for (const [s, set] of seen) {
      if (set.size < Math.max(2, Math.ceil(items.length / 3))) continue;
      if (overlaps(s, words) || (!HAN.test(s) && s.length < 4) || [...s].every(ch => STOP.test(ch))) continue;
      if (s.length === 2 && STOP.test(s)) continue;
      let w = 0;
      for (let i = 0; i + 2 <= s.length; i++) w += idf(s.slice(i, i + 2));
      const key = [set.size, Math.min(s.length, 6), w];
      if (!best || key[0] > best.key[0] || (key[0] === best.key[0] && (key[1] > best.key[1] || (key[1] === best.key[1] && (key[2] > best.key[2] || (key[2] === best.key[2] && s < best.s))))))
        best = {s, key};
    }
    return best ? best.s : "";
  }

  /* 6. 你写过的：命中的划线里，读书时写的想法和在日知里写的批注，按时间排。 */
  function ownWords(hits) {
    return hits.filter(h => (h.e.th && h.e.th.trim()) || (h.e.note && h.e.note.trim())).sort(byTime);
  }

  /* 占比最高的月份：只看划线数不太少的月份（至少是有划线月份中位数的一半），免得某个月只划了几条就显得很突出。 */
  function peakMonth(series) {
    const totals = series.map(m => m.total).filter(n => n > 0).sort((a, b) => a - b);
    if (!totals.length) return null;
    const floor = Math.max(1, Math.ceil(totals[totals.length >> 1] / 2));
    let best = null;
    for (const m of series) if (m.n && m.total >= floor && (!best || m.share > best.share)) best = m;
    return best;
  }

  /* ---------- 按意思归组（可选，用你自己的 API Key） ---------- */
  const AI_PROMPT = `下面是同一个读者在不同年份、不同书里划下的句子，主题是「{主题}」。
请按「表达的是同一个意思或同一种关切」把它们分组，而不是按用词是否相同。
要求：
1. 只分出至少包含 2 句、且确实是同一个意思的组；拿不准的句子不要硬塞。
2. 每组起一个不超过 12 个字的名字，用读者自己会说的话，不用术语。
3. 每组附一句不超过 40 个字的理由，说明这些句子共同在说什么。
4. 只输出 JSON，不要任何其他文字，格式：
{"groups":[{"label":"…","ids":["…"],"why":"…"}]}
句子：
`;
  const clean = t => String(t || "").replace(/[\t\r\n]+/g, " ").trim();

  // 要发送的句子：先放还没归进你确认过的组的，每条截到 200 字。只有 id、书名、年份、原文，不含想法和批注。
  function aiLines(hits, bookTitle, confirmed = [], max = 300) {
    const taken = new Set(confirmed.flatMap(m => m.ids));
    const order = hits.filter(h => !taken.has(h.e.id)).concat(hits.filter(h => taken.has(h.e.id)));
    return order.slice(0, max).map(h => ({
      id: h.e.id,
      line: [h.e.id, clean(bookTitle(h.e.b)), (h.e.ts || "").slice(0, 4) || "不详", Array.from(clean(h.e.text)).slice(0, 200).join("")].join("\t"),
    }));
  }
  function aiPrompt(name, lines) {
    return AI_PROMPT.replace("{主题}", name) + lines.map(x => x.line).join("\n");
  }
  // 校验返回：只认这次发出去的 id，每组 2～40 条，名字 1～12 字；一条只进一组；不合格的组整组丢掉。
  function aiGroups(text, sentIds) {
    const sent = new Set(sentIds);
    let data;
    try {
      const raw = String(text || "").trim().replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");
      data = JSON.parse(raw);
    } catch (e) { return null; }
    if (!data || !Array.isArray(data.groups)) return null;
    const used = new Set(), out = [];
    for (const g of data.groups) {
      if (!g || typeof g !== "object" || !Array.isArray(g.ids) || typeof g.label !== "string") continue;
      const label = g.label.trim(), n = Array.from(label).length;
      if (n < 1 || n > 12) continue;
      if (!g.ids.every(id => typeof id === "string" && sent.has(id))) continue;
      const ids = [...new Set(g.ids)].filter(id => !used.has(id));
      if (ids.length < 2 || ids.length > 40) continue;
      ids.forEach(id => used.add(id));
      out.push({label, ids, why: typeof g.why === "string" ? Array.from(g.why.trim()).slice(0, 80).join("") : ""});
    }
    return out;
  }

  /* ---------- 存进思维空间：先排好节点，再交给 Studio 去建 ---------- */
  // motifs: [{label, ids, books, first, last}]；reflections: [{created, body, motif}]，motif 是母题的 label 或空
  function spacePlan({title, summary = "", motifs = [], reflections = []}) {
    const nodes = [{key: "root", parent: null, type: "问题", title, text: summary, refs: []}];
    motifs.forEach((m, i) => nodes.push({key: "m" + i, parent: "root", type: "观点", title: m.label, refs: m.ids.slice(),
      text: (m.books ? "跨 " + m.books + " 本书" : "") + (m.first ? " · " + m.first + " → " + m.last : "") + (m.why ? "\n\n" + m.why : "")}));
    reflections.slice().sort((a, b) => (a.created < b.created ? -1 : a.created > b.created ? 1 : 0)).forEach((r, i) => {
      const at = motifs.findIndex(m => m.label === r.motif);
      const body = String(r.body).trim();
      nodes.push({key: "r" + i, parent: at >= 0 ? "m" + at : "root", type: "思考",
        title: Array.from(body.split("\n")[0]).slice(0, 24).join(""), text: String(r.created).slice(0, 10) + "\n\n" + body, refs: []});
    });
    return nodes;
  }

  /* ---------- 导出 Markdown ---------- */
  // groups: [{label, auto, books, first, last, items: [{text, book, date}]}]；reflections: [{created, body, motif, older: [{created, body}]}]
  function exportMarkdown({name, terms = [], exclude = [], stats = "", groups = [], reflections = [], date = ""}) {
    const q = t => String(t).split("\n").map(l => "> " + l).join("\n");
    let md = "# 回声 · " + name + "\n\n";
    md += "主题词：" + (terms.length ? terms.join("、") : name) + (exclude.length ? "　排除：" + exclude.join("、") : "") + "\n";
    if (stats) md += stats + "\n";
    if (date) md += "导出于 " + date + "\n";
    if (groups.length) {
      md += "\n## 母题\n";
      for (const g of groups) {
        md += "\n### " + g.label + (g.auto ? "（自动归组，未确认）" : "") + "\n\n";
        if (g.books) md += g.books + " 本书" + (g.first ? " · " + g.first + " → " + g.last : "") + "\n\n";
        md += g.items.map(it => q(it.text) + "\n>\n> ——《" + it.book + "》" + (it.date ? " " + it.date : "")).join("\n\n") + "\n";
      }
    }
    md += "\n## 我现在怎么看\n\n";
    const rs = reflections.slice().sort((a, b) => (a.created < b.created ? -1 : a.created > b.created ? 1 : 0));
    md += rs.length ? rs.map(r => "- " + String(r.created).slice(0, 10) + (r.motif ? "（针对「" + r.motif + "」）" : "") + "：" +
      String(r.body).trim().replace(/\n/g, "\n  ") + (r.older && r.older.length ? "\n" + r.older.map(o => "  - 此前 " + String(o.created).slice(0, 10) + "：" +
      String(o.body).trim().replace(/\n/g, " ")).join("\n") : "")).join("\n") + "\n" : "还没写过。\n";
    return md;
  }

  return {collect, suggestTerms, monthly, motifs, describe, ownWords, monthsBetween, bigrams, peakMonth,
    aiLines, aiPrompt, aiGroups, spacePlan, exportMarkdown};
})();
