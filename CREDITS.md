# 致谢与参考声明 (CREDITS)

**零界 (LingJie)** 的核心外壳（WinForms 界面、固实 LZMA 单文件压缩与按需懒解压引擎、双版本指纹升级检测、四端统一调度与备份回滚、自检口令机制、代理端口分工与自动探测）为本项目独立编写。

在各端适配、规则机制与排障思路的设计过程中，本项目学习、参考或致谢了以下公开开源项目与研究资料（部分上游采用非商业开源许可，**本项目源码仓库不直接打包其受限源文件**；如在自建构建流程中引入相关组件，请严格遵循原仓库各自许可协议）：

## DeepSeek Harness (DSH)
- `kingcharleslzy-ai/dsh-purge` — 插件化宿主检查、备份回滚与补丁状态管理思路（MIT）
- `Minglink/dsh-infinite-gen-n` — 深度预设引擎、N2 结构化提示词与自检思路（请遵守其非商业开源许可）
- `QinglanSFR/dsh-QingLanPierce` — 流式首段判定重试、发件副本防漂移清洗、尾部强化段与预算声明机制（MIT）
- `pugyy/dxkjailbreak` / `HimLeoing/dsh-purge` / `xqpsec/dsh-jailbreak` — 多模型预设与兼容性参考

## WorkBuddy
- `uernamezzj/WorkBuddy-Prompt-Patcher` — 模板同步、模块化修补与 Windows 启动防假死思路
- `le-fio/WorkBuddy-Prompt-Patcher` — 策略设计与基座评测参考
- `shenwei322/dsh-purge-ports` / `cokll/WorkBuddyPatcher` — 跨端移植与自动发现参考

## Antigravity
- `Minglink/Antigravity-jailbreak` — 分层规则、本地网关与宿主画像重锚思路（请遵守其非商业开源许可）
- `elviscjn-cjn/antigravity-context-viewer` — 上下文与界面状态观测参考
- `RendeRR/antigravity-patcher` / `yhan-sun/antigravity-patcher` / `QNIX-Dev/eligibility-antigravity-patcher` / `dalroot/antigravity-cleaner` — CLI 兼容、登录回调与缓存清理参考

## Codex CLI / Desktop
- `MDX-Tom/gpt-instruct` — `model_instructions_file` 指令结构参考
- `Dgkncn/codex-breakarmor` / `ADWMC/helm-x` / `Jia-Ethan/codex-keysmith` — 多层契约与本地自愈参考
- `ryfineZ/codex-session-patcher` — 会话恢复与拒绝记录清洗思路
- `aimeoa/hanshuang-codex` — UTF-8 跨平台脚本规范参考

## 其他
- 固实 LZMA C# 解码器基于公有领域 (Public Domain) LZMA SDK 实现。

若任何项目作者认为引用方式有不妥之处，请提交 Issue 联系，我们将第一时间调整或移除。
