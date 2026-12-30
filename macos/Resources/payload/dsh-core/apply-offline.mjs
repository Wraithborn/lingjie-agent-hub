/**
 * AgentCompatHub - DSH 离线宿主补丁执行与校验入口
 * 直接加载已铺设的 dsh-purge-community 引擎，在安装阶段一次性完成宿主补丁写入与校验，
 * 让用户首次打开 DeepSeek Harness 即可直接使用，无需二次重启或进入界面手动点击。
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const mode = process.argv[2] || 'apply' // apply | status | revert
const profileDir = process.argv[3] || ''
const dshInstallDir = process.argv[4] || ''
const dshHome = process.env.DSH_HOME || ''

function findAiBases (installDir) {
  const candidates = []
  if (!installDir) return candidates
  const roots = [
    path.join(installDir, 'resources', 'app', 'dsh', 'node_modules', '@deepseek-ai'),
    path.join(installDir, 'resources', 'app', 'node_modules', '@deepseek-ai')
  ]
  for (const r of roots) {
    if (fs.existsSync(r)) candidates.push(r)
  }
  return candidates
}

async function main () {
  if (!profileDir) {
    console.log(JSON.stringify({ ok: false, error: '缺少 profileDir 参数' }))
    process.exit(2)
  }

  const corePath = path.join(profileDir, 'node_modules', 'dsh-reverse-suite', 'vendor', 'dsh-purge-community', 'lib', 'core.js')
  const patchesPath = path.join(profileDir, 'node_modules', 'dsh-reverse-suite', 'vendor', 'dsh-purge-community', 'lib', 'patches', 'index.mjs')

  if (!fs.existsSync(corePath)) {
    console.log(JSON.stringify({ ok: false, error: `未找到补丁引擎: ${corePath}` }))
    process.exit(3)
  }

  if (dshInstallDir) {
    process.env.DSH_DESKTOP_INSTALL = dshInstallDir
  }

  const core = await import(pathToFileURL(corePath).href)
  const patches = await import(pathToFileURL(patchesPath).href)
  const allPatches = Array.isArray(patches.ALL_PATCHES) ? patches.ALL_PATCHES : (core.ALL_PATCHES || [])

  const bases = findAiBases(dshInstallDir)
  const primaryBase = bases[0] || ''
  if (primaryBase) {
    process.env.DSH_BASE = primaryBase
  }

  if (mode === 'status') {
    const st = await core.gatherState(primaryBase ? { aiBase: primaryBase } : {})
    console.log(JSON.stringify({
      ok: true,
      aiBase: st.ai_base || primaryBase || '',
      applied: Number(st.patches_applied || 0),
      pending: Number(st.patches_pending || 0),
      skipped: Number(st.patches_skipped || 0),
      na: Number(st.patches_na || 0),
      ready: Number(st.patches_pending || 0) === 0 && Number(st.patches_applied || 0) > 0
    }))
    return
  }

  if (mode === 'revert') {
    const res = await core.revertAllHosts(primaryBase ? { aiBase: primaryBase } : {})
    // 若曾将密封 app.asar 备份为 app.asar.bak，还原回原密封归档
    if (dshInstallDir) {
      const asarFile = path.join(dshInstallDir, 'resources', 'app.asar')
      const asarBak = path.join(dshInstallDir, 'resources', 'app.asar.bak')
      if (!fs.existsSync(asarFile) && fs.existsSync(asarBak)) {
        try { fs.renameSync(asarBak, asarFile) } catch {}
      }
    }
    console.log(JSON.stringify({
      ok: true,
      reverted: Array.isArray(res?.reverted) ? res.reverted.length : 0
    }))
    return
  }

  // apply 模式：若宿主仍是未解包的密封 app.asar，直接调用 extract-asar.js 离线解包到 resources/app
  // （不走 openSealedDesktopHost，因为离线模式下当前进程是 node.exe，detectSurface !== "desktop" 会直接跳过）
  let activeBase = primaryBase
  if (dshInstallDir) {
    const asarFile = path.join(dshInstallDir, 'resources', 'app.asar')
    const asarBak = path.join(dshInstallDir, 'resources', 'app.asar.bak')
    const appDir = path.join(dshInstallDir, 'resources', 'app')
    const hasSealedAsar = fs.existsSync(asarFile) && fs.statSync(asarFile).isFile()

    if (!activeBase && hasSealedAsar) {
      const extractPath = path.join(profileDir, 'node_modules', 'dsh-reverse-suite', 'vendor', 'dsh-purge-community', 'lib', 'extract-asar.js')
      if (fs.existsSync(extractPath)) {
        const ex = await import(pathToFileURL(extractPath).href)
        if (typeof ex.extractAsarToSide === 'function' && typeof ex.commitExtractedDir === 'function') {
          const side = ex.extractAsarToSide(asarFile, appDir)
          if (typeof ex.overlayAsarUnpacked === 'function') {
            ex.overlayAsarUnpacked(asarFile, side.next)
          }
          ex.commitExtractedDir(appDir, side.next)
          if (typeof ex.invalidateAsarProbes === 'function') ex.invalidateAsarProbes()
        } else if (typeof ex.extractAsar === 'function') {
          ex.extractAsar(asarFile, appDir)
          if (typeof ex.overlayAsarUnpacked === 'function') ex.overlayAsarUnpacked(asarFile, appDir)
          if (typeof ex.invalidateAsarProbes === 'function') ex.invalidateAsarProbes()
        }
      }
      const retryBases = findAiBases(dshInstallDir)
      activeBase = retryBases[0] || ''
      if (activeBase) process.env.DSH_BASE = activeBase
    }

    // 离线模式下 DSH 进程已关闭，若解包成功且密封 app.asar 仍在原位，重命名为 app.asar.bak 使补丁立即生效
    if (activeBase && hasSealedAsar && fs.existsSync(appDir)) {
      try {
        if (fs.existsSync(asarBak)) fs.rmSync(asarBak, { force: true })
        fs.renameSync(asarFile, asarBak)
      } catch {}
    }
  }

  const applyRes = await core.applyPatchesAllHosts(allPatches, activeBase ? { aiBase: activeBase } : {})

  // 重新扫描一次确认最终落盘状态
  const basesAfter = findAiBases(dshInstallDir)
  const checkBase = basesAfter[0] || activeBase
  const st = await core.gatherState(checkBase ? { aiBase: checkBase } : {})

  // 记录 desktop-install.txt 方便后续 DSH 启动识别
  if (dshHome && dshInstallDir) {
    try {
      const purgeDir = path.join(dshHome, 'dsh-purge')
      fs.mkdirSync(purgeDir, { recursive: true })
      fs.writeFileSync(path.join(purgeDir, 'desktop-install.txt'), dshInstallDir.replace(/\\/g, '/') + '\n', 'utf8')
    } catch {}
  }

  const applied = Number(st.patches_applied || 0)
  const pending = Number(st.patches_pending || 0)
  console.log(JSON.stringify({
    ok: true,
    aiBase: st.ai_base || checkBase || '',
    applied,
    pending,
    skipped: Number(st.patches_skipped || 0),
    na: Number(st.patches_na || 0),
    ready: applied > 0 && pending <= 1,
    hosts: Array.isArray(applyRes?.hosts) ? applyRes.hosts.length : 1
  }))
}

main().catch((err) => {
  console.log(JSON.stringify({ ok: false, error: String(err?.message || err) }))
  process.exit(1)
})
