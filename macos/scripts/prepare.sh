#!/bin/bash
# 零界 · AgentCompatHub for macOS — 拉取内置运行时与上游插件负载
#
# 用法: bash scripts/prepare.sh [--force]
#
# 本脚本只下载两类「构建输入」，不会提交进仓库：
#   1. Node.js v22.19.0 官方 darwin-arm64 二进制 → Resources/runtime/node
#   2. 上游 Release 的 lingjie-dsh.zip（v1.0.9）  → Resources/payload/dsh/plugin
#      （解压后再覆盖 Resources/payload-overlay/ 里的 macOS 兼容补丁）
#
# 可用环境变量：
#   LINGJIE_NODE_MIRROR   替换 Node 下载源（默认 https://nodejs.org/dist）
#   LINGJIE_NODE_TARBALL  使用本地已下载的 node-v22.19.0-darwin-arm64.tar.gz
#   LINGJIE_DSH_ZIP       使用本地已下载的 lingjie-dsh.zip
#   LINGJIE_DSH_URL       替换 lingjie-dsh.zip 下载地址
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

NODE_VERSION="22.19.0"
NODE_TARBALL_SHA256="c59006db713c770d6ec63ae16cb3edc11f49ee093b5c415d667bb4f436c6526d"
DSH_VERSION="1.0.9"
DSH_ZIP_SHA256="ff8d9223b3ff3c627ec4fa7eaba7b0531d7e6761c18a8e50d310682c441f2163"
DSH_URL="${LINGJIE_DSH_URL:-https://github.com/Wraithborn/lingjie-agent-hub/releases/download/v${DSH_VERSION}/lingjie-dsh.zip}"
NODE_BASE="${LINGJIE_NODE_MIRROR:-https://nodejs.org/dist}"
NODE_BASE="${NODE_BASE%/}"
NODE_URL="${NODE_BASE}/v${NODE_VERSION}/node-v${NODE_VERSION}-darwin-arm64.tar.gz"

FORCE=0
if [ "${1:-}" = "--force" ]; then FORCE=1; fi

if [ "$(uname -s)" != "Darwin" ] || [ "$(uname -m)" != "arm64" ]; then
  echo "!! 本脚本只能在 Apple 芯片（arm64）的 macOS 上运行（当前：$(uname -s) $(uname -m)）" >&2
  exit 1
fi
if ! command -v python3 >/dev/null 2>&1; then
  echo "!! 找不到 python3，请先安装 Xcode 命令行工具：xcode-select --install" >&2
  exit 1
fi

TMP="$(mktemp -d "${TMPDIR:-/tmp}/lingjie-prepare.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

sha256_of () { shasum -a 256 "$1" | awk '{print $1}'; }

# ── 1. 内置 Node 运行时 ───────────────────────────────────────────────
node_ready () {
  [ -x "$ROOT/Resources/runtime/node" ] || return 1
  "$ROOT/Resources/runtime/node" -e "process.exit(process.version === 'v${NODE_VERSION}' && process.arch === 'arm64' && process.platform === 'darwin' ? 0 : 1)" >/dev/null 2>&1
}

if [ "$FORCE" = "1" ] || ! node_ready; then
  echo "==> 准备内置 Node v${NODE_VERSION}（darwin-arm64）"
  TARBALL="$TMP/node-v${NODE_VERSION}-darwin-arm64.tar.gz"
  if [ -n "${LINGJIE_NODE_TARBALL:-}" ]; then
    cp "$LINGJIE_NODE_TARBALL" "$TARBALL"
  else
    echo "    下载 $NODE_URL"
    curl -fSL --retry 3 --connect-timeout 20 -o "$TARBALL" "$NODE_URL"
  fi
  echo "${NODE_TARBALL_SHA256}  ${TARBALL}" | shasum -a 256 -c -
  mkdir -p "$TMP/node-extract" "$ROOT/Resources/runtime"
  tar -xzf "$TARBALL" -C "$TMP/node-extract" "node-v${NODE_VERSION}-darwin-arm64/bin/node"
  install -m 755 "$TMP/node-extract/node-v${NODE_VERSION}-darwin-arm64/bin/node" "$ROOT/Resources/runtime/node"
  echo "    Node 已就绪：$("$ROOT/Resources/runtime/node" -v)"
else
  echo "==> 内置 Node 已就绪（$("$ROOT/Resources/runtime/node" -v)），跳过"
fi

# ── 2. 上游 DSH 插件负载 ──────────────────────────────────────────────
dsh_ready () {
  local pkg="$ROOT/Resources/payload/dsh/plugin/package.json"
  [ -f "$pkg" ] || return 1
  [ -f "$ROOT/Resources/payload/dsh/plugin/vendor/dsh-purge-community/lib/core/shared.mjs" ] || return 1
  [ "$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1],encoding="utf-8")).get("version",""))' "$pkg")" = "$DSH_VERSION" ]
}

if [ "$FORCE" = "1" ] || ! dsh_ready; then
  echo "==> 准备上游 DSH 插件负载 v${DSH_VERSION}（lingjie-dsh.zip）"
  ZIP="$TMP/lingjie-dsh.zip"
  if [ -n "${LINGJIE_DSH_ZIP:-}" ]; then
    cp "$LINGJIE_DSH_ZIP" "$ZIP"
  else
    echo "    下载 $DSH_URL"
    echo "    （国内网络若下载缓慢，可先手动下载后通过 LINGJIE_DSH_ZIP=/path/to/lingjie-dsh.zip 指定本地文件）"
    curl -fSL --retry 3 --connect-timeout 20 -o "$ZIP" "$DSH_URL"
  fi
  echo "${DSH_ZIP_SHA256}  ${ZIP}" | shasum -a 256 -c -
  echo "    解压插件文件…"
  python3 - "$ZIP" "$TMP/plugin" <<'PY'
import os, shutil, sys, zipfile
zip_path, dest = sys.argv[1], sys.argv[2]
os.makedirs(dest, exist_ok=True)
root = os.path.realpath(dest)
count = 0
with zipfile.ZipFile(zip_path) as z:
    bad = z.testzip()
    if bad:
        raise SystemExit("zip CRC 校验失败: " + bad)
    for info in z.infolist():
        name = info.filename
        if name.endswith("/"):
            continue
        target = os.path.realpath(os.path.join(dest, name))
        if target != root and not target.startswith(root + os.sep):
            raise SystemExit("zip 中包含不安全路径: " + name)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        with z.open(info) as src, open(target, "wb") as out:
            shutil.copyfileobj(src, out)
        mode = (info.external_attr >> 16) & 0o777
        os.chmod(target, mode if mode else 0o644)
        count += 1
print("    已解压 %d 个文件" % count)
PY
  # 覆盖 macOS 兼容补丁（与 upstream release 的差异只有这两个文件）
  cp -R "$ROOT/Resources/payload-overlay/dsh/plugin/." "$TMP/plugin/"
  mkdir -p "$ROOT/Resources/payload/dsh"
  rm -rf "$ROOT/Resources/payload/dsh/plugin.old"
  if [ -d "$ROOT/Resources/payload/dsh/plugin" ]; then
    mv "$ROOT/Resources/payload/dsh/plugin" "$ROOT/Resources/payload/dsh/plugin.old"
  fi
  mv "$TMP/plugin" "$ROOT/Resources/payload/dsh/plugin"
  rm -rf "$ROOT/Resources/payload/dsh/plugin.old"
  echo "    DSH 插件负载已就绪：dsh-reverse-suite v${DSH_VERSION}（已应用 payload-overlay）"
else
  echo "==> DSH 插件负载已就绪（v${DSH_VERSION}），跳过"
fi

echo "==> 依赖准备完成：现在可以执行 bash scripts/build.sh [--install]"
