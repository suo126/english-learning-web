@echo off
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-local.ps1" -OpenBrowser
if errorlevel 1 (
  echo.
  echo 启动失败，请查看上方报错或 data\server.log
  pause
)
