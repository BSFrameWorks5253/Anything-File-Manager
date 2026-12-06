@echo off
title Anything File Manager - Tauri Live Edit
cd /d "%~dp0"
echo Starting Vite + Live Edit (4321) + Tauri Dev...
call npm run tauri:live
pause
