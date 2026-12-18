
/* 回声 · 计算核心
   纯函数：不碰页面，不读全局变量，需要的东西都从参数传进来，所以能单独在 Node 里测试。
   划线的形状：{id, text, b（书序号）, ts（时间）, th（读书时写的想法）, note（在日知里写的批注）} */
const EchoCore = (() => {
  const WORD = /^[\p{L}\p{N}]+$/u;          // 只要汉字、字母、数字组成的片段
  const STOP = /[的了是在我你他她它这那]/;     // 含这些字的片段太常见，不拿来建议或起名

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

  /* 2. 建议近义词：在命中的划线里常见、在全库里少见的两字片段。 */
  function suggestTerms(hits, idf, theme, k = 12) {
    const have = [theme.name, ...(theme.terms || []), ...(theme.exclude_terms || [])].map(norm).filter(Boolean);
    const count = new Map();
    for (const {e} of hits) for (const g of bigrams(e.text)) count.set(g, (count.get(g) || 0) + 1);
    const out = [];
    for (const [g, n] of count) {
      if (n < 3 || overlaps(g, have)) continue;
      out.push({term: g, n, score: n / hits.length * idf(g)});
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
      label: [top, second].filter(Boolean).join("·") || "未命名",
    };
  }

  /* 6. 你写过的：命中的划线里，读书时写的想法和在日知里写的批注，按时间排。 */
  function ownWords(hits) {
    return hits.filter(h => (h.e.th && h.e.th.trim()) || (h.e.note && h.e.note.trim())).sort(byTime);
  }

  return {collect, suggestTerms, monthly, motifs, describe, ownWords, monthsBetween, bigrams};
})();
