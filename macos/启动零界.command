#!/bin/bash
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"

find_node() {
  for cand in \
    "$(command -v node 2>/dev/null || true)" \
    "/opt/homebrew/bin/node" \
    "/usr/local/bin/node" \
    "$HOME/.nvm/current/bin/node" \
    "/Applications/DeepSeek Harness.app/Contents/Resources/runtime/bin/node" \
    "$HOME/Applications/DeepSeek Harness.app/Contents/Resources/runtime/bin/node"; do
    if [ -n "$cand" ] && [ -x "$cand" ]; then
      echo "$cand"
      return 0
    fi
  done
  local dsh_node
  dsh_node="$(find "/Applications/DeepSeek Harness.app/Contents/Resources/runtime" "$HOME/.dsh/dsh-runtimes" "$HOME/.workbuddy/binaries/node" -type f -name node 2>/dev/null | head -n 1 || true)"
  if [ -n "$dsh_node" ] && [ -x "$dsh_node" ]; then
    echo "$dsh_node"
    return 0
  fi
  return 1
}

NODE_BIN="$(find_node || true)"
if [ -z "$NODE_BIN" ]; then
  echo "=========================================="
  echo "[零界 macOS] 未检测到 Node.js"
  echo "请先安装 Node.js (建议 20+)："
  echo "  brew install node"
  echo "或前往 https://nodejs.org 下载 macOS 安装包"
  echo "=========================================="
  read -r -p "按回车键退出..."
  exit 1
fi

echo "[零界 macOS] 使用 Node: $NODE_BIN ($("$NODE_BIN" -v))"
echo "[零界 macOS] 正在启动本地控制台 http://127.0.0.1:50188 ..."
echo "[提示] 关闭此终端窗口即可退出零界控制台"
echo ""

(sleep 1 && open "http://127.0.0.1:50188" >/dev/null 2>&1 || true) &
exec "$NODE_BIN" "$DIR/server.mjs"
