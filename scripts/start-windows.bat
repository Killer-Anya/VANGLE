@echo off
REM VANGLE Windows 启动入口：调用 PowerShell 说明脚本（未在 Windows 实机验证）。
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-windows.ps1"
pause
