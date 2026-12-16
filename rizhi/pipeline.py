"""一键更新的流水线：（可选）拉取微信读书 → 解析笔记 → 图谱 → 生成检索台。"""
from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

from .app import build_app
from .audit import audit_source_directory
from .config import Config
from .graph import build_graph

STEPS = [
    ("fetch", "拉取微信读书新划线"),
    ("parse", "解析笔记"),
    ("graph", "重建书籍图谱"),
    ("app", "生成检索台"),
]


def entry_ids(cfg: Config) -> set:
    ids = set()
    try:
        with open(cfg.entries, encoding="utf-8") as f:
            for line in f:
                if line.strip():
                    ids.add(json.loads(line)["entry_id"])
    except (OSError, ValueError, KeyError):
        pass
    return ids


def run(cfg: Config, *, fetch: bool = False, full: bool = False, log=print,
        step=lambda key, status, detail=None: None, progress=None) -> dict:
    summary: dict = {}

    if fetch:
        from . import weread
        step("fetch", "running")

        def prog(done, total, title):
            if progress:
                progress(done, total, title)
            if total:
                step("fetch", "running", f"{done}/{total} {('《' + title + '》') if title else ''}")
        r = weread.sync(full=full, log=log, progress=prog)
        summary["fetch"] = r
        detail = f"检查 {r['checked']} 本，更新 {len(r['updated'])} 本"
        if r["created"]:
            detail += f"（新书 {len(r['created'])} 本）"
        if r["failed"]:
            detail += f"，{len(r['failed'])} 本没拉到（未改动本地文件）"
        if r.get("skipped"):
            detail += f"，{len(r['skipped'])} 本条数变少已保留本地"
        step("fetch", "done", detail)
    else:
        step("fetch", "skipped", "只用本地笔记重建")

    step("parse", "running")
    if not cfg.vault.is_dir():
        raise RuntimeError(f"找不到笔记文件夹：{cfg.vault}")
    before = entry_ids(cfg)
    report = audit_source_directory(cfg.vault, cfg.parsed)
    after = entry_ids(cfg)
    added = len(after - before)
    removed = len(before - after) if before else 0
    summary.update(entries_total=len(after), entries_added=added, entries_removed=removed,
                   entries_before=len(before), books_total=report.files_parsed,
                   parse_warnings=report.warnings_total)
    detail = f"{report.files_parsed} 本书，共 {len(after):,} 条划线，新增 {added} 条"
    if removed:
        detail += f"，少了 {removed} 条"
    log("解析：" + detail)
    step("parse", "done", detail)

    step("graph", "running")
    g = build_graph(cfg.entries, cfg.books, cfg.file("graph.json"), log=log)
    step("graph", "done", f"{g['edges']} 条关联")

    step("app", "running")
    build_app(cfg, log=log)
    step("app", "done")

    cfg.file("last_update.json").write_text(json.dumps({
        "at": datetime.now().isoformat(timespec="seconds"),
        "entries_total": summary.get("entries_total"),
        "entries_added": summary.get("entries_added"),
    }, ensure_ascii=False), encoding="utf-8")
    return summary
