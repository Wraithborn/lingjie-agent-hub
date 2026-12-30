#!/usr/bin/env node
/*
 * 零界 · Codex SessionStart / PreCompact hook (macOS)
 *
 * 与 Windows 版 lingjie_session.ps1 行为一致：消费 stdin 事件，返回 {"continue":true}，
 * 让会话启动与压缩前流程继续执行。纯 Node 标准库。
 */
'use strict'

const fs = require('node:fs')

try { fs.readFileSync(0, 'utf8') } catch { /* 空 stdin 也正常返回 */ }
process.stdout.write('{"continue":true}\n')
