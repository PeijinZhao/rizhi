"""日知命令行。

    python3 -m rizhi                 # 等同于 start
    python3 -m rizhi start           # 需要时先构建，再启动本地服务并打开检索台
    python3 -m rizhi use 笔记文件夹    # 换成你自己的笔记，并立刻构建
    python3 -m rizhi use --sample    # 换回示例数据
    python3 -m rizhi build           # 重新解析笔记、生成检索台
    python3 -m rizhi serve           # 在前台运行本地服务（调试用）
    python3 -m rizhi stop            # 停掉后台的本地服务
    python3 -m rizhi status          # 看看现在用的是哪个笔记文件夹
    python3 -m rizhi weread key|logout|status|sync [--full]     # 微信读书同步（实验性，用官方 API Key）
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

if sys.version_info < (3, 10):
    sys.exit("日知需要 Python 3.10 或更新的版本，你现在用的是 "
             + ".".join(map(str, sys.version_info[:3])) + "。")

for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(errors="replace")
    except (AttributeError, ValueError):
        pass

from . import config as _config  # noqa: E402

SERVER_VERSION = "10"


# ---------------------------------------------------------------- helpers

def _ping(port: int) -> str | None:
    try:
        req = urllib.request.Request(f"http://127.0.0.1:{port}/api/ping")
        with urllib.request.urlopen(req, timeout=1.5) as r:
            return json.loads(r.read().decode("utf-8")).get("v")
    except Exception:
        return None


def _post(port: int, path: str) -> bool:
    try:
        req = urllib.request.Request(f"http://127.0.0.1:{port}{path}", data=b"{}", method="POST",
                                     headers={"Content-Type": "application/json", "X-RB": "1"})
        urllib.request.urlopen(req, timeout=3).read()
        return True
    except Exception:
        return False


def _open(path: Path) -> None:
    if sys.platform == "win32":
        os.startfile(str(path))  # type: ignore[attr-defined]
    elif sys.platform == "darwin":
        subprocess.run(["open", str(path)], check=False)
    else:
        import webbrowser
        webbrowser.open(path.as_uri())


def _spawn_server(cfg) -> bool:
    cfg.data.mkdir(parents=True, exist_ok=True)
    log = open(cfg.file("server.log"), "a", encoding="utf-8")
    kw: dict = dict(cwd=str(_config.ROOT), stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
                    env=dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUNBUFFERED="1"))
    if sys.platform == "win32":
        kw["creationflags"] = 0x00000008 | 0x00000200  # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
    else:
        kw["start_new_session"] = True
    subprocess.Popen([sys.executable, "-m", "rizhi", "serve"], **kw)
    for _ in range(30):
        time.sleep(0.2)
        if _ping(cfg.port):
            return True
    return False


def _count_md(folder: Path) -> int:
    from .audit import discover_markdown_files
    try:
        return len(discover_markdown_files(folder))
    except OSError:
        return 0


# ---------------------------------------------------------------- commands

def cmd_build(cfg) -> int:
    from . import pipeline
    if not cfg.vault.is_dir():
        print(f"找不到笔记文件夹：{cfg.vault}\n用 python3 -m rizhi use <你的笔记文件夹> 设置一下。")
        return 2
    print(f"笔记文件夹：{cfg.vault}" + ("（示例数据）" if cfg.is_sample else ""))
    pipeline.run(cfg, log=print)
    return 0


SOURCE_SUFFIXES = {".py", ".js", ".css", ".html", ".json"}


def _page_stale(cfg) -> bool:
    """程序文件或笔记索引比检索台新，就说明检索台该重新生成了。"""
    if not cfg.page.exists():
        return True
    built = cfg.page.stat().st_mtime
    code = _config.ROOT / "rizhi"
    newest = max((p.stat().st_mtime for p in code.rglob("*")
                  if p.suffix in SOURCE_SUFFIXES and "__pycache__" not in p.parts), default=0)
    for p in (cfg.entries, cfg.books):
        if p.exists():
            newest = max(newest, p.stat().st_mtime)
    return newest > built


def cmd_start(cfg, no_browser: bool = False) -> int:
    if not cfg.page.exists() or not cfg.entries.exists():
        print("第一次运行，先生成检索台……")
        code = cmd_build(cfg)
        if code:
            return code
    elif _page_stale(cfg):
        print("程序更新过，重新生成检索台……")
        from . import app
        app.build_app(cfg)
    v = _ping(cfg.port)
    if v and v != SERVER_VERSION:
        print("发现旧版本的本地服务，重启一下……")
        _post(cfg.port, "/api/shutdown")
        _wait_down(cfg.port)
        v = None
    if not v:
        if _spawn_server(cfg):
            print(f"本地服务已在后台运行（127.0.0.1:{cfg.port}）。")
        else:
            print(f"本地服务没起来，检索台照样能用，只是不能在页面里更新。日志：{cfg.file('server.log')}")
    else:
        print("本地服务已经在运行。")
    if not no_browser:
        _open(cfg.page)
        print(f"已打开 {cfg.page}")
    return 0


def cmd_use(args) -> int:
    if args.sample:
        cfg = _config.save({"vault": "examples/sample_vault"})
        print("已换回示例数据。")
    else:
        folder = Path(args.folder).expanduser().resolve()
        if not folder.is_dir():
            print(f"这个文件夹不存在：{folder}")
            return 2
        n = _count_md(folder)
        if n == 0:
            print(f"这个文件夹里没有 .md 笔记文件：{folder}")
            return 2
        cfg = _config.save({"vault": str(folder)})
        print(f"笔记文件夹设为 {folder}（{n} 个 .md 文件）")
    code = cmd_build(cfg)
    if code == 0 and _ping(cfg.port):
        _post(cfg.port, "/api/shutdown")   # 服务里缓存着旧配置，重启一下
        _wait_down(cfg.port)
        _spawn_server(cfg)
    if code == 0:
        print("好了。运行 python3 -m rizhi 打开检索台（已经开着的话刷新页面）。")
    return code


def cmd_status(cfg) -> int:
    print(f"配置文件：{_config.config_path()}")
    print(f"笔记文件夹：{cfg.vault}" + ("（示例数据）" if cfg.is_sample else "")
          + ("" if cfg.vault.is_dir() else "  ← 不存在"))
    print(f"数据文件夹：{cfg.data}")
    print(f"检索台：{cfg.page}" + ("" if cfg.page.exists() else "（还没生成）"))
    v = _ping(cfg.port)
    print(f"本地服务：{'运行中 (v' + v + ')' if v else '没在运行'}，端口 {cfg.port}")
    return 0


def _wait_down(port: int, seconds: float = 3.0) -> bool:
    """服务收到关闭请求后可能来不及回话，所以以「再也 ping 不通」为准。"""
    for _ in range(int(seconds / 0.15)):
        if not _ping(port):
            return True
        time.sleep(0.15)
    return not _ping(port)


def cmd_stop(cfg) -> int:
    if not _ping(cfg.port):
        print("本地服务没在运行。")
        return 0
    _post(cfg.port, "/api/shutdown")
    if _wait_down(cfg.port):
        print("本地服务已停止。")
        return 0
    print(f"本地服务没能停下来，可以重启电脑，或者手动结束占用端口 {cfg.port} 的 Python 进程。")
    return 1


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python3 -m rizhi", description="日知：读书划线的检索台")
    sub = ap.add_subparsers(dest="cmd")
    sp = sub.add_parser("start", help="（默认）需要时先构建，再启动本地服务并打开检索台")
    sp.add_argument("--no-browser", action="store_true", help="不自动打开浏览器")
    sub.add_parser("build", help="重新解析笔记、生成检索台")
    sub.add_parser("serve", help="在前台运行本地服务")
    sub.add_parser("stop", help="停掉后台的本地服务")
    sub.add_parser("status", help="显示当前配置")
    up = sub.add_parser("use", help="设置笔记文件夹并构建")
    g = up.add_mutually_exclusive_group(required=True)
    g.add_argument("folder", nargs="?", help="你的笔记文件夹（一本书一个 .md）")
    g.add_argument("--sample", action="store_true", help="换回示例数据")
    wp = sub.add_parser("weread", help="微信读书同步（实验性）")
    wsub = wp.add_subparsers(dest="wcmd", required=True)
    wk = wsub.add_parser("key", help="保存微信读书官方 API Key（不带参数时会提示粘贴，输入不显示）")
    wk.add_argument("key", nargs="?")
    wl = wsub.add_parser("login", help="同 key")
    wl.add_argument("key", nargs="?")
    wsub.add_parser("logout")
    wsub.add_parser("status")
    ws_sync = wsub.add_parser("sync")
    ws_sync.add_argument("--full", action="store_true")

    for name, help_text in [("backup", "生成可迁移的日知副本"), ("verify", "校验未使用的恢复副本")]:
        sub.add_parser(name, help=help_text).add_argument("folder", type=Path)
    args = ap.parse_args(argv)
    if args.cmd in ("backup", "verify"):
        import sqlite3
        from . import recovery
        try:
            folder = args.folder.expanduser()
            count = (recovery.backup(_config.load(), folder) if args.cmd == "backup"
                     else recovery.verify(folder))
        except (OSError, ValueError, sqlite3.Error) as exc:
            print(f"操作失败：{exc}", file=sys.stderr)
            return 1
        print(f"已校验 {count} 个文件：{folder}")
        return 0
    cfg = _config.ensure()
    cmd = args.cmd or "start"
    if cmd == "start":
        return cmd_start(cfg, getattr(args, "no_browser", False))
    if cmd == "build":
        return cmd_build(cfg)
    if cmd == "serve":
        from . import server
        return server.main()
    if cmd == "stop":
        return cmd_stop(cfg)
    if cmd == "status":
        return cmd_status(cfg)
    if cmd == "use":
        return cmd_use(args)
    if cmd == "weread":
        from . import weread
        args.cmd = args.wcmd
        return weread.cli(args)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
