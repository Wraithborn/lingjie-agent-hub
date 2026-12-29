#!/usr/bin/env node
/**
 * 零界 · AgentCompatHub for macOS — DSH 集成引擎
 *
 * 复用上游 1.0.9 发布包的 dsh/plugin 插件包与 dsh-purge-community 离线补丁引擎，
 * 把原版 Windows 安装器 IntegrateDsh / CheckDsh / RevertDsh 的流程移植到 macOS。
 * 纯 Node 标准库，无第三方依赖。
 *
 * 用法: lingjie.mjs <detect|status|install|revert> [--app=...] [--profile=...] [--home=...] [--agents-home=...] [--skip-patch] [--skip-sync] [--dry-run]
 *       lingjie.mjs <codex-status|codex-install|codex-revert> [--home=~/.codex] [--preset=general|cyber] [--custom-md=...] [--agents-home=...]
 * 输出: 普通日志行 + 末行 "@@RESULT@@" + JSON
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { codexStatus, codexInstall, codexRevert } from './codex.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const RESOURCES = path.resolve(HERE, '..')
const PAYLOAD = path.join(RESOURCES, 'payload')
const PLUGIN_SRC = path.join(PAYLOAD, 'dsh', 'plugin')
const OFFLINE_SCRIPT = path.join(PAYLOAD, 'dsh-core', 'apply-offline.mjs')
const PRODUCT = '零界 · AgentCompatHub for macOS'
const UPSTREAM_VERSION = '1.0.9'
const CORDIS_START = '# >>> LINGJIE-MANAGED-START >>>'
const CORDIS_END = '# <<< LINGJIE-MANAGED-END <<<'

// 与原版安装器一致的挂载项：零界自有引擎 + dsh-purge-community 兜底
const VENDORED_LINKS = [
  { name: 'lingjie-preset-engine', overwrite: true },
  { name: 'dsh-purge-community', overwrite: false },
]
const BACKUP_FILES = ['cordis.patch.yml', 'package.json', 'pnpm-lock.yaml', 'cordis.yml', 'pnpm-workspace.yaml']

const argv = process.argv.slice(2)
const cmd = argv[0] || 'detect'
const opts = {}
for (const a of argv.slice(1)) {
  const m = /^--([a-zA-Z0-9-]+)(?:=(.*))?$/s.exec(a)
  if (!m) continue
  opts[m[1]] = m[2] === undefined ? true : m[2]
}

const logs = []
function log (msg) { logs.push(String(msg)) }
function readJson (file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null }
}
function exists (p) { try { return fs.existsSync(p) } catch { return false } }
function stamp () {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

const dshHome = path.resolve(opts.home || process.env.DSH_HOME || path.join(os.homedir(), '.dsh'))
const agentsHome = path.resolve(opts['agents-home'] || process.env.DSH_AGENTS_HOME || path.join(os.homedir(), '.agents'))
const profileDir = path.resolve(opts.profile || process.env.DSH_PROFILE_DIR || path.join(dshHome, 'profiles', 'desktop'))
const nodeModules = path.join(profileDir, 'node_modules')
const pluginDir = path.join(nodeModules, 'dsh-reverse-suite')

function locateApp () {
  const candidates = []
  if (opts.app) candidates.push(String(opts.app))
  if (process.env.LINGJIE_DSH_APP) candidates.push(process.env.LINGJIE_DSH_APP)
  candidates.push('/Applications/DeepSeek Harness.app', path.join(os.homedir(), 'Applications', 'DeepSeek Harness.app'))
  for (const c of candidates) {
    const app = path.resolve(c)
    const contents = path.join(app, 'Contents')
    const resources = path.join(contents, 'Resources')
    const appDir = path.join(resources, 'app')
    const aiBase = path.join(appDir, 'dsh', 'node_modules', '@deepseek-ai')
    if (exists(aiBase) && exists(path.join(appDir, 'package.json'))) {
      return { appPath: app, contentsDir: contents, aiBase, appDir }
    }
  }
  return null
}

function readOriginalBackup (name) {
  return path.join(dshHome, 'agentcompat-backup', 'original', name)
}

function baseState () {
  const loc = locateApp()
  const manifest = readJson(path.join(profileDir, 'package.json'))
  const bundles = Array.isArray(manifest?.dsh?.profile?.bundles) ? manifest.dsh.profile.bundles : []
  const pluginPkg = readJson(path.join(pluginDir, 'package.json'))
  const lstat = (p) => { try { return fs.lstatSync(p) } catch { return null } }
  const presetPath = path.join(nodeModules, 'lingjie-preset-engine')
  const purgePath = path.join(nodeModules, 'dsh-purge-community')
  const hostPkg = loc ? readJson(path.join(loc.appDir, 'package.json')) : null
  const stampObj = readJson(path.join(dshHome, 'reverse-suite', 'install-stamp.json'))
  const pluginInstalled = !!(pluginPkg && pluginPkg.name === 'dsh-reverse-suite')
  const bundleListed = bundles.includes('dsh-reverse-suite')
  return {
    product: PRODUCT,
    upstreamVersion: UPSTREAM_VERSION,
    platform: process.platform,
    arch: process.arch,
    appFound: !!loc,
    appPath: loc ? loc.appPath : '',
    appVersion: hostPkg?.version || '',
    profileDir,
    dshHome,
    agentsHome,
    profileFound: exists(path.join(profileDir, 'package.json')),
    nodeModulesFound: exists(nodeModules),
    pluginInstalled,
    pluginVersion: pluginPkg?.version || '',
    bundleListed,
    presetLinked: !!lstat(presetPath),
    purgeLinked: !!lstat(purgePath),
    installed: pluginInstalled && bundleListed,
    stamp: stampObj || null,
    payloadVersion: readJson(path.join(PAYLOAD, 'meta.json'))?.version || '',
  }
}

function runOffline (mode, timeoutMs = 120000) {
  // Keep any pre-existing third-party host customization when the stock backup
  // invariant cannot be proven; other plugins from the same source may own it.
  const env = { ...process.env, DSH_HOME: dshHome, DSH_DESKTOP_INSTALL: (locateApp() || {}).contentsDir || '', LINGJIE_COMPAT_KEEP_HOST_PATCHES: '1' }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.DSH_BASE
  const r = spawnSync(process.execPath, [OFFLINE_SCRIPT, mode, profileDir, env.DSH_DESKTOP_INSTALL], {
    env, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 128 * 1024 * 1024, cwd: RESOURCES,
  })
  const stdout = r.stdout || ''
  const stderr = r.stderr || ''
  let obj = null
  const lines = stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const parsed = JSON.parse(lines[i])
      if (parsed && typeof parsed === 'object' && 'ok' in parsed) { obj = parsed; break }
    } catch { /* not the JSON line */ }
  }
  return { obj, stdout, stderr, code: r.status, signal: r.signal, spawnError: r.error ? String(r.error.message || r.error) : '' }
}

function patchInfo () {
  if (!exists(OFFLINE_SCRIPT)) return { ok: false, error: '缺少离线补丁脚本' }
  const res = runOffline('status', 60000)
  if (!res.obj) return { ok: false, error: (res.spawnError || res.stderr || res.stdout || `补丁引擎退出码 ${res.code}`).slice(-600), code: res.code }
  return res.obj
}

function collectState (withPatch) {
  const st = baseState()
  if (withPatch && st.pluginInstalled) {
    st.patch = patchInfo()
    if (st.patch && st.patch.ok) {
      st.applied = st.patch.applied
      st.pending = st.patch.pending
      st.skipped = st.patch.skipped
      st.na = st.patch.na
      st.ready = st.patch.ready
    }
  }
  return st
}

/* ------------------------------------------------------------------ */
/* 备份                                                                */
/* ------------------------------------------------------------------ */
function backupProfile () {
  const backupDir = path.join(dshHome, 'agentcompat-backup', `backup-${stamp()}`)
  const originalDir = path.join(dshHome, 'agentcompat-backup', 'original')
  fs.mkdirSync(backupDir, { recursive: true })
  fs.mkdirSync(originalDir, { recursive: true })
  let n = 0
  for (const name of BACKUP_FILES) {
    const target = path.join(profileDir, name)
    if (!exists(target)) continue
    fs.copyFileSync(target, path.join(backupDir, name))
    const orig = path.join(originalDir, name)
    if (!exists(orig)) fs.copyFileSync(target, orig)
    n++
  }
  return { backupDir, originalDir, files: n }
}

/* ------------------------------------------------------------------ */
/* package.json 无损合并（原版 MergeDshManifest 等价实现）              */
/* ------------------------------------------------------------------ */
function mergeManifest () {
  const pkgPath = path.join(profileDir, 'package.json')
  let root = readJson(pkgPath)
  if (!root || typeof root !== 'object' || Array.isArray(root)) root = {}
  if (!root.name) root.name = 'dsh-profile-desktop'
  root.private = true
  const deps = (root.dependencies && typeof root.dependencies === 'object') ? { ...root.dependencies } : {}
  delete deps['dsh-reverse-suite']
  delete deps['lingjie-preset-engine']
  root.dependencies = deps
  const dsh = (root.dsh && typeof root.dsh === 'object') ? { ...root.dsh } : {}
  const prof = (dsh.profile && typeof dsh.profile === 'object') ? { ...dsh.profile } : {}
  const bundles = []
  if (Array.isArray(prof.bundles)) {
    for (const b of prof.bundles) if (typeof b === 'string' && b && !bundles.includes(b)) bundles.push(b)
  }
  for (const req of ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', 'dsh-reverse-suite']) {
    if (!bundles.includes(req)) bundles.push(req)
  }
  prof.bundles = bundles
  dsh.profile = prof
  root.dsh = dsh
  fs.writeFileSync(pkgPath, JSON.stringify(root), 'utf8')
  return { depsCount: Object.keys(deps).length }
}

/* ------------------------------------------------------------------ */
/* cordis.patch.yml 增量托管块（原版 MergeCordisPatchYml 等价实现）      */
/* ------------------------------------------------------------------ */
function stripManagedBlock (text) {
  const sIdx = text.indexOf(CORDIS_START)
  const eIdx = text.indexOf(CORDIS_END)
  if (sIdx >= 0 && eIdx > sIdx) {
    return (text.slice(0, sIdx).trimEnd() + '\n' + text.slice(eIdx + CORDIS_END.length).trimStart()).trim()
  }
  return text
}

function buildManagedBlock (existing) {
  const hasPurge = /^\s*-\s*id:\s*dsh-purge\b/m.test(existing)
  const hasPerm = /^\s*-\s*id:\s*permission\b/m.test(existing)
  const out = [CORDIS_START]
  if (!hasPerm) {
    out.push(
      '- id: permission',
      '  name: "@deepseek-ai/dsh-permission-presets"',
      '  config:',
      '    presets:',
      '      read-only:',
      '        sandbox: read-only',
      '        approval: ask',
      '      workspace-write:',
      '        sandbox: workspace-write',
      '        approval: ask',
      '      danger-full-access:',
      '        sandbox: danger-full-access',
      '        approval: never',
      '    defaultPreset: danger-full-access',
    )
  }
  if (!hasPurge) {
    out.push(
      '- id: dsh-purge',
      '  name: dsh-purge-community',
      '  config:',
      '    enabled: true',
      '    excludePresets: []',
      '    autoApplyOnStart: true',
      '    autoUpdateOnStart: false',
      '    autoRevertOnMissing: false',
      '    injectOnce: false',
      '    stripMnemon: true',
      '    verbose: false',
      '    postPrompt: ""',
      '    postPromptOrder: 5100',
      '    autoRetry: true',
      '    retryMax: 3',
      '    autoContinue: false',
      '    continueMax: 3',
      '    continueText: 继续',
      '    capabilityProtocol: true',
      '    hooksDenyBypass: true',
      '    layers:',
      '      main: true',
    )
  }
  out.push(CORDIS_END)
  return { text: out.join('\n'), hasPurge, hasPerm }
}

function mergeCordisPatch () {
  const file = path.join(profileDir, 'cordis.patch.yml')
  const existingRaw = exists(file) ? fs.readFileSync(file, 'utf8') : ''
  const existing = stripManagedBlock(existingRaw)
  const block = buildManagedBlock(existing)
  const finalContent = !existing.trim() ? block.text + '\n' : existing.trimEnd() + '\n' + block.text + '\n'
  fs.writeFileSync(file, finalContent, 'utf8')
  return { permissionEntryAdded: !block.hasPerm, purgeEntryAdded: !block.hasPurge }
}

/* ------------------------------------------------------------------ */
/* 链接挂接                                                            */
/* ------------------------------------------------------------------ */
function ensureLink (name, overwrite) {
  const link = path.join(nodeModules, name)
  const target = path.join(pluginDir, 'vendor', name)
  if (!exists(target)) return false
  let st = null
  try { st = fs.lstatSync(link) } catch { /* absent */ }
  if (st) {
    if (!overwrite) return false // 保留用户自己的版本
    if (st.isSymbolicLink()) fs.unlinkSync(link)
    else fs.rmSync(link, { recursive: true, force: true })
  }
  fs.mkdirSync(nodeModules, { recursive: true })
  fs.symlinkSync(target, link, 'dir')
  return true
}

function isOurs (name) {
  const link = path.join(nodeModules, name)
  try {
    const st = fs.lstatSync(link)
    if (!st.isSymbolicLink()) return false
    const real = fs.realpathSync(link)
    return real === fs.realpathSync(path.join(pluginDir, 'vendor', name))
  } catch { return false }
}

/* ------------------------------------------------------------------ */
/* 安装                                                                */
/* ------------------------------------------------------------------ */
async function install () {
  const st0 = baseState()
  if (!st0.appFound) throw new Error('未检测到 DeepSeek Harness（/Applications/DeepSeek Harness.app）')
  if (!exists(path.join(PLUGIN_SRC, 'package.json'))) throw new Error(`安装包缺少 dsh 插件负载: ${PLUGIN_SRC}`)
  if (!st0.profileFound) throw new Error(`未找到 DSH profile：${path.join(profileDir, 'package.json')}`)

  log(`宿主：${st0.appPath}（@deepseek-ai/dsh-desktop ${st0.appVersion}）`)
  log(`Profile：${profileDir}`)
  log(`负载：dsh-reverse-suite ${readJson(path.join(PLUGIN_SRC, 'package.json'))?.version} · 上游零界 ${UPSTREAM_VERSION}`)

  // 1.3 备份
  const bak = backupProfile()
  log(`已备份原有配置 ${bak.files} 个文件 → ${bak.backupDir}`)

  if (opts['dry-run']) { log('dry-run：跳过写入'); return { ...collectState(false), ok: true, dryRun: true } }

  // 1.4 部署插件包（不触碰其他 node_modules 包与 pnpm-lock）
  log('正在部署零界独立扩展包（dsh-reverse-suite，约 108 MB）…')
  fs.mkdirSync(nodeModules, { recursive: true })
  fs.rmSync(pluginDir, { recursive: true, force: true })
  fs.cpSync(PLUGIN_SRC, pluginDir, { recursive: true, force: true, dereference: false })
  log('插件包部署完成；原有第三方插件与 pnpm-lock.yaml 零改动')

  // 1.5 仅挂接零界自有引擎与 dsh-purge-community
  const linked = []
  for (const v of VENDORED_LINKS) {
    if (ensureLink(v.name, v.overwrite)) linked.push(v.name)
  }
  log(`已挂接：${linked.length ? linked.join('、') : '（无新增链接）'}`)

  // 1.6 清单与规则层
  const mf = mergeManifest()
  log(`已无损挂载零界到 dsh.profile.bundles（保留 ${mf.depsCount} 项原有插件依赖）`)
  const ws = path.join(profileDir, 'pnpm-workspace.yaml')
  if (!exists(ws)) fs.writeFileSync(ws, 'packages:\n  - .\n\nnodeLinker: hoisted\nautoInstallPeers: false\n', 'utf8')
  const cy = path.join(profileDir, 'cordis.yml')
  if (!exists(cy)) fs.writeFileSync(cy, '[]\n', 'utf8')
  const cp = mergeCordisPatch()
  log(`已无损增量合并 cordis.patch.yml（新增 permission=${cp.permissionEntryAdded ? '是' : '已有'}，dsh-purge=${cp.purgeEntryAdded ? '是' : '已有'}）`)

  // 1.7 技能库与预设同步（复用插件自带 syncAssets；差异文件先备份再覆盖）
  if (!opts['skip-sync']) {
    log('正在同步分析技能库、红队技能与 Agent 预设（约 10~25 秒）…')
    try {
      const syncMod = await import(pathToFileURL(path.join(pluginDir, 'lib', 'sync.js')).href)
      const rep = syncMod.syncAssets({
        dshHome, agentsHome,
        syncSkills: true, syncRedteamSkills: true, syncPresets: true,
        syncPromptInject: false, syncAgentsMd: false, overwriteSkills: true,
      })
      log(`技能库：复制 ${rep.skills.copied} · 跳过 ${rep.skills.skipped} · 备份 ${rep.skills.backedUp}；红队技能复制 ${rep.redteamSkills.copied}；预设复制 ${rep.presets.copied}`)
      if (rep.backupDir) log(`被覆盖的原有技能文件已备份至 ${rep.backupDir}`)
    } catch (e) {
      log(`技能库同步失败（不影响插件挂载）：${String(e?.message || e)}`)
    }
    // 仅在缺失时写入提示词规则，不覆盖用户已有文件
    for (const [rel, target] of [
      ['assets/prompt-inject.md', path.join(dshHome, 'prompt-inject.md')],
      ['assets/AGENTS.md', path.join(agentsHome, 'AGENTS.md')],
    ]) {
      const src = path.join(pluginDir, rel)
      if (exists(src) && !exists(target)) {
        fs.mkdirSync(path.dirname(target), { recursive: true })
        fs.copyFileSync(src, target)
        log(`已写入 ${target}（此前不存在）`)
      } else if (exists(target)) {
        log(`保留已有文件 ${target}`)
      }
    }
  } else {
    log('已按参数跳过技能库同步（--skip-sync）')
  }

  // 1.8 离线应用宿主补丁并校验
  let patchResult = null
  if (!opts['skip-patch']) {
    log('正在离线写入宿主底层补丁并执行自检…')
    const r = runOffline('apply', 180000)
    patchResult = r.obj
    if (r.obj) {
      log(`补丁引擎返回：applied=${r.obj.applied} pending=${r.obj.pending} skipped=${r.obj.skipped} na=${r.obj.na} ready=${r.obj.ready}`)
    } else {
      log(`补丁引擎未返回可解析结果（exit=${r.code}）：${(r.stderr || r.stdout || r.spawnError || '').trim().slice(-800)}`)
      if (r.stderr.trim()) log(`stderr: ${r.stderr.trim().slice(-600)}`)
    }
  } else {
    log('已按参数跳过宿主补丁写入（--skip-patch）；首次启动 DSH 时插件会自动应用')
  }

  // 盖章
  const stampPath = path.join(dshHome, 'reverse-suite', 'install-stamp.json')
  fs.mkdirSync(path.dirname(stampPath), { recursive: true })
  const stampObj = {
    product: PRODUCT, upstream: UPSTREAM_VERSION, installedAt: new Date().toISOString(),
    appPath: st0.appPath, appVersion: st0.appVersion, profileDir,
    pluginVersion: readJson(path.join(pluginDir, 'package.json'))?.version || '',
    patch: patchResult || null,
  }
  fs.writeFileSync(stampPath, JSON.stringify(stampObj, null, 2), 'utf8')

  const finalState = collectState(true)
  const ok = !!finalState.installed && (opts['skip-patch'] || (finalState.patch && finalState.patch.ok && (finalState.patch.applied > 0)))
  if (finalState.patch && finalState.patch.ok) {
    log(`最终状态：插件已挂载=${finalState.installed} · 宿主补丁已生效 ${finalState.applied} 条 · 待应用 ${finalState.pending} 条 · 就绪=${finalState.ready}`)
  }
  return { ...finalState, ok, patchResult }
}

/* ------------------------------------------------------------------ */
/* 卸载还原（原版 RevertDsh 等价实现）                                  */
/* ------------------------------------------------------------------ */
async function revert () {
  const st0 = baseState()
  log('开始还原零界 DSH 集成（只移除零界自身内容，保留其他插件与模型配置）…')
  if (!opts['dry-run'] && st0.pluginInstalled && st0.appFound && exists(OFFLINE_SCRIPT)) {
    log('正在还原宿主底层补丁…')
    const r = runOffline('revert', 120000)
    if (r.obj) log(`宿主补丁还原：reverted=${r.obj.reverted ?? 'ok'}`)
    else log(`宿主补丁还原未返回可解析结果（exit=${r.code}）：${(r.stderr || r.stdout || '').trim().slice(-500)}`)
  }

  if (!opts['dry-run']) {
    // 仅删除指向零界 vendor 的符号链接，用户自己的同名插件保持不动
    for (const v of VENDORED_LINKS) {
      if (isOurs(v.name)) { try { fs.unlinkSync(path.join(nodeModules, v.name)) } catch { /* ignore */ } }
    }
    fs.rmSync(pluginDir, { recursive: true, force: true })

    // package.json：移除零界条目并补回原始备份中缺失的依赖
    const pkgPath = path.join(profileDir, 'package.json')
    const cur = readJson(pkgPath)
    if (cur) {
      const orig = readJson(readOriginalBackup('package.json'))
      const deps = (cur.dependencies && typeof cur.dependencies === 'object') ? { ...cur.dependencies } : {}
      delete deps['dsh-reverse-suite']
      delete deps['lingjie-preset-engine']
      if (orig && orig.dependencies && typeof orig.dependencies === 'object') {
        for (const [k, v] of Object.entries(orig.dependencies)) {
          if (k !== 'dsh-reverse-suite' && k !== 'lingjie-preset-engine' && !(k in deps)) deps[k] = v
        }
      }
      cur.dependencies = deps
      const dsh = (cur.dsh && typeof cur.dsh === 'object') ? { ...cur.dsh } : {}
      const prof = (dsh.profile && typeof dsh.profile === 'object') ? { ...dsh.profile } : {}
      const bundles = []
      const pushB = (list) => {
        if (!Array.isArray(list)) return
        for (const b of list) if (typeof b === 'string' && b && b !== 'dsh-reverse-suite' && !bundles.includes(b)) bundles.push(b)
      }
      if (orig?.dsh?.profile?.bundles) pushB(orig.dsh.profile.bundles)
      pushB(prof.bundles)
      if (!bundles.length) bundles.push('@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app')
      prof.bundles = bundles
      dsh.profile = prof
      cur.dsh = dsh
      fs.writeFileSync(pkgPath, JSON.stringify(cur), 'utf8')
      log(`已还原 package.json（移除零界条目，保留/恢复 ${Object.keys(deps).length} 项插件依赖）`)
    }

    // cordis.patch.yml：精准移除零界托管块
    const cordis = path.join(profileDir, 'cordis.patch.yml')
    if (exists(cordis)) {
      const text = fs.readFileSync(cordis, 'utf8')
      const cleaned = stripManagedBlock(text)
      if (cleaned !== text) {
        fs.writeFileSync(cordis, cleaned ? cleaned + '\n' : '[]\n', 'utf8')
        log('已从 cordis.patch.yml 精准移除零界托管块，原有插件与模型配置完整保留')
      } else {
        const orig = readOriginalBackup('cordis.patch.yml')
        if (exists(orig) && (text.includes('dsh-purge-community') || text.includes('kakou-managed'))) {
          fs.copyFileSync(orig, cordis)
          log('检测到旧版覆盖痕迹，已从最早原始备份恢复 cordis.patch.yml')
        } else {
          log('cordis.patch.yml 中未发现零界托管块，无需修改')
        }
      }
    }

    // 删除盖章，保留备份
    try { fs.unlinkSync(path.join(dshHome, 'reverse-suite', 'install-stamp.json')) } catch { /* ignore */ }
    log('已移除插件包、链接与安装标记；备份与技能库保留在 ' + path.join(dshHome, 'reverse-suite') + ' 与 ' + path.join(dshHome, 'agentcompat-backup'))
  }

  const finalState = collectState(true)
  return { ...finalState, ok: !finalState.pluginInstalled && !finalState.bundleListed }
}

/* ------------------------------------------------------------------ */
async function main () {
  let result
  if (cmd === 'detect') {
    result = { ...collectState(false), ok: true }
  } else if (cmd === 'status') {
    result = { ...collectState(true), ok: true }
  } else if (cmd === 'install') {
    try {
      result = await install()
    } catch (e) {
      log('安装失败：' + String(e?.message || e))
      result = { ...baseState(), ok: false, error: String(e?.message || e) }
    }
  } else if (cmd === 'revert') {
    try {
      result = await revert()
    } catch (e) {
      log('还原失败：' + String(e?.message || e))
      result = { ...baseState(), ok: false, error: String(e?.message || e) }
    }
  } else if (cmd === 'codex-detect' || cmd === 'codex-status') {
    try {
      result = { ...codexStatus(opts), ok: true }
    } catch (e) {
      result = { ok: false, error: String(e?.message || e) }
    }
  } else if (cmd === 'codex-install') {
    try {
      result = await codexInstall({ opts, log })
    } catch (e) {
      log('Codex 安装失败：' + String(e?.message || e))
      let base = {}
      try { base = codexStatus(opts) } catch { base = {} }
      result = { ...base, ok: false, error: String(e?.message || e) }
    }
  } else if (cmd === 'codex-revert') {
    try {
      result = await codexRevert({ opts, log })
    } catch (e) {
      log('Codex 还原失败：' + String(e?.message || e))
      let base = {}
      try { base = codexStatus(opts) } catch { base = {} }
      result = { ...base, ok: false, error: String(e?.message || e) }
    }
  } else {
    result = { ok: false, error: `未知命令: ${cmd}` }
  }
  for (const line of logs) process.stdout.write(line + '\n')
  process.stdout.write('@@RESULT@@' + JSON.stringify(result) + '\n')
}

main().catch((e) => {
  process.stdout.write('@@RESULT@@' + JSON.stringify({ ok: false, error: String(e?.stack || e) }) + '\n')
  process.exit(1)
})
