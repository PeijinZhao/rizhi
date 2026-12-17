"""Versioned workspace snapshots, independent of the rebuildable reading index."""
import json
import sqlite3
from contextlib import closing
from pathlib import Path


def snapshot(path: Path, body=None, version=None):
    if not path.exists():
        path.touch(mode=0o600, exist_ok=True)
    with closing(sqlite3.connect(path, timeout=5)) as db, db:
        db.execute("""CREATE TABLE IF NOT EXISTS spaces(
            rev INTEGER PRIMARY KEY, saved TEXT DEFAULT CURRENT_TIMESTAMP,
            content TEXT NOT NULL)""")
        if body is not None:
            db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT rev,content FROM spaces ORDER BY rev DESC LIMIT 1").fetchone()
        rev, data = (row[0], json.loads(row[1])) if row else (0, [])
        if body is None:
            if version:
                old = db.execute("SELECT content FROM spaces WHERE rev=?", (version,)).fetchone()
                if not old:
                    return 404, {"error": "版本已过期"}
                data = json.loads(old[0])
            versions = db.execute("SELECT rev,saved FROM spaces ORDER BY rev DESC").fetchall()
            return 200, {"rev": rev, "spaces": data, "versions": versions}
        items = body.get("spaces") if isinstance(body, dict) else None
        if not isinstance(items, list) or not all(
            isinstance(s, dict) and isinstance(s.get("nodes"), list) and s["nodes"]
            for s in items
        ):
            return 400, {"error": "工作空间数据不完整或超出大小限制"}
        if items == data:
            return 200, {"rev": rev}
        if body.get("rev") != rev:
            return 409, {"error": "其他窗口已有更新"}
        db.execute("INSERT INTO spaces(rev,content) VALUES (?,?)",
                   (rev + 1, json.dumps(items, ensure_ascii=False, separators=(",", ":"))))
        db.execute("DELETE FROM spaces WHERE rev <= ?", (rev + 1 - 30,))
        return 200, {"rev": rev + 1}
