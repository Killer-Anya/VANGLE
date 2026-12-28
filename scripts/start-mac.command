#!/bin/bash
# VANGLE 球解 — macOS 一键本地启动（构建后由网关同源托管静态文件）。
set -euo pipefail
cd "$(dirname "$0")/.."
if ! command -v node >/dev/null 2>&1; then
  echo "未找到 Node.js。请先安装 Node.js 22.13 或更高版本：https://nodejs.org/"
  read -r -p "按回车退出…" _; exit 1
fi
if [ ! -d node_modules ]; then echo "首次运行：安装依赖…"; npm install --no-audit --no-fund; fi
if [ ! -f public/models/pose/body16_lite.tflite ]; then
  echo "下载官方姿态模型权重（不提交 Git）…"; node scripts/fetch-models.mjs lite standard || echo "模型未全部下载；分析时界面会提示缺少权重。"
fi
echo "构建 PWA…"; npm run build
echo "启动 VANGLE：http://127.0.0.1:8787 （关闭此终端或 Ctrl+C 停止）"
( sleep 2; open "http://127.0.0.1:8787" ) &
export VANGLE_SERVE_STATIC=true
export VANGLE_PORT=8787
export NODE_ENV=production
export VANGLE_AI_ENABLED=false
export VANGLE_OPERATOR_CONFIRMED=false
export VANGLE_SESSION_SECRET="${VANGLE_SESSION_SECRET:-$(openssl rand -hex 32 2>/dev/null || echo local-session-secret-change-me-please)}"
node server/index.mjs
