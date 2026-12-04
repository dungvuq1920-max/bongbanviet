@echo off
rem Chạy app fanpage tự động của BÓNG BÀN VIỆT (mở http://localhost:24700)
cd /d "%~dp0.."
start "" http://localhost:24700
node fanpage\server.js
pause
