/**
 * 零界 (LingJie) macOS 测试版打包脚本
 * 复用与 Windows 一致的三端最新载荷，内置门禁扫描与 Unix 可执行权限位 (0755)。
 */
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const ROOT = 'D:\\AgentCompatHub'
const STAGING = path.join(ROOT, 'staging')
const MACOS_DIR = path.join(ROOT, 'macos')
const DSH_PKG = process.env.DSH_PKG || 'D:\\DeepseekGZQ\\reverse-suite\\pkg\\dsh-reverse-suite'
const VERSION = '1.0.13-beta'
const OUT_ZIP = path.join(ROOT, 'dist', '零界', `lingjie-macos-v${VERSION}.zip`)
const ROOT_PREFIX = `lingjie-macos-v${VERSION}/`

// 门禁扫描
const LOCAL_GATE_WORDS = (() => {
  try {
    const p = path.join(ROOT, 'local-gate.json')
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'))
  } catch {}
  return []
})()
const FORBIDDEN_RE = new RegExp(['QQ群', '加群', ...LOCAL_GATE_WORDS].map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'i')

function scanGate (dir) {
  const hits = []
  const walk = (d) => {
    if (!fs.existsSync(d)) return
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, ent.name)
      if (ent.isDirectory()) walk(full)
      else if (ent.isFile() && ent.name !== 'build-macos.mjs' && /\.(mjs|cjs|js|command|txt|md|json|yml|yaml)$/i.test(ent.name)) {
        const text = fs.readFileSync(full, 'utf8')
        const m = FORBIDDEN_RE.exec(text)
        if (m) hits.push(`${full} -> 命中 "${m[0]}"`)
      }
    }
  }
  walk(dir)
  if (hits.length) {
    console.error('[门禁拦截] 发现敏感词：')
    for (const h of hits) console.error('  -', h)
    process.exit(10)
  }
}

scanGate(MACOS_DIR)
console.log('[门禁通过] macOS 控制台与启动脚本 0 残留')

const entries = []
function addFile (zipPath, srcPath, opts = {}) {
  let data = opts.data ?? fs.readFileSync(srcPath)
  if (opts.lf) {
    data = Buffer.from(data.toString('utf8').replace(/\r\n/g, '\n'), 'utf8')
  }
  entries.push({
    name: ROOT_PREFIX + zipPath.replace(/\\/g, '/'),
    data,
    mode: opts.mode || 0o100644
  })
}

function walkAdd (srcDir, zipPrefix, filter) {
  if (!fs.existsSync(srcDir)) return
  for (const ent of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const full = path.join(srcDir, ent.name)
    const rel = zipPrefix + ent.name
    if (ent.isDirectory()) {
      if (filter && !filter(rel + '/')) continue
      walkAdd(full, rel + '/', filter)
    } else if (ent.isFile()) {
      if (filter && !filter(rel)) continue
      addFile(rel, full, { mode: ent.name.endsWith('.sh') || ent.name.endsWith('.command') ? 0o100755 : 0o100644 })
    }
  }
}

// 1. 入口脚本与说明
addFile('启动零界.command', path.join(MACOS_DIR, '启动零界.command'), { lf: true, mode: 0o100755 })
addFile('server.mjs', path.join(MACOS_DIR, 'server.mjs'), { lf: true, mode: 0o100644 })
addFile('README-macOS.txt', path.join(MACOS_DIR, 'README-macOS.txt'), { lf: true, mode: 0o100644 })

// 2. DSH 载荷（与 Windows 保持完全一致的最新内核）
addFile('payload/dsh/apply-offline.mjs', path.join(STAGING, 'dsh-core', 'apply-offline.mjs'), { lf: true })
const brandOverrideMap = new Map([
  ['payload/dsh/plugin/index.js', path.join(STAGING, 'dsh-core', 'brand-override', 'index.js')],
  ['payload/dsh/plugin/lib/patches.js', path.join(STAGING, 'dsh-core', 'brand-override', 'patches.js')],
  ['payload/dsh/plugin/lib/status.js', path.join(STAGING, 'dsh-core', 'brand-override', 'status.js')],
  ['payload/dsh/plugin/client.js', path.join(STAGING, 'dsh-core', 'brand-override', 'client.js')],
  ['payload/dsh/plugin/icon.svg', path.join(STAGING, 'dsh-core', 'brand-override', 'icon.svg')],
  ['payload/dsh/plugin/locale/zh.json', path.join(STAGING, 'dsh-core', 'brand-override', 'zh.json')],
  ['payload/dsh/plugin/locale/en.json', path.join(STAGING, 'dsh-core', 'brand-override', 'en.json')],
  ['payload/dsh/plugin/package.json', path.join(STAGING, 'dsh-core', 'package-override.json')],
  ['payload/dsh/plugin/assets/AGENTS.md', path.join(STAGING, 'dsh-core', 'brand-override', 'AGENTS.md')],
  ['payload/dsh/plugin/assets/prompt-inject.md', path.join(STAGING, 'dsh-core', 'brand-override', 'prompt-inject.md')]
])
walkAdd(DSH_PKG, 'payload/dsh/plugin/', (rel) => {
  if (rel === 'payload/dsh/plugin/README.md') return false
  if (rel.startsWith('payload/dsh/plugin/vendor/dsh-purge-community')) return false
  if (brandOverrideMap.has(rel)) return false
  return true
})
for (const [z, s] of brandOverrideMap.entries()) addFile(z, s)
walkAdd(path.join(STAGING, 'dsh-core', 'dsh-purge-181'), 'payload/dsh/plugin/vendor/dsh-purge-community/')
walkAdd(path.join(STAGING, 'dsh-core', 'lingjie-preset-engine'), 'payload/dsh/plugin/vendor/lingjie-preset-engine/')
walkAdd(path.join(STAGING, 'dsh-core', 'layers'), 'payload/dsh/plugin/layers/')
walkAdd(path.join(STAGING, 'dsh-core', 'lingjie-knowledge-fleet'), 'payload/dsh/plugin/assets/skills/lingjie-knowledge-fleet/')

// 3. Codex 模板
addFile('payload/codex/general.md', path.join(STAGING, 'codex-core', 'general.md'), { lf: true })
addFile('payload/codex/cyber.md', path.join(STAGING, 'codex-core', 'cyber.md'), { lf: true })

// 4. Antigravity 零改盘核心（跳过 logs / state / Windows 专属脚本）
walkAdd(path.join(STAGING, 'agy-core'), 'payload/agy-core/', (rel) => {
  if (/\/(logs|state)\//i.test(rel)) return false
  if (/\.(ps1|vbs|cmd|bat)$/i.test(rel)) return false
  return true
})

// 写入标准 DEFLATE ZIP（保留 Unix 权限位）
const crcTable = new Uint32Array(256)
for (let i = 0; i < 256; i++) {
  let c = i
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
  crcTable[i] = c >>> 0
}
function crc32 (buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

fs.mkdirSync(path.dirname(OUT_ZIP), { recursive: true })
const fd = fs.openSync(OUT_ZIP, 'w')
const central = []
let offset = 0

for (const ent of entries) {
  const raw = ent.data
  const deflated = zlib.deflateRawSync(raw, { level: 6 })
  const useDeflate = deflated.length < raw.length
  const payload = useDeflate ? deflated : raw
  const method = useDeflate ? 8 : 0
  const nameBuf = Buffer.from(ent.name, 'utf8')
  const crc = crc32(raw)

  const lfh = Buffer.alloc(30)
  lfh.writeUInt32LE(0x04034b50, 0)
  lfh.writeUInt16LE(20, 4)
  lfh.writeUInt16LE(0x0800, 6) // UTF-8
  lfh.writeUInt16LE(method, 8)
  lfh.writeUInt16LE(0, 10)
  lfh.writeUInt16LE(0x5991, 12)
  lfh.writeUInt32LE(crc, 14)
  lfh.writeUInt32LE(payload.length, 18)
  lfh.writeUInt32LE(raw.length, 22)
  lfh.writeUInt16LE(nameBuf.length, 26)
  lfh.writeUInt16LE(0, 28)

  fs.writeSync(fd, lfh)
  fs.writeSync(fd, nameBuf)
  fs.writeSync(fd, payload)

  central.push({ nameBuf, method, crc, compSize: payload.length, rawSize: raw.length, offset, mode: ent.mode })
  offset += lfh.length + nameBuf.length + payload.length
}

const cdStart = offset
let cdSize = 0
for (const c of central) {
  const cdh = Buffer.alloc(46)
  cdh.writeUInt32LE(0x02014b50, 0)
  cdh.writeUInt16LE((3 << 8) | 20, 4) // Unix made-by so external attr (0755) is honored on macOS
  cdh.writeUInt16LE(20, 6)
  cdh.writeUInt16LE(0x0800, 8)
  cdh.writeUInt16LE(c.method, 10)
  cdh.writeUInt16LE(0, 12)
  cdh.writeUInt16LE(0x5991, 14)
  cdh.writeUInt32LE(c.crc, 16)
  cdh.writeUInt32LE(c.compSize, 20)
  cdh.writeUInt32LE(c.rawSize, 24)
  cdh.writeUInt16LE(c.nameBuf.length, 28)
  cdh.writeUInt16LE(0, 30)
  cdh.writeUInt16LE(0, 32)
  cdh.writeUInt16LE(0, 34)
  cdh.writeUInt16LE(0, 36)
  cdh.writeUInt32LE((c.mode << 16) >>> 0, 38)
  cdh.writeUInt32LE(c.offset, 42)
  fs.writeSync(fd, cdh)
  fs.writeSync(fd, c.nameBuf)
  cdSize += cdh.length + c.nameBuf.length
}

const eocd = Buffer.alloc(22)
eocd.writeUInt32LE(0x06054b50, 0)
eocd.writeUInt16LE(0, 4)
eocd.writeUInt16LE(0, 6)
eocd.writeUInt16LE(central.length, 8)
eocd.writeUInt16LE(central.length, 10)
eocd.writeUInt32LE(cdSize, 12)
eocd.writeUInt32LE(cdStart, 16)
eocd.writeUInt16LE(0, 20)
fs.writeSync(fd, eocd)
fs.closeSync(fd)

const sizeMb = (fs.statSync(OUT_ZIP).size / (1024 * 1024)).toFixed(2)
console.log(`[完成] macOS 测试包已生成: ${OUT_ZIP} (${sizeMb} MB, 共 ${entries.length} 个文件)`)

try {
  const desktopDir = path.join(process.env.USERPROFILE || 'C:\\Users\\Administrator', 'Desktop')
  if (fs.existsSync(desktopDir)) {
    const desktopZip = path.join(desktopDir, `零界-macOS-v${VERSION.replace('-beta', '')}-测试版.zip`)
    fs.copyFileSync(OUT_ZIP, desktopZip)
    console.log(`[桌面] 已同步 macOS 测试包到桌面: ${desktopZip}`)
  }
} catch (err) {
  console.warn(`[桌面] 同步到桌面失败: ${err.message}`)
}
