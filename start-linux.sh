#!/bin/sh
# 打开阅读大脑（Linux）：在终端里运行 ./start-linux.sh
cd "$(dirname "$0")" || exit 1
if ! command -v python3 >/dev/null 2>&1; then
  echo "没找到 python3。请先用系统的包管理器安装 Python 3.10 或更新的版本。"
  exit 1
fi
exec python3 -m reading_brain start "$@"
