# VANGLE 球解 — Windows PowerShell 启动说明脚本（未在 Windows 实机验证）
$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path))
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host "未找到 Node.js。请先安装 Node.js 22.13 或更高版本：https://nodejs.org/"
  Read-Host "按回车退出"; exit 1
}
if (-not (Test-Path "node_modules")) { npm install --no-audit --no-fund }
if (-not (Test-Path "public\models\pose\body16_lite.tflite")) {
  node scripts/fetch-models.mjs lite standard
}
npm run build
$env:VANGLE_SERVE_STATIC = "true"
$env:VANGLE_PORT = "8787"
$env:NODE_ENV = "production"
$env:VANGLE_AI_ENABLED = "false"
$env:VANGLE_OPERATOR_CONFIRMED = "false"
$env:VANGLE_SESSION_SECRET = [guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N")
Write-Host "打开浏览器：http://127.0.0.1:8787"
Start-Job -ScriptBlock { Start-Sleep -Seconds 2; Start-Process "http://127.0.0.1:8787" } | Out-Null
node server/index.mjs
