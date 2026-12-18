"""回声：主题设置按版本存，「我现在怎么看」只追加不覆盖。

两张表都放在思维空间所用的 spaces.sqlite3 里，备份恢复时一起带走。
「我现在怎么看」是这个功能最珍贵的数据：这里没有任何修改或删除它的代码。
修改 = 新增一条并用 replaces 指向旧的；撤回 = 新增一条正文为空的记录。
"""
from __future__ import annotations

import json
import re
import sqlite3
from contextlib import closing
from datetime import datetime
from pathlib import Path

KEEP = 30                 # 主题设置保留最近这么多版
MAX_THEMES = 200
MAX_TERMS = 30
MAX_IDS = 5000            # 一个主题里剔除的、归组的条目上限
MAX_BATCH = 200           # 一次最多补存这么多条「我现在怎么看」
SOURCES = {"lexical", "ai", "manual"}
REFLECTION_ID = re.compile(r"^r[a-z0-9]{8,24}$")
MOTIF_ID = re.compile(r"^m[a-z0-9]{2,24}$")
DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")

SCHEMA = """
CREATE TABLE IF NOT EXISTS echo_themes(
  rev     INTEGER PRIMARY KEY,
  saved   TEXT DEFAULT CURRENT_TIMESTAMP,
  content TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS echo_reflections(
  id       TEXT PRIMARY KEY,
  theme    TEXT NOT NULL,
  motif    TEXT NOT NULL DEFAULT '',
  body     TEXT NOT NULL,
  refs     TEXT NOT NULL DEFAULT '[]',
  replaces TEXT,
  created  TEXT NOT NULL
);
"""


class Invalid(ValueError):
    pass


def _open(path: Path):
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.touch(mode=0o600, exist_ok=True)
    db = sqlite3.connect(path, timeout=5)
    db.executescript(SCHEMA)
    return closing(db)


def _latest(db) -> tuple[int, list]:
    row = db.execute("SELECT rev, content FROM echo_themes ORDER BY rev DESC LIMIT 1").fetchone()
    if not row:
        return 0, []
    return row[0], json.loads(row[1]).get("themes", [])


def load(path: Path) -> dict:
    with _open(path) as db:
        rev, themes = _latest(db)
        rows = db.execute("SELECT id, theme, motif, body, refs, replaces, created "
                          "FROM echo_reflections ORDER BY created, id").fetchall()
    keys = ("id", "theme", "motif", "body", "refs", "replaces", "created")
    reflections = [dict(zip(keys, r)) for r in rows]
    for r in reflections:
        r["refs"] = json.loads(r["refs"])
    return {"rev": rev, "themes": themes, "reflections": reflections}


# ---------------------------------------------------------------- 校验

def _text(v, lo: int, hi: int, what: str) -> str:
    if not isinstance(v, str) or not lo <= len(v.strip()) <= hi:
        raise Invalid(f"{what}要 {lo}–{hi} 个字")
    return v.strip()


def _ids(v, what: str, limit: int = MAX_IDS) -> list:
    if not isinstance(v, list) or len(v) > limit:
        raise Invalid(f"{what}格式不对")
    for x in v:
        if not isinstance(x, str) or not 0 < len(x) <= 80:
            raise Invalid(f"{what}里有不合法的编号")
    return v


def _terms(v, what: str) -> list:
    if not isinstance(v, list) or len(v) > MAX_TERMS:
        raise Invalid(f"{what}最多 {MAX_TERMS} 个")
    return [_text(t, 1, 12, what) for t in v]


def _theme(t) -> dict:
    if not isinstance(t, dict):
        raise Invalid("主题格式不对")
    out = {
        "name": _text(t.get("name"), 1, 40, "主题名"),
        "terms": _terms(t.get("terms", []), "主题词"),
        "exclude_terms": _terms(t.get("exclude_terms", []), "排除词"),
        "excluded": _ids(t.get("excluded", []), "剔除的条目"),
        "motifs": [],
        "opened": [],
    }
    motifs = t.get("motifs", [])
    if not isinstance(motifs, list) or len(motifs) > MAX_THEMES:
        raise Invalid("母题格式不对")
    for m in motifs:
        if not isinstance(m, dict) or not MOTIF_ID.match(str(m.get("id", ""))):
            raise Invalid("母题编号不合法")
        if m.get("source") not in SOURCES:
            raise Invalid("母题来源不合法")
        out["motifs"].append({"id": m["id"], "label": _text(m.get("label"), 1, 40, "母题名"),
                              "ids": _ids(m.get("ids"), "母题条目", 500), "source": m["source"]})
    opened = t.get("opened", [])
    if not isinstance(opened, list) or len(opened) > 3700 or not all(
            isinstance(d, str) and DAY.match(d) for d in opened):
        raise Invalid("打开日期格式不对")
    out["opened"] = opened
    return out


def _themes(v) -> list:
    if not isinstance(v, list) or len(v) > MAX_THEMES:
        raise Invalid(f"主题最多 {MAX_THEMES} 个")
    themes = [_theme(t) for t in v]
    names = [t["name"] for t in themes]
    if len(set(names)) != len(names):
        raise Invalid("主题名重复")
    return themes


def _created(v) -> str:
    if not isinstance(v, str) or len(v) > 40:
        raise Invalid("时间格式不对")
    try:
        when = datetime.fromisoformat(v[:-1] + "+00:00" if v.endswith("Z") else v)
    except ValueError:
        raise Invalid("时间格式不对")
    if when.tzinfo is None:
        raise Invalid("时间要带时区")
    return v


def _reflection(r) -> tuple:
    if not isinstance(r, dict):
        raise Invalid("记录格式不对")
    rid = r.get("id")
    if not isinstance(rid, str) or not REFLECTION_ID.match(rid):
        raise Invalid("记录编号不合法")
    replaces = r.get("replaces")
    if replaces is not None and (not isinstance(replaces, str) or not REFLECTION_ID.match(replaces)):
        raise Invalid("replaces 编号不合法")
    body = r.get("body")
    if not isinstance(body, str) or len(body) > 1000:
        raise Invalid("正文最多 1000 字")
    if not body.strip() and replaces is None:   # 只有撤回才允许空正文
        raise Invalid("正文不能为空")
    motif = r.get("motif", "")
    if motif and (not isinstance(motif, str) or not MOTIF_ID.match(motif)):
        raise Invalid("母题编号不合法")
    refs = _ids(r.get("refs", []), "引用", 50)
    return (rid, _text(r.get("theme"), 1, 40, "主题名"), motif or "", body.strip(),
            json.dumps(refs, ensure_ascii=False), replaces, _created(r.get("created")))


# ---------------------------------------------------------------- 写入

def save_themes(path: Path, body) -> tuple[int, dict]:
    if not isinstance(body, dict):
        return 400, {"error": "格式不对"}
    try:
        themes = _themes(body.get("themes"))
    except Invalid as e:
        return 400, {"error": str(e)}
    with _open(path) as db, db:
        db.execute("BEGIN IMMEDIATE")
        rev, current = _latest(db)
        if themes == current:
            return 200, {"rev": rev}
        if body.get("rev") != rev:
            return 409, {"error": "另一个窗口改过回声的主题"}
        db.execute("INSERT INTO echo_themes(rev, content) VALUES (?, ?)",
                   (rev + 1, json.dumps({"themes": themes}, ensure_ascii=False, separators=(",", ":"))))
        db.execute("DELETE FROM echo_themes WHERE rev <= ?", (rev + 1 - KEEP,))
    return 200, {"rev": rev + 1}


def add_reflections(path: Path, body) -> tuple[int, dict]:
    items = body.get("items") if isinstance(body, dict) else None
    if not isinstance(items, list) or not 0 < len(items) <= MAX_BATCH:
        return 400, {"error": f"一次要补存 1–{MAX_BATCH} 条"}
    try:
        rows = [_reflection(r) for r in items]
    except Invalid as e:
        return 400, {"error": str(e)}
    saved = 0
    with _open(path) as db, db:
        for row in rows:
            cur = db.execute("INSERT OR IGNORE INTO echo_reflections"
                             "(id, theme, motif, body, refs, replaces, created) VALUES (?, ?, ?, ?, ?, ?, ?)", row)
            saved += cur.rowcount
    return 200, {"saved": saved, "ids": [r[0] for r in rows]}


def check(conn) -> None:
    """备份校验用：回声的两张表要能完整读出来。"""
    tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    if "echo_reflections" in tables:
        for (refs,) in conn.execute("SELECT refs FROM echo_reflections"):
            if not isinstance(json.loads(refs), list):
                raise ValueError("回声记录的引用格式不对")
    if "echo_themes" in tables:
        row = conn.execute("SELECT content FROM echo_themes ORDER BY rev DESC LIMIT 1").fetchone()
        if row and not isinstance(json.loads(row[0]).get("themes"), list):
            raise ValueError("回声主题格式不对")
