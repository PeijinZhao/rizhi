"""
日知的本地小服务（只在你自己电脑上运行，只监听 127.0.0.1）

检索台本身是一个离线 HTML 文件，不开这个服务也能用。开着它的时候，检索台里的
「同步与导入」面板就能：

  1. 一键重建：笔记文件夹里有新笔记时，重新解析 → 图谱 → 生成检索台；
  2. （实验性）用微信读书官方 API Key 拉取新划线；
  3. 把浏览器里写的「我的笔记 / 我的问题」存进数据文件夹；
  4. 自动备份你的收藏、批注、标签等（data/userdata.json）；
  5. 保存思维空间和回声（data/spaces.sqlite3）。

页面和服务之间通过一个隐藏的 iframe（/bridge.html）用 postMessage 通信，
这样不管 Safari 还是 Chrome、文件是 file:// 打开的都能用。

只用 Python 标准库。用法：python3 -m rizhi serve
"""
from __future__ import annotations

import json
import os
import threading
import time
import traceback
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from . import config as _config
from . import pipeline, weread as ws
from .app import build_app

CFG = _config.load()
PORT = CFG.port
HOST = "127.0.0.1"
from .spaces import snapshot
from . import echo
VERSION = "10"
SPACES_DB = CFG.file("spaces.sqlite3")
IDLE_EXIT_SECONDS = 6 * 3600          # 6 小时没人用就自己退出，不常驻
MYNOTES_FILE = CFG.file("mynotes.json")
MYQ_FILE = CFG.file("myquestions.json")
LAST_RUN_FILE = CFG.file("last_update.json")
USERDATA_FILE = CFG.file("userdata.json")   # 收藏、批注、标签等的自动备份
PID_FILE = CFG.file("server.pid")

_last_hit = time.time()
_job_lock = threading.Lock()
_job: dict | None = None


# ------------------------------------------------------------------ job

STEPS = pipeline.STEPS


def _new_job(kind: str, steps: list[tuple[str, str]]) -> dict:
    return {
        "id": str(int(time.time() * 1000)), "kind": kind, "status": "running",
        "started": datetime.now().isoformat(timespec="seconds"), "finished": None,
        "steps": [{"key": k, "label": lab, "status": "pending", "detail": ""} for k, lab in steps],
        "log": [], "summary": {}, "error": None, "progress": None,
    }


def _step(job, key, status, detail=None):
    for s in job["steps"]:
        if s["key"] == key:
            s["status"] = status
            if detail is not None:
                s["detail"] = detail


def _log(job, line):
    job["log"].append(str(line))
    del job["log"][:-400]


def _pipeline(job, do_fetch: bool, full: bool):
    try:
        def prog(done, total, title):
            job["progress"] = {"done": done, "total": total, "title": title}
        if job["kind"] == "times":
            _step(job, "fetch", "running")
            detail = ws.refresh_times(CFG, prog, lambda line: _log(job, line))
            _step(job, "fetch", "done", detail)
            _step(job, "app", "running")
            build_app(CFG, log=lambda line: _log(job, line))
            _step(job, "app", "done")
            job["summary"]["timeMessage"] = detail
            job["status"] = "done"
            return
        summary = pipeline.run(CFG, fetch=do_fetch, full=full, log=lambda s: _log(job, s),
                               step=lambda k, st, d=None: _step(job, k, st, d), progress=prog)
        job["progress"] = None
        job["summary"].update(summary)
        job["status"] = "done"
    except ws.LoginExpired as e:
        job["status"] = "error"
        job["error"] = "login"
        _log(job, f"微信读书 API Key 不可用：{e}")
        for s in job["steps"]:
            if s["status"] == "running":
                s["status"] = "error"
                s["detail"] = "微信读书 API Key 用不了了，请在「更新与导入」里重新粘贴"
    except Exception as e:
        job["status"] = "error"
        job["error"] = str(e)
        _log(job, traceback.format_exc())
        for s in job["steps"]:
            if s["status"] == "running":
                s["status"] = "error"
                s["detail"] = str(e)[:200]
    finally:
        job["progress"] = None
        job["finished"] = datetime.now().isoformat(timespec="seconds")


def start_job(do_fetch: bool, full: bool, times=False) -> dict:
    global _job
    with _job_lock:
        if _job and _job["status"] == "running":
            return _job
        steps = [("fetch", "核对阅读时长"), ("app", "更新页面")] if times else STEPS
        _job = _new_job("times" if times else "update", steps)
        threading.Thread(target=_pipeline, args=(_job, do_fetch, full), daemon=True).start()
        return _job


# ------------------------------------------------------------------ import

def _load_list(p: Path) -> list:
    try:
        v = json.loads(p.read_text(encoding="utf-8"))
        return v if isinstance(v, list) else []
    except (OSError, ValueError):
        return []


def import_local(notes: list, questions: list) -> dict:
    """把浏览器本地的笔记 / 问题并进正式层（按 id 去重；同 id 以本地新版本为准）。"""
    def merge(path: Path, items: list, fields: tuple) -> tuple[int, int, list]:
        cur = _load_list(path)
        by_id = {x.get("id"): i for i, x in enumerate(cur) if isinstance(x, dict)}
        added = updated = 0
        accepted = []
        for it in items or []:
            if not isinstance(it, dict) or not it.get("id"):
                continue
            clean = {k: it[k] for k in fields if k in it and isinstance(it[k], (str, int, float))}
            clean["id"] = str(it["id"])
            if clean["id"] in by_id:
                cur[by_id[clean["id"]]].update(clean)
                updated += 1
            else:
                cur.insert(0, clean)
                by_id[clean["id"]] = 0
                by_id = {x.get("id"): i for i, x in enumerate(cur)}
                added += 1
            accepted.append(clean["id"])
        if accepted:
            path.parent.mkdir(parents=True, exist_ok=True)
            if path.exists():
                bak = path.with_name(path.stem + ".bak.json")
                bak.write_text(path.read_text(encoding="utf-8"), encoding="utf-8")
            path.write_text(json.dumps(cur, ensure_ascii=False, indent=1), encoding="utf-8")
        return added, updated, accepted

    na, nu, nids = merge(MYNOTES_FILE, notes, ("id", "text", "ts", "editedTs"))
    qa, qu, qids = merge(MYQ_FILE, questions, ("id", "q", "a", "qTs", "aTs", "editedTs"))
    if nids or qids:
        try:
            build_app(CFG, log=lambda s: None)
        except Exception as e:
            raise RuntimeError(f"已保存，但重新生成检索台失败：{e}")
    return {"notes_added": na, "notes_updated": nu, "note_ids": nids,
            "questions_added": qa, "questions_updated": qu, "question_ids": qids}


def save_userdata(body: dict) -> dict:
    """检索台里"你的数据"（收藏、批注、标签、回顾记录……）的整份快照，原样存档。

    只接受 {"v":1, "at":..., "data":{rb_xxx: ...}} 这种结构；旧文件先留一份 .bak。"""
    data = body.get("data") if isinstance(body, dict) else None
    if not isinstance(data, dict) or not all(isinstance(k, str) and k.startswith("rb_") for k in data):
        raise ValueError("备份格式不对")
    USERDATA_FILE.parent.mkdir(parents=True, exist_ok=True)
    if USERDATA_FILE.exists():
        USERDATA_FILE.with_name("userdata.bak.json").write_text(USERDATA_FILE.read_text(encoding="utf-8"), encoding="utf-8")
    tmp = USERDATA_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps({"v": 1, "at": body.get("at") or datetime.now().isoformat(timespec="seconds"),
                               "data": data}, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, USERDATA_FILE)
    return {"ok": True, "keys": len(data)}


# ------------------------------------------------------------------ http

BRIDGE_HTML = """<!doctype html><meta charset="utf-8"><title>rb-bridge</title>
<script>
// 只接受本机文件里打开的检索台（origin 是 null 或 file://）发来的消息
const OK = function(o){ return o === "null" || o === "file://" || o.indexOf("file:") === 0 || o === location.origin; };
window.addEventListener("message", async function(ev){
  if(ev.source !== window.parent || !OK(ev.origin)) return;
  const m = ev.data || {};
  if(!m.rb || !m.id) return;
  let out;
  try{
    const r = await fetch(m.path, {method: m.method || "GET",
      headers: {"Content-Type": "application/json", "X-RB": "1", "X-Space-Key": m.spaceKey || ""},
      body: m.body ? JSON.stringify(m.body) : undefined});
    out = {ok: r.ok, status: r.status, data: await r.json()};
  }catch(e){ out = {ok:false, status:0, data:{error:String(e)}}; }
  window.parent.postMessage({rb:1, id:m.id, res:out}, "*");
});
window.parent.postMessage({rb:1, ready:true, v:"%s"}, "*");
</script>""" % VERSION


class Handler(BaseHTTPRequestHandler):
    server_version = "Rizhi/" + VERSION

    def log_message(self, fmt, *args):  # 安静一点
        pass

    def _send(self, code, obj=None, ctype="application/json; charset=utf-8", raw=None):
        body = raw if raw is not None else json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _guard(self) -> bool:
        """只允许同源（bridge 页）发起的请求；别的网站即使知道端口也调不动。"""
        route = self.path.split("?")[0]
        if route == "/api/spaces" or route == "/api/echo" or route.startswith("/api/echo/"):
            import secrets
            key = CFG.file("spaces.key")
            expected = key.read_text(encoding="ascii").strip() if key.exists() else ""
            if not expected or not secrets.compare_digest(expected, self.headers.get("X-Space-Key", "")):
                self._send(403, {"error": "请重新打开本地日知页面"})
                return False
        origin = self.headers.get("Origin")
        if origin and origin not in (f"http://{HOST}:{PORT}", f"http://localhost:{PORT}"):
            self._send(403, {"error": "forbidden origin"})
            return False
        if self.command == "POST" and self.headers.get("X-RB") != "1":
            self._send(403, {"error": "missing header"})
            return False
        host = (self.headers.get("Host") or "").split(":")[0]
        if host not in (HOST, "localhost"):
            self._send(403, {"error": "bad host"})
            return False
        return True

    def _body(self) -> dict:
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0 or n > (25_000_000 if self.path == "/api/spaces" else 5_000_000):
            return {}
        try:
            return json.loads(self.rfile.read(n).decode("utf-8"))
        except ValueError:
            return {}

    def do_GET(self):
        global _last_hit
        _last_hit = time.time()
        path = self.path.split("?")[0]
        if path in ("/bridge.html", "/bridge"):
            return self._send(200, raw=BRIDGE_HTML.encode("utf-8"), ctype="text/html; charset=utf-8")
        if not self._guard():
            return
        if path == "/api/spaces":
            from urllib.parse import parse_qs, urlsplit
            version = parse_qs(urlsplit(self.path).query).get("rev", [None])[0]
            return self._send(*snapshot(SPACES_DB, version=version))
        if path == "/api/echo":
            return self._send(200, echo.load(SPACES_DB))
        if path == "/api/ping":
            return self._send(200, {"ok": True, "v": VERSION})
        if path == "/api/status":
            st = ws.check_login() if "check=1" in self.path else {
                "logged_in": ws.load_session() is not None, "user": ws.public_user(ws.load_session())}
            s = ws.load_session() or {}
            last = None
            try:
                last = json.loads(LAST_RUN_FILE.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                pass
            return self._send(200, {
                "ok": True, "v": VERSION, **st,
                "last_sync": s.get("last_sync"), "last_update": last,
                "vault": str(CFG.vault), "vault_ok": CFG.vault.is_dir(), "sample": CFG.is_sample,
                "job": _job_public(),
            })
        if path == "/api/job":
            return self._send(200, {"job": _job_public(full_log=True)})
        return self._send(404, {"error": "not found"})

    def do_POST(self):
        global _last_hit
        _last_hit = time.time()
        if not self._guard():
            return
        path = self.path.split("?")[0]
        body = self._body()
        try:
            if path == "/api/weread/key":
                try:
                    return self._send(200, {"ok": True, "user": ws.save_key(body.get("key"))})
                except ws.WeReadError as e:
                    return self._send(400, {"error": str(e)})
            if path == "/api/logout":
                ws.clear_session()
                return self._send(200, {"ok": True})
            if path == "/api/update":
                times = body.get("times") is True
                do_fetch = times or bool(body.get("fetch", True))
                if do_fetch and not ws.load_session():
                    return self._send(400, {"error": "login"})
                job = start_job(do_fetch, bool(body.get("full")), times)
                return self._send(200, {"job": _job_public()})
            if path == "/api/spaces":
                return self._send(*snapshot(SPACES_DB, body))
            if path == "/api/echo/themes":
                return self._send(*echo.save_themes(SPACES_DB, body))
            if path == "/api/echo/reflections":
                return self._send(*echo.add_reflections(SPACES_DB, body))
            if path == "/api/userdata":
                return self._send(200, save_userdata(body))
            if path == "/api/shutdown":
                threading.Timer(0.3, self.server.shutdown).start()   # 先把回话发出去再关
                return self._send(200, {"ok": True})
            if path == "/api/import":
                if _job and _job["status"] == "running":
                    return self._send(409, {"error": "正在更新中，稍后再并入"})
                return self._send(200, import_local(body.get("notes") or [], body.get("questions") or []))
        except ws.LoginExpired as e:
            return self._send(401, {"error": "login", "detail": str(e)})
        except Exception as e:
            return self._send(500, {"error": str(e)})
        return self._send(404, {"error": "not found"})


def _job_public(full_log=False):
    if not _job:
        return None
    j = dict(_job)
    j["log"] = _job["log"] if full_log else _job["log"][-12:]
    return j


def _idle_watch(httpd):
    while True:
        time.sleep(60)
        busy = _job and _job["status"] == "running"
        if not busy and time.time() - _last_hit > IDLE_EXIT_SECONDS:
            httpd.shutdown()
            return


def main():
    try:
        httpd = ThreadingHTTPServer((HOST, PORT), Handler)
    except OSError as exc:
        print(f"无法启动日知本地服务（{HOST}:{PORT}）：{exc}")
        return 1
    httpd.daemon_threads = True
    threading.Thread(target=_idle_watch, args=(httpd,), daemon=True).start()
    try:
        PID_FILE.parent.mkdir(parents=True, exist_ok=True)
        PID_FILE.write_text(str(os.getpid()), encoding="utf-8")
    except OSError:
        pass
    print(f"日知本地服务已启动：http://{HOST}:{PORT}  （Ctrl+C 停止；6 小时无操作自动退出）", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        try:
            PID_FILE.unlink()
        except OSError:
            pass
    return 0
