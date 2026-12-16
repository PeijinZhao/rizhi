"""书籍相似度图谱（图谱页用）。纯 Python，不需要 scikit-learn。

做法：每条划线切成 2～4 个字的片段算 TF-IDF，同一本书的划线向量相加，
再算书与书之间的余弦相似度，每本书保留最相近的几本作为图谱的边。

这只是"哪些书在用相近的字眼"的粗粒度关联，不代表观点上的关系。
观点关系（影响、反驳、对话）在图谱页里用 ✎ 手动标注。
"""
from __future__ import annotations

import json
import math
from collections import Counter, defaultdict
from pathlib import Path

TOP_K = 4            # 每本书最多连几本
MIN_SIM = 0.06       # 相似度低于这个就不连
MAX_FEATURES = 60000  # 只保留语料里最常见的这么多片段
TERMS_PER_BOOK = 400  # 每本书只用权重最高的这么多片段比较（够准，也快）


def _load_jsonl(p: Path) -> list[dict]:
    with open(p, encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def _grams(text: str) -> Counter:
    t = text.lower()
    c: Counter = Counter()
    n = len(t)
    for k in (2, 3, 4):
        for i in range(n - k + 1):
            g = t[i:i + k]
            if g.isalnum():          # 跨标点、空格的片段没有意义，跳过
                c[g] += 1
    return c


def build_graph(entries_path: Path, books_path: Path, out_path: Path, log=print) -> dict:
    books = _load_jsonl(books_path)
    entries = _load_jsonl(entries_path)
    book_idx = {b["source_path"]: i for i, b in enumerate(books)}
    n_books = len(books)

    per_entry: list[tuple[int, Counter]] = []
    corpus: Counter = Counter()
    df: Counter = Counter()
    for e in entries:
        bi = book_idx.get(e.get("source_path"))
        text = (e.get("text") or "").strip()
        if bi is None or not text:
            continue
        g = _grams(text)
        per_entry.append((bi, g))
        corpus.update(g)
        df.update(g.keys())

    vocab = {g for g, _ in corpus.most_common(MAX_FEATURES)}
    n_docs = len(per_entry) or 1
    idf = {g: math.log((1 + n_docs) / (1 + df[g])) + 1 for g in vocab}

    counts = [0] * n_books
    book_vecs: list[dict] = [defaultdict(float) for _ in range(n_books)]
    for bi, g in per_entry:
        counts[bi] += 1
        vec = {t: (1 + math.log(c)) * idf[t] for t, c in g.items() if t in vocab}
        norm = math.sqrt(sum(v * v for v in vec.values())) or 1.0
        bv = book_vecs[bi]
        for t, v in vec.items():
            bv[t] += v / norm

    # 每本书只留权重最高的片段，再归一化
    inverted: dict[str, list[tuple[int, float]]] = defaultdict(list)
    for bi, bv in enumerate(book_vecs):
        if not bv:
            continue
        top = sorted(bv.items(), key=lambda kv: -kv[1])[:TERMS_PER_BOOK]
        norm = math.sqrt(sum(v * v for _, v in top)) or 1.0
        for t, v in top:
            inverted[t].append((bi, v / norm))

    sims: list[dict[int, float]] = [defaultdict(float) for _ in range(n_books)]
    for postings in inverted.values():
        if len(postings) < 2:
            continue
        for a in range(len(postings)):
            ia, wa = postings[a]
            for b in range(a + 1, len(postings)):
                ib, wb = postings[b]
                p = wa * wb
                sims[ia][ib] += p
                sims[ib][ia] += p

    # 书少的时候门槛放低一点，不然图谱上几乎没有线
    min_sim = MIN_SIM if n_books >= 40 else MIN_SIM / 3
    edges = []
    seen = set()
    for i in range(n_books):
        if not counts[i]:
            continue
        for j, s in sorted(sims[i].items(), key=lambda kv: -kv[1])[:TOP_K]:
            if s < min_sim or not counts[j]:
                continue
            pair = (min(i, j), max(i, j))
            if pair in seen:
                continue
            seen.add(pair)
            edges.append([pair[0], pair[1], round(s, 4)])

    nodes = [{"id": i, "title": b["title"], "author": b.get("author") or "", "n": counts[i]}
             for i, b in enumerate(books)]
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps({"nodes": nodes, "edges": edges}, ensure_ascii=False), encoding="utf-8")
    log(f"图谱：{n_books} 本书，{len(edges)} 条关联")
    return {"books": n_books, "edges": len(edges)}
