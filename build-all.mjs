/**
 * AgentCompatHub 一体化打包脚本
 * 把便携 Node、便携 Python 与去版权重构后的 DSH / WB / AGY 三端核心载荷
 * 压缩为单一 zip 并追加至 WinForms 单文件 EXE 尾部（魔数 ACHUB001）。
 */
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { execFileSync } from 'node:child_process'

const ROOT = 'D:\\AgentCompatHub'
const STAGING = path.join(ROOT, 'staging')
const DSH_PKG = process.env.DSH_PKG || path.join(STAGING, 'dsh-pkg')
const DSH_SEED = process.env.DSH_SEED || path.join(STAGING, 'dsh-seed')
const BASE_EXE = path.join(ROOT, 'dist', 'base-net48', 'AgentCompatHub.exe')
const ZIP_PATH = path.join(ROOT, 'dist', 'payload.zip')
const LZMA_PATH = path.join(ROOT, 'dist', 'payload.zip.lzma')
const APP_VERSION = '1.0.13'
const OUT_EXE = path.join(ROOT, 'dist', '零界', `零界-v${APP_VERSION}.exe`)

const MAGIC = 'ACHUB002'
const FIXED_TIME = new Date('2026-12-11T10:00:00Z')

// ── 打包前广告/外链自动拦截门禁（额外敏感词从本地忽略文件 local-gate.json 加载） ──
const LOCAL_GATE_WORDS = (() => {
  try {
    const p = path.join(ROOT, 'local-gate.json')
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'))
  } catch {}
  return []
})()
const FORBIDDEN_RE = new RegExp(['QQ群', '加群', ...LOCAL_GATE_WORDS].map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'i')
function runCleanGate (dirs) {
  const hits = []
  const scan = (dir) => {
    if (!fs.existsSync(dir)) return
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name)
      if (ent.isDirectory()) {
        if (ent.name === 'bin' || ent.name === 'obj') continue
        scan(full)
      } else if (ent.isFile() && /\.(cs|mjs|cjs|js|py|json|md|txt|ps1|svg)$/i.test(ent.name)) {
        const text = fs.readFileSync(full, 'utf8')
        const m = FORBIDDEN_RE.exec(text)
        if (m) hits.push(`${full} -> 命中 "${m[0]}"`)
      }
    }
  }
  for (const d of dirs) scan(d)
  if (hits.length > 0) {
    console.error('[门禁拦截] 检测到未清理的广告/旧品牌关键词，打包已中止：')
    for (const h of hits) console.error('  -', h)
    process.exit(10)
  }
  console.log('[门禁通过] 源码与三端载荷广告/外链扫描 0 残留')
}

runCleanGate([
  path.join(ROOT, 'src', 'AgentCompatHub'),
  path.join(STAGING, 'wb-core'),
  path.join(STAGING, 'agy-core'),
  path.join(STAGING, 'agy-zh'),
  path.join(STAGING, 'dsh-core'),
  path.join(STAGING, 'codex-core'),
  path.join(STAGING, 'doubao-core')
])

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    t[n] = c >>> 0
  }
  return t
})()

function crc32 (buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function dosTime (date) {
  const year = Math.max(1980, date.getUTCFullYear())
  return {
    time: (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | (date.getUTCSeconds() >> 1),
    date: ((year - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate()
  }
}

const NON_WIN_RE = /(\.so$|\.dylib$|\/darwin-|\/linux-|darwin-arm64|darwin-x64|linux-x64|linux-arm64)/i
function isJunkFile (relName) {
  if (/\.(map|d\.ts|d\.cts|d\.mts)$/i.test(relName)) return true
  if (relName.includes('/__pycache__/') || relName.endsWith('.pyc')) return true
  if (relName.startsWith('agy-core/assets/logo-neon')) return true
  if (relName.startsWith('agy-core/logs/') || relName.startsWith('agy-core/state/')) return true
  if (NON_WIN_RE.test(relName)) return true
  return false
}

function walk (dir, prefix, out, filterFn = null) {
  if (!fs.existsSync(dir)) return
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name)
    const relName = `${prefix}${ent.name}`
    if (ent.isDirectory()) {
      if (ent.name === '__pycache__') continue
      if (filterFn && !filterFn(relName, ent)) continue
      walk(full, `${relName}/`, out, filterFn)
    } else if (ent.isFile()) {
      if (isJunkFile(relName)) continue
      if (filterFn && !filterFn(relName, ent)) continue
      out.push({ source: full, name: relName })
    }
  }
}

if (!fs.existsSync(BASE_EXE)) {
  console.error('缺少基础 EXE，请先执行 dotnet publish:', BASE_EXE)
  process.exit(1)
}

const entries = []

// 1. 精简核心载荷（Node / Python 已剥离到独立 tools/ 文件夹，不再塞进 EXE）
walk(path.join(STAGING, 'wb-core'), 'wb-core/', entries)
walk(path.join(STAGING, 'agy-core'), 'agy-core/', entries)
walk(path.join(STAGING, 'agy-zh'), 'agy-zh/', entries)
walk(path.join(STAGING, 'codex-core'), 'codex-core/', entries)
walk(path.join(STAGING, 'doubao-core'), 'doubao-core/', entries)

// 4. DSH 离线补丁执行器
entries.push({
  source: path.join(STAGING, 'dsh-core', 'apply-offline.mjs'),
  name: 'dsh-core/apply-offline.mjs'
})

// 5. DSH 插件包（跳过旧 README 与被品牌覆写的文件，换成原创品牌资源，并注入零界深度预设引擎）
const brandOverrideMap = new Map([
  ['dsh/plugin/index.js', path.join(STAGING, 'dsh-core', 'brand-override', 'index.js')],
  ['dsh/plugin/lib/patches.js', path.join(STAGING, 'dsh-core', 'brand-override', 'patches.js')],
  ['dsh/plugin/lib/status.js', path.join(STAGING, 'dsh-core', 'brand-override', 'status.js')],
  ['dsh/plugin/client.js', path.join(STAGING, 'dsh-core', 'brand-override', 'client.js')],
  ['dsh/plugin/icon.svg', path.join(STAGING, 'dsh-core', 'brand-override', 'icon.svg')],
  ['dsh/plugin/locale/zh.json', path.join(STAGING, 'dsh-core', 'brand-override', 'zh.json')],
  ['dsh/plugin/locale/en.json', path.join(STAGING, 'dsh-core', 'brand-override', 'en.json')],
  ['dsh/plugin/package.json', path.join(STAGING, 'dsh-core', 'package-override.json')],
  ['dsh/plugin/assets/AGENTS.md', path.join(STAGING, 'dsh-core', 'brand-override', 'AGENTS.md')],
  ['dsh/plugin/assets/prompt-inject.md', path.join(STAGING, 'dsh-core', 'brand-override', 'prompt-inject.md')]
])

walk(DSH_PKG, 'dsh/plugin/', entries, (relName) => {
  if (relName === 'dsh/plugin/README.md') return false
  if (relName === 'dsh/plugin/vendor/dsh-purge-community' || relName.startsWith('dsh/plugin/vendor/dsh-purge-community/')) return false
  if (brandOverrideMap.has(relName)) return false
  return true
})
for (const [zipName, srcPath] of brandOverrideMap.entries()) {
  entries.push({ source: srcPath, name: zipName })
}
walk(path.join(STAGING, 'dsh-core', 'dsh-purge-181'), 'dsh/plugin/vendor/dsh-purge-community/', entries)
walk(path.join(STAGING, 'dsh-core', 'lingjie-preset-engine'), 'dsh/plugin/vendor/lingjie-preset-engine/', entries)
walk(path.join(STAGING, 'dsh-core', 'layers'), 'dsh/plugin/layers/', entries)
walk(path.join(STAGING, 'dsh-core', 'lingjie-knowledge-fleet'), 'dsh/plugin/assets/skills/lingjie-knowledge-fleet/', entries)

// 6. DSH 依赖树与 profile 规则层
walk(path.join(DSH_SEED, 'node_modules'), 'dsh/seed/', entries)
for (const name of ['cordis.patch.yml', 'cordis.yml', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']) {
  const src = path.join(DSH_SEED, name)
  if (!fs.existsSync(src)) continue
  if (name === 'cordis.patch.yml') {
    let text = fs.readFileSync(src, 'utf8')
    text = text.replace(/(\n\s*autoApplyOnStart:\s*)false/, '$1true')
    entries.push({ source: null, name: `dsh/profile/${name}`, data: Buffer.from(text, 'utf8') })
  } else {
    entries.push({ source: src, name: `dsh/profile/${name}` })
  }
}

// 7. 元数据
const buildId = `achub-${Date.now()}`
const dshPkgJson = JSON.parse(fs.readFileSync(path.join(DSH_PKG, 'package.json'), 'utf8'))
const meta = {
  product: 'AgentCompatHub',
  version: APP_VERSION,
  buildId,
  builtAt: new Date().toISOString(),
  dshPluginVersion: dshPkgJson.version || '1.0.0',
  entries: entries.length
}
entries.push({
  source: null,
  name: 'meta.json',
  data: Buffer.from(JSON.stringify(meta, null, 2), 'utf8')
})

console.log(`[打包] 共收集 ${entries.length} 个文件，正在写入 payload.zip ...`)

const fd = fs.openSync(ZIP_PATH, 'w')
const central = []
let offset = 0
const { time, date } = dosTime(FIXED_TIME)
let done = 0

for (const entry of entries) {
  const raw = entry.data ?? fs.readFileSync(entry.source)
  // 内部 ZIP 走无压缩 STORE(0)，交给外层固实 LZMA 跨 10000+ 文件共享 32MB 词典压到极致
  const payload = raw
  const method = 0
  const nameBuf = Buffer.from(entry.name, 'utf8')
  const crc = crc32(raw)

  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(20, 4)
  local.writeUInt16LE(0x0800, 6)
  local.writeUInt16LE(method, 8)
  local.writeUInt16LE(time, 10)
  local.writeUInt16LE(date, 12)
  local.writeUInt32LE(crc, 14)
  local.writeUInt32LE(payload.length, 18)
  local.writeUInt32LE(raw.length, 22)
  local.writeUInt16LE(nameBuf.length, 26)
  local.writeUInt16LE(0, 28)

  fs.writeSync(fd, local)
  fs.writeSync(fd, nameBuf)
  fs.writeSync(fd, payload)

  central.push({ nameBuf, method, crc, csize: payload.length, usize: raw.length, offset })
  offset += local.length + nameBuf.length + payload.length

  if (++done % 2500 === 0) console.log(`  进度: ${done}/${entries.length}`)
}

const centralStart = offset
for (const c of central) {
  const rec = Buffer.alloc(46)
  rec.writeUInt32LE(0x02014b50, 0)
  rec.writeUInt16LE(20, 4)
  rec.writeUInt16LE(20, 6)
  rec.writeUInt16LE(0x0800, 8)
  rec.writeUInt16LE(c.method, 10)
  rec.writeUInt16LE(time, 12)
  rec.writeUInt16LE(date, 14)
  rec.writeUInt32LE(c.crc, 16)
  rec.writeUInt32LE(c.csize, 20)
  rec.writeUInt32LE(c.usize, 24)
  rec.writeUInt16LE(c.nameBuf.length, 28)
  rec.writeUInt16LE(0, 30)
  rec.writeUInt16LE(0, 32)
  rec.writeUInt16LE(0, 34)
  rec.writeUInt16LE(0, 36)
  rec.writeUInt32LE(0, 38)
  rec.writeUInt32LE(c.offset, 42)

  fs.writeSync(fd, rec)
  fs.writeSync(fd, c.nameBuf)
  offset += rec.length + c.nameBuf.length
}

const centralSize = offset - centralStart
const eocd = Buffer.alloc(22)
eocd.writeUInt32LE(0x06054b50, 0)
eocd.writeUInt16LE(0, 4)
eocd.writeUInt16LE(0, 6)
eocd.writeUInt16LE(central.length & 0xffff, 8)
eocd.writeUInt16LE(central.length & 0xffff, 10)
eocd.writeUInt32LE(centralSize, 12)
eocd.writeUInt32LE(centralStart, 16)
eocd.writeUInt16LE(0, 20)
fs.writeSync(fd, eocd)
fs.closeSync(fd)

const zipSize = fs.statSync(ZIP_PATH).size
console.log(`[打包] 固实容器 payload.zip 完成: ${(zipSize / 1048576).toFixed(2)} MB，正在执行固实 LZMA 压缩...`)

// 7.5 固实 LZMA 压缩（写入准确 8 字节原始长度头的 FORMAT_ALONE，net48 内置托管解码器 0 依赖直解）
const pyCandidates = [
  'D:\\Deepseek\\resources\\runtime\\primary-runtime\\dependencies\\python\\python.exe',
  path.join(process.env.USERPROFILE || '', '.workbuddy', 'binaries', 'python', 'python.exe'),
  'python'
]
const pyExe = pyCandidates.find((p) => p === 'python' || fs.existsSync(p))
const pyCode = [
  'import lzma, struct, sys',
  'raw = open(sys.argv[1], "rb").read()',
  'comp = lzma.compress(raw, format=lzma.FORMAT_ALONE, preset=6)',
  'out = comp[:5] + struct.pack("<q", len(raw)) + comp[13:]',
  'open(sys.argv[2], "wb").write(out)'
].join('; ')
execFileSync(pyExe, ['-c', pyCode, ZIP_PATH, LZMA_PATH], { stdio: 'inherit' })
const lzmaSize = fs.statSync(LZMA_PATH).size
console.log(`[打包] 固实 LZMA 完成: ${(lzmaSize / 1048576).toFixed(2)} MB (压缩率 ${(lzmaSize * 100 / zipSize).toFixed(1)}%)`)

// 8. 拼接 BASE_EXE + payload.zip.lzma + 16 字节尾部标记（ACHUB002）
const outFd = fs.openSync(OUT_EXE, 'w')
const baseBuf = fs.readFileSync(BASE_EXE)
fs.writeSync(outFd, baseBuf)

const lzFd = fs.openSync(LZMA_PATH, 'r')
const chunk = Buffer.alloc(4 * 1024 * 1024)
let nRead = 0
while ((nRead = fs.readSync(lzFd, chunk, 0, chunk.length, null)) > 0) {
  fs.writeSync(outFd, chunk, 0, nRead)
}
fs.closeSync(lzFd)

const trailer = Buffer.alloc(16)
trailer.write(MAGIC, 0, 8, 'ascii')
trailer.writeBigInt64LE(BigInt(lzmaSize), 8)
fs.writeSync(outFd, trailer)
fs.closeSync(outFd)

const finalSize = fs.statSync(OUT_EXE).size
console.log(`[完成] 单文件成品已生成: ${OUT_EXE} (${(finalSize / 1048576).toFixed(2)} MB)`)

// 9. 同步导出独立 DSH 插件更新包（供 DSH 端内一键从 GitHub 拉包覆盖本地插件）
const DSH_ZIP_PATH = path.join(ROOT, 'dist', '零界', 'lingjie-dsh.zip')
{
  const dshEntries = entries.filter((e) => e.name.startsWith('dsh/plugin/'))
  const dfd = fs.openSync(DSH_ZIP_PATH, 'w')
  const dCentral = []
  let dOff = 0
  for (const e of dshEntries) {
    const raw = e.data ?? fs.readFileSync(e.source)
    const comp = zlib.deflateRawSync(raw, { level: 6 })
    const rel = e.name.slice('dsh/plugin/'.length)
    const nameBuf = Buffer.from(rel, 'utf8')
    const c = crc32(raw)
    const loc = Buffer.alloc(30)
    loc.writeUInt32LE(0x04034b50, 0)
    loc.writeUInt16LE(20, 4)
    loc.writeUInt16LE(0x0800, 6)
    loc.writeUInt16LE(8, 8)
    loc.writeUInt16LE(time, 10)
    loc.writeUInt16LE(date, 12)
    loc.writeUInt32LE(c, 14)
    loc.writeUInt32LE(comp.length, 18)
    loc.writeUInt32LE(raw.length, 22)
    loc.writeUInt16LE(nameBuf.length, 26)
    loc.writeUInt16LE(0, 28)
    fs.writeSync(dfd, loc)
    fs.writeSync(dfd, nameBuf)
    fs.writeSync(dfd, comp)
    dCentral.push({ nameBuf, method: 8, crc: c, csize: comp.length, usize: raw.length, offset: dOff })
    dOff += loc.length + nameBuf.length + comp.length
  }
  const dStart = dOff
  for (const c of dCentral) {
    const rec = Buffer.alloc(46)
    rec.writeUInt32LE(0x02014b50, 0)
    rec.writeUInt16LE(20, 4)
    rec.writeUInt16LE(20, 6)
    rec.writeUInt16LE(0x0800, 8)
    rec.writeUInt16LE(c.method, 10)
    rec.writeUInt16LE(time, 12)
    rec.writeUInt16LE(date, 14)
    rec.writeUInt32LE(c.crc, 16)
    rec.writeUInt32LE(c.csize, 20)
    rec.writeUInt32LE(c.usize, 24)
    rec.writeUInt16LE(c.nameBuf.length, 28)
    rec.writeUInt16LE(0, 30)
    rec.writeUInt16LE(0, 32)
    rec.writeUInt16LE(0, 34)
    rec.writeUInt16LE(0, 36)
    rec.writeUInt16LE(0, 38)
    rec.writeUInt32LE(c.offset, 42)
    fs.writeSync(dfd, rec)
    fs.writeSync(dfd, c.nameBuf)
    dOff += rec.length + c.nameBuf.length
  }
  const dEocd = Buffer.alloc(22)
  dEocd.writeUInt32LE(0x06054b50, 0)
  dEocd.writeUInt16LE(0, 4)
  dEocd.writeUInt16LE(0, 6)
  dEocd.writeUInt16LE(dCentral.length & 0xffff, 8)
  dEocd.writeUInt16LE(dCentral.length & 0xffff, 10)
  dEocd.writeUInt32LE(dOff - dStart, 12)
  dEocd.writeUInt32LE(dStart, 16)
  dEocd.writeUInt16LE(0, 20)
  fs.writeSync(dfd, dEocd)
  fs.closeSync(dfd)
  console.log(`[完成] 独立 DSH 插件更新包已生成: ${DSH_ZIP_PATH} (${(fs.statSync(DSH_ZIP_PATH).size / 1048576).toFixed(2)} MB)`)
}

// 每次打包自动在桌面留一份最新成品
try {
  const desktopDir = path.join(process.env.USERPROFILE || 'C:\\Users\\Administrator', 'Desktop')
  if (fs.existsSync(desktopDir)) {
    const desktopExe = path.join(desktopDir, `零界-v${APP_VERSION}.exe`)
    fs.copyFileSync(OUT_EXE, desktopExe)
    console.log(`[桌面] 已同步最新成品到桌面: ${desktopExe}`)
  }
} catch (err) {
  console.warn(`[桌面] 同步到桌面失败: ${err.message}`)
}


