/**
 * 零界 · WorkBuddy 专版单文件打包脚本
 * 仅打包 WorkBuddy 六轨核心 + 共享 108 项技能/知识库（固实 LZMA 压缩，魔数 ACHUB002）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const ROOT = 'D:\\AgentCompatHub'
const STAGING = path.join(ROOT, 'staging')
const DSH_SKILLS = 'D:\\DeepseekGZQ\\reverse-suite\\pkg\\dsh-reverse-suite\\assets\\skills'
const BASE_EXE = path.join(ROOT, 'dist', 'base-net48', 'AgentCompatHub.exe')
const ZIP_PATH = path.join(ROOT, 'dist', 'payload-wb.zip')
const LZMA_PATH = path.join(ROOT, 'dist', 'payload-wb.zip.lzma')
const OUT_EXE = path.join(ROOT, 'dist', '零界', '零界-WorkBuddy.exe')

const MAGIC = 'ACHUB2WB'
const FIXED_TIME = new Date('2026-12-12T10:00:00Z')

// 打包前广告/外链/旧品牌自动拦截门禁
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
        if (ent.name === 'bin' || ent.name === 'obj' || ent.name === '__pycache__') continue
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
  console.log('[门禁通过] WB 专版源码与载荷广告/外链扫描 0 残留')
}

runCleanGate([
  path.join(ROOT, 'src', 'AgentCompatHub'),
  path.join(STAGING, 'wb-core'),
  path.join(STAGING, 'dsh-core', 'lingjie-knowledge-fleet')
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
  if (NON_WIN_RE.test(relName)) return true
  return false
}

function walk (dir, prefix, out) {
  if (!fs.existsSync(dir)) return
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name)
    const relName = `${prefix}${ent.name}`
    if (ent.isDirectory()) {
      if (ent.name === '__pycache__') continue
      walk(full, `${relName}/`, out)
    } else if (ent.isFile()) {
      if (isJunkFile(relName)) continue
      out.push({ source: full, name: relName })
    }
  }
}

const entries = []
// 1. WorkBuddy 六轨核心
walk(path.join(STAGING, 'wb-core'), 'wb-core/', entries)
// 2. 共享 108 技能 + 11 主题知识库与 25 专家编队
walk(DSH_SKILLS, 'dsh/plugin/assets/skills/', entries)
walk(path.join(STAGING, 'dsh-core', 'lingjie-knowledge-fleet'), 'dsh/plugin/assets/skills/lingjie-knowledge-fleet/', entries)

// 3. 元数据（edition = wb，界面自动进入 WorkBuddy 专版模式）
const meta = {
  product: 'AgentCompatHub',
  edition: 'wb',
  version: '1.0.0',
  buildId: `achub-wb-${Date.now()}`,
  builtAt: new Date().toISOString(),
  entries: entries.length
}
entries.push({ source: null, name: 'meta.json', data: Buffer.from(JSON.stringify(meta, null, 2), 'utf8') })

console.log(`[WB专版] 共收集 ${entries.length} 个文件，正在写入固实容器...`)
const fd = fs.openSync(ZIP_PATH, 'w')
const central = []
let offset = 0
const { time, date } = dosTime(FIXED_TIME)

for (const entry of entries) {
  const raw = entry.data ?? fs.readFileSync(entry.source)
  const nameBuf = Buffer.from(entry.name, 'utf8')
  const crc = crc32(raw)
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(20, 4)
  local.writeUInt16LE(0x0800, 6)
  local.writeUInt16LE(0, 8)
  local.writeUInt16LE(time, 10)
  local.writeUInt16LE(date, 12)
  local.writeUInt32LE(crc, 14)
  local.writeUInt32LE(raw.length, 18)
  local.writeUInt32LE(raw.length, 22)
  local.writeUInt16LE(nameBuf.length, 26)
  local.writeUInt16LE(0, 28)
  fs.writeSync(fd, local)
  fs.writeSync(fd, nameBuf)
  fs.writeSync(fd, raw)
  central.push({ nameBuf, crc, size: raw.length, offset })
  offset += local.length + nameBuf.length + raw.length
}

const centralStart = offset
for (const c of central) {
  const rec = Buffer.alloc(46)
  rec.writeUInt32LE(0x02014b50, 0)
  rec.writeUInt16LE(20, 4)
  rec.writeUInt16LE(20, 6)
  rec.writeUInt16LE(0x0800, 8)
  rec.writeUInt16LE(0, 10)
  rec.writeUInt16LE(time, 12)
  rec.writeUInt16LE(date, 14)
  rec.writeUInt32LE(c.crc, 16)
  rec.writeUInt32LE(c.size, 20)
  rec.writeUInt32LE(c.size, 24)
  rec.writeUInt16LE(c.nameBuf.length, 28)
  rec.writeUInt32LE(c.offset, 42)
  fs.writeSync(fd, rec)
  fs.writeSync(fd, c.nameBuf)
  offset += rec.length + c.nameBuf.length
}

const eocd = Buffer.alloc(22)
eocd.writeUInt32LE(0x06054b50, 0)
eocd.writeUInt16LE(central.length & 0xffff, 8)
eocd.writeUInt16LE(central.length & 0xffff, 10)
eocd.writeUInt32LE(offset - centralStart, 12)
eocd.writeUInt32LE(centralStart, 16)
fs.writeSync(fd, eocd)
fs.closeSync(fd)

const zipSize = fs.statSync(ZIP_PATH).size
console.log(`[WB专版] 固实容器完成: ${(zipSize / 1048576).toFixed(2)} MB，正在执行固实 LZMA 压缩...`)

const pyExe = [
  'D:\\Deepseek\\resources\\runtime\\primary-runtime\\dependencies\\python\\python.exe',
  path.join(process.env.USERPROFILE || '', '.workbuddy', 'binaries', 'python', 'python.exe'),
  'python'
].find((p) => p === 'python' || fs.existsSync(p))

const pyCode = [
  'import lzma, struct, sys',
  'raw = open(sys.argv[1], "rb").read()',
  'comp = lzma.compress(raw, format=lzma.FORMAT_ALONE, preset=6)',
  'out = comp[:5] + struct.pack("<q", len(raw)) + comp[13:]',
  'open(sys.argv[2], "wb").write(out)'
].join('; ')
execFileSync(pyExe, ['-c', pyCode, ZIP_PATH, LZMA_PATH], { stdio: 'inherit' })
const lzmaSize = fs.statSync(LZMA_PATH).size
console.log(`[WB专版] 固实 LZMA 完成: ${(lzmaSize / 1048576).toFixed(2)} MB`)

fs.mkdirSync(path.dirname(OUT_EXE), { recursive: true })
const outFd = fs.openSync(OUT_EXE, 'w')
fs.writeSync(outFd, fs.readFileSync(BASE_EXE))
const lzFd = fs.openSync(LZMA_PATH, 'r')
const chunk = Buffer.alloc(4 * 1024 * 1024)
let nRead = 0
while ((nRead = fs.readSync(lzFd, chunk, 0, chunk.length, null)) > 0) fs.writeSync(outFd, chunk, 0, nRead)
fs.closeSync(lzFd)

const trailer = Buffer.alloc(16)
trailer.write(MAGIC, 0, 8, 'ascii')
trailer.writeBigInt64LE(BigInt(lzmaSize), 8)
fs.writeSync(outFd, trailer)
fs.closeSync(outFd)

console.log(`[完成] WorkBuddy 专版成品已生成: ${OUT_EXE} (${(fs.statSync(OUT_EXE).size / 1048576).toFixed(2)} MB)`)
