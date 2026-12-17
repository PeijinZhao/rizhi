"""
微信读书同步（实验性功能）
==========================
直接从微信读书拉取你的划线 / 想法，写成 Markdown 笔记（和 Obsidian 微信读书
插件的模板是同一种格式），不用 Obsidian 也能用。

只用微信读书官方开放的 API Key，走官方的 Agent 接口
（获取 Key：https://weread.qq.com/r/weread-skills
  接口说明：https://github.com/Tencent/WeChatReading ）：

  1. 打开上面的页面，用手机微信扫码登录，复制页面上的 Key（wrk- 开头）；
  2. 在日知的「更新与导入」里粘贴，或者在终端运行 python3 -m rizhi weread key。

日知不做网页版扫码登录，也不保存微信读书的登录 cookie。官方接口以后仍可能
调整。本项目和微信读书、腾讯没有任何关系。

只用 Python 标准库。被 server.py 调用；也可以单独在终端里用：

    python3 -m rizhi weread key        # 粘贴 API Key（输入时不显示）
    python3 -m rizhi weread status
    python3 -m rizhi weread sync       # 增量同步（只拉有变化的书）
    python3 -m rizhi weread sync --full
    python3 -m rizhi weread logout     # 删掉本机保存的 Key

Key 从哪里来（按顺序取第一个）：
  1. 在日知里粘贴保存的：<数据文件夹>/weread/session.json（只有你自己的账户能读）；
  2. 环境变量 WEREAD_API_KEY（和官方 Skill 用的是同一个）；
  3. config.json 里填了 weread_plugin_data 时，读 Obsidian 微信读书插件存的那一份。

安全做法：
  - 覆盖已有的书籍笔记前，旧文件先备份到 <数据文件夹>/weread/backup/<时间>/；
  - 只写入笔记库根目录下以书名命名的 .md 文件，不碰其他文件；
  - 已有文件按 frontmatter 里的 bookId 对应，不会因为改过文件名而重复创建；
  - 划线比本地少、或者这本书的想法没拉下来时，这本书不覆盖。
"""
from __future__ import annotations

import gzip
import json
import os
import re
import shutil
import time
import urllib.error
import urllib.request
from datetime import datetime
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


GATEWAY = "https://i.weread.qq.com/api/agent/gateway"
KEY_PAGE = "https://weread.qq.com/r/weread-skills"
SKILL_VERSION = "1.0.7"          # 对应 Tencent/WeChatReading 的版本，每次请求都要带上
UA = "rizhi (+https://github.com/PeijinZhao/rizhi)"
SOURCE_LABEL = {"saved": "日知里保存的 Key", "env": "环境变量 WEREAD_API_KEY",
                "plugin": "Obsidian 微信读书插件"}


def vault_dir() -> Path:
    return _config.load().vault


class LoginExpired(Exception):
    """没有可用的 API Key，或者 Key 已经失效。"""


class WeReadError(Exception):
    pass


# ---------------------------------------------------------------- key 存储
# session.json 里只放：api_key（只有你粘贴的才写进来）、name、avatar、saved_at、last_sync。
# 旧版扫码登录留下的 cookie（wr_vid / wr_skey）读到时会被抹掉，之前换到的 Key 继续用。

_LEGACY = ("cookies", "vid", "login_at")


def _write_store(s: dict) -> None:
    _session_file().parent.mkdir(parents=True, exist_ok=True)
    tmp = _session_file().with_suffix(".tmp")
    tmp.write_text(json.dumps(s, ensure_ascii=False, indent=2), encoding="utf-8")
    try:
        os.chmod(tmp, 0o600)
    except OSError:
        pass
    os.replace(tmp, _session_file())


def _read_store() -> dict:
    try:
        s = json.loads(_session_file().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    if not isinstance(s, dict):
        return {}
    if any(k in s for k in _LEGACY):
        if s.get("login_at") and not s.get("saved_at"):
            s["saved_at"] = s["login_at"]
        for k in _LEGACY:
            s.pop(k, None)
        if s.get("api_key") or s.get("last_sync"):
            _write_store(s)
        else:
            clear_session()
            return {}
    return s


def _env_key() -> str | None:
    return (os.environ.get("WEREAD_API_KEY") or "").strip() or None


def _plugin_api_key() -> str | None:
    """Obsidian 微信读书插件里存着的 API Key（同一个账号）。
    只有在 config.json 里填了 weread_plugin_data 才会读，默认不碰。"""
    p = _config.load().plugin_data
    if not p:
        return None
    try:
        d = json.loads(p.read_text(encoding="utf-8"))
        return (d.get("wereadApiKey") or "").strip() or None
    except (OSError, ValueError, AttributeError):
        return None


def current_key() -> tuple[str | None, str]:
    """返回 (key, 来源)。来源是 saved / env / plugin；没有 Key 时是 (None, "")。"""
    s = _read_store()
    if s.get("api_key"):
        return s["api_key"], "saved"
    k = _env_key()
    if k:
        return k, "env"
    k = _plugin_api_key()
    if k:
        return k, "plugin"
    return None, ""


def load_session() -> dict | None:
    key, src = current_key()
    if not key:
        return None
    return dict(_read_store(), api_key=key, source=src)


def save_session(s: dict) -> None:
    """只把你在日知里粘贴的 Key 写进文件；环境变量和插件里的 Key 不复制到别处。"""
    d = {k: v for k, v in s.items() if k != "source"}
    if s.get("source") in ("env", "plugin"):
        d.pop("api_key", None)
    _write_store(d)


def clear_session() -> None:
    try:
        _session_file().unlink()
    except FileNotFoundError:
        pass


def _clean_key(raw) -> str:
    k = str(raw or "").strip()
    k = re.sub(r"^(export\s+)?WEREAD_API_KEY\s*=\s*", "", k)   # 整行 export 也认
    k = k.strip().strip("'\"").strip()
    if not k:
        raise WeReadError("先把 API Key 粘贴进来")
    if re.search(r"\s", k) or len(k) > 500:
        raise WeReadError("这看起来不像一个 API Key：Key 是一串以 wrk- 开头、中间没有空格的字符")
    return k


def save_key(raw) -> dict:
    """检查 Key 能用以后存到本机，返回账号信息。"""
    key = _clean_key(raw)
    try:
        u = _gateway("/user", key)
    except LoginExpired as e:
        raise WeReadError(f"这个 Key 用不了（{e}）。回到官方的 API Key 页面重新复制一次试试")
    except WeReadError as e:
        raise WeReadError(f"这个 Key 没能通过检查：{e}")
    s = _read_store()
    s.update(api_key=key, name=u.get("name") or "", avatar=u.get("avatar") or "",
             saved_at=datetime.now().isoformat(timespec="seconds"))
    _write_store(s)
    return public_user(dict(s, source="saved"))


# ---------------------------------------------------------------- 官方 Agent 接口

_upgrade_note = None
_AUTH_HINT = re.compile(r"api ?key|apikey|token|unauthori[sz]ed|鉴权|授权|未登录|登录.{0,2}(过期|失效)|"
                        r"key.{0,6}(无效|失效|过期|错误|不存在)", re.I)


def _looks_like_auth(code, msg: str) -> bool:
    return code in (401, 403, -2010, -2012, -2013, -2041) or bool(_AUTH_HINT.search(msg or ""))


def _gateway(api_name: str, key: str, **params) -> dict:
    """POST 到官方网关。业务参数和 api_name、skill_version 平铺在同一层（官方要求）。"""
    global _upgrade_note
    body = json.dumps(dict(params, api_name=api_name, skill_version=SKILL_VERSION)).encode("utf-8")
    for attempt in (1, 2):
        req = urllib.request.Request(GATEWAY, data=body, method="POST", headers={
            "Authorization": f"Bearer {key}", "Content-Type": "application/json",
            "User-Agent": UA, "Accept-Encoding": "gzip"})
        try:
            resp = urllib.request.urlopen(req, timeout=25)
            status = resp.status
        except urllib.error.HTTPError as e:
            resp, status = e, e.code
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            if attempt == 1:
                time.sleep(1.0)
                continue
            raise WeReadError(f"连不上微信读书（{api_name}）：{getattr(e, 'reason', e)}")
        break
    raw = resp.read()
    if resp.headers.get("Content-Encoding") == "gzip":
        raw = gzip.decompress(raw)
    try:
        r = json.loads(raw.decode("utf-8") or "{}")
    except ValueError:
        r = None
    if not isinstance(r, dict):
        if status in (401, 403):
            raise LoginExpired("API Key 无效或已失效")
        raise WeReadError(f"{api_name} 返回的不是 JSON（HTTP {status}）")
    code = r.get("errcode", r.get("errCode"))
    msg = str(r.get("errmsg") or r.get("errMsg") or "")
    if status in (401, 403) or (code not in (None, 0) and _looks_like_auth(code, msg)):
        raise LoginExpired(msg or "API Key 无效或已失效")
    if code not in (None, 0):
        raise WeReadError(f"{api_name} 出错：{msg or code}")
    if status >= 400:
        raise WeReadError(f"{api_name} HTTP {status}")
    if r.get("upgrade_info"):
        _upgrade_note = r["upgrade_info"]
    return r


def _soft(api_name: str, key: str, **params) -> dict:
    """可有可无的信息（书籍详情、目录、进度）：拿不到就算了，但 Key 失效要报出来。"""
    try:
        return _gateway(api_name, key, **params)
    except LoginExpired:
        raise
    except (WeReadError, OSError):
        return {}


def fetch_notebooks(key: str, page_size: int = 100) -> list[dict]:
    """所有有笔记的书。按 lastSort 游标翻页，直到 hasMore=0。"""
    books, seen, last = [], set(), None
    for _ in range(500):
        params = {"count": page_size}
        if last is not None:
            params["lastSort"] = last
        r = _gateway("/user/notebooks", key, **params)
        page = [b for b in (r.get("books") or []) if b.get("bookId")]
        for b in page:
            if str(b["bookId"]) not in seen:
                seen.add(str(b["bookId"]))
                books.append(b)
        nxt = page[-1].get("sort") if page else None
        if not r.get("hasMore") or nxt is None or nxt == last:
            break
        last = nxt
    return books


def fetch_reviews(bid: str, key: str, page_size: int = 50) -> dict:
    """这本书里我写的全部想法 / 点评。按 synckey 翻页 —— 一页默认只有 20 条。"""
    out, seen, synckey = [], set(), 0
    for _ in range(200):
        r = _gateway("/review/list/mine", key, bookid=bid, synckey=synckey, count=page_size)
        items = r.get("reviews") or []
        for it in items:
            rid = (it.get("review") or it).get("reviewId")
            if rid and rid in seen:
                continue
            if rid:
                seen.add(rid)
            out.append(it)
        nxt = r.get("synckey")
        if not r.get("hasMore") or not items or nxt in (None, synckey):
            break
        synckey = nxt
    return {"reviews": out}


def _merge_readinfo(prog: dict, ri: dict) -> dict:
    """/book/getprogress 缺的字段（累计时长、开始阅读日期等）用 /book/readinfo 补上。"""
    pb = dict((prog or {}).get("book") or {})
    detail = ri.get("readDetail") or {}
    total = detail.get("totalReadingTime")
    found = [v for v in (durations.progress_seconds(prog), durations.progress_seconds(ri),
                         total if type(total) is int and total >= 0 else None) if v is not None]
    if found:
        pb["readingTime"] = max(found)
    if not pb.get("startReadingTime") and ri.get("readingBookDate"):
        pb["startReadingTime"] = ri["readingBookDate"]
    if pb.get("progress") is None and ri.get("readingProgress") is not None:
        pb["progress"] = ri["readingProgress"]
    if not pb.get("finishTime") and ri.get("finishedDate"):
        pb["finishTime"] = ri["finishedDate"]
    if not pb.get("updateTime") and detail.get("lastReadingDate"):
        pb["updateTime"] = detail["lastReadingDate"]
    return dict(prog or {}, book=pb)


def fetch_book_notes(bid: str, key: str, notebook: dict, log) -> tuple[dict, dict, list, dict, dict]:
    """返回 (划线响应, 想法响应, 章节列表, 书籍信息, 阅读进度)。
    划线或想法拉不全就抛异常：这本书这次不更新，本地文件原样保留。"""
    hl = _gateway("/book/bookmarklist", key, bookId=bid)
    try:
        rv = fetch_reviews(bid, key)
    except LoginExpired:
        raise
    except Exception as e:
        if (notebook.get("reviewCount") or 0) > 0:
            raise WeReadError(f"想法没拉下来（{e}），为了不丢想法，这本书先不更新")
        rv = {"reviews": []}
    ci = _soft("/book/chapterinfo", key, bookId=bid)
    chapters = ci.get("chapters") or ci.get("updated") or hl.get("chapters") or []
    meta = _soft("/book/info", key, bookId=bid)
    prog = _soft("/book/getprogress", key, bookId=bid)
    if not durations.progress_seconds(prog) or not (prog.get("book") or {}).get("startReadingTime"):
        ri = _soft("/book/readinfo", key, bookId=bid)
        if ri:
            prog = _merge_readinfo(prog, ri)
    return hl, rv, chapters, meta, prog


def _describe(obj) -> str:
    """出问题时记一下接口返回了什么结构（只记字段名，不记内容）。"""
    if isinstance(obj, dict):
        return "{" + ", ".join(f"{k}:{type(v).__name__}{'[' + str(len(v)) + ']' if isinstance(v, (list, dict)) else ''}"
                               for k, v in list(obj.items())[:15]) + "}"
    return type(obj).__name__


# ---------------------------------------------------------------- 账号状态

def public_user(session: dict | None) -> dict | None:
    if not session:
        return None
    return {"name": session.get("name") or "微信读书用户", "avatar": session.get("avatar") or "",
            "saved_at": session.get("saved_at"), "source": session.get("source") or ""}


def check_login() -> dict:
    """用 /user 验证 Key 还能不能用（顺便更新昵称和头像）。"""
    s = load_session()
    if not s:
        return {"logged_in": False}
    try:
        u = _gateway("/user", s["api_key"])
    except LoginExpired:
        return {"logged_in": False, "expired": True, "user": public_user(s)}
    except Exception as e:  # 网络问题：不算失效
        return {"logged_in": True, "user": public_user(s), "warning": str(e)}
    if u.get("name") and (u.get("name") != s.get("name") or u.get("avatar") != s.get("avatar")):
        s.update(name=u.get("name"), avatar=u.get("avatar") or "")
        save_session(s)
    return {"logged_in": True, "user": public_user(s)}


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
        ts = int(ts)
    except (TypeError, ValueError):
        return ""
    if ts <= 0:  # 没有日期时接口给 0；以前会被写成 1970-01-01（美国时区是 1969-12-31）
        return ""
    try:
        return datetime.fromtimestamp(ts).strftime("%Y-%m-%d %H:%M:%S")
    except (ValueError, OSError, OverflowError):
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


def _needs_update(st: dict, b: dict) -> bool:
    same_counts = st.get("noteCount") == b.get("noteCount") and st.get("reviewCount") == b.get("reviewCount")
    if st.get("api") == "agent":
        return not same_counts or st.get("sort") != b.get("sort")
    # 旧版按网页接口记下的状态：sort 的口径不一定一样，只比条数，免得第一次全部重拉
    return not same_counts


def _state_entry(b: dict, path: Path) -> dict:
    return {"sort": b.get("sort"), "noteCount": b.get("noteCount"),
            "reviewCount": b.get("reviewCount"), "file": path.name, "api": "agent"}


def refresh_times(cfg, progress, log):
    """只核对阅读时长：逐本查累计时长，写进缓存。不重写任何 Markdown。"""
    key, _src = current_key()
    if not key:
        raise LoginExpired("还没有填微信读书 API Key")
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
            value = durations.progress_seconds(_gateway("/book/getprogress", key, bookId=bid))
        except LoginExpired:
            raise
        except (WeReadError, OSError):
            pass
        if not value:  # 0 有时只是占位，再问一次单书阅读明细
            try:
                ri = _gateway("/book/readinfo", key, bookId=bid)
                total = (ri.get("readDetail") or {}).get("totalReadingTime")
                found = [v for v in (durations.progress_seconds(ri),
                                     total if type(total) is int and total >= 0 else None) if v is not None]
                if found and (value is None or max(found) > value):
                    value = max(found)
            except LoginExpired:
                raise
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
        raise LoginExpired("还没有填微信读书 API Key")
    if _config.load().is_sample:
        raise WeReadError("现在用的是示例数据。先运行 python3 -m rizhi use <你的笔记文件夹>（可以是空文件夹），"
                          "同步下来的笔记会存进那里。")
    vault = vault_dir()
    if not vault.is_dir():
        raise WeReadError(f"找不到笔记库：{vault}")
    key = session["api_key"]
    log(f"用微信读书官方 API Key（{SOURCE_LABEL.get(session.get('source'), '')}）")

    books = fetch_notebooks(key)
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
            if _needs_update(st, b):
                todo.append(b)
            continue
        # 第一次用本工具：如果 Obsidian 插件同步过的文件里条数一致，就当它是最新的
        nc, rc = _frontmatter_counts(path)
        if nc == b.get("noteCount") and (rc is None or rc == b.get("reviewCount")):
            state[bid] = _state_entry(b, path)
        else:
            todo.append(b)

    log(f"需要更新 {len(todo)} 本" + ("（全量）" if full else "（只拉有变化的）"))
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    written, created, failed, skipped = [], [], [], []
    used_names = {p.name for p in vault.glob("*.md")}

    for i, b in enumerate(todo, 1):
        bid = str(b["bookId"])
        title = (b.get("book") or {}).get("title") or bid
        progress(i - 1, len(todo), title)
        try:
            hl, rv, chapters, meta, prog = fetch_book_notes(bid, key, b, log)
            if not meta.get("title"):
                meta = dict(b.get("book") or {}, **{k: v for k, v in meta.items() if v})
            meta.setdefault("bookId", bid)
            highlights = hl.get("updated") or []
            # 进度接口偶尔返回不完整的时长：不能把以前记下的累计时长改小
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
            log(f"  ✗ 《{title}》：微信读书说有 {b.get('noteCount')} 条划线，但没拿到，"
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
        state[bid] = _state_entry(b, path)
        time.sleep(0.12)  # 别把人家接口打太狠

    progress(len(todo), len(todo), "")
    if _upgrade_note:
        log(f"（微信读书提示接口有新版本：{str(_upgrade_note)[:200]}。不影响这次同步。）")
    _state_file().parent.mkdir(parents=True, exist_ok=True)
    _state_file().write_text(json.dumps(state, ensure_ascii=False, indent=1), encoding="utf-8")
    session["last_sync"] = datetime.now().isoformat(timespec="seconds")
    save_session(session)
    return {"books_total": len(books), "checked": len(todo), "updated": written,
            "created": created, "failed": failed, "skipped": skipped, "api": "agent",
            "backup": str(_backup_dir() / stamp) if any(t not in created for t in written) else None}


# ---------------------------------------------------------------- cli

def cli(a) -> int:
    if a.cmd in ("key", "login"):
        raw = getattr(a, "key", None)
        if not raw:
            import getpass
            print(f"1. 打开 {KEY_PAGE} ，用手机微信扫码登录")
            print("2. 点「复制 Key」（wrk- 开头）")
            raw = getpass.getpass("3. 粘贴到这里，回车（输入时不显示）：")
        try:
            u = save_key(raw)
        except WeReadError as e:
            print(e)
            print(f"官方页面：{KEY_PAGE}")
            return 1
        print(f"已保存。微信读书账号：{u['name']}")
        return 0
    if a.cmd == "logout":
        clear_session()
        key, src = current_key()
        print("已删除本机保存的 API Key。")
        if key:
            print(f"注意：{SOURCE_LABEL[src]}里还有一个 Key，日知会继续用它。")
        return 0
    if a.cmd == "status":
        print(json.dumps(check_login(), ensure_ascii=False, indent=2))
        return 0
    if a.cmd == "sync":
        try:
            print(json.dumps(sync(full=a.full), ensure_ascii=False, indent=2))
        except LoginExpired as e:
            print(f"{e}。先运行 python3 -m rizhi weread key")
            return 1
        return 0
    return 1
