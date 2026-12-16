@echo off
chcp 65001 >nul
rem 双击打开日知（Windows）
cd /d "%~dp0"
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 -m rizhi start
) else (
  python -m rizhi start
)
if errorlevel 1 (
  echo.
  echo 没能启动。请确认装了 Python 3.10 或更新的版本：https://www.python.org/downloads/
  echo 安装时记得勾选 Add python.exe to PATH。
  pause
)
