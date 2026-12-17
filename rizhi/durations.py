"""Reading duration is a cumulative per-book counter, never a sum of syncs."""
from __future__ import annotations

import json
import re
from pathlib import Path


def seconds(value):
    """Parse explicit durations. Naked numbers in Markdown have no reliable unit."""
    if not isinstance(value, str):
        return None
    value = re.sub(r"\s+", "", value)
    match = re.fullmatch(r"(?:(\d+)(?:小时|时|h))?(?:(\d+)(?:分钟|分|min))?(?:(\d+)(?:秒钟|秒|s))?", value, re.I)
    if not match or not value:
        return None
    return sum(int(x or 0)*m for x,m in zip(match.groups(), (3600,60,1)))


def progress_seconds(progress):
    """The plugin and the older sync adapter use different names for this field."""
    if not isinstance(progress, dict):
        return None
    found = []
    for part in (progress.get("book"), progress):
        if not isinstance(part, dict):
            continue
        for field in ("readingTime", "recordReadingTime"):
            val = part.get(field)
            if type(val) is int and val >= 0:
                found.append(val)
            elif isinstance(val, str) and re.fullmatch(r"\d{1,12}", val):
                found.append(int(val))
    return max(found, default=None)


def pretty(value):
    if value is None:
        return ""
    hours, rest = divmod(value, 3600)
    minutes, secs = divmod(rest, 60)
    return f"{hours}小时{minutes}分钟" + (f"{secs}秒" if secs else "")


def load(path: Path):
    if not path.exists():
        return {}
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError("时长缓存格式有误")
    return data


def persist(path: Path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.chmod(0o600)
    tmp.replace(path)


def resolve(book, cache):
    """Prefer a valid current note over historical fallback. Keep newer cumulative progress."""
    raw = book.get("reading_time")
    local = seconds(raw)
    bid = book.get("book_id")
    source = "笔记" if local is not None else ("格式异常" if raw else "未记录")
    rec = cache.get(str(bid), {}) if bid else {}
    value = rec.get("seconds")
    if type(value) is int and value >= 0:
        # Some sync adapters return zero as a placeholder even for previously read books.
        if rec.get("source") == "backup" and (local is None or (local == 0 and value > 0)):
            return value, "历史备份"
        if rec.get("source") == "progress" and (local is None or value >= local):
            return value, "微信进度"
    return local, source

