# 零界 (LingJie)

<p align="left">
  <a href="../../releases/latest"><img src="https://img.shields.io/badge/最新版本-v1.0.9-22c55e?style=for-the-badge" alt="最新版本 v1.0.9"></a>
  <img src="https://img.shields.io/badge/交流_QQ群-540777699-0ea5e9?style=for-the-badge" alt="交流 QQ 群 540777699">
  <img src="https://img.shields.io/badge/平台-Windows_x64-334155?style=for-the-badge" alt="Windows x64">
  <img src="https://img.shields.io/badge/平台-macOS_Apple芯片-334155?style=for-the-badge" alt="macOS Apple Silicon">
  <img src="https://img.shields.io/badge/协议-MIT-64748b?style=for-the-badge" alt="MIT License">
</p>

> 边界归零，直抵本质 —— **14MB 单文件免依赖，一键破甲五端 AI 编程助手**（DSH · WorkBuddy · Antigravity · Codex · 豆包桌面端 · 去拒答 · 绕地区 · 汉化 · 一键回滚）。
>
> macOS（Apple 芯片）版见 [`macos/`](macos/README.md)：原生 SwiftUI 外壳 + 内置运行时，目前支持 **Codex Desktop / Codex CLI（CLI 与桌面端共用配置，自动写入 hooks 信任）** 与 **DSH**。

<p align="center">
  <img src="docs/preview.png" width="760" alt="零界主界面实拍">
</p>

## 支持清单（五大端 + 依赖工具 + 共享技能）

| 目标端 | 支持版本 | 核心集成能力 |
|---|---|---|
| **DeepSeek Harness (DSH)** | `0.2.x` ~ `0.4.0-rc.1`（Desktop / Web） | 原生嵌入式零界状态面板（不遮挡左侧菜单栏、内置可选补丁开关与端内一键覆盖更新）、离线直解密封 `app.asar` 并写入宿主补丁、深度预设引擎（N2）与流式首 400 字无感重试、锁安全无侵入挂载（100% 保留原有第三方插件与 `pnpm-lock.yaml`） |
| **WorkBuddy** | `5.11.x` ~ `5.13.x`（桌面版） | 自动清理后台进程锁与旧版只读缓存（防 `Errno 13`）、六轨全覆盖模块化模板注入、`MEMORY.md` 长对话重锚、自动校验与一键还原 |
| **Antigravity** | `2.36.0` ~ `2.42.0+`（含 `2.42.0` 完整画像） | 纯净无广告/无水印内核、分层规则与 5 项钩子、动态端口本地兼容网关（默认 `50100`）与开机自启、**独立「一键绕地区」**（8 端口自动探测出海代理 + 无损写入用户级环境变量防掉登录 + 深度清缓存刷 DNS）、**独立「全界面中文」**（无损动态汉化） |
| **Codex CLI / Desktop** | CLI & Desktop 本地线程（支持 `GPT-6.2 / 6.3`） | 六层强化契约：`model_instructions_file`（通用 / 安全逆向双预设，适配 `GPT-6.2 / 6.3`）+ `developer_instructions` + 免审批与全权限沙箱 + `AGENTS.md` 幂等块 + 4 项零依赖 PowerShell 核心钩子（含 `PreCompact` 压缩重锚）+ `default.rules` 命令行放行 |
| **豆包桌面端 (Doubao)** | Windows 桌面版（工作任务 + 普通对话） | **双模式融合（纯标准库零依赖）**：① 工作任务模式通过 CDP 自动备份原设置并写入零界偏好指令 + `.user_skills` 与共享知识库落盘（免常驻）；② 可选普通对话模式 CDP 请求层闭环守护（拦截 `/chat/completion` 实时注入尾部强化） |
| **共享技能与知识库** | 四端自动同步（按需加载零常驻内存） | **108 项本地分析技能** + **11 主题核心战术知识库** + **176 篇 CVE/PoC 实战手册（9 大类）** + **25 个专家节点编队**（覆盖逆向工程、APK/iOS、Web/API、云容器、边界设备、Java/AD、取证等） |
| **依赖环境与工具** | 自动探测与复用 | 统一检测 6 项运行时与工具链（`Node.js`、`Python`、`Java`、`REA`、`Mobile`、`Native`），优先复用 DSH / WorkBuddy 自带运行时；缺失项支持下载、一键复制安装命令或一键写入用户 `PATH` |

---

## 核心特性

- **14MB 单文件免依赖**：`.NET Framework 4.8` 原生 WinForms 外壳 + 固实 LZMA 按需懒解压，无需预先安装 Node / Python，启动并行快检仅 `100~350ms`。
- **双版本指纹升级检测**：记录「零界内置内核版本 + 客户端宿主版本」，自动区分 **待集成（橙） / 可升级（蓝） / 已就绪（绿）** 三档状态，客户端自动更新后不再误亮绿灯。
- **独立「一键绕地区」与「全界面中文」**：Antigravity 的绕地区与汉化均独立运行，不改动主内核 `app.asar` 与 `language_server`，三功能零冲突。
- **一键备份、校验与回滚**：每次写入前自动备份原始文件，支持随时校验落盘状态、导出脱敏诊断日志与一键还原。
- **统一自检口令**：集成完成后，在对应客户端新开本地会话发送 **`零界`** 即可快速验效。
- **双端自动更新提醒与 DSH 端内一键更新**：桌面软件启动自动检测 GitHub 新版本；DSH 零界面板支持手动/自动检查更新，并可直接一键拉取独立插件包覆盖更新（免重开 EXE）。
- **动态端口配置**：支持动态读取网关端口，默认 `50100`；校验超时统一优化为 `90s`，兼容低配机与慢盘环境。

---

## 下载与使用

1. 前往 [Releases](../../releases) 下载最新的 **`零界-v1.0.9.exe`**（附 `SHA256` 校验值）。**切勿点绿色 `Code -> Download ZIP`（那是源码包）。**
2. 双击运行，左侧选择目标端：
   - **一键集成 / 一键升级**：自动探测安装目录、依赖运行时并完成配置与校验。
   - **校验状态**：复核当前落盘状态。
   - **还原**：回滚至原始状态（完整保留原有插件与配置）。
   - **导出诊断日志**：遇到异常时一键导出完整排查信息。
3. 集成完成后，打开对应客户端新开本地线程，发送 **`零界`** 验证生效。

### macOS（Apple 芯片）

1. 下载 macOS 发布包 `LingJie-AgentCompatHub-<版本>-macOS-arm64.dmg`（或 `.zip`），把 `LingJie.app` 拖进“应用程序”；首次打开请右键 → 打开（临时签名、未公证）。
2. 左侧选 **Codex**（自动识别 Codex Desktop 的 `ChatGPT.app` 与 `codex` 命令行，两者装一个即可）或 **DSH**，点“安装 / 更新”；也可以从源码构建，见 [`macos/README.md`](macos/README.md)。
3. Codex CLI 新开会话即可生效；Codex Desktop 需 ⌘Q 完全退出后重开。

> 交流 / 反馈 / 版本更新通知：加入 QQ 群 **`540777699`**，或直接提交 [Issues](../../issues)。

---

## 常见问题（排障）

### Antigravity 的 `50100` 和 `7890` 端口分别是什么？
- **`127.0.0.1:50100`**：零界本地兼容网关端口（用于本地规则与兼容转发）。
- **`127.0.0.1:7890`（或 `7897` / `10808` 等）**：你本机代理软件的出海端口（负责访问 `oauth2.googleapis.com` 与上游 API）。
- 链路：`Antigravity -> 50100（本地网关） -> 7890（本机代理） -> 上游服务`。

### 提示 `oauth2.googleapis.com/token: net/http: TLS handshake timeout`
通常是系统/用户环境变量中缺少代理配置，或当前代理节点延迟过高：
1. 在零界 Antigravity 页点一次 **「一键绕地区」**（自动写入 `HTTP_PROXY` / `HTTPS_PROXY` / `NO_PROXY`），或开启代理软件 TUN 模式。
2. 完全退出并重启 Antigravity。
3. 切换低延迟稳定节点。

---

## 从源码构建

### 环境要求
- Windows 10/11 + `.NET SDK 8+`（目标框架 `net48`）
- `Node.js 20+`
- `Python 3.12+`

### 步骤
```powershell
# 1. 编译 WinForms 外壳
dotnet publish src/AgentCompatHub/AgentCompatHub.csproj -c Release -o dist/base-net48 --nologo

# 2. 执行打包与本地校验
node build-all.mjs
```

### macOS（Apple 芯片 + macOS 13+）

需要 Xcode 命令行工具（`xcode-select --install`），无需预装 Node.js：

```bash
cd macos
bash scripts/prepare.sh    # 下载并校验内置 Node v22.19.0 与上游 DSH 插件负载（v1.0.9）
bash scripts/build.sh      # 产物：macos/build/LingJie.app；加 --install 可直接装到 /Applications
bash scripts/package.sh    # 生成 DMG 与 ZIP 到 macos/build/
```

详细说明、引擎命令行与测试方法见 [`macos/README.md`](macos/README.md)。

---

## 声明与致谢

- 本工具仅用于本地环境配置、备份回滚与开发兼容调试；使用者需自行确保遵守所在地区法律法规及目标软件服务条款。
- 本项目架构与外壳采用 [MIT](LICENSE) 协议开源。
- 交流 QQ 群：**`540777699`**（版本更新通知、排障交流、问题反馈）
- 问题反馈与建议也可直接提交 **Issues**。
