"""
微信读书同步（实验性功能）
==========================
直接从微信读书拉取你的划线 / 想法，写成 Markdown 笔记（和 Obsidian 微信读书
插件的模板是同一种格式），不用 Obsidian 也能用。

【风险提示】这里用的是微信读书网页版和它给 AI 工具开放的接口，都不是公开承诺
长期稳定的接口：随时可能改版失效，也不排除账号被限制的可能。请自行判断是否使用。
本项目和微信读书、腾讯没有任何关系。

只用 Python 标准库。被 server.py 调用；也可以单独在终端里用：

    python3 -m rizhi weread login    # 终端里打印二维码链接，扫码登录
    python3 -m rizhi weread sync     # 增量同步（只拉有变化的书）
    python3 -m rizhi weread sync --full

登录信息（wr_vid / wr_skey）只存在本机：<数据文件夹>/weread/session.json，
不会上传到任何地方。退出登录就是删掉这个文件。

安全做法：
  - 覆盖已有的书籍笔记前，旧文件先备份到 <数据文件夹>/weread/backup/<时间>/；
  - 只写入笔记库根目录下以书名命名的 .md 文件，不碰其他文件；
  - 已有文件按 frontmatter 里的 bookId 对应，不会因为改过文件名而重复创建。
"""
from __future__ import annotations

import gzip
import json
import os
import re
import shutil
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime
from http.cookies import SimpleCookie
from pathlib import Path

from . import durations
from .frontmatter import parse_frontmatter
from . import config as _config


def _wdir() -> Path:
    return _config.load().weread_dir


def _session_file() -> Path:
    return _wdir() / "session.json"


def _state_file() -> Path:
    return _wdir() / "sync_state.json"


def _backup_dir() -> Path:
    return _wdir() / "backup"


WEREAD = "https://weread.qq.com"
GATEWAY = "https://i.weread.qq.com/api/agent/gateway"
SKILL_VERSION = "1.0.3"
UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/126.0 Safari/537.36")


def vault_dir() -> Path:
    return _config.load().vault


class LoginExpired(Exception):
    """微信读书登录过期，需要重新扫码。"""


class WeReadError(Exception):
    pass


# ---------------------------------------------------------------- session

def load_session() -> dict | None:
    try:
        s = json.loads(_session_file().read_text(encoding="utf-8"))
        if s.get("cookies", {}).get("wr_vid") and s.get("cookies", {}).get("wr_skey"):
            return s
    except (OSError, ValueError):
        pass
    return None


def save_session(s: dict) -> None:
    _session_file().parent.mkdir(parents=True, exist_ok=True)
    tmp = _session_file().with_suffix(".tmp")
    tmp.write_text(json.dumps(s, ensure_ascii=False, indent=2), encoding="utf-8")
    try:
        os.chmod(tmp, 0o600)
    except OSError:
        pass
    os.replace(tmp, _session_file())


def clear_session() -> None:
    try:
        _session_file().unlink()
    except FileNotFoundError:
        pass


# ---------------------------------------------------------------- http

def _request(path: str, *, method: str = "GET", params: dict | None = None,
             body: dict | None = None, session: dict | None = None,
             timeout: float = 20) -> dict:
    url = WEREAD + path
    if params:
        url += ("&" if "?" in url else "?") + urllib.parse.urlencode(params)
    headers = {
        "User-Agent": UA,
        "Accept": "application/json, text/plain, */*",
        "Accept-Encoding": "gzip",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
        "Referer": WEREAD + "/",
        "Origin": WEREAD,
    }
    data = None
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    if session:
        headers["Cookie"] = "; ".join(f"{k}={v}" for k, v in session["cookies"].items())
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        resp = urllib.request.urlopen(req, timeout=timeout)
        status = resp.status
    except urllib.error.HTTPError as e:
        resp = e
        status = e.code
    raw = resp.read()
    if resp.headers.get("Content-Encoding") == "gzip":
        raw = gzip.decompress(raw)
    # 微信读书会通过 Set-Cookie 续期 wr_skey，顺手存下来
    if session is not None:
        changed = False
        for header in resp.headers.get_all("Set-Cookie") or []:
            c = SimpleCookie()
            try:
                c.load(header)
            except Exception:
                continue
            for k, morsel in c.items():
                if k.startswith("wr_") and morsel.value and session["cookies"].get(k) != morsel.value:
                    session["cookies"][k] = morsel.value
                    changed = True
        if changed:
            save_session(session)
    try:
        payload = json.loads(raw.decode("utf-8") or "{}")
    except ValueError:
        raise WeReadError(f"{path} 返回的不是 JSON（HTTP {status}）")
    if isinstance(payload, dict):
        code = payload.get("errcode", payload.get("errCode"))
        if status == 401 or code in (-2010, -2012, -2013, -2041):
            raise LoginExpired(payload.get("errmsg") or "登录已过期")
        if status >= 400:
            raise WeReadError(f"{path} HTTP {status}: {payload.get('errmsg') or payload}")
    return payload


# ---------------------------------------------------------------- agent 接口
# 微信读书现在的划线 / 想法要走 Agent 接口（Obsidian 插件 2.x 也是这么做的）。
# 老的 /web/book/bookmarklist 用扫码得到的登录态会返回空列表 —— 2026-12-12 那次
# 同步把 18 本书清空，就是因为这个。

def _gateway(api_name: str, key: str, **params) -> dict:
    body = json.dumps(dict({"api_name": api_name, "skill_version": SKILL_VERSION}, **params)).encode("utf-8")
    req = urllib.request.Request(GATEWAY, data=body, method="POST", headers={
        "Authorization": f"Bearer {key}", "Content-Type": "application/json", "User-Agent": UA,
        "Accept-Encoding": "gzip"})
    try:
        resp = urllib.request.urlopen(req, timeout=25)
    except urllib.error.HTTPError as e:
        resp = e
    raw = resp.read()
    if resp.headers.get("Content-Encoding") == "gzip":
        raw = gzip.decompress(raw)
    try:
        r = json.loads(raw.decode("utf-8") or "{}")
    except ValueError:
        raise WeReadError(f"Agent 接口 {api_name} 返回的不是 JSON")
    code = r.get("errcode") if isinstance(r, dict) else None
    if code not in (None, 0):
        raise WeReadError(f"Agent 接口 {api_name} 出错：{r.get('errmsg') or code}")
    return r


def _plugin_api_key() -> str | None:
    """Obsidian 微信读书插件里存着的 API Key（同一个账号），拿来兜底。
    只有在 config.json 里填了 weread_plugin_data 才会读，默认不碰。"""
    p = _config.load().plugin_data
    if not p:
        return None
    try:
        d = json.loads(p.read_text(encoding="utf-8"))
        return d.get("wereadApiKey") or None
    except (OSError, ValueError):
        return None


def ensure_api_key(session: dict, log=print) -> str | None:
    """拿到可用的 Agent API Key：先用存着的，不行就用登录态向微信读书要一个，再不行用插件里的。"""
    tried = []
    for source in ("session", "fetch", "plugin"):
        if source == "session":
            key = session.get("api_key")
        elif source == "fetch":
            try:
                r = _request("/api/skills/apikeyGet", session=session)
                key = r.get("apikey")
            except LoginExpired:
                raise
            except Exception as e:
                log(f"  （向微信读书申请 API Key 失败：{e}）")
                key = None
        else:
            key = _plugin_api_key()
        if not key or key in tried:
            continue
        tried.append(key)
        try:
            _gateway("/user/notebooks", key, count=1)
        except Exception as e:
            log(f"  （API Key 来源 {source} 不可用：{e}）")
            continue
        if session.get("api_key") != key:
            session["api_key"] = key
            save_session(session)
        return key
    return None


def _describe(obj) -> str:
    """出问题时记一下接口返回了什么结构（只记字段名，不记内容）。"""
    if isinstance(obj, dict):
        return "{" + ", ".join(f"{k}:{type(v).__name__}{'[' + str(len(v)) + ']' if isinstance(v, (list, dict)) else ''}"
                               for k, v in list(obj.items())[:15]) + "}"
    return type(obj).__name__


def fetch_book_notes(bid: str, session: dict, key: str | None, log) -> tuple[dict, dict, list, dict, dict]:
    """返回 (划线响应, 想法响应, 章节列表, 书籍信息, 阅读进度)。Agent 接口优先，失败再退回老接口。"""
    hl = rv = None
    chapters: list = []
    meta: dict = {}
    prog: dict = {}
    if key:
        try:
            hl = _gateway("/book/bookmarklist", key, bookId=bid)
        except Exception as e:
            log(f"    Agent 划线接口失败：{e}")
        try:
            rv = _gateway("/review/list/mine", key, bookid=bid, synckey=0)
        except Exception as e:
            log(f"    Agent 想法接口失败：{e}")
        try:
            ci = _gateway("/book/chapterinfo", key, bookId=bid)
            chapters = ci.get("chapters") or ci.get("updated") or []
        except Exception:
            pass
        try:
            meta = _gateway("/book/info", key, bookId=bid)
        except Exception:
            pass
        try:
            prog = _gateway("/book/getprogress", key, bookId=bid)
        except Exception:
            pass
    if not (hl and hl.get("updated")):
        try:
            old = _request("/web/book/bookmarklist", params={"bookId": bid}, session=session)
            if old.get("updated") or hl is None:
                hl = old
        except LoginExpired:
            if hl is None:
                raise
        except (WeReadError, OSError) as e:
            log(f"    老划线接口也失败：{e}")
    if rv is None:
        try:
            rv = _request("/web/review/list", params={"bookId": bid, "listType": 11, "mine": 1,
                                                      "synckey": 0}, session=session)
        except (WeReadError, OSError):
            rv = {}
    if not chapters:
        try:
            ci = _request("/web/book/chapterInfos", method="POST", body={"bookIds": [bid]}, session=session)
            chapters = ((ci.get("data") or [{}])[0].get("updated")) or []
        except (WeReadError, OSError):
            chapters = []
    if not chapters:
        chapters = (hl or {}).get("chapters") or []
    if not meta.get("title"):
        try:
            meta = _request("/web/book/info", params={"bookId": bid}, session=session)
        except (WeReadError, OSError):
            meta = {}
    if not durations.progress_seconds(prog):
        try:
            alternate = _request("/web/book/getProgress", params={"bookId": bid}, session=session)
            if durations.progress_seconds(alternate) is not None or not prog:
                prog = alternate
        except (WeReadError, OSError):
            pass
    return hl or {}, rv or {}, chapters, meta, prog


# ---------------------------------------------------------------- login

def login_start() -> dict:
    """拿一个登录 uid；二维码内容就是 confirm 链接，用微信扫。"""
    r = _request("/api/auth/getLoginUid")
    uid = r.get("uid")
    if not uid:
        raise WeReadError("没拿到登录二维码，请稍后再试")
    return {"uid": uid, "qr": f"{WEREAD}/web/confirm?uid={uid}"}


def login_poll(uid: str, otp: str = "") -> dict:
    """长轮询等待扫码（微信读书那边最多挂 60 秒）。

    返回 {"state": ...}：
      ok           登录成功（已保存）
      waiting      还没扫 / 还没确认，前端接着轮询
      need_otp     手机上显示了 4 位验证码，要在页面里输入
      otp_wrong    验证码不对
      otp_expired  验证码过期，要刷新二维码
      expired      二维码过期
    """
    try:
        r = _request("/api/auth/getLoginInfo", params={"uid": uid, "otp": otp or ""}, timeout=65)
    except (urllib.error.URLError, TimeoutError, OSError):
        return {"state": "waiting"}
    if r.get("succeed") and r.get("webLoginVid") and r.get("accessToken"):
        session = {
            "cookies": {"wr_vid": str(r["webLoginVid"]), "wr_skey": r["accessToken"]},
            "vid": str(r["webLoginVid"]),
            "login_at": datetime.now().isoformat(timespec="seconds"),
        }
        session.update(fetch_user(session))
        save_session(session)
        try:
            ensure_api_key(session, log=lambda *_: None)
        except Exception:
            pass
        return {"state": "ok", "user": public_user(session)}
    code = r.get("logicCode") or ""
    return {
        "NEED_OTP": {"state": "need_otp"},
        "OTP_NOT_MATCH": {"state": "otp_wrong"},
        "OTP_EXPIRED": {"state": "otp_expired"},
        "LOGIN_TIMEOUT": {"state": "expired"},
    }.get(code, {"state": "waiting"})


def fetch_user(session: dict) -> dict:
    out = {}
    for path, params in (("/api/userInfo", {"userVid": session["vid"]}),
                         ("/web/user", {"userVid": session["vid"]})):
        try:
            u = _request(path, params=params, session=session)
        except Exception:
            continue
        u = u.get("value", u) if isinstance(u, dict) else {}
        if u.get("name"):
            out["name"] = u.get("name")
            out["avatar"] = u.get("avatar") or ""
            break
    return out


def public_user(session: dict | None) -> dict | None:
    if not session:
        return None
    return {"name": session.get("name") or "微信读书用户", "avatar": session.get("avatar") or "",
            "login_at": session.get("login_at")}


def check_login() -> dict:
    """用笔记本列表接口验证登录是否还有效。"""
    s = load_session()
    if not s:
        return {"logged_in": False}
    try:
        nb = _request("/api/user/notebook", session=s)
    except LoginExpired:
        return {"logged_in": False, "expired": True, "user": public_user(s)}
    except Exception as e:  # 网络问题：不算掉线
        return {"logged_in": True, "user": public_user(s), "warning": str(e)}
    return {"logged_in": True, "user": public_user(s), "books": len(nb.get("books") or [])}


# ---------------------------------------------------------------- markdown

FORBIDDEN = re.compile(r'[\\/:*?"<>|\n\r\t]')


def safe_filename(title: str) -> str:
    name = FORBIDDEN.sub("_", title).strip().strip(".")
    return (name or "untitled")[:120]


def fm_value(v) -> str:
    if v is None:
        return ""
    v = str(v)
    if v == "" or re.search(r'(^[\s\'"\[{>|*&!%@`#-])|(: )|(\s$)|\n', v) or v.isdigit():
        return json.dumps(v, ensure_ascii=False)
    return v


def fmt_time(ts) -> str:
    try:
        return datetime.fromtimestamp(int(ts)).strftime("%Y-%m-%d %H:%M:%S")
    except (TypeError, ValueError, OSError):
        return ""


def fmt_date(ts) -> str:
    t = fmt_time(ts)
    return t[:10] if t else ""


def block_id(raw: str) -> str:
    # 和 Obsidian 插件一致：把 _ 换成 -（Obsidian 的块引用不认 _）
    return re.sub(r"[^0-9A-Za-z-]", "-", str(raw).replace("_", "-"))


def quote_lines(text: str) -> str:
    lines = text.strip().splitlines() or [""]
    return lines[0] + "".join("\n> " + ln for ln in lines[1:])


def render_book(meta: dict, notebook: dict, chapters: list, highlights: list,
                reviews: list, progress: dict) -> tuple[str, int]:
    """渲染成插件「合并式模板」的格式，parser.py 能直接解析。返回 (markdown, 划线条数)。"""
    book_id = str(meta.get("bookId") or notebook.get("bookId"))
    title = meta.get("title") or notebook.get("book", {}).get("title") or book_id
    author = meta.get("author") or notebook.get("book", {}).get("author") or ""
    cover = meta.get("cover") or notebook.get("book", {}).get("cover") or ""
    cover = cover.replace("/s_", "/t6_")
    pb = (progress or {}).get("book") or {}
    read_secs = durations.progress_seconds(progress)
    reading_time = durations.pretty(read_secs)
    status = "2" if pb.get("finishTime") else ("1" if pb.get("isStartReading") or pb.get("progress") else "")

    # 章节层级
    chap = {}
    for i, c in enumerate(chapters):
        cu = c.get("chapterUid")
        chap[cu] = {"title": c.get("title") or "", "level": int(c.get("level") or 1),
                    "idx": c.get("chapterIdx") if c.get("chapterIdx") is not None else i}

    # 划线下的想法：type==1 的 review，range 和章节都对得上
    thoughts = {}
    chapter_reviews, book_reviews = [], []
    for item in reviews:
        r = item.get("review", item)
        rtype = r.get("type")
        if rtype == 1 and r.get("range"):
            thoughts.setdefault((r.get("chapterUid"), r.get("range")), []).append(r.get("content") or "")
        elif rtype == 4:
            book_reviews.append(r)
        elif r.get("content"):
            chapter_reviews.append(r)

    def sort_key(h):
        rs = str(h.get("range") or "0-0").split("-")[0]
        c = chap.get(h.get("chapterUid"), {})
        return (c.get("idx", 1 << 30), h.get("chapterUid") or 0, int(rs) if rs.isdigit() else 0)

    out = []
    fm = [
        ("doc_type", "weread-highlights-reviews"),
        ("bookId", json.dumps(book_id)),
        ("title", fm_value(title)),
        ("reviewCount", notebook.get("reviewCount", len(reviews))),
        ("noteCount", notebook.get("noteCount", len(highlights))),
        ("author", fm_value(author)),
        ("cover", cover),
        ("readingStatus", json.dumps(status) if status else ""),
        ("progress", f"{pb.get('progress')}%" if pb.get("progress") is not None else ""),
        ("readingTime", reading_time),
        ("readingDate", fmt_date(pb.get("startReadingTime"))),
        ("isbn", fm_value(meta.get("isbn") or "")),
        ("lastReadDate", fmt_date(pb.get("updateTime"))),
        ("syncedBy", "rizhi"),
    ]
    out.append("---")
    for k, v in fm:
        out.append(f"{k}: {v}" if v not in ("", None) else f"{k}: ")
    out.append("")
    out.append("---")
    intro = re.sub(r"\s+", " ", meta.get("intro") or "").strip()
    out += [
        "# 元数据",
        f"> [!abstract] {title}",
        f"> - ![ {title}|200]({cover})" if cover else f"> - {title}",
        f"> - 书名： {title}",
        f"> - 作者： {author}",
        f"> - 简介： {intro}",
        f"> - 出版时间： {meta.get('publishTime') or ''}",
        f"> - ISBN： {meta.get('isbn') or ''}",
        f"> - 字数： {meta.get('totalWords') or ''}",
        f"> - 分类： {meta.get('category') or ''}",
        f"> - 出版社： {meta.get('publisher') or ''}",
        "",
        "# 高亮划线",
    ]
    last_chapter = object()
    n = 0
    for h in sorted(highlights, key=sort_key):
        text = (h.get("markText") or "").strip()
        if not text:
            continue
        cu = h.get("chapterUid")
        if cu != last_chapter:
            c = chap.get(cu) or {"title": h.get("chapterName") or "", "level": 1}
            if c["title"]:
                out.append("#" * (min(max(c["level"], 1), 3) + 1) + " " + c["title"])
                out.append("")
            last_chapter = cu
        rng = str(h.get("range") or "0-0")
        rs, _, re_ = rng.partition("-")
        link = f"weread://bestbookmark?bookId={book_id}&chapterUid={cu}&rangeStart={rs}&rangeEnd={re_ or rs}"
        out.append(f"> 📌 [{quote_lines(text)}](<{link}>)")
        for t in thoughts.get((cu, rng), []):
            if t.strip():
                out.append("> 💭 " + quote_lines(t))
        out.append(f"> ⏱ {fmt_time(h.get('createTime'))} ^{block_id(h.get('bookmarkId') or f'{book_id}_{cu}_{rng}')}")
        out.append("")
        n += 1

    out.append("")
    out.append("# 读书笔记")
    for r in sorted(chapter_reviews, key=lambda r: r.get("createTime") or 0):
        out.append(f"## {r.get('chapterName') or chap.get(r.get('chapterUid'), {}).get('title', '')}".rstrip())
        if r.get("abstract"):
            out.append("- 原文：" + re.sub(r"\s+", " ", r["abstract"]).strip())
        out.append("- 💬 " + re.sub(r"\n+", " ", (r.get("content") or "").strip()))
        out.append(f"- ⏱ {fmt_time(r.get('createTime'))} ^{block_id(r.get('reviewId', ''))}")
        out.append("")
    out.append("")
    out.append("# 本书评论")
    for i, r in enumerate(book_reviews, 1):
        out.append(f"## 书评 No.{i}")
        out.append(f"{(r.get('content') or '').strip()} ^{block_id(r.get('reviewId', ''))}")
        out.append(f"⏱ {fmt_time(r.get('createTime'))}")
    out.append("")
    return "\n".join(out), n


# ---------------------------------------------------------------- sync

def _existing_files(vault: Path) -> dict[str, Path]:
    """bookId -> 已有的 md 文件（只看笔记库根目录，和插件的默认设置一致）。"""
    found = {}
    for p in vault.glob("*.md"):
        try:
            with open(p, encoding="utf-8") as f:
                head = f.read(1500)
        except OSError:
            continue
        m = re.search(r'^bookId:\s*"?([^"\n]+?)"?\s*$', head, re.M)
        if m:
            found.setdefault(m.group(1).strip(), p)
    return found


def count_highlights(p: Path) -> int:
    try:
        text = p.read_text(encoding="utf-8")
    except OSError:
        return 0
    return len(re.findall(r"^>\s*📌", text, re.M))


def _frontmatter_counts(p: Path) -> tuple[int | None, int | None]:
    try:
        head = p.read_text(encoding="utf-8")[:1500]
    except OSError:
        return None, None
    def grab(k):
        m = re.search(rf"^{k}:\s*(\d+)\s*$", head, re.M)
        return int(m.group(1)) if m else None
    return grab("noteCount"), grab("reviewCount")


def refresh_times(cfg, progress, log):
    """Explicit progress-only check. Never re-render or overwrite the Markdown vault."""
    session = load_session()
    if not session:
        raise LoginExpired("请登录微信读书")
    if cfg.is_sample:
        raise WeReadError("示例书库不使用微信读书时长")
    path = cfg.file("reading_times.json")
    cache = durations.load(path)
    books = {}
    with cfg.books.open(encoding="utf-8") as stream:
        for line in stream:
            b = json.loads(line)
            if b.get("book_id"):
                books[str(b["book_id"])] = b
    checked = changed = failures = 0
    for bid, b in books.items():
        progress(checked, len(books), b["title"])
        value = None
        try:
            data = _request("/web/book/getProgress", params={"bookId": bid}, session=session, timeout=10)
            value = durations.progress_seconds(data)
        except (WeReadError, OSError):
            pass
        if not value and session.get("api_key"):
            try:
                alternate = durations.progress_seconds(_gateway("/book/getprogress", session["api_key"], bookId=bid))
                if alternate is not None:
                    value = alternate
            except (WeReadError, OSError):
                pass
        checked += 1
        if value is None:
            failures += 1
            if failures >= 5:
                log("连续 5 本没有返回有效时长，提前停止，保留已有记录。")
                break
        else:
            failures = 0
            old, source = durations.resolve(b, cache)
            if (old is None and value > 0) or (old is not None and (value > old or (old == value and source == "历史备份"))):
                cache[bid] = {"seconds": value, "source": "progress",
                              "as_of": datetime.now().date().isoformat()}
                changed += 1
                durations.persist(path, cache)
        time.sleep(0.25)
    return f"检查 {checked}/{len(books)} 本，更新 {changed} 本。其余保留原记录。"


def sync(full: bool = False, log=print, progress=lambda done, total, title: None) -> dict:
    session = load_session()
    if not session:
        raise LoginExpired("还没有登录微信读书")
    if _config.load().is_sample:
        raise WeReadError("现在用的是示例数据。先运行 python3 -m rizhi use <你的笔记文件夹>（可以是空文件夹），"
                          "同步下来的笔记会存进那里。")
    vault = vault_dir()
    if not vault.is_dir():
        raise WeReadError(f"找不到笔记库：{vault}")

    nb = _request("/api/user/notebook", session=session)
    books = [b for b in (nb.get("books") or []) if b.get("bookId")]
    log(f"微信读书笔记本里有 {len(books)} 本书")

    try:
        state = json.loads(_state_file().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        state = {}
    existing = _existing_files(vault)

    todo = []
    for b in books:
        bid = str(b["bookId"])
        st = state.get(bid)
        path = existing.get(bid)
        if full or path is None:
            todo.append(b)
            continue
        if st:
            if st.get("sort") != b.get("sort") or st.get("noteCount") != b.get("noteCount") \
                    or st.get("reviewCount") != b.get("reviewCount"):
                todo.append(b)
            continue
        # 第一次用本工具：如果 Obsidian 插件同步过的文件里条数一致，就当它是最新的
        nc, rc = _frontmatter_counts(path)
        if nc == b.get("noteCount") and (rc is None or rc == b.get("reviewCount")):
            state[bid] = {"sort": b.get("sort"), "noteCount": b.get("noteCount"),
                          "reviewCount": b.get("reviewCount"), "file": path.name}
        else:
            todo.append(b)

    log(f"需要更新 {len(todo)} 本" + ("（全量）" if full else "（只拉有变化的）"))
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    written, created, failed, skipped = [], [], [], []
    key = ensure_api_key(session, log=log)
    log("使用微信读书 Agent 接口" if key else "没拿到 API Key，退回老接口（可能拉不全）")
    used_names = {p.name for p in vault.glob("*.md")}

    for i, b in enumerate(todo, 1):
        bid = str(b["bookId"])
        title = (b.get("book") or {}).get("title") or bid
        progress(i - 1, len(todo), title)
        try:
            hl, rv, chapters, meta, prog = fetch_book_notes(bid, session, key, log)
            if not meta.get("title"):
                meta = dict(b.get("book") or {}, **{k: v for k, v in meta.items() if v})
            meta.setdefault("bookId", bid)
            highlights = hl.get("updated") or []
            # An incomplete progress response must not erase the previous cumulative counter.
            prior = existing.get(bid)
            if prior and prior.exists():
                raw = parse_frontmatter(prior.read_text(encoding="utf-8")).metadata
                previous = durations.seconds(raw.get("readingTime"))
                if previous is not None and previous > (durations.progress_seconds(prog) or 0):
                    prog = dict(prog or {}, readingTime=previous)
            md, n = render_book(meta, b, chapters, highlights, rv.get("reviews") or [], prog)
        except LoginExpired:
            raise
        except Exception as e:  # 单本失败不影响其他书
            failed.append(title)
            log(f"  ✗ 《{title}》：{e}")
            continue

        path = existing.get(bid)
        # 保险 1：微信读书说这本书有笔记，却一条划线都没拿到 —— 绝不写文件
        if n == 0 and (b.get("noteCount") or 0) > 0:
            failed.append(title)
            log(f"  ✗ 《{title}》：微信读书说有 {b.get('noteCount')} 条笔记，但没拿到划线，"
                f"跳过（返回结构 {_describe(hl)}）")
            continue
        # 保险 2：新拉到的划线比本地文件里的少 —— 不覆盖，保留本地
        if path is not None and path.exists():
            have = count_highlights(path)
            if n < have:
                skipped.append(title)
                log(f"  ! 《{title}》：本地有 {have} 条、这次只拉到 {n} 条，为安全起见不覆盖")
                continue
        if path is None:
            name = safe_filename(title) + ".md"
            if name in used_names:
                name = safe_filename(title) + f"-{bid}.md"
            path = vault / name
            used_names.add(name)
            created.append(title)
        old = path.read_text(encoding="utf-8") if path.exists() else None
        if old != md:
            if old is not None:
                dst = _backup_dir() / stamp / path.name
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(path, dst)
            path.write_text(md, encoding="utf-8")
            written.append(title)
            log(f"  ✓ 《{title}》 {n} 条划线")
        state[bid] = {"sort": b.get("sort"), "noteCount": b.get("noteCount"),
                      "reviewCount": b.get("reviewCount"), "file": path.name}
        time.sleep(0.12)  # 别把人家接口打太狠

    progress(len(todo), len(todo), "")
    _state_file().parent.mkdir(parents=True, exist_ok=True)
    _state_file().write_text(json.dumps(state, ensure_ascii=False, indent=1), encoding="utf-8")
    session["last_sync"] = datetime.now().isoformat(timespec="seconds")
    save_session(session)
    return {"books_total": len(books), "checked": len(todo), "updated": written,
            "created": created, "failed": failed, "skipped": skipped, "api": "agent" if key else "web",
            "backup": str(_backup_dir() / stamp) if any(t not in created for t in written) else None}


# ---------------------------------------------------------------- cli

def cli(a) -> int:
    if a.cmd == "login":
        s = login_start()
        print("用微信扫这个链接生成的二维码（或把链接发到手机微信里点开）：\n  " + s["qr"])
        while True:
            r = login_poll(s["uid"])
            if r["state"] == "ok":
                print("登录成功：", r["user"]["name"]); return 0
            if r["state"] == "need_otp":
                r = login_poll(s["uid"], input("手机上显示的 4 位验证码：").strip())
                if r["state"] == "ok":
                    print("登录成功：", r["user"]["name"]); return 0
            if r["state"] in ("expired", "otp_expired"):
                print("二维码过期了，重新运行一次。"); return 1
    if a.cmd == "logout":
        clear_session(); print("已退出"); return 0
    if a.cmd == "status":
        print(json.dumps(check_login(), ensure_ascii=False, indent=2)); return 0
    if a.cmd == "sync":
        print(json.dumps(sync(full=a.full), ensure_ascii=False, indent=2)); return 0
    return 1

