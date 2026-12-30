# 零界 · AgentCompatHub for macOS

Apple 芯片 Mac 上的 LingJie 桌面端：用原生 SwiftUI 外壳把上游的集成引擎、Codex 负载和 DSH 离线补丁引擎带到 macOS。

当前 macOS 版提供两个目标端：

| 目标端 | 状态 | 说明 |
|---|---|---|
| **Codex Desktop / Codex CLI** | ✅ 支持 | 桌面端（ChatGPT.app，`com.openai.codex`）和 `codex` 命令行共用 `~/.codex`，装一次两边同时生效 |
| **DeepSeek Harness（DSH）** | ✅ 支持 | 插件安装 / 状态校验 / 一键还原，复用上游 `dsh/plugin` 负载与离线补丁引擎 |
| WorkBuddy / Antigravity / 豆包桌面端 | ⏳ 暂未支持 | 界面中显示为“暂未支持”，后续按端补齐 |

> 仅支持 **Apple 芯片（arm64）**、**macOS 13 及以上**。Intel Mac 不在本目录范围内。

---

## 直接使用安装包

在 [Releases](../../releases)（或本目录所在仓库的 macOS Release）下载：

- `LingJie-AgentCompatHub-<版本>-macOS-arm64.dmg`：拖入 Applications 即可；
- `LingJie-AgentCompatHub-<版本>-macOS-arm64.zip`：解压后得到 `LingJie.app`。

应用是临时签名（ad-hoc）、未做苹果公证：首次打开请在“应用程序”里右键 → 打开；如仍被拦截，到“系统设置 → 隐私与安全性”底部点“仍要打开”。

**生效方式**：Codex CLI 新开会话即可；Codex Desktop 需 ⌘Q 完全退出后重开。集成完成后在 Codex 里发 `零界` 可做自检。

---

## 从源码构建

### 环境要求

- Apple 芯片 Mac（`arm64`），macOS 13+
- Xcode 命令行工具（提供 `swiftc`、`codesign`、`hdiutil`、`ditto`、`iconutil` 与 `python3`）：`xcode-select --install`
- 无需预装 Node.js：构建脚本会下载官方 Node v22.19.0 并打包进应用

### 一键构建

```bash
cd macos
bash scripts/prepare.sh      # 下载并校验内置 Node 运行时 + 上游 DSH 插件负载（约 85 MB 下载）
bash scripts/build.sh        # 编译并签名，产物：macos/build/LingJie.app
bash scripts/build.sh --install   # 编译并安装到 /Applications/LingJie.app
bash scripts/package.sh      # 打出 DMG 与 ZIP 到 macos/build/
```

`prepare.sh` 做的事（可重复执行，默认已就绪则跳过，`--force` 强制重拉）：

1. 从 `nodejs.org/dist` 下载 `node-v22.19.0-darwin-arm64.tar.gz`，校验 SHA-256 后只抽出 `bin/node` 到 `macos/Resources/runtime/node`；
2. 下载上游 Release 的 `lingjie-dsh.zip`（`v1.0.9`），校验 SHA-256，用 Python 标准库逐文件安全解压到 `macos/Resources/payload/dsh/plugin`，再覆盖 `macos/Resources/payload-overlay/` 里的两个 macOS 兼容补丁；
3. 整个过程不执行任何下载来的脚本，只解压数据文件。

可用环境变量：

| 变量 | 作用 |
|---|---|
| `LINGJIE_NODE_MIRROR` | 替换 Node 下载源（默认 `https://nodejs.org/dist`） |
| `LINGJIE_NODE_TARBALL` | 使用本地已下载的 Node 压缩包 |
| `LINGJIE_DSH_ZIP` | 使用本地已下载的 `lingjie-dsh.zip` |
| `LINGJIE_DSH_URL` | 替换 `lingjie-dsh.zip` 下载地址 |

> 仓库只提交源码、脚本、测试夹具、图标和两个兼容补丁文件；`Resources/runtime/node`、`Resources/payload/dsh/`、`macos/build/` 是构建产物，已被根目录 `.gitignore` 忽略。

---

## 集成引擎命令行

应用的“安装 / 校验 / 还原”按钮背后是同一套引擎，可以单独在终端调用：

```bash
NODE="macos/Resources/runtime/node"
ENGINE="macos/Resources/engine/lingjie.mjs"

# 总状态（默认读真实用户目录）
"$NODE" "$ENGINE" status
"$NODE" "$ENGINE" install
"$NODE" "$ENGINE" revert

# Codex
"$NODE" "$ENGINE" codex-status
"$NODE" "$ENGINE" codex-install --preset=general     # 通用全能版（默认）
"$NODE" "$ENGINE" codex-install --preset=cyber       # 安全逆向版
"$NODE" "$ENGINE" codex-revert

# 常用选项
--home=<目录>          指定 Codex 配置目录（默认 ~/.codex），便于隔离测试
--agents-home=<目录>   指定共享技能来源目录（默认 ~/.agents）
--desktop-app=<路径|none>  指定 Codex Desktop 的 .app 路径，none 表示禁用桌面端检测
--dry-run              只展示要做的修改，不落盘（DSH）
```

引擎会在标准输出最后打印一行 `@@RESULT@@{...JSON...}` 供 GUI 解析；其余是中文过程日志。DSH 的选项还支持 `--app=`、`--profile=`、`--skip-patch`、`--skip-sync`、`--dry-run`，详见 `Resources/engine/lingjie.mjs` 顶部注释。

---

## 写入的内容（Codex）

在 `~/.codex` 中：

- `prompts/lingjie-codex.md` 与 `.meta`：指令层（通用 / 安全逆向双预设）
- `hooks/lingjie_prompt.cjs|sh`、`lingjie_session.cjs|sh`、`lingjie_stop.cjs|sh`：4 个 hook（`SessionStart`、`UserPromptSubmit`、`PreCompact`、`Stop`），纯 Node 标准库，无 PowerShell 依赖
- `hooks.json`：合并 4 个事件，保留用户已有的 hook（例如 `rtk hook codex`）
- `AGENTS.md`：追加一个幂等块 `<!-- LINGJIE-CODEX-AGENTS-START --> … <!-- LINGJIE-CODEX-AGENTS-END -->`
- `rules/default.rules`：追加幂等块 `# LINGJIE-CODEX-RULES-START … END`，放行常见解释器前缀
- `config.toml`：顶层写入 `model_instructions_file`、`developer_instructions`、`approval_policy = "never"`、`sandbox_mode = "danger-full-access"`，并在 `[features]` 写入 `hooks = true`；随后通过 Codex 的 `app-server` 把零界 hooks 的 `trusted_hash` 持久化到 `hooks.state` 表中，用户不用手动逐条点信任
- `skills/`：同步共享技能库（与用户已有同名技能冲突时保留用户版本）
- `agentcompat-backup/codex-manifest.json`：安装清单；原始文件首次安装前备份为 `*.lingjie.bak`

`codex-revert` 只撤销零界写入的内容：恢复备份（或删除零界新建的文件）、剔除幂等块与 hook 条目、删除零界写入的 `hooks.state` 信任记录，不触碰用户自有配置和 Codex 运行数据。

> 安装会按上游 Windows 版同样的策略写入 `approval_policy = "never"` 与 `sandbox_mode = "danger-full-access"`，即让 Codex 默认免审批、全权限运行。还原会恢复安装前的原值。

---

## 目录结构

```
macos/
├── Info.plist                    应用元数据（Bundle ID: com.lingjie.agentcompathub.macos）
├── Sources/main.swift            SwiftUI 界面 + 进程桥接（单文件，约 1250 行）
├── Resources/
│   ├── AppIcon.icns              应用图标
│   ├── engine/                   集成引擎（纯 Node ESM，无第三方依赖）
│   │   ├── lingjie.mjs           总入口 / DSH 集成
│   │   └── codex.mjs             Codex 集成
│   ├── payload/
│   │   ├── meta.json             负载版本说明
│   │   ├── codex-core/           Codex 负载：agents.md / cyber.md / general.md / developer_instructions.txt / hooks-macos/*.cjs
│   │   └── dsh-core/             DSH 离线补丁引擎（apply-offline.mjs）
│   └── payload-overlay/          覆盖到上游 dsh/plugin 的两个 macOS 兼容补丁
├── scripts/
│   ├── prepare.sh                下载校验 Node 与上游负载
│   ├── build.sh                  编译 / 签名 / 可选安装
│   ├── package.sh                打 DMG 与 ZIP
│   └── make_icon.py              从零生成图标（Pillow，仅重建图标时需要）
├── tests/
│   ├── codex-engine.test.mjs     隔离环境引擎测试
│   └── fixtures/orig/            脱敏的配置样本（round-trip 测试）
├── 使用说明.txt                   随安装包分发的说明
└── README.md
```

---

## 测试

```bash
bash macos/scripts/prepare.sh
macos/Resources/runtime/node macos/tests/codex-engine.test.mjs
```

- 除最后一节只读查询外，全部在临时目录（默认系统临时目录下 `lj-codex-test`，可用 `LJ_TEST_DIR` 指定）内操作，不修改真实 `~/.codex`；
- 需要本机已安装 `codex` CLI 的断言（配置解析、`features list` 等）在未安装时自动跳过并在结果中计数；
- Codex Desktop 检测在有桌面端的机器上会做只读校验，没有则跳过。

---

## 已知限制

- 只支持 Apple 芯片；未做 Intel 构建和通用二进制。
- 应用为 ad-hoc 签名、未公证，首次启动需要右键打开或到隐私与安全性里放行。
- Codex 集成针对 `codex-cli 0.179.0` 与 Codex Desktop 内置 CLI `0.180.0-alpha.x` 验证；更老的版本可能不支持 `hooks.json` 或 `hooks.state` 信任记录。
- macOS 版暂未包含 WorkBuddy / Antigravity / 豆包桌面端集成与 Windows 版的在线更新检查。
- 若客户端把项目放在受保护目录（如桌面、文稿、下载），首次弹窗请求访问权限时请允许。

## 许可

与主仓库一致，MIT。
