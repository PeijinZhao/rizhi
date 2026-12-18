"""Portable local copies. Never overwrite a working installation or include credentials."""
from contextlib import closing
import hashlib
import json
from pathlib import Path
import shutil
import sqlite3
import tempfile

from .audit import discover_markdown_files
from .config import ROOT, Config
from . import echo

DATA = ("userdata", "mynotes", "myquestions", "topics", "lineage", "reading_times")
MANIFEST = "SHA256.json"


def _files(root):
    for path in sorted(root.rglob("*")):
        if path.is_symlink():
            raise ValueError(f"不支持符号链接：{path}")
        if path.suffix == ".pyc" and "__pycache__" in path.parts:
            continue
        if path.is_file() and path != root / MANIFEST and path.name != ".DS_Store":
            yield path


def _hashes(root):
    return {p.relative_to(root).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in _files(root)}


def _connect(path):
    return closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True))


def verify(root: Path):
    expected = json.loads((root / MANIFEST).read_text(encoding="utf-8"))
    if not expected or _hashes(root) != expected:
        raise ValueError("文件清单不符，请保留原件并重新复制")
    db = root / "data" / "spaces.sqlite3"
    if db.exists():
        with _connect(db) as conn:
            if conn.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
                raise ValueError("空间数据库校验失败")
            tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if "spaces" in tables:
                for row in conn.execute("SELECT content FROM spaces"):
                    json.loads(row[0])
            echo.check(conn)
    return len(expected)


def backup(cfg: Config, dest: Path):
    dest = dest.expanduser().resolve()
    if dest.exists():
        raise FileExistsError(f"请指定尚不存在的新目录：{dest}")
    if any(dest.is_relative_to(p.resolve()) for p in (cfg.data, cfg.vault, ROOT / 'rizhi')):
        raise ValueError("请把恢复副本放在笔记、数据和源码目录之外")
    if not cfg.vault.is_dir():
        raise FileNotFoundError(cfg.vault)
    with tempfile.TemporaryDirectory(dir=dest.parent) as scratch:
        root = Path(scratch) / "日知"
        root.mkdir(mode=0o700)
        data = root / "data"
        data.mkdir()
        vault = root / "vault"
        vault.mkdir()
        for p in discover_markdown_files(cfg.vault):
            if p.is_symlink() or not p.resolve().is_relative_to(cfg.vault.resolve()):
                raise ValueError(f"请核对笔记链接：{p.name}")
            out = vault / p.relative_to(cfg.vault)
            out.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(p, out)
        for name in DATA:
            for suffix in (".json", ".bak.json"):
                src = cfg.file(name + suffix)
                if src.is_symlink():
                    raise ValueError(src.name)
                if src.exists():
                    shutil.copyfile(src, data / src.name)
        db = cfg.file("spaces.sqlite3")
        if db.is_symlink():
            raise ValueError(db.name)
        if db.exists():
            with _connect(db) as src, closing(sqlite3.connect(data / db.name)) as out:
                src.backup(out)
                out.execute("PRAGMA journal_mode=DELETE")
        for p in _files(ROOT / "rizhi"):
            if p.suffix not in {".py",".js",".css",".html",".json"}:
                continue
            out = root / p.relative_to(ROOT)
            out.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(p, out)
        shutil.copyfile(ROOT / "LICENSE", root / "LICENSE")
        (root / "config.json").write_text('{"vault":"vault","data_dir":"data"}\n',encoding="utf-8")
        (root / MANIFEST).write_text(json.dumps(_hashes(root),ensure_ascii=False,indent=2),encoding="utf-8")
        count = verify(root)
        if dest.exists():
            raise FileExistsError(dest)
        root.rename(dest)
        return count
