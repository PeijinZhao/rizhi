"""把解析好的数据和界面拼成一个离线 HTML 文件（data/日知.html）。

界面源码在 rizhi/web/：
  style.css、sync.css   样式
  shell.html            页面骨架（侧栏、顶栏、各种弹窗）
  10_core.js …… 99_init.js  按文件名顺序拼接的脚本
改完界面直接重新构建即可（python3 -m rizhi build），不需要别的工具。
"""
from __future__ import annotations

import json
import re
import shutil
import secrets
from datetime import date
from pathlib import Path

from . import durations
from .config import PACKAGE, Config

WEB = PACKAGE / "web"
TEMPLATES = PACKAGE / "templates"

DEFAULT_LINEAGE_TYPES = {
    "influence": {"name": "影响 / 承继", "color": "#4a7fd6", "colorDark": "#82a8e8"},
    "rebuttal": {"name": "批判 / 反驳", "color": "#c9553a", "colorDark": "#e08a72"},
    "dialogue": {"name": "对话 / 呼应", "color": "#8a63c9", "colorDark": "#b092e6"},
}

FAVICON = ("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E"
           "%3Crect width='32' height='32' rx='5' fill='%23c23b2e'/%3E%3Ctext x='16' y='23' font-size='20' "
           "text-anchor='middle' fill='white' font-family='serif' font-weight='700'%3E%E7%9F%A5%3C/text%3E%3C/svg%3E")


def _load_jsonl(p: Path) -> list[dict]:
    with open(p, encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def _js(v) -> str:
    return json.dumps(v, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")


def _read_json(p: Path, default):
    try:
        return json.loads(p.read_text(encoding="utf-8")) if p.exists() else default
    except ValueError:
        return default


def _script(path: Path) -> str:
    """Inline named Studio sections in their original lexical scope, offline."""
    def include(match):
        section = WEB / match[1]
        return section.read_text(encoding="utf-8")

    source = path.read_text(encoding="utf-8")
    return re.sub(r"(?m)^ *// @include (spaces/[a-z-]+\.js)$", include, source)


def template_html() -> str:
    css = (WEB / "sync.css").read_text(encoding="utf-8") + "\n" + (WEB / "style.css").read_text(encoding="utf-8")
    css += "\n" + (WEB / "spaces.css").read_text(encoding="utf-8")
    css += "\n" + (WEB / "study.css").read_text(encoding="utf-8")
    css += "\n" + (WEB / "echo.css").read_text(encoding="utf-8")
    shell = (WEB / "shell.html").read_text(encoding="utf-8")
    scripts = "\n".join(_script(p) for p in sorted(WEB.glob("[0-9][0-9]_*.js")))
    return ("<!doctype html>\n<html lang=\"zh-CN\">\n<head>\n<meta charset=\"utf-8\">\n"
            "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\">\n"
            "<title>日知</title>\n<link rel=\"icon\" href=\"" + FAVICON + "\">\n<style>\n" + css + "</style>\n"
            "</head>\n<body>\n" + shell + "\n<script>\n" + scripts + "</script>\n</body>\n</html>\n")


def ensure_data_files(cfg: Config) -> None:
    """第一次构建时把模板放进数据文件夹（之后就是你自己的，可以随便改）。"""
    cfg.data.mkdir(parents=True, exist_ok=True)
    lin = cfg.file("lineage.json")
    if not lin.exists():
        shutil.copyfile(TEMPLATES / "lineage.json", lin)


def build_app(cfg: Config, log=print) -> dict:
    ensure_data_files(cfg)
    books_raw = _load_jsonl(cfg.books)
    entries_raw = _load_jsonl(cfg.entries)

    time_cache = durations.load(cfg.file("reading_times.json"))
    durations_by_index = [durations.resolve(b, time_cache) for b in books_raw]
    book_idx: dict[str, int] = {}
    books = []
    for b in books_raw:
        book_idx[b["source_path"]] = len(books)
        books.append([
            b["title"],
            b.get("author") or "",
            b.get("progress") or "",
            b.get("reading_time") or "",
            (b.get("cover") or "").replace("/s_", "/t6_"),
            b.get("reading_status") or "",
            b.get("reading_date") or "",
            b.get("last_read_date") or "",
            b.get("book_id") or "",
        ])

    entries = []
    seen = set()
    for e in entries_raw:
        bi = book_idx.get(e.get("source_path"))
        if bi is None:
            continue
        text = (e.get("text") or "").strip()
        if len(text) < 2:
            continue
        key = (bi, text)
        if key in seen:
            continue
        seen.add(key)
        row = [e["entry_id"], text, bi, e.get("chapter") or "", e.get("timestamp") or ""]
        if e.get("thought"):
            row.append(e["thought"])
        entries.append(row)

    graph = _read_json(cfg.file("graph.json"), {"nodes": [], "edges": []})
    topics_template = _read_json(TEMPLATES / "topics.json", [])
    topics_own = _read_json(cfg.file("topics.json"), None)   # 你自己放进来的专题文件（可选）
    lineage = _read_json(cfg.file("lineage.json"), {"types": {}, "edges": []})
    if not lineage.get("types"):
        lineage["types"] = DEFAULT_LINEAGE_TYPES
    mynotes = _read_json(cfg.file("mynotes.json"), [])
    myq = _read_json(cfg.file("myquestions.json"), [])
    userdata = _read_json(cfg.file("userdata.json"), None)

    # Only this local page should be able to read or replace private workspace snapshots.
    token = cfg.file("spaces.key")
    if not token.exists():
        token.write_text(secrets.token_hex(32), encoding="ascii")
        token.chmod(0o600)
    html = template_html()
    values = dict((
        ("__DATA__", _js({"books": books, "entries": entries, "durations": durations_by_index})),
        ("__GRAPH__", _js(graph)),
        ("__TOPICS_TEMPLATE__", _js(topics_template)),
        ("__TOPICS__", _js(topics_own)),
        ("__LINEAGE__", _js(lineage)),
        ("__MYNOTES__", _js(mynotes)),
        ("__MYQUESTIONS__", _js(myq)),
        ("__USERDATA__", _js(userdata)),
        ("__SAMPLE__", "true" if cfg.is_sample else "false"),
        ("__SPACE_KEY__", _js(token.read_text(encoding="ascii").strip())),
        ("__PORT__", str(cfg.port)),
        ("__NBOOKS__", str(len(books))),
        ("__NENTRIES__", f"{len(entries):,}"),
        ("__BUILDDATE__", date.today().isoformat()),
    ))
    # 一次性替换，避免笔记原文里恰好出现这些占位符时被二次替换
    html = re.sub("|".join(re.escape(k) for k in values), lambda m: values[m.group(0)], html)

    cfg.page.parent.mkdir(parents=True, exist_ok=True)
    tmp = cfg.page.with_suffix(".tmp")
    tmp.write_text(html, encoding="utf-8")
    tmp.replace(cfg.page)
    log(f"检索台：{len(books)} 本书，{len(entries):,} 条划线 → {cfg.page}")
    return {"books": len(books), "entries": len(entries)}
