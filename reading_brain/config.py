"""配置：笔记在哪、生成的数据放哪。

配置文件是仓库根目录下的 config.json（第一次运行时自动生成，已被 .gitignore 忽略）。
也可以用环境变量 RB_CONFIG 指向别处的配置文件。

    {
      "vault": "examples/sample_vault",   # 你的笔记文件夹（一本书一个 .md）
      "data_dir": "data",                 # 生成的检索台和你的数据放这里
      "port": 8765                        # 本地小服务的端口
    }

相对路径都相对于仓库根目录。
"""
from __future__ import annotations

import json
import os
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PACKAGE = Path(__file__).resolve().parent
SAMPLE_VAULT = ROOT / "examples" / "sample_vault"

DEFAULTS = {
    "vault": "examples/sample_vault",
    "data_dir": "data",
    "port": 8765,
    # 可选：Obsidian 微信读书插件的 data.json 路径。填了以后，同步时如果拿不到
    # 微信读书的接口密钥，会退回去读插件里存的那一份。默认不读。
    "weread_plugin_data": "",
}


def config_path() -> Path:
    env = os.environ.get("RB_CONFIG")
    return Path(env).expanduser().resolve() if env else ROOT / "config.json"


def _resolve(p: str) -> Path:
    path = Path(p).expanduser()
    return path if path.is_absolute() else (ROOT / path)


@dataclass
class Config:
    raw: dict

    @property
    def vault(self) -> Path:
        return _resolve(os.environ.get("RB_VAULT") or self.raw.get("vault") or DEFAULTS["vault"])

    @property
    def data(self) -> Path:
        return _resolve(os.environ.get("RB_DATA") or self.raw.get("data_dir") or DEFAULTS["data_dir"])

    @property
    def port(self) -> int:
        try:
            return int(os.environ.get("RB_PORT") or self.raw.get("port") or DEFAULTS["port"])
        except ValueError:
            return DEFAULTS["port"]

    @property
    def is_sample(self) -> bool:
        try:
            return self.vault.resolve() == SAMPLE_VAULT.resolve()
        except OSError:
            return False

    @property
    def plugin_data(self) -> Path | None:
        p = (self.raw.get("weread_plugin_data") or "").strip()
        return _resolve(p) if p else None

    # ---- 数据文件 ----
    @property
    def parsed(self) -> Path:
        return self.data / "parsed"

    @property
    def entries(self) -> Path:
        return self.parsed / "entries.jsonl"

    @property
    def books(self) -> Path:
        return self.parsed / "books.jsonl"

    @property
    def page(self) -> Path:
        return self.data / "阅读大脑.html"

    def file(self, name: str) -> Path:
        return self.data / name

    @property
    def weread_dir(self) -> Path:
        return self.data / "weread"


def load() -> Config:
    p = config_path()
    raw: dict = {}
    if p.exists():
        try:
            raw = json.loads(p.read_text(encoding="utf-8"))
            if not isinstance(raw, dict):
                raw = {}
        except ValueError:
            raise SystemExit(f"配置文件不是合法的 JSON：{p}")
    return Config({**DEFAULTS, **raw})


def save(updates: dict) -> Config:
    p = config_path()
    raw = {}
    if p.exists():
        try:
            raw = json.loads(p.read_text(encoding="utf-8"))
        except ValueError:
            raw = {}
    raw = {**DEFAULTS, **raw, **updates}
    p.write_text(json.dumps(raw, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return Config(raw)


def ensure() -> Config:
    """第一次运行：没有 config.json 就写一份默认的（指向示例数据）。"""
    if not config_path().exists():
        return save({})
    return load()
