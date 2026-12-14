@echo off
chcp 65001 >nul
cd /d "%~dp0site"
echo 本地预览：http://127.0.0.1:8100
start "" http://127.0.0.1:8100
python -m http.server 8100 --bind 127.0.0.1
