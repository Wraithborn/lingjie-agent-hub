#!/bin/bash
# 零界 · AgentCompatHub for macOS — build script
# Usage: bash scripts/build.sh [--install]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APP="$ROOT/build/LingJie.app"
RES="$APP/Contents/Resources"

if [ "$(uname -s)" != "Darwin" ] || [ "$(uname -m)" != "arm64" ]; then
  echo "!! 只能在 Apple 芯片（arm64）的 macOS 上编译（当前：$(uname -s) $(uname -m)）" >&2
  exit 1
fi

if [ ! -x "$ROOT/Resources/runtime/node" ] || [ ! -f "$ROOT/Resources/payload/dsh/plugin/package.json" ]; then
  echo "==> 缺少内置运行时或上游插件负载，先执行 scripts/prepare.sh"
  bash "$ROOT/scripts/prepare.sh"
fi

echo "==> 准备应用包结构"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$RES"
cp "$ROOT/Info.plist" "$APP/Contents/Info.plist"
printf 'APPL????' > "$APP/Contents/PkgInfo"

echo "==> 编译 SwiftUI (arm64, macOS 13+)"
swiftc -O -parse-as-library -swift-version 5 \
  -target arm64-apple-macos13.0 \
  -framework SwiftUI -framework AppKit \
  "$ROOT/Sources/main.swift" \
  -o "$APP/Contents/MacOS/LingJie"

echo "==> 图标"
ICON_SRC=""
if [ -f "$ROOT/Resources/AppIcon.icns" ]; then
  ICON_SRC="$ROOT/Resources/AppIcon.icns"
elif [ -f "$ROOT/build/AppIcon.icns" ]; then
  ICON_SRC="$ROOT/build/AppIcon.icns"
else
  python3 "$ROOT/scripts/make_icon.py"
  ICON_SRC="$ROOT/build/AppIcon.icns"
fi
cp "$ICON_SRC" "$RES/AppIcon.icns"

echo "==> 拷贝内置运行时与上游负载 (约 213 MB)"
ditto "$ROOT/Resources/runtime" "$RES/runtime"
ditto "$ROOT/Resources/engine" "$RES/engine"
ditto "$ROOT/Resources/payload" "$RES/payload"
chmod +x "$RES/runtime/node"

echo "==> Ad-hoc 签名"
codesign --force --deep --sign - "$APP" >/dev/null 2>&1 || codesign --force --deep --sign - "$APP"
codesign --verify --deep --strict "$APP"

if [ "${1:-}" = "--install" ]; then
  echo "==> 安装到 /Applications/LingJie.app"
  rm -rf "/Applications/LingJie.app"
  ditto "$APP" "/Applications/LingJie.app"
  codesign --verify --deep --strict "/Applications/LingJie.app"
  echo "installed: /Applications/LingJie.app"
fi

echo "==> 完成：$APP ($(du -sh "$APP" | cut -f1))"
