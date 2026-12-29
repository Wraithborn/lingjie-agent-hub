#!/bin/bash
# 零界 · AgentCompatHub for macOS — 打包 DMG 与 ZIP 安装包
# 用法: bash scripts/package.sh
# 产物: build/LingJie-AgentCompatHub-<version>-macOS-arm64.dmg / .zip（并打印 SHA-256）
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APP="$ROOT/build/LingJie.app"

bash "$ROOT/scripts/build.sh"

VERSION="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$ROOT/Info.plist")"
OUT_DMG="$ROOT/build/LingJie-AgentCompatHub-${VERSION}-macOS-arm64.dmg"
OUT_ZIP="$ROOT/build/LingJie-AgentCompatHub-${VERSION}-macOS-arm64.zip"
STAGE="$ROOT/build/dmg-root"

echo "==> 组装 DMG 内容"
rm -rf "$STAGE"
mkdir -p "$STAGE"
ditto "$APP" "$STAGE/LingJie.app"
ln -s /Applications "$STAGE/Applications"
cp "$ROOT/使用说明.txt" "$STAGE/使用说明.txt"
chmod 644 "$STAGE/使用说明.txt"

echo "==> 生成 DMG"
rm -f "$OUT_DMG"
hdiutil create -volname "LingJie AgentCompatHub ${VERSION}" -srcfolder "$STAGE" -ov -format UDZO "$OUT_DMG" >/dev/null
hdiutil verify "$OUT_DMG" >/dev/null
rm -rf "$STAGE"

echo "==> 生成 ZIP"
rm -f "$OUT_ZIP"
ditto -c -k --sequesterRsrc --keepParent "$APP" "$OUT_ZIP"

echo "==> 完成"
ls -l "$OUT_DMG" "$OUT_ZIP"
shasum -a 256 "$OUT_DMG" "$OUT_ZIP"
