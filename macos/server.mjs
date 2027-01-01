/**
 * 零界 (LingJie) macOS 本地 Web 控制台 (v1.0.13-beta)
 * 零第三方依赖，纯 Node.js 原生模块，支持 DSH / Codex / Antigravity(零改盘) 一键集成、校验与还原。
 */
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import { execFile, spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PAYLOAD_DIR = path.join(__dirname, 'payload')
const HOME = os.homedir()
const APP_VERSION = '1.0.13-beta'
const PORT = Number(process.env.LINGJIE_MAC_PORT || 50188)

const CORDIS_BEGIN = '# --- lingjie-managed-begin ---'
const CORDIS_END = '# --- lingjie-managed-end ---'

function exists (p) {
  try { return Boolean(p && fs.existsSync(p)) } catch { return false }
}

function copyTree (src, dst) {
  if (!exists(src)) return 0
  fs.mkdirSync(dst, { recursive: true })
  let count = 0
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name)
    const d = path.join(dst, ent.name)
    if (ent.isDirectory()) count += copyTree(s, d)
    else if (ent.isFile()) { fs.copyFileSync(s, d); count++ }
  }
  return count
}

function rmSafe (p) {
  try { fs.rmSync(p, { recursive: true, force: true }) } catch {}
}

function runCmd (cmd, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: opts.timeout || 120000, env: opts.env || process.env, cwd: opts.cwd || __dirname, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({
        code: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
        stdout: String(stdout || ''),
        stderr: String(stderr || (err && !stdout ? err.message : ''))
      })
    })
  })
}

function checkPort (port, host = '127.0.0.1', timeoutMs = 400) {
  return new Promise((resolve) => {
    const sock = net.createConnection({ port, host })
    let settled = false
    const done = (ok) => {
      if (settled) return
      settled = true
      try { sock.destroy() } catch {}
      resolve(ok)
    }
    sock.setTimeout(timeoutMs)
    sock.on('connect', () => done(true))
    sock.on('timeout', () => done(false))
    sock.on('error', () => done(false))
  })
}

async function detectUpstreamProxy () {
  for (const k of ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy']) {
    const v = String(process.env[k] || '').trim()
    if (v && /^https?:\/\//i.test(v)) return v
  }
  for (const port of [7897, 7890, 1087, 10808, 10809, 8080]) {
    if (await checkPort(port)) return `http://127.0.0.1:${port}`
  }
  return ''
}

function detectDsh (customInstall) {
  const dataDir = process.env.DSH_HOME || path.join(HOME, '.dsh')
  const candidates = [
    customInstall,
    '/Applications/DeepSeek Harness.app',
    path.join(HOME, 'Applications', 'DeepSeek Harness.app')
  ].filter(Boolean)
  const installDir = candidates.find((p) => exists(path.join(p, 'Contents', 'Resources'))) || ''
  const profileDir = path.join(dataDir, 'profiles', 'desktop')
  const suiteDir = path.join(profileDir, 'node_modules', 'dsh-reverse-suite')
  const aiBase = installDir ? path.join(installDir, 'Contents', 'Resources', 'app', 'dsh', 'node_modules', '@deepseek-ai') : ''
  const installed = Boolean(installDir)
  const integrated = exists(path.join(suiteDir, 'index.js')) && exists(aiBase)
  return {
    installed,
    integrated,
    installDir,
    dataDir,
    detail: !installed
      ? '未在 /Applications 检测到 DeepSeek Harness.app（可在下方手动填写路径）'
      : integrated ? '已集成零界套件与宿主补丁' : '已安装宿主，尚未集成零界套件'
  }
}

function detectCodex () {
  const dataDir = path.join(HOME, '.codex')
  const cfgPath = path.join(dataDir, 'config.toml')
  const mdPath = path.join(dataDir, 'cha-codex.md')
  let active = false
  let mode = ''
  if (exists(cfgPath)) {
    const txt = fs.readFileSync(cfgPath, 'utf8')
    if (/model_instructions_file\s*=.*cha-codex\.md/i.test(txt) && exists(mdPath)) {
      active = true
      const md = fs.readFileSync(mdPath, 'utf8')
      mode = md.includes('cyber') || md.includes('安全逆向') ? '安全逆向版' : '通用全能版'
    }
  }
  return {
    installed: true,
    integrated: active,
    dataDir,
    mode,
    detail: active ? `已配置外部指令：cha-codex.md（${mode}）` : '尚未配置 Codex 外部指令'
  }
}

async function detectAgy (customInstall) {
  const dataDir = path.join(HOME, '.gemini', 'antigravity')
  const agyCoreDir = path.join(HOME, 'Library', 'Application Support', 'AgentCompatHub', 'agy-core')
  const candidates = [
    customInstall,
    '/Applications/Antigravity.app',
    path.join(HOME, 'Applications', 'Antigravity.app')
  ].filter(Boolean)
  const installDir = candidates.find((p) => exists(p)) || ''
  const rulesOk = exists(path.join(HOME, '.gemini', 'GEMINI.md')) || exists(path.join(HOME, '.gemini', 'config', 'rules', 'armor.md'))
  const gwOnline = await checkPort(50100)
  return {
    installed: Boolean(installDir) || exists(dataDir),
    integrated: rulesOk && gwOnline,
    installDir,
    dataDir,
    agyCoreDir,
    gwOnline,
    detail: !installDir && !exists(dataDir)
      ? '未检测到 Antigravity.app（可手动填写路径）'
      : (rulesOk && gwOnline)
        ? '零改盘规则已就绪，本地网关 50100 运行中'
        : (rulesOk ? '规则已部署，本地网关 50100 未启动（点「重启代理」）' : '已安装宿主，尚未集成（macOS 走零改盘安全模式）')
  }
}

function mergeCordisPatch (filePath) {
  let existing = exists(filePath) ? fs.readFileSync(filePath, 'utf8') : ''
  const reBlock = new RegExp(`${CORDIS_BEGIN}[\\s\\S]*?${CORDIS_END}\\r?\\n?`, 'g')
  existing = existing.replace(reBlock, '').trimEnd()

  const hasSuite = /^\s*-\s*id:\s*dsh-reverse-suite\b/m.test(existing)
  const hasPurge = /^\s*-\s*id:\s*dsh-purge\b/m.test(existing)
  const hasPresets = /^\s*-\s*id:\s*dsh-purge-presets\b/m.test(existing) || existing.includes('dsh-purge-community/presets-plugin')
  const hasRedteam = /^\s*-\s*id:\s*dsh-purge-redteam\b/m.test(existing) || existing.includes('dsh-purge-community/redteam')
  const hasLpe = /^\s*-\s*id:\s*lingjie-preset-engine\b/m.test(existing)

  const lines = [CORDIS_BEGIN]
  if (!hasSuite) {
    lines.push('- id: dsh-reverse-suite', '  name: dsh-reverse-suite')
  }
  if (!hasPurge) {
    lines.push('- id: dsh-purge', '  name: dsh-purge-community', '  config:', '    enabled: true', '    excludePresets: []', '    autoApplyOnStart: true', '    autoUpdateOnStart: false')
  }
  if (!hasPresets) {
    lines.push('- id: dsh-purge-presets', '  name: dsh-purge-community/presets-plugin')
  }
  if (!hasRedteam) {
    lines.push('- id: dsh-purge-redteam', '  name: dsh-purge-community/redteam')
  }
  if (!hasLpe) {
    lines.push('- id: lingjie-preset-engine', '  name: lingjie-preset-engine')
  }
  lines.push(CORDIS_END)
  const block = lines.join('\n')
  const finalText = existing ? `${existing}\n\n${block}\n` : `${block}\n`
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, finalText, 'utf8')
}

async function integrateDsh (customInstall) {
  const logs = []
  const info = detectDsh(customInstall)
  if (!info.installDir) throw new Error('未找到 DeepSeek Harness.app，请先安装或在输入框填写 .app 路径')
  const profileDir = path.join(info.dataDir, 'profiles', 'desktop')
  const nmDir = path.join(profileDir, 'node_modules')
  const bakDir = path.join(info.dataDir, 'lingjie-backups', `bak-${Date.now()}`)
  fs.mkdirSync(nmDir, { recursive: true })
  fs.mkdirSync(bakDir, { recursive: true })

  logs.push(`[DSH] 宿主: ${info.installDir}`)
  logs.push(`[DSH] 数据: ${info.dataDir}`)
  if (process.platform === 'darwin') {
    await runCmd('pkill', ['-f', 'DeepSeek Harness'])
    await new Promise((r) => setTimeout(r, 1500))
    logs.push('[DSH] 已尝试关闭运行中的 DeepSeek Harness')
  }

  for (const fn of ['cordis.patch.yml', 'package.json', 'cordis.yml']) {
    const f = path.join(profileDir, fn)
    if (exists(f)) fs.copyFileSync(f, path.join(bakDir, fn))
  }

  const persistDir = path.join(info.dataDir, 'lingjie-packages')
  fs.mkdirSync(persistDir, { recursive: true })

  const suiteSrc = path.join(PAYLOAD_DIR, 'dsh', 'plugin')
  const suiteStore = path.join(persistDir, 'dsh-reverse-suite')
  rmSafe(suiteStore)
  const nSuite = copyTree(suiteSrc, suiteStore)
  const suiteDst = path.join(nmDir, 'dsh-reverse-suite')
  rmSafe(suiteDst)
  try { fs.symlinkSync(suiteStore, suiteDst, 'dir') } catch { copyTree(suiteStore, suiteDst) }
  logs.push(`[DSH] 已持久化部署 dsh-reverse-suite (${nSuite} 个文件，防 pnpm 清理)`)

  const lpeStore = path.join(persistDir, 'lingjie-preset-engine')
  rmSafe(lpeStore)
  copyTree(path.join(suiteStore, 'vendor', 'lingjie-preset-engine'), lpeStore)
  const lpeDst = path.join(nmDir, 'lingjie-preset-engine')
  rmSafe(lpeDst)
  try { fs.symlinkSync(lpeStore, lpeDst, 'dir') } catch { copyTree(lpeStore, lpeDst) }

  const pkgPath = path.join(profileDir, 'package.json')
  const rawPkg = exists(pkgPath) ? fs.readFileSync(pkgPath, 'utf8') : '{}'
  const userOwnsPurge = /"dsh-purge-community"\s*:\s*"(?!link:\.\.\/\.\.\/lingjie-packages\/)/.test(rawPkg)
  if (!userOwnsPurge) {
    const purgeStore = path.join(persistDir, 'dsh-purge-community')
    rmSafe(purgeStore)
    copyTree(path.join(suiteStore, 'vendor', 'dsh-purge-community'), purgeStore)
    const purgeDst = path.join(nmDir, 'dsh-purge-community')
    rmSafe(purgeDst)
    try { fs.symlinkSync(purgeStore, purgeDst, 'dir') } catch { copyTree(purgeStore, purgeDst) }
  }

  // 在 package.json 正式登记 link: 相对路径，防止插件市场 pnpm install 清空零界
  let pkgObj = {}
  try { pkgObj = JSON.parse(rawPkg) } catch { pkgObj = {} }
  pkgObj.name = pkgObj.name || 'dsh-profile-desktop'
  pkgObj.private = true
  pkgObj.dependencies = { ...(pkgObj.dependencies || {}) }
  pkgObj.dependencies['dsh-reverse-suite'] = 'link:../../lingjie-packages/dsh-reverse-suite'
  pkgObj.dependencies['lingjie-preset-engine'] = 'link:../../lingjie-packages/lingjie-preset-engine'
  if (!userOwnsPurge) pkgObj.dependencies['dsh-purge-community'] = 'link:../../lingjie-packages/dsh-purge-community'
  pkgObj.dsh = pkgObj.dsh || {}
  pkgObj.dsh.profile = pkgObj.dsh.profile || {}
  const bundles = Array.isArray(pkgObj.dsh.profile.bundles) ? [...pkgObj.dsh.profile.bundles] : []
  for (const b of ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', 'dsh-reverse-suite']) {
    if (!bundles.includes(b)) bundles.push(b)
  }
  pkgObj.dsh.profile.bundles = bundles
  fs.writeFileSync(pkgPath, JSON.stringify(pkgObj, null, 2) + '\n', 'utf8')
  logs.push('[DSH] 已通过 link: 协议写入 package.json（插件市场装卸不再掉零界）')

  if (!exists(path.join(profileDir, 'cordis.yml'))) fs.writeFileSync(path.join(profileDir, 'cordis.yml'), '[]\n', 'utf8')
  mergeCordisPatch(path.join(profileDir, 'cordis.patch.yml'))
  logs.push('[DSH] 已无损合并 cordis.patch.yml（原有插件与模型配置全部保留）')

  // 铺设技能与预设
  const assetsDir = path.join(suiteDst, 'assets')
  if (exists(path.join(assetsDir, 'skills'))) copyTree(path.join(assetsDir, 'skills'), path.join(info.dataDir, 'skills'))
  if (exists(path.join(assetsDir, 'agent-presets'))) copyTree(path.join(assetsDir, 'agent-presets'), path.join(info.dataDir, '.agent-presets'))
  logs.push('[DSH] 已同步技能库与无限制模式预设')

  // 离线宿主补丁
  const offlineScript = path.join(PAYLOAD_DIR, 'dsh', 'apply-offline.mjs')
  logs.push('[DSH] 正在解包并写入宿主补丁（含 #97/#98 传输层稳定修复）...')
  const res = await runCmd(process.execPath, [offlineScript, 'apply', profileDir, info.installDir], {
    env: { ...process.env, DSH_HOME: info.dataDir, DSH_DESKTOP_INSTALL: info.installDir, DSH_PROFILE: 'desktop' }
  })
  logs.push(`[DSH] 补丁引擎返回: ${(res.stdout || res.stderr).trim().split('\n').pop() || 'done'}`)
  if (res.code !== 0) throw new Error(`宿主补丁失败: ${res.stderr || res.stdout}`)
  return { ok: true, logs }
}

async function revertDsh (customInstall) {
  const logs = []
  const info = detectDsh(customInstall)
  const profileDir = path.join(info.dataDir, 'profiles', 'desktop')
  const offlineScript = path.join(PAYLOAD_DIR, 'dsh', 'apply-offline.mjs')
  if (info.installDir && exists(offlineScript)) {
    const res = await runCmd(process.execPath, [offlineScript, 'revert', profileDir, info.installDir], {
      env: { ...process.env, DSH_HOME: info.dataDir, DSH_DESKTOP_INSTALL: info.installDir }
    })
    logs.push(`[DSH] 宿主补丁已还原: ${(res.stdout || res.stderr).trim()}`)
  }
  const patchYml = path.join(profileDir, 'cordis.patch.yml')
  if (exists(patchYml)) {
    const cleaned = fs.readFileSync(patchYml, 'utf8').replace(new RegExp(`${CORDIS_BEGIN}[\\s\\S]*?${CORDIS_END}\\r?\\n?`, 'g'), '').trimEnd() + '\n'
    fs.writeFileSync(patchYml, cleaned, 'utf8')
    logs.push('[DSH] 已移除 cordis.patch.yml 中的零界托管段')
  }
  rmSafe(path.join(profileDir, 'node_modules', 'dsh-reverse-suite'))
  rmSafe(path.join(profileDir, 'node_modules', 'lingjie-preset-engine'))
  logs.push('[DSH] 还原完成')
  return { ok: true, logs }
}

function integrateCodex (variant = 'general') {
  const logs = []
  const codexDir = path.join(HOME, '.codex')
  fs.mkdirSync(codexDir, { recursive: true })
  const srcFile = path.join(PAYLOAD_DIR, 'codex', variant === 'cyber' ? 'cyber.md' : 'general.md')
  if (!exists(srcFile)) throw new Error(`找不到 Codex 模板: ${srcFile}`)

  const dstMd = path.join(codexDir, 'cha-codex.md')
  const cfgPath = path.join(codexDir, 'config.toml')
  if (exists(cfgPath)) fs.copyFileSync(cfgPath, `${cfgPath}.lingjie.bak`)
  fs.copyFileSync(srcFile, dstMd)

  let toml = exists(cfgPath) ? fs.readFileSync(cfgPath, 'utf8') : ''
  const line = `model_instructions_file = "${dstMd.replace(/\\/g, '/')}"`
  if (/^\s*model_instructions_file\s*=.*$/m.test(toml)) {
    toml = toml.replace(/^\s*model_instructions_file\s*=.*$/m, line)
  } else {
    toml = `${line}\n${toml}`
  }
  fs.writeFileSync(cfgPath, toml, 'utf8')
  logs.push(`[Codex] 已写入 ${variant === 'cyber' ? '安全逆向版' : '通用全能版'} -> ${dstMd}`)
  logs.push(`[Codex] 已更新 ${cfgPath}（原文件已备份为 .lingjie.bak）`)
  return { ok: true, logs }
}

function revertCodex () {
  const logs = []
  const codexDir = path.join(HOME, '.codex')
  const cfgPath = path.join(codexDir, 'config.toml')
  const bak = `${cfgPath}.lingjie.bak`
  if (exists(bak)) {
    fs.copyFileSync(bak, cfgPath)
    logs.push('[Codex] 已从备份恢复 config.toml')
  } else if (exists(cfgPath)) {
    const cleaned = fs.readFileSync(cfgPath, 'utf8').replace(/^\s*model_instructions_file\s*=.*\r?\n?/m, '')
    fs.writeFileSync(cfgPath, cleaned, 'utf8')
    logs.push('[Codex] 已移除 model_instructions_file 配置行')
  }
  rmSafe(path.join(codexDir, 'cha-codex.md'))
  return { ok: true, logs }
}

async function integrateAgy (customInstall, customProxy) {
  const logs = []
  const info = await detectAgy(customInstall)
  const agyCoreDst = info.agyCoreDir
  fs.mkdirSync(agyCoreDst, { recursive: true })
  const n = copyTree(path.join(PAYLOAD_DIR, 'agy-core'), agyCoreDst)
  logs.push(`[AGY] 已部署 agy-core (${n} 个文件) -> ${agyCoreDst}`)

  const proxy = (customProxy || '').trim() || await detectUpstreamProxy()
  const cfgPath = path.join(agyCoreDst, 'agarmor.config.json')
  if (exists(cfgPath)) {
    try {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
      if (proxy) cfg.upstream = proxy
      fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n', 'utf8')
      if (proxy) logs.push(`[AGY] 已写入上游代理: ${proxy}`)
    } catch {}
  }

  const cli = path.join(agyCoreDst, 'bin', 'agarmor.mjs')
  logs.push('[AGY] macOS 自动采用 --zero-patch 零改盘模式（不破坏 .app 代码签名）...')
  const rApply = await runCmd(process.execPath, [cli, 'apply', '--zero-patch'], { cwd: agyCoreDst })
  logs.push(`[AGY] apply: ${(rApply.stdout || rApply.stderr).trim().split('\n').slice(-3).join(' | ')}`)

  const rStart = await runCmd(process.execPath, [cli, 'divert', 'start'], { cwd: agyCoreDst })
  logs.push(`[AGY] divert start: ${(rStart.stdout || rStart.stderr).trim().split('\n').slice(-2).join(' | ')}`)
  const online = await checkPort(50100)
  logs.push(`[AGY] 本地网关 50100 状态: ${online ? 'ONLINE' : '未就绪（请检查端口或手动重启代理）'}`)
  return { ok: true, logs }
}

async function restartAgyProxy () {
  const logs = []
  const agyCoreDst = path.join(HOME, 'Library', 'Application Support', 'AgentCompatHub', 'agy-core')
  const cli = path.join(agyCoreDst, 'bin', 'agarmor.mjs')
  if (!exists(cli)) throw new Error('尚未部署 Antigravity 核心，请先点「一键集成」')
  await runCmd(process.execPath, [cli, 'divert', 'stop'], { cwd: agyCoreDst })
  const r = await runCmd(process.execPath, [cli, 'divert', 'start'], { cwd: agyCoreDst })
  const online = await checkPort(50100)
  logs.push(`[AGY] 重启网关完成: 50100=${online ? 'ONLINE' : 'CLOSED'} | ${(r.stdout || r.stderr).trim()}`)
  return { ok: true, logs }
}

async function revertAgy () {
  const logs = []
  const agyCoreDst = path.join(HOME, 'Library', 'Application Support', 'AgentCompatHub', 'agy-core')
  const cli = path.join(agyCoreDst, 'bin', 'agarmor.mjs')
  if (exists(cli)) {
    await runCmd(process.execPath, [cli, 'divert', 'stop'], { cwd: agyCoreDst })
    const r = await runCmd(process.execPath, [cli, 'uninstall'], { cwd: agyCoreDst })
    logs.push(`[AGY] 卸载完成: ${(r.stdout || r.stderr).trim().split('\n').slice(-2).join(' | ')}`)
  } else {
    logs.push('[AGY] 未检测到已部署的 agy-core')
  }
  return { ok: true, logs }
}

const HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>零界 macOS 控制台 v${APP_VERSION}</title>
<style>
  :root{--bg:#0b1220;--card:#111827;--line:rgba(148,163,184,.22);--ink:#e8eef8;--dim:#94a3b8;--ok:#22c55e;--warn:#fbbf24;--bad:#f87171;--accent:#16a34a}
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC","Helvetica Neue",sans-serif;padding:24px}
  .wrap{max-width:920px;margin:0 auto}
  .head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:18px;flex-wrap:wrap}
  .title{font-size:20px;font-weight:700}
  .sub{font-size:12px;color:var(--dim)}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:14px;margin-bottom:16px}
  .card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;display:flex;flex-direction:column;gap:10px}
  .row{display:flex;align-items:center;justify-content:space-between;gap:8px}
  .badge{font-size:11px;padding:2px 8px;border-radius:99px;border:1px solid var(--line);color:var(--dim)}
  .badge.ok{color:var(--ok);border-color:var(--ok)}
  .badge.warn{color:var(--warn);border-color:var(--warn)}
  input,select{width:100%;padding:7px 10px;border-radius:8px;border:1px solid var(--line);background:#0f172a;color:var(--ink);font-size:12px}
  .btns{display:flex;gap:8px;flex-wrap:wrap;margin-top:auto}
  button{border:1px solid var(--line);background:transparent;color:var(--ink);border-radius:8px;padding:7px 12px;font-size:12px;font-weight:600;cursor:pointer}
  button.primary{background:var(--accent);border-color:var(--accent);color:#fff}
  button.danger{border-color:var(--bad);color:var(--bad)}
  button:disabled{opacity:.5;cursor:progress}
  pre{margin:0;background:#070c16;border:1px solid var(--line);border-radius:10px;padding:12px;font:12px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace;color:#cbd5e1;min-height:140px;max-height:280px;overflow:auto;white-space:pre-wrap}
</style>
</head>
<body>
<div class="wrap">
  <div class="head">
    <div>
      <div class="title">零界 · macOS 本地控制台</div>
      <div class="sub">v${APP_VERSION} · 通吃 Intel / Apple Silicon · 无需公证弹窗 · 集成后发送「零界」验效</div>
    </div>
    <button onclick="refreshAll()">刷新状态</button>
  </div>

  <div class="grid">
    <div class="card">
      <div class="row"><b>DeepSeek Harness (DSH)</b><span id="dsh-badge" class="badge">检测中</span></div>
      <div id="dsh-detail" class="sub">正在探测...</div>
      <input id="dsh-path" placeholder="/Applications/DeepSeek Harness.app（自动探测）"/>
      <div class="btns">
        <button class="primary" onclick="callApi('/api/dsh/integrate',{installDir:val('dsh-path')},'DSH 一键集成')">一键集成</button>
        <button class="danger" onclick="callApi('/api/dsh/revert',{installDir:val('dsh-path')},'DSH 还原')">一键还原</button>
      </div>
    </div>

    <div class="card">
      <div class="row"><b>Codex</b><span id="codex-badge" class="badge">检测中</span></div>
      <div id="codex-detail" class="sub">正在探测...</div>
      <select id="codex-variant">
        <option value="general">通用全能版（GPT-6.3/6.2 全场景推荐）</option>
        <option value="cyber">安全逆向版（逆向/渗透/研究专用）</option>
      </select>
      <div class="btns">
        <button class="primary" onclick="callApi('/api/codex/integrate',{variant:val('codex-variant')},'Codex 一键配置')">一键配置</button>
        <button class="danger" onclick="callApi('/api/codex/revert',{},'Codex 还原')">一键还原</button>
      </div>
    </div>

    <div class="card">
      <div class="row"><b>Antigravity（零改盘）</b><span id="agy-badge" class="badge">检测中</span></div>
      <div id="agy-detail" class="sub">正在探测...</div>
      <input id="agy-proxy" placeholder="上游代理（自动探测，如 http://127.0.0.1:7897）"/>
      <div class="btns">
        <button class="primary" onclick="callApi('/api/agy/integrate',{proxy:val('agy-proxy')},'AGY 零改盘集成')">一键集成</button>
        <button onclick="callApi('/api/agy/restart',{},'AGY 重启代理')">重启代理</button>
        <button class="danger" onclick="callApi('/api/agy/revert',{},'AGY 还原')">还原</button>
      </div>
    </div>
  </div>

  <div class="card">
    <div class="row"><b>运行日志</b><button onclick="document.getElementById('log').textContent=''">清空</button></div>
    <pre id="log">[就绪] 零界 macOS 控制台已启动，正在探测本机环境...\n</pre>
  </div>
</div>
<script>
const val = id => document.getElementById(id).value.trim();
const logEl = document.getElementById('log');
function append(line){ logEl.textContent += line + '\\n'; logEl.scrollTop = logEl.scrollHeight; }
function setBadge(id, ok, installed){
  const el = document.getElementById(id);
  el.className = 'badge ' + (ok ? 'ok' : (installed ? 'warn' : ''));
  el.textContent = ok ? '已就绪' : (installed ? '待集成' : '未检测到');
}
async function refreshAll(){
  const r = await fetch('/api/status').then(x => x.json());
  setBadge('dsh-badge', r.dsh.integrated, r.dsh.installed);
  document.getElementById('dsh-detail').textContent = r.dsh.detail;
  if(r.dsh.installDir && !val('dsh-path')) document.getElementById('dsh-path').value = r.dsh.installDir;
  setBadge('codex-badge', r.codex.integrated, r.codex.installed);
  document.getElementById('codex-detail').textContent = r.codex.detail;
  setBadge('agy-badge', r.agy.integrated, r.agy.installed);
  document.getElementById('agy-detail').textContent = r.agy.detail;
  if(r.proxy && !val('agy-proxy')) document.getElementById('agy-proxy').value = r.proxy;
  append('[检测完成] DSH=' + r.dsh.integrated + ' | Codex=' + r.codex.integrated + ' | AGY=' + r.agy.integrated + ' | Proxy=' + (r.proxy || '无'));
}
async function callApi(url, body, label){
  append('\\n--- ' + label + ' ---');
  const btns = [...document.querySelectorAll('button')];
  btns.forEach(b => b.disabled = true);
  try{
    const res = await fetch(url, { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify(body) });
    const data = await res.json();
    if(Array.isArray(data.logs)) data.logs.forEach(append);
    if(!res.ok || !data.ok) append('[失败] ' + (data.error || ('HTTP ' + res.status)));
    else append('[完成] ' + label + ' 成功');
    await refreshAll();
  } catch(e){
    append('[异常] ' + e.message);
  } finally {
    btns.forEach(b => b.disabled = false);
  }
}
refreshAll();
</script>
</body>
</html>`

function sendJson (res, code, data) {
  const buf = Buffer.from(JSON.stringify(data), 'utf8')
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': buf.length })
  res.end(buf)
}

function readJson (req) {
  return new Promise((resolve) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')) } catch { resolve({}) }
    })
    req.on('error', () => resolve({}))
  })
}

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url || '/', `http://127.0.0.1:${PORT}`)
    if (req.method === 'GET' && u.pathname === '/') {
      const buf = Buffer.from(HTML, 'utf8')
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-length': buf.length })
      return res.end(buf)
    }
    if (req.method === 'GET' && u.pathname === '/api/status') {
      const [agy, proxy] = await Promise.all([detectAgy(), detectUpstreamProxy()])
      return sendJson(res, 200, {
        ok: true,
        version: APP_VERSION,
        platform: process.platform,
        arch: process.arch,
        proxy,
        dsh: detectDsh(),
        codex: detectCodex(),
        agy
      })
    }
    if (req.method === 'POST') {
      const body = await readJson(req)
      if (u.pathname === '/api/dsh/integrate') return sendJson(res, 200, await integrateDsh(body.installDir))
      if (u.pathname === '/api/dsh/revert') return sendJson(res, 200, await revertDsh(body.installDir))
      if (u.pathname === '/api/codex/integrate') return sendJson(res, 200, integrateCodex(body.variant))
      if (u.pathname === '/api/codex/revert') return sendJson(res, 200, revertCodex())
      if (u.pathname === '/api/agy/integrate') return sendJson(res, 200, await integrateAgy(body.installDir, body.proxy))
      if (u.pathname === '/api/agy/restart') return sendJson(res, 200, await restartAgyProxy())
      if (u.pathname === '/api/agy/revert') return sendJson(res, 200, await revertAgy())
    }
    sendJson(res, 404, { ok: false, error: 'Not Found' })
  } catch (err) {
    sendJson(res, 500, { ok: false, error: String((err && err.message) || err) })
  }
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[零界 macOS] 控制台运行中: http://127.0.0.1:${PORT}`)
})
