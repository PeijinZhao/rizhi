#!/bin/bash
# 双击打开阅读大脑（macOS）。第一次如果提示“无法验证开发者”：右键 → 打开。
cd "$(dirname "$0")" || exit 1
if ! command -v python3 >/dev/null 2>&1; then
  echo "没找到 python3。请先安装 Python 3.10 或更新的版本：https://www.python.org/downloads/"
  read -r -p "按回车键关闭…" _
  exit 1
fi
python3 -m reading_brain start || read -r -p "出错了，看看上面的提示。按回车键关闭…" _
