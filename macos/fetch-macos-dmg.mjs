/**
 * 零界 (LingJie) — 一键下载云端构建的 macOS 原生桌面应用 (.dmg) 并同步到桌面
 * 用法: node macos/fetch-macos-dmg.mjs v1.0.13-macos-beta
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const TAG = process.argv[2] || 'v1.0.13-macos-beta'
const REPO = 'Wraithborn/lingjie-agent-hub'
const GH = 'C:\\Program Files\\GitHub CLI\\gh.exe'
const DIST_DIR = 'D:\\AgentCompatHub\\dist\\零界'
const DESKTOP_DIR = path.join(process.env.USERPROFILE || 'C:\\Users\\Administrator', 'Desktop')
const DMG_NAME = `lingjie-macos-desktop-${TAG}.dmg`
const DESKTOP_NAME = `零界-macOS-${TAG.replace(/-macos-beta$/, '')}-测试版.dmg`

const env = {
  ...process.env,
  HTTP_PROXY: process.env.HTTP_PROXY || 'http://127.0.0.1:7890',
  HTTPS_PROXY: process.env.HTTPS_PROXY || 'http://127.0.0.1:7890'
}

fs.mkdirSync(DIST_DIR, { recursive: true })
console.log(`[下载] 正在从 GitHub Release ${TAG} 下载 ${DMG_NAME} ...`)
execFileSync(GH, ['release', 'download', TAG, '-R', REPO, '-p', DMG_NAME, '-D', DIST_DIR, '--clobber'], { stdio: 'inherit', env })

const srcDmg = path.join(DIST_DIR, DMG_NAME)
const dstDmg = path.join(DESKTOP_DIR, DESKTOP_NAME)
fs.copyFileSync(srcDmg, dstDmg)
const mb = (fs.statSync(dstDmg).size / 1048576).toFixed(2)
console.log(`[桌面] 已同步 macOS 原生桌面应用到桌面: ${dstDmg} (${mb} MB)`)
