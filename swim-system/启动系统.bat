@echo off
chcp 65001 >nul
cd /d "%~dp0backend"
echo 启动成绩查询系统： http://127.0.0.1:8000
python app.py
pause
