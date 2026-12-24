# 零界 (LingJie)

> 边界归零，直抵本质 —— **约 14MB 单文件免依赖**的四端一体 AI 客户端兼容工作台。

<p align="center">
  <img src="docs/preview.png" width="760" alt="零界 v1.0.1 主界面实拍">
</p>

面向 Windows 的本地环境配置、规则管理、备份回滚与升级检测工具，统一管理：
- **DeepSeek Harness (DSH)**
- **WorkBuddy**
- **Antigravity**
- **Codex CLI / Desktop**

---

## 核心特点

- **单文件极速启动**：`.NET Framework 4.8` 原生 WinForms 外壳 + 固实 LZMA 懒解压，体积约 14MB，启动并行快检仅 `100~300ms`。
- **双版本指纹升级检测**：记录「零界内置内核版本 + 客户端宿主版本」，自动区分 **待集成 / 可升级 / 已就绪** 三档状态，客户端自动更新后不再误亮绿灯。
- **一键备份与回滚**：每次写入前自动保留原始备份，支持一键校验状态与还原。
- **代理分工清晰**：支持自动探测本机常用代理端口，无损配置用户级环境变量，防止客户端自重启直连超时。
- **统一自检口令**：集成完成后，在对应客户端新开会话发送 **`零界`** 即可快速确认配置是否生效。

---

## 下载与使用

1. 前往 [Releases](../../releases) 下载最新的 `零界-vX.Y.Z.exe`（附 `SHA256` 校验值）。**切勿点绿色 `Code -> Download ZIP`（那是源码包）。**
2. 双击运行，左侧选择需要管理的目标端：
   - **一键集成 / 一键升级**：自动探测安装目录、依赖运行时并完成配置与校验。
   - **校验状态**：复核当前落盘状态。
   - **还原**：回滚至原始状态。
3. 集成完成后，打开对应客户端新开本地线程，发送 **`零界`** 验证生效。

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
# 1. 复制统一配置模板（可选，按需填写公告接口与端口）
Copy-Item lingjie.config.example.json lingjie.config.json

# 2. 编译 WinForms 外壳
dotnet publish src/AgentCompatHub/AgentCompatHub.csproj -c Release -o dist/base-net48 --nologo

# 3. 执行打包与本地校验
node build-all.mjs
```

---

## 开源结构说明

```text
lingjie/
├─ src/AgentCompatHub/        # WinForms 外壳、LZMA 解码、双指纹检测、四端调度器
├─ build-all.mjs              # 一体化打包与合规门禁脚本
├─ lingjie.config.example.json# 统一配置模板
├─ CREDITS.md                 # 上游致谢与许可说明
├─ LICENSE                    # MIT 协议
└─ README.md
```

---

## 声明与致谢

- 本工具仅用于本地环境配置、备份回滚与开发兼容调试；使用者需自行确保遵守所在地区法律法规及目标软件服务条款。
- 本项目架构与外壳采用 [MIT](LICENSE) 协议开源；各端参考与致谢清单详见 [CREDITS.md](CREDITS.md)。
- 交流 QQ 群：**`540777699`**（版本更新通知、排障交流、问题反馈）
- 问题反馈与建议也可直接提交 **Issues**。
