@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist "dist\index.html" (
  echo 正在首次构建 METEOR // TI 桌面端界面...
  call npm run build
)
start "" /B "%~dp0node_modules\.bin\electron.cmd" .
