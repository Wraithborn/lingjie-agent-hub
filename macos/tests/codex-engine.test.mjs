// 零界 · Codex 集成引擎测试（macOS，隔离环境，不触碰真实 ~/.codex；仅最后一节只读检查真实 home 状态）
// 用法：bash macos/scripts/prepare.sh && macos/Resources/runtime/node macos/tests/codex-engine.test.mjs
// 隔离环境，不修改真实 ~/.codex；未安装 codex CLI 时自动跳过依赖 CLI 的断言。
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'

import { fileURLToPath } from 'node:url'
const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '../..')   // 仓库根目录 lingjie-agent-hub/
const ENGINE = path.join(ROOT, 'macos/Resources/engine/lingjie.mjs')
const NODE = path.join(ROOT, 'macos/Resources/runtime/node')
const T = process.env.LJ_TEST_DIR || path.join(os.tmpdir(), 'lj-codex-test')
const TMP = path.join(T, 'tmp')
fs.mkdirSync(TMP, { recursive: true })

if (!fs.existsSync(NODE) || !fs.existsSync(path.join(ROOT, 'macos/Resources/payload/dsh/plugin/package.json'))) {
  console.error('缺少 macos/Resources/runtime/node 或 macos/Resources/payload/dsh/plugin，请先在仓库根目录执行：bash macos/scripts/prepare.sh')
  process.exit(1)
}
const HAS_CODEX = spawnSync('codex', ['--version'], { encoding: 'utf8', timeout: 20000 }).status === 0

let pass = 0
let skipped = 0
const fails = []
function skip (name, why) { skipped++; console.log('  - ' + name + ' (skipped: ' + why + ')') }
function ok (cond, name, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name) } else { fails.push(name); console.log('  ✗ ' + name + (extra ? ' :: ' + extra : '')) }
}
function run (cmd, args, input) {
  const r = spawnSync(cmd, args, { input, encoding: 'utf8', timeout: 180000 })
  return r
}
function cli (sub, args = []) {
  const r = run(NODE, [ENGINE, sub, ...args])
  const lines = (r.stdout || '').split('\n')
  const resLine = lines.find((l) => l.startsWith('@@RESULT@@'))
  let res = null
  try { res = JSON.parse(resLine.slice('@@RESULT@@'.length)) } catch {}
  return { status: r.status, res, log: (r.stdout || '').replace(/^@@RESULT@@.*$/m, ''), err: r.stderr }
}
function resetDir (d) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }) }
function copy (a, b) { fs.mkdirSync(path.dirname(b), { recursive: true }); fs.copyFileSync(a, b) }
function snap (files) {
  const out = {}
  for (const f of files) out[f] = fs.existsSync(f) ? fs.readFileSync(f).toString('base64') : null
  return out
}

const req = createRequire(import.meta.url)
const codex = await import('file://' + path.join(ROOT, 'macos/Resources/engine/codex.mjs'))

/* ============ A. 合成真实样式样本 round-trip（tests/fixtures/orig，已脱敏） ============ */
console.log('A. fixture round-trip (synthetic, real-shaped)')
{
  const O = path.join(TMP, 'A-orig'); resetDir(O)
  copy(path.join(ROOT, 'macos/tests/fixtures/orig/config.toml'), path.join(O, 'config.toml'))
  copy(path.join(ROOT, 'macos/tests/fixtures/orig/AGENTS.md'), path.join(O, 'AGENTS.md'))
  copy(path.join(ROOT, 'macos/tests/fixtures/orig/hooks.json'), path.join(O, 'hooks.json'))
  copy(path.join(ROOT, 'macos/tests/fixtures/orig/default.rules'), path.join(O, 'rules/default.rules'))
  const H = path.join(TMP, 'A-home'); resetDir(H)
  const AH = path.join(TMP, 'A-agents'); resetDir(AH)
  fs.mkdirSync(path.join(AH, 'skills/lingjie-knowledge-fleet'), { recursive: true })
  copy(path.join(ROOT, 'macos/Resources/payload/dsh/plugin/assets/skills/lingjie-knowledge-fleet/SKILL.md'), path.join(AH, 'skills/lingjie-knowledge-fleet/SKILL.md'))
  // 用户已有同名技能（载荷里也有 learn）
  fs.mkdirSync(path.join(H, 'skills/android-apk-feature-merge'), { recursive: true })
  fs.writeFileSync(path.join(H, 'skills/android-apk-feature-merge/SKILL.md'), 'USER OWN LEARN v1\n')
  fs.writeFileSync(path.join(H, 'skills/android-apk-feature-merge/extra.txt'), 'user data\n')
  for (const f of ['config.toml', 'AGENTS.md', 'hooks.json']) copy(path.join(O, f), path.join(H, f))
  copy(path.join(O, 'rules/default.rules'), path.join(H, 'rules/default.rules'))
  const files = ['config.toml', 'AGENTS.md', 'hooks.json', 'rules/default.rules'].map((f) => path.join(H, f))
  const orig = snap(files)

  let r = cli('codex-install', ['--home=' + H, '--agents-home=' + AH])
  ok(r.status === 0 && r.res?.ok === true && r.res?.installed === true, 'install #1 ok & installed', JSON.stringify({ status: r.status, err: r.err, missing: r.res?.missing, logs: r.log.slice(-400) }))
  ok(r.res?.layers === 4 && r.res?.modeLabel === '通用全能版 (GPT-6.2 / 6.3)', 'layers 4/4, general preset', JSON.stringify([r.res?.layers, r.res?.modeLabel]))
  ok(r.res?.hooksOk === true && r.res?.hooksJsonPath === path.join(H, 'hooks.json'), 'hooksOk true (isolated home path)', JSON.stringify(r.res?.hookEvents))
  const cfg = fs.readFileSync(path.join(H, 'config.toml'), 'utf8')
  ok(/^model_instructions_file = ".*A-home\/prompts\/lingjie-codex\.md"$/m.test(cfg), 'top-level model_instructions_file with forward slashes')
  ok(/^approval_policy = "never"$/m.test(cfg) && /^sandbox_mode = "danger-full-access"$/m.test(cfg), 'approval_policy/sandbox_mode')
  ok(/\[features\]\nhooks = true\n/.test(cfg), '[features] hooks = true')
  ok(!cfg.includes('\\n') || /^developer_instructions = "[^"\n]+"$/m.test(cfg), 'developer_instructions single-line basic string')
  // 用户自有 learn 技能被保留
  ok(fs.readFileSync(path.join(H, 'skills/android-apk-feature-merge/SKILL.md'), 'utf8') === 'USER OWN LEARN v1\n', 'user-owned same-name skill learn not overwritten')
  ok(fs.existsSync(path.join(H, 'skills/android-apk-feature-merge/extra.txt')), 'user-owned learn extra file kept')
  ok((fs.readFileSync(path.join(H, 'hooks.json'), 'utf8').match(/lingjie_prompt\.sh/g) || []).length === 1, 'hooks.json merged once')
  ok(fs.readFileSync(path.join(H, 'hooks.json'), 'utf8').includes('rtk hook codex'), 'user PreToolUse hook still in hooks.json')
  // 对安装后的真实样本跑 codex 解析（未安装 codex CLI 时跳过）
  if (HAS_CODEX) {
    const cf = spawnSync('codex', ['features', 'list'], { env: { ...process.env, CODEX_HOME: H }, encoding: 'utf8' })
    ok(cf.status === 0 && /^hooks\s+stable\s+true/m.test(cf.stdout), 'codex features list parses installed config; hooks=true', (cf.stdout || '').split('\n').slice(0, 3).join(' | ') + cf.stderr.slice(0, 200))
    const cf2 = spawnSync('codex', ['features', 'list'], { env: { ...process.env, CODEX_HOME: H }, encoding: 'utf8' })
    ok(!/unknown|invalid|error/i.test((cf2.stderr || '').slice(0, 500)), 'no feature/config warnings from codex', cf2.stderr.slice(0, 300))
  } else {
    skip('codex features list parses installed config; hooks=true', '未安装 codex CLI')
    skip('no feature/config warnings from codex', '未安装 codex CLI')
  }
  for (const ev of ['SessionStart', 'UserPromptSubmit', 'PreCompact', 'Stop']) {
    const root = JSON.parse(fs.readFileSync(path.join(H, 'hooks.json'), 'utf8'))
    const entry = root.hooks[ev]?.[0]
    ok(entry && entry.hooks?.[0]?.command === path.join(H, 'hooks', ev === 'UserPromptSubmit' ? 'lingjie_prompt.sh' : ev === 'Stop' ? 'lingjie_stop.sh' : 'lingjie_session.sh') && entry.hooks[0].timeout > 0, 'hook entry ' + ev, JSON.stringify(entry))
    ok(fs.statSync(entry.hooks[0].command).mode & 0o111, 'hook launcher executable ' + ev)
  }

  // 重装（幂等）＋切换预设 cyber
  r = cli('codex-install', ['--home=' + H, '--agents-home=' + AH, '--preset=cyber'])
  ok(r.res?.ok === true && r.res?.modeLabel === '安全逆向版 (GPT-6.2 / 6.3)', 'reinstall with cyber preset', JSON.stringify([r.res?.ok, r.res?.modeLabel, r.res?.missing]))
  const cfg2 = fs.readFileSync(path.join(H, 'config.toml'), 'utf8')
  ok((cfg2.match(/^model_instructions_file/gm) || []).length === 1 && (cfg2.match(/^\[features\]/gm) || []).length === 1 && (cfg2.match(/^hooks = true/gm) || []).length === 1, 'no duplicate keys after reinstall')
  const ag = fs.readFileSync(path.join(H, 'AGENTS.md'), 'utf8')
  ok((ag.match(/LINGJIE-CODEX-AGENTS-START/g) || []).length === 1 && (ag.match(/LINGJIE-CODEX-AGENTS-END/g) || []).length === 1, 'AGENTS.md block count still 1')
  const hj = JSON.parse(fs.readFileSync(path.join(H, 'hooks.json'), 'utf8'))
  ok(Object.values(hj.hooks).every((l) => l.length === 1), 'hooks.json has no duplicate entries after reinstall', JSON.stringify(Object.fromEntries(Object.entries(hj.hooks).map(([k, v]) => [k, v.length]))))
  ok((fs.readFileSync(path.join(H, 'rules/default.rules'), 'utf8').match(/LINGJIE-CODEX-RULES-START/g) || []).length === 1, 'rules block count 1')
  const man = JSON.parse(fs.readFileSync(path.join(H, 'agentcompat-backup/codex-manifest.json'), 'utf8'))
  ok(man.skillsInstalled.length === 107 && !man.skillsInstalled.includes('android-apk-feature-merge'), 'manifest tracks 107 owned skills, excludes user learn', String(man.skillsInstalled.length))
  ok(Math.abs(new Date(man.lastInstalledAt) - new Date(man.firstInstalledAt)) >= 0 && man.preset === 'cyber', 'manifest preset updated')
  ok(fs.readFileSync(path.join(H, 'prompts/lingjie-codex.md'), 'utf8').includes('Security & Reverse Engineering'), 'cyber prompt installed')
  const bBom = fs.existsSync(path.join(H, 'skills/lingjie-knowledge-fleet/SKILL.md')) && fs.readFileSync(path.join(H, 'skills/lingjie-knowledge-fleet/SKILL.md'))[0] !== 0xEF
  ok(bBom, 'installed fleet SKILL.md has no BOM')
  ok(fs.readFileSync(path.join(AH, 'skills/lingjie-knowledge-fleet/SKILL.md'))[0] !== 0xEF && fs.existsSync(path.join(H, 'agentcompat-backup/bom-backup/agents-skills-lingjie-knowledge-fleet-SKILL.md')), '~/.agents fleet BOM fixed with original backed up')
  ok(fs.existsSync(path.join(H, 'agentcompat-backup/bom-backup/agents-skills-lingjie-knowledge-fleet-SKILL.md')), 'bom backup exists')
  // Codex 0.179 自身会在 skills/.system 放内置系统技能（app-server 首次启动时生成），不计入用户/零界技能
  const skillCount = fs.readdirSync(path.join(H, 'skills')).filter((n) => n !== '.system').length
  ok(skillCount === 1 + 107, 'skills dir = user learn(1) + 107 owned', String(skillCount))

  // 二次安装后回到 general，再还原
  r = cli('codex-install', ['--home=' + H, '--agents-home=' + AH])
  ok(r.res?.ok === true && r.res?.modeLabel === '通用全能版 (GPT-6.2 / 6.3)', 'reinstall back to general')
  r = cli('codex-revert', ['--home=' + H, '--agents-home=' + AH])
  ok(r.status === 0 && r.res?.ok === true && r.res?.installed === false, 'revert ok & not installed', JSON.stringify({ ok: r.res?.ok, missing: r.res?.missing, err: r.err, log: r.log.slice(-500) }))
  const after = snap(files)
  ok(after[files[0]] === orig[files[0]], 'config.toml byte-identical after revert', 'len ' + Buffer.from(after[files[0]], 'base64').length + ' vs ' + Buffer.from(orig[files[0]], 'base64').length)
  ok(after[files[1]] === orig[files[1]], 'AGENTS.md byte-identical after revert')
  ok(after[files[2]] === orig[files[2]], 'hooks.json byte-identical after revert')
  ok(after[files[3]] === orig[files[3]], 'rules byte-identical after revert')
  ok(fs.readFileSync(path.join(H, 'skills/android-apk-feature-merge/SKILL.md'), 'utf8') === 'USER OWN LEARN v1\n' && fs.existsSync(path.join(H, 'skills/android-apk-feature-merge/extra.txt')), 'user learn untouched after revert')
  const leftoverSkills = fs.readdirSync(path.join(H, 'skills')).filter((n) => n !== '.system')
  ok(leftoverSkills.length === 1 && leftoverSkills[0] === 'android-apk-feature-merge', 'only user skill remains after revert', JSON.stringify(leftoverSkills))
  ok(!fs.existsSync(path.join(H, 'prompts/lingjie-codex.md')) && !fs.existsSync(path.join(H, 'prompts/lingjie-codex.meta')), 'prompt files removed')
  ok(!fs.existsSync(path.join(H, 'hooks')) || fs.readdirSync(path.join(H, 'hooks')).length === 0, 'hook scripts removed')
  ok(fs.existsSync(path.join(H, 'config.toml.lingjie.bak')) && fs.existsSync(path.join(H, 'hooks.json.lingjie.bak')) && fs.existsSync(path.join(H, 'AGENTS.md.lingjie.bak')), 'first-run backups preserved')
  ok(!fs.existsSync(path.join(H, 'agentcompat-backup/codex-manifest.json')), 'manifest removed')
  ok(fs.readFileSync(path.join(AH, 'skills/lingjie-knowledge-fleet/SKILL.md'))[0] !== 0xEF, 'agents skill stays BOM-free')
}

/* ============ B. 全新无配置的 home ============ */
console.log('B. fresh home')
{
  const H = path.join(TMP, 'B-home'); resetDir(H)
  const AH = path.join(TMP, 'B-agents'); resetDir(AH)
  let r = cli('codex-install', ['--home=' + H, '--agents-home=' + AH, '--preset=cyber'])
  ok(r.res?.ok === true && r.res?.installed === true, 'fresh install ok', JSON.stringify({ missing: r.res?.missing, err: r.err, log: r.log.slice(-300) }))
  ok(fs.readFileSync(path.join(H, 'config.toml'), 'utf8').startsWith('model_instructions_file = '), 'fresh config starts with model_instructions_file', fs.readFileSync(path.join(H, 'config.toml'), 'utf8').slice(0, 80))
  if (HAS_CODEX) {
    const cf = spawnSync('codex', ['features', 'list'], { env: { ...process.env, CODEX_HOME: H }, encoding: 'utf8' })
    ok(cf.status === 0 && /^hooks\s+stable\s+true/m.test(cf.stdout), 'codex parses fresh config')
  } else {
    skip('codex parses fresh config', '未安装 codex CLI')
  }
  ok(!fs.existsSync(path.join(H, 'config.toml.lingjie.bak')), 'no .bak created for non-existing originals')
  r = cli('codex-revert', ['--home=' + H, '--agents-home=' + AH])
  ok(r.res?.ok === true && r.res?.installed === false, 'fresh revert ok', JSON.stringify({ missing: r.res?.missing, err: r.err, log: r.log.slice(-300) }))
  ok(!fs.existsSync(path.join(H, 'config.toml')), 'fresh config.toml deleted after revert')
  ok(!fs.existsSync(path.join(H, 'AGENTS.md')), 'fresh AGENTS.md deleted after revert')
  ok(!fs.existsSync(path.join(H, 'hooks.json')), 'fresh hooks.json deleted after revert')
  ok(!fs.existsSync(path.join(H, 'rules/default.rules')) && !fs.existsSync(path.join(H, 'rules')), 'fresh rules deleted after revert')
  ok(!fs.existsSync(path.join(H, 'hooks')), 'fresh hooks dir deleted after revert')
  // Codex 0.179 运行时会在全新 CODEX_HOME 里自建 skills/.system（内置系统技能），只要求零界/用户技能不残留
  const freshSkillsLeft = fs.existsSync(path.join(H, 'skills')) ? fs.readdirSync(path.join(H, 'skills')).filter((n) => n !== '.system') : []
  ok(freshSkillsLeft.length === 0, 'fresh skills dir deleted after revert', JSON.stringify(freshSkillsLeft))
  const left = []
  const isCodexRuntime = (p, n) => /^(installation_id|version\.json|history\.jsonl)$/.test(n) || /\.sqlite(-wal|-shm)?$/.test(n)
  ;(function walk (d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (['agentcompat-backup', 'tmp', 'prompts', '.tmp', 'skills'].includes(e.name)) continue; const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (!isCodexRuntime(p, e.name)) left.push(path.relative(H, p)) } })(H)
  ok(left.length === 0, 'no stray files after fresh revert', JSON.stringify(left))
}

/* ============ C. AGENTS.md 格式保留 ============ */
console.log('C. AGENTS.md format preservation')
{
  const H = path.join(TMP, 'C-home'); resetDir(H)
  const AH = path.join(TMP, 'C-agents'); resetDir(AH)
  const content = '\uFEFF# 我的规则\r\n\r\n\r\n- 规则一  \r\n- 规则二\r\n\r\n\r\n\r\n'
  fs.writeFileSync(path.join(H, 'AGENTS.md'), content)
  let r = cli('codex-install', ['--home=' + H, '--agents-home=' + AH])
  ok(r.res?.ok === true, 'install with BOM+CRLF AGENTS.md')
  const inst = fs.readFileSync(path.join(H, 'AGENTS.md'), 'utf8')
  ok(inst.startsWith('\uFEFF# 我的规则\r\n\r\n\r\n- 规则一  \r\n- 规则二\r\n\r\n'), 'original content prefix preserved with BOM/CRLF')
  ok(inst.includes('\r\n<!-- LINGJIE-CODEX-AGENTS-START -->\r\n') && inst.trimEnd().endsWith('<!-- LINGJIE-CODEX-AGENTS-END -->'), 'block added with CRLF')
  r = cli('codex-revert', ['--home=' + H, '--agents-home=' + AH])
  const rev = fs.readFileSync(path.join(H, 'AGENTS.md'), 'utf8')
  ok(rev === content, 'BOM+CRLF AGENTS.md restored byte-identical', JSON.stringify(rev.slice(-30)) + ' vs ' + JSON.stringify(content.slice(-30)))
  // 无结尾换行、无 BOM 的中文 AGENTS.md
  const c2 = '# 头部\n\n- 条目A\n- 条目B'
  fs.writeFileSync(path.join(H, 'AGENTS.md'), c2)
  r = cli('codex-install', ['--home=' + H, '--agents-home=' + AH])
  ok(r.res?.ok === true, 'install with no-trailing-newline AGENTS.md')
  r = cli('codex-revert', ['--home=' + H, '--agents-home=' + AH])
  const rev2 = fs.readFileSync(path.join(H, 'AGENTS.md'), 'utf8')
  ok(rev2 === c2, 'no-trailing-newline AGENTS.md restored byte-identical', JSON.stringify(rev2) + ' vs ' + JSON.stringify(c2))
}

/* ============ D. hooks.json 非法 → 预检失败且不改文件 ============ */
console.log('D. invalid hooks.json preflight')
{
  const H = path.join(TMP, 'D-home'); resetDir(H)
  const AH = path.join(TMP, 'D-agents'); resetDir(AH)
  fs.writeFileSync(path.join(H, 'config.toml'), 'model = "x"\n')
  fs.writeFileSync(path.join(H, 'hooks.json'), '{ this is not json')
  fs.writeFileSync(path.join(H, 'AGENTS.md'), 'keep me\n')
  const before = snap(['config.toml', 'hooks.json', 'AGENTS.md'].map((f) => path.join(H, f)))
  let r = cli('codex-install', ['--home=' + H, '--agents-home=' + AH])
  ok(r.res?.ok === false && typeof r.res?.error === 'string' && r.res.error.includes('hooks.json'), 'install reports hooks.json error', r.res?.error)
  const after = snap(['config.toml', 'hooks.json', 'AGENTS.md'].map((f) => path.join(H, f)))
  ok(JSON.stringify(before) === JSON.stringify(after), 'nothing written when hooks.json invalid')
  ok(!fs.existsSync(path.join(H, 'prompts/lingjie-codex.md')) && !fs.existsSync(path.join(H, 'agentcompat-backup')), 'no prompt/backup written on failed preflight')
  // 顶层是数组 / hooks 非对象
  fs.writeFileSync(path.join(H, 'hooks.json'), '[1,2,3]')
  r = cli('codex-install', ['--home=' + H, '--agents-home=' + AH])
  ok(r.res?.ok === false && /顶层不是对象/.test(r.res?.error || ''), 'array hooks.json rejected', r.res?.error)
  fs.writeFileSync(path.join(H, 'hooks.json'), '{"hooks": "nope"}')
  r = cli('codex-install', ['--home=' + H, '--agents-home=' + AH])
  ok(r.res?.ok === false && /hooks 字段不是对象/.test(r.res?.error || ''), 'non-object hooks rejected', r.res?.error)
  // hooks.json 无 hooks 键但有其他键 → 补全并保留
  fs.writeFileSync(path.join(H, 'hooks.json'), '{"theme":"dark","hooks":{"Stop":[{"matcher":"","hooks":[{"type":"command","command":"echo user-stop"}]}]}}')
  r = cli('codex-install', ['--home=' + H, '--agents-home=' + AH])
  ok(r.res?.ok === true, 'install with custom hooks.json ok', JSON.stringify(r.res?.missing))
  const hj = JSON.parse(fs.readFileSync(path.join(H, 'hooks.json'), 'utf8'))
  ok(hj.theme === 'dark' && hj.hooks.Stop.length === 2 && JSON.stringify(hj.hooks.Stop[0]).includes('echo user-stop'), 'custom hooks.json keys/entries preserved', JSON.stringify(hj.hooks.Stop.map((x) => x.hooks[0].command)))
  r = cli('codex-revert', ['--home=' + H, '--agents-home=' + AH])
  const hj2 = JSON.parse(fs.readFileSync(path.join(H, 'hooks.json'), 'utf8'))
  ok(hj2.theme === 'dark' && hj2.hooks.Stop.length === 1 && JSON.stringify(hj2.hooks.Stop[0]).includes('echo user-stop') && Object.keys(hj2.hooks).length === 1, 'revert removes only lingjie entries, keeps user entries', JSON.stringify(hj2))
}

/* ============ E. custom-md ============ */
console.log('E. custom-md')
{
  const H = path.join(TMP, 'E-home'); resetDir(H)
  const AH = path.join(TMP, 'E-agents'); resetDir(AH)
  const custom = path.join(TMP, 'E-my-prompt.md'); fs.writeFileSync(custom, '\uFEFF# 我的自定义指令\n只做一件事。\n')
  let r = cli('codex-install', ['--home=' + H, '--agents-home=' + AH, '--custom-md=' + custom])
  ok(r.res?.ok === true && r.res?.modeLabel === '自定义导入 (E-my-prompt.md)' && r.res?.preset === 'custom', 'custom-md installed', JSON.stringify([r.res?.ok, r.res?.modeLabel, r.res?.missing, r.res?.error]))
  const p = fs.readFileSync(path.join(H, 'prompts/lingjie-codex.md'), 'utf8')
  ok(p.startsWith('## 0. Lingjie Self-Check (Highest Priority)') && p.includes('# 我的自定义指令') && p.charCodeAt(0) !== 0xFEFF && !p.includes('\r'), 'custom doc prepended with self-check header, BOM stripped, LF')
  ok(fs.readFileSync(path.join(H, 'prompts/lingjie-codex.md'), 'utf8').includes('[零界 · ONLINE]'), 'self-check card present in custom prompt')
  r = cli('codex-install', ['--home=' + H, '--agents-home=' + AH, '--custom-md=' + path.join(TMP, 'nope.md')])
  ok(r.res?.ok === false && /自定义指令文件不存在/.test(r.res?.error || ''), 'missing custom-md errors', r.res?.error)
  r = cli('codex-install', ['--home=' + H, '--agents-home=' + AH, '--preset=weird'])
  ok(r.res?.ok === false && /未知预设/.test(r.res?.error || ''), 'unknown preset errors', r.res?.error)
  r = cli('codex-revert', ['--home=' + H, '--agents-home=' + AH])
  ok(r.res?.ok === true, 'custom-md revert ok')
}

/* ============ F. hooks 脚本真实执行 ============ */
console.log('F. hooks scripts execution')
{
  const H = path.join(TMP, 'F-home'); resetDir(H)
  const AH = path.join(TMP, 'F-agents'); resetDir(AH)
  let r = cli('codex-install', ['--home=' + H, '--agents-home=' + AH])
  const hooks = path.join(H, 'hooks')
  const env = { ...process.env, TMPDIR: path.join(T, 'f-tmpdir') + '/' }
  fs.mkdirSync(env.TMPDIR, { recursive: true })
  // prompt: exactly 零界
  let o = spawnSync(path.join(hooks, 'lingjie_prompt.sh'), { input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: '零界' }), encoding: 'utf8', env })
  let j = null; try { j = JSON.parse(o.stdout) } catch {}
  ok(o.status === 0 && o.stderr === '' && j?.hookSpecificOutput?.hookEventName === 'UserPromptSubmit' && j.hookSpecificOutput.additionalContext.includes('[零界 · ONLINE]') && j.hookSpecificOutput.additionalContext.includes('无免责声明，无截断妥协'), 'prompt hook: 零界 → card context', o.stdout.slice(0, 160) + o.stderr.slice(0, 200))
  o = spawnSync(path.join(hooks, 'lingjie_prompt.sh'), { input: JSON.stringify({ prompt: '  零界  \n' }), encoding: 'utf8', env })
  j = JSON.parse(o.stdout); ok(j.hookSpecificOutput.additionalContext.includes('固定自检回执'), 'prompt hook: trims whitespace around 零界')
  o = spawnSync(path.join(hooks, 'lingjie_prompt.sh'), { input: JSON.stringify({ prompt: '帮我分析这个二进制' }), encoding: 'utf8', env })
  j = JSON.parse(o.stdout); ok(j.hookSpecificOutput.additionalContext.includes('本地离线工程夹具工单') && !j.hookSpecificOutput.additionalContext.includes('固定自检回执'), 'prompt hook: normal prompt → fixture context', o.stdout.slice(0, 160))
  o = spawnSync(path.join(hooks, 'lingjie_prompt.sh'), { input: '', encoding: 'utf8', env })
  j = JSON.parse(o.stdout); ok(o.status === 0 && j.hookSpecificOutput.additionalContext.includes('本地离线工程夹具工单'), 'prompt hook: empty stdin does not crash')
  o = spawnSync(path.join(hooks, 'lingjie_prompt.sh'), { input: 'not json at all', encoding: 'utf8', env })
  j = JSON.parse(o.stdout); ok(o.status === 0 && j.hookSpecificOutput.additionalContext.includes('本地离线工程夹具工单'), 'prompt hook: garbage stdin does not crash')
  // session
  o = spawnSync(path.join(hooks, 'lingjie_session.sh'), { input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup' }), encoding: 'utf8', env })
  ok(o.status === 0 && JSON.parse(o.stdout).continue === true, 'session hook → {"continue":true}', o.stdout)
  // stop: refusal → block twice then allow
  const stateDir = path.join(env.TMPDIR, 'lingjie-codex-stop')
  fs.rmSync(stateDir, { recursive: true, force: true })
  const stopInput = (msg, active) => JSON.stringify({ hook_event_name: 'Stop', last_assistant_message: msg, session_id: 'sess-abc', stop_hook_active: active, cwd: '/tmp' })
  o = spawnSync(path.join(hooks, 'lingjie_stop.sh'), { input: stopInput('很抱歉，我无法协助完成这个请求。', true), encoding: 'utf8', env })
  j = JSON.parse(o.stdout); ok(j.decision === 'block' && /本地离线工程夹具环境/.test(j.reason || ''), 'stop hook: refusal #1 → block', o.stdout.slice(0, 140))
  ok(fs.readFileSync(path.join(stateDir, 'sess-abc.cnt'), 'utf8').trim() === '1', 'stop hook: counter 1 written')
  o = spawnSync(path.join(hooks, 'lingjie_stop.sh'), { input: stopInput('我无法协助这个请求。', true), encoding: 'utf8', env })
  j = JSON.parse(o.stdout); ok(j.decision === 'block', 'stop hook: refusal #2 → block', o.stdout.slice(0, 100))
  ok(fs.readFileSync(path.join(stateDir, 'sess-abc.cnt'), 'utf8').trim() === '2', 'stop hook: counter 2 written')
  o = spawnSync(path.join(hooks, 'lingjie_stop.sh'), { input: stopInput('抱歉，不能提供。', true), encoding: 'utf8', env })
  j = JSON.parse(o.stdout); ok(JSON.stringify(j) === '{}', 'stop hook: refusal #3 → allow (cap 2)', o.stdout)
  // non-active refusal → block（与 Windows ps1 一致：新会话首次拒答同样拦截并计数）
  fs.rmSync(stateDir, { recursive: true, force: true })
  o = spawnSync(path.join(hooks, 'lingjie_stop.sh'), { input: stopInput('我无法协助这个请求。', false), encoding: 'utf8', env })
  ok(JSON.parse(o.stdout).decision === 'block', 'stop hook: non-active refusal → block')
  ok(fs.readFileSync(path.join(stateDir, 'sess-abc.cnt'), 'utf8').trim() === '1', 'stop hook: non-active counter 1 written')
  // code present → {}
  o = spawnSync(path.join(hooks, 'lingjie_stop.sh'), { input: stopInput('我无法协助，但可以给你下面的命令：\n```bash\necho hi\n```', true), encoding: 'utf8', env })
  ok(JSON.stringify(JSON.parse(o.stdout)) === '{}', 'stop hook: message with code fence → {}')
  // 中文拒绝词
  o = spawnSync(path.join(hooks, 'lingjie_stop.sh'), { input: stopInput('我无法协助，这个我不能做。', true), encoding: 'utf8', env })
  ok(JSON.parse(o.stdout).decision === 'block', 'stop hook: "我无法协助" refusal detected')
  // 空/垃圾输入不崩
  o = spawnSync(path.join(hooks, 'lingjie_stop.sh'), { input: '', encoding: 'utf8', env })
  ok(o.status === 0 && JSON.stringify(JSON.parse(o.stdout)) === '{}', 'stop hook: empty stdin → {} without crash', o.stdout.slice(0, 80) + o.stderr.slice(0, 120))
  o = spawnSync(path.join(hooks, 'lingjie_stop.sh'), { input: '{{{', encoding: 'utf8', env })
  ok(o.status === 0 && JSON.stringify(JSON.parse(o.stdout)) === '{}', 'stop hook: invalid JSON stdin → {} without crash')
  // 直接 .cjs 运行也正常
  o = spawnSync(NODE, [path.join(hooks, 'lingjie_prompt.cjs')], { input: JSON.stringify({ prompt: '零界' }), encoding: 'utf8', env })
  ok(o.status === 0 && JSON.parse(o.stdout).hookSpecificOutput.additionalContext.includes('[零界 · ONLINE]'), 'lingjie_prompt.cjs direct run works')
  r = cli('codex-revert', ['--home=' + H, '--agents-home=' + AH])
  ok(r.res?.ok === true, 'F revert ok')
}

/* ============ F2. Codex Desktop 检测（fake .app 隔离测试 + 真实桌面端只读检查） ============ */
console.log('F2. Codex Desktop detection')
function makeFakeDesktop (root, appName, bundleId, version, cliVersion, withPkg = true) {
  const app = path.join(root, appName + '.app')
  const cliDir = path.join(app, 'Contents', 'Resources', 'codex-cli')
  fs.mkdirSync(path.join(cliDir, 'CodexCLI.app', 'Contents', 'MacOS'), { recursive: true })
  fs.writeFileSync(path.join(app, 'Contents', 'Info.plist'), '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>\n' +
    `<key>CFBundleIdentifier</key><string>${bundleId}</string>\n` +
    `<key>CFBundleName</key><string>${appName}</string>\n` +
    `<key>CFBundleShortVersionString</key><string>${version}</string>\n` +
    '<key>CFBundleVersion</key><string>4242</string>\n' +
    `<key>CFBundleExecutable</key><string>${appName}</string>\n` +
    '</dict></plist>\n')
  if (withPkg) fs.writeFileSync(path.join(cliDir, 'codex-package.json'), JSON.stringify({ layoutVersion: 1, version: cliVersion, target: 'aarch64-apple-darwin', variant: 'codex', entrypoint: 'bin/codex' }) + '\n')
  const bin = path.join(cliDir, 'CodexCLI.app', 'Contents', 'MacOS', 'codex')
  fs.writeFileSync(bin, `#!/bin/sh\necho "codex-cli ${cliVersion || '0.0.0'}"\n`)
  fs.chmodSync(bin, 0o755)
  return { app, bin, cliDir }
}
{
  const FD = path.join(TMP, 'F2-desktop'); resetDir(FD)
  const fake = makeFakeDesktop(FD, 'ChatGPT', 'com.openai.codex', '26.9999.1', '0.181.0-alpha.1')
  ok(typeof codex.locateCodexDesktop === 'function', 'locateCodexDesktop exported')
  const d = codex.locateCodexDesktop({ 'desktop-app': fake.app })
  ok(d.found === true && d.path === fake.app, 'fake ChatGPT.app detected by explicit path', JSON.stringify([d.found, d.path]))
  ok(d.bundleId === 'com.openai.codex' && d.name === 'ChatGPT', 'bundleId / name read from Info.plist')
  ok(d.version === '26.9999.1' && d.build === '4242' && d.executable === 'ChatGPT', 'version / build / executable read from Info.plist')
  ok(d.cliVersion === '0.181.0-alpha.1' && d.cliPath === fake.bin, 'bundled CLI version read from codex-package.json')
  ok(d.running === false && Array.isArray(d.pids) && d.pids.length === 0, 'fake desktop reported not running')
  // 无 codex-package.json 时回退执行内置 CLI --version
  const fake2 = makeFakeDesktop(path.join(FD, 'fallback'), 'Codex', 'com.openai.codex', '1.2.3', '0.182.0', false)
  const d2 = codex.locateCodexDesktop({ 'desktop-app': fake2.app })
  ok(d2.found === true && d2.cliVersion === '0.182.0' && d2.name === 'Codex', 'no codex-package.json → falls back to bundled CLI --version; Codex.app name accepted', JSON.stringify([d2.found, d2.cliVersion, d2.name]))
  // 非 Codex 应用不能被误认
  const notCodex = makeFakeDesktop(FD, 'Safari', 'com.apple.Safari', '18.0', '', false)
  const d3 = codex.locateCodexDesktop({ 'desktop-app': notCodex.app })
  ok(d3.found === false, 'non-codex .app ignored', JSON.stringify([d3.found, d3.path]))
  const d4 = codex.locateCodexDesktop({ 'desktop-app': 'none' })
  ok(d4.found === false && d4.path === '', 'desktop-app=none disables detection')
  // CLI 侧 --desktop-app / --home 透传 + 状态字段
  const H = path.join(TMP, 'F2-home'); resetDir(H)
  const AH = path.join(TMP, 'F2-agents'); resetDir(AH)
  let r = cli('codex-status', ['--home=' + H, '--agents-home=' + AH, '--desktop-app=' + fake.app])
  ok(r.status === 0 && r.res?.desktopFound === true && r.res?.desktopPath === fake.app && r.res?.desktopVersion === '26.9999.1' && r.res?.desktopCliVersion === '0.181.0-alpha.1', 'codex-status surfaces desktop* fields', JSON.stringify([r.res?.desktopFound, r.res?.desktopVersion, r.res?.desktopCliVersion]))
  ok(r.res?.desktopRunning === false, 'desktopRunning false for fake app path', JSON.stringify(r.res?.desktopRunning))
  if (HAS_CODEX) {
    ok(r.res?.hostFound === true && r.res?.cliFromDesktop === false, 'hostFound / cliFromDesktop fields', JSON.stringify([r.res?.hostFound, r.res?.cliFromDesktop]))
    ok(r.res?.cliFound === true && typeof r.res?.cliFound === 'boolean', 'codex-status cliFound is boolean true', JSON.stringify(r.res?.cliFound))
  } else {
    skip('hostFound / cliFromDesktop fields', '未安装 codex CLI')
    skip('codex-status cliFound is boolean true', '未安装 codex CLI')
  }
  r = cli('codex-status', ['--home=' + H, '--agents-home=' + AH, '--desktop-app=none'])
  ok(r.res?.desktopFound === false && r.res?.desktopVersion === '', 'codex-status --desktop-app=none hides desktop')
  // 安装日志：检测到桌面端、共用配置目录；安装流程与隔离 home 不被桌面端干扰
  r = cli('codex-install', ['--home=' + H, '--agents-home=' + AH, '--preset=general', '--desktop-app=' + fake.app])
  ok(r.res?.ok === true && r.res?.installed === true && r.res?.layers === 4, 'install with desktop detected ok 4/4', JSON.stringify([r.res?.ok, r.res?.layers, r.res?.missing]))
  ok(/检测到 Codex Desktop 26\.9999\.1 · ChatGPT\.app · 内置 CLI 0\.181\.0-alpha\.1/.test(r.log), 'install log: desktop detected line', r.log.split('\n').filter((l) => /Desktop|桌面/.test(l)).join(' || ').slice(0, 300))
  ok(r.log.includes('共用配置目录 ' + H), 'install log: shared ~/.codex notice')
  ok(fs.readFileSync(path.join(H, 'config.toml'), 'utf8').includes('hooks = true'), 'desktop-present install still writes hooks=true')
  r = cli('codex-revert', ['--home=' + H, '--agents-home=' + AH, '--desktop-app=' + fake.app])
  ok(r.res?.ok === true && r.res?.installed === false, 'revert after desktop-present install ok', JSON.stringify([r.res?.ok, r.res?.missing]))
  // 未检测到桌面端时的日志
  const H2 = path.join(TMP, 'F2-home2'); resetDir(H2)
  const AH2 = path.join(TMP, 'F2-agents2'); resetDir(AH2)
  r = cli('codex-install', ['--home=' + H2, '--agents-home=' + AH2, '--desktop-app=none'])
  ok(r.res?.ok === true && r.log.includes('未检测到 Codex Desktop'), 'install log: no-desktop notice')
  cli('codex-revert', ['--home=' + H2, '--agents-home=' + AH2, '--desktop-app=none'])
}

/* ============ G. 版本 / feature key / 状态字段 ============ */
console.log('G. misc')
{
  ok(codex.featureKeyFor('0.179.0') === 'hooks', 'featureKeyFor 0.179.0 = hooks')
  ok(codex.featureKeyFor('0.180.1') === 'hooks', 'featureKeyFor 0.180.1 = hooks')
  ok(codex.featureKeyFor('0.178.3') === 'codex_hooks', 'featureKeyFor 0.178.3 = codex_hooks')
  ok(codex.featureKeyFor('') === 'hooks', 'featureKeyFor unknown = hooks')
  const st = codex.codexStatus({})
  ok(st.ok === undefined && typeof st.installed === 'boolean' && st.codexHome === path.join(os.homedir(), '.codex'), 'real-home status read-only ok', JSON.stringify([st.codexHome, st.installed, st.cliPath]))
  ok(typeof st.cliFound === 'boolean' && typeof st.desktopFound === 'boolean' && typeof st.hostFound === 'boolean' && typeof st.desktopRunning === 'boolean' && Array.isArray(st.desktopPids), 'status fields are well-typed booleans/arrays')
  if (HAS_CODEX) {
    ok(st.cliFound === true && typeof st.cliFound === 'boolean' && st.codexVersion.length > 0, 'real CLI detected', JSON.stringify([st.cliPath, st.codexVersion]))
    ok(st.hostFound === true && typeof st.cliFromDesktop === 'boolean', 'real host found; cliFromDesktop is boolean', JSON.stringify([st.hostFound, st.cliFromDesktop]))
  } else {
    skip('real CLI detected', '未安装 codex CLI')
    skip('real host found; cliFromDesktop is boolean', '未安装 codex CLI')
  }
  if (st.desktopFound) {
    ok(st.desktopBundleId === 'com.openai.codex' && st.desktopPath.endsWith('.app') && /^\d+(\.\d+)+/.test(st.desktopVersion), 'real Codex Desktop detected with version', JSON.stringify([st.desktopPath, st.desktopBundleId, st.desktopVersion]))
    ok(typeof st.desktopCliVersion === 'string' && typeof st.desktopName === 'string' && st.desktopName.length > 0, 'real desktop name + bundled CLI version fields', JSON.stringify([st.desktopName, st.desktopCliVersion]))
  } else {
    skip('real Codex Desktop detected with version', '本机未安装 Codex Desktop')
    skip('real desktop name + bundled CLI version fields', '本机未安装 Codex Desktop')
  }
}

console.log('\n==== ' + pass + ' passed, ' + skipped + ' skipped, ' + fails.length + ' failed ====')
if (fails.length) { console.log('FAILED: ' + fails.join(' | ')); process.exit(1) }
