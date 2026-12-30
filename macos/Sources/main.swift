import SwiftUI
import AppKit

// MARK: - Theme

extension Color {
    init(hex: UInt32, opacity: Double = 1) {
        self.init(.sRGB,
                  red: Double((hex >> 16) & 0xFF) / 255.0,
                  green: Double((hex >> 8) & 0xFF) / 255.0,
                  blue: Double(hex & 0xFF) / 255.0,
                  opacity: opacity)
    }
    static let ljBg = Color(hex: 0x0D1117)
    static let ljSidebar = Color(hex: 0x10151D)
    static let ljCard = Color(hex: 0x151B24)
    static let ljCardHi = Color(hex: 0x1A2130)
    static let ljStroke = Color(hex: 0x232C3B)
    static let ljAccent = Color(hex: 0x6EA8FE)
    static let ljAccent2 = Color(hex: 0x8B7CFF)
    static let ljTeal = Color(hex: 0x4FD1C5)
    static let ljGreen = Color(hex: 0x3DDC97)
    static let ljAmber = Color(hex: 0xF5B556)
    static let ljRed = Color(hex: 0xF07178)
    static let ljText = Color(hex: 0xE8EEF7)
    static let ljMuted = Color(hex: 0x8896AB)
    static let ljMono = Color(hex: 0xB9C7DC)
}

// MARK: - Engine bridge

struct EngineResult {
    var ok: Bool = false
    var data: [String: Any] = [:]
    var output: String = ""
}

struct Toast: Equatable {
    enum Kind { case success, warning, error }
    var kind: Kind
    var text: String
}

@MainActor
final class AppModel: ObservableObject {
    @Published var selected: HostKind = .dsh
    @Published var state: [String: Any] = [:]
    @Published var checked: Bool = false
    @Published var busy: Bool = false
    @Published var busyTitle: String = ""
    @Published var logs: String = "准备就绪。点击「检查状态」或「一键安装 / 修复」。"
    @Published var toast: Toast? = nil
    @Published var showUninstallConfirm: Bool = false

    private let resources: URL
    private let queue = DispatchQueue(label: "com.lingjie.engine", qos: .userInitiated)

    init() {
        if let r = Bundle.main.resourceURL {
            resources = r
        } else {
            resources = URL(fileURLWithPath: CommandLine.arguments[0]).deletingLastPathComponent().deletingLastPathComponent()
        }
        // 记住上次查看的宿主（首次启动默认 DeepSeek Harness）
        if let saved = UserDefaults.standard.string(forKey: "selectedHost"), let host = HostKind(rawValue: saved) {
            selected = host
        }
    }

    // MARK: typed state accessors

    var installed: Bool { (state["installed"] as? Bool) ?? false }
    var appFound: Bool { (state["appFound"] as? Bool) ?? false }
    var appVersion: String { (state["appVersion"] as? String) ?? "" }
    var appPath: String { (state["appPath"] as? String) ?? "" }
    var pluginVersion: String { (state["pluginVersion"] as? String) ?? "" }
    var profileDir: String { (state["profileDir"] as? String) ?? "~/.dsh/profiles/desktop" }
    var patchApplied: Int { (state["applied"] as? NSNumber)?.intValue ?? 0 }
    var patchPending: Int { (state["pending"] as? NSNumber)?.intValue ?? 0 }
    var patchSkipped: Int { (state["skipped"] as? NSNumber)?.intValue ?? 0 }
    var patchNA: Int { (state["na"] as? NSNumber)?.intValue ?? 0 }
    var patchReady: Bool { (state["ready"] as? Bool) ?? false }
    var hasPatchInfo: Bool { state["applied"] != nil }
    var errorMessage: String { (state["error"] as? String) ?? "" }

    // Codex typed accessors（codex-status / codex-install / codex-revert 返回的字段）
    var codexCliFound: Bool { (state["cliFound"] as? Bool) ?? false }
    var codexPath: String { (state["cliPath"] as? String) ?? "" }
    var codexVersion: String { (state["codexVersion"] as? String) ?? "" }
    var codexApp: String { (state["codexApp"] as? String) ?? "" }
    var codexHome: String { (state["codexHome"] as? String) ?? "~/.codex" }
    var codexHasFleet: Bool { (state["hasFleet"] as? Bool) ?? false }
    var codexHooksOk: Bool { (state["hooksOk"] as? Bool) ?? false }
    var codexHookFilesReady: Bool { (state["hookFilesReady"] as? Bool) ?? false }
    var codexFeatureKey: String { (state["featureKey"] as? String) ?? "hooks" }
    var codexLayers: Int { (state["layers"] as? NSNumber)?.intValue ?? 0 }
    var codexLayersTotal: Int { (state["layersTotal"] as? NSNumber)?.intValue ?? 4 }
    var codexInstalled: Bool { (state["installed"] as? Bool) ?? false }
    var codexMissing: [String] { (state["missing"] as? [Any])?.compactMap { $0 as? String } ?? [] }
    var codexHasAgents: Bool { (state["hasAgents"] as? Bool) ?? false }
    var codexHasRules: Bool { (state["hasRules"] as? Bool) ?? false }

    // Codex Desktop（桌面端）：官方 macOS 版为 ChatGPT.app（bundle id com.openai.codex），与 CLI 共用 ~/.codex
    var codexDesktopFound: Bool { (state["desktopFound"] as? Bool) ?? false }
    var codexDesktopRunning: Bool { (state["desktopRunning"] as? Bool) ?? false }
    var codexDesktopPath: String { (state["desktopPath"] as? String) ?? "" }
    var codexDesktopName: String { (state["desktopName"] as? String) ?? "" }
    var codexDesktopVersion: String { (state["desktopVersion"] as? String) ?? "" }
    var codexDesktopCliVersion: String { (state["desktopCliVersion"] as? String) ?? "" }
    var codexHostFound: Bool { (state["hostFound"] as? Bool) ?? false }
    var codexCliFromDesktop: Bool { (state["cliFromDesktop"] as? Bool) ?? false }

    // MARK: actions

    /// 切换宿主：清空上一个宿主的检测结果，静默读取新宿主状态。
    func select(_ host: HostKind) {
        guard !busy, selected != host else { return }
        selected = host
        UserDefaults.standard.set(host.rawValue, forKey: "selectedHost")
        state = [:]
        checked = false
        toast = nil
        logs = "准备就绪。点击「检查状态」或「一键安装 / 修复」。"
        if host.supported {
            refresh(silent: true)
        } else {
            checked = true
        }
    }

    /// DSH 用 status/install/revert；Codex 用 codex-status/codex-install/codex-revert。
    private func engineArgs(_ action: String) -> [String] {
        selected == .codex ? ["codex-\(action)"] : [action]
    }

    func refresh(silent: Bool = false) {
        guard !busy else { return }
        if !silent {
            busy = true
            busyTitle = "正在检查状态…"
        }
        invoke(engineArgs("status")) { [weak self] res in
            guard let self = self else { return }
            self.busy = false
            self.checked = true
            if !res.data.isEmpty {
                self.state = res.data
                if !res.ok {
                    self.toast = Toast(kind: .error, text: "状态读取失败：\(self.errorMessage)")
                }
            } else if self.state.isEmpty {
                let out = res.output.trimmingCharacters(in: .whitespacesAndNewlines)
                self.logs = out.isEmpty ? "引擎未返回结果。" : out
                self.toast = Toast(kind: .error, text: "无法解析引擎输出，详见日志。")
            }
        }
    }

    func install() {
        guard !busy else { return }
        let host = selected
        busy = true
        busyTitle = host == .codex ? "正在安装零界 Codex 套件…" : "正在安装零界套件…"
        toast = nil
        logs = host == .codex
            ? "开始安装：即将备份 Codex 配置 → 写入指令文件 → 开启 hooks 并合并 hooks.json → 写入 AGENTS.md / rules 托管块 → 自动写入 hooks 信任 → 同步技能库（CLI 与桌面端共用 ~/.codex）。\n"
            : "开始安装：即将备份 profile → 部署插件 → 合并配置 → 同步技能库 → 写入宿主补丁。\n"
        invoke(engineArgs("install")) { [weak self] res in
            guard let self = self else { return }
            self.busy = false
            self.checked = true
            if !res.data.isEmpty { self.state = res.data }
            let out = res.output.trimmingCharacters(in: .whitespacesAndNewlines)
            if !out.isEmpty { self.logs = out }
            if res.ok {
                if host == .codex {
                    if self.codexInstalled {
                        let desktopNote = self.codexDesktopFound ? "CLI 与桌面端共用，桌面端请完全退出（⌘Q）后重新打开，CLI 新开会话即生效。" : "CLI 新开一个会话即生效。"
                        self.toast = Toast(kind: .success, text: "安装完成：零界 Codex 套件已写入 \(self.codexHome)（\(self.codexLayers)/\(self.codexLayersTotal) 层就绪），已自动写入 hooks 信任。\(desktopNote)")
                    } else {
                        let miss = self.codexMissing.isEmpty ? "部分托管项未写入，请查看下方日志。" : "缺少：" + self.codexMissing.joined(separator: "、")
                        self.toast = Toast(kind: .warning, text: "安装流程已执行但未完全就绪：\(miss)")
                    }
                } else if self.patchReady {
                    self.toast = Toast(kind: .success, text: "安装完成：插件已挂载，宿主补丁 \(self.patchApplied) 条已生效。重启 DeepSeek Harness 后即可在会话中调用零界套件。")
                } else {
                    self.toast = Toast(kind: .warning, text: "插件已挂载；宿主补丁 \(self.patchApplied) 条已生效、\(self.patchPending) 条待处理。重启 DeepSeek Harness 后零界插件会继续完成。")
                }
            } else {
                let err = self.errorMessage
                let fallback = host == .codex ? "Codex 配置写入失败，请查看下方日志。" : "宿主补丁未能全部写入，请查看下方日志。"
                let detail = err.isEmpty ? fallback : err
                self.logs += "\n\n[未完成] \(detail)"
                self.toast = Toast(kind: .warning, text: "安装流程已执行但未完全就绪：\(detail)")
            }
        }
    }

    func revert() {
        guard !busy else { return }
        let host = selected
        busy = true
        busyTitle = host == .codex ? "正在卸载并还原 Codex 配置…" : "正在卸载并还原…"
        toast = nil
        logs = host == .codex
            ? "开始还原：即将移除零界指令 → 还原 config.toml / hooks.json / AGENTS.md / rules 备份 → 删除 hooks 脚本与已装技能。\n"
            : "开始还原：即将恢复宿主底层补丁 → 移除插件包与链接 → 还原 profile 配置。\n"
        invoke(engineArgs("revert")) { [weak self] res in
            guard let self = self else { return }
            self.busy = false
            self.checked = true
            if !res.data.isEmpty { self.state = res.data }
            let out = res.output.trimmingCharacters(in: .whitespacesAndNewlines)
            if !out.isEmpty { self.logs = out }
            if res.ok {
                if host == .codex {
                    self.toast = Toast(kind: .success, text: "已卸载：零界提示词、hooks 挂载、托管块与已装技能已移除，原始配置已还原（备份仍保留在 \(self.codexHome)/agentcompat-backup）。重启 Codex（CLI 新开会话；桌面端完全退出后重新打开）生效。")
                } else {
                    self.toast = Toast(kind: .success, text: "已卸载：零界插件、挂载项与托管块已移除，原始备份仍保留在 ~/.dsh/agentcompat-backup。重启 DeepSeek Harness 生效。")
                }
            } else {
                let err = self.errorMessage
                self.toast = Toast(kind: .error, text: "还原未完成\(err.isEmpty ? "，详见日志。" : "：\(err)")")
            }
        }
    }

    // MARK: process

    private func invoke(_ arguments: [String], completion: @escaping (EngineResult) -> Void) {
        let nodePath = resources.appendingPathComponent("runtime/node").path
        let scriptPath = resources.appendingPathComponent("engine/lingjie.mjs").path
        let runtimePath = resources.appendingPathComponent("runtime").path
        queue.async {
            var res = EngineResult()
            guard FileManager.default.isExecutableFile(atPath: nodePath),
                  FileManager.default.fileExists(atPath: scriptPath) else {
                res.output = "内置运行时缺失：\n\(nodePath)\n\(scriptPath)"
                DispatchQueue.main.async { completion(res) }
                return
            }
            let p = Process()
            p.executableURL = URL(fileURLWithPath: nodePath)
            p.arguments = [scriptPath] + arguments
            var env = ProcessInfo.processInfo.environment
            env.removeValue(forKey: "ELECTRON_RUN_AS_NODE")
            env.removeValue(forKey: "DSH_BASE")
            env["PATH"] = runtimePath + ":/usr/bin:/bin:/usr/sbin:/sbin"
            p.environment = env
            let pipe = Pipe()
            p.standardOutput = pipe
            p.standardError = pipe
            do {
                try p.run()
            } catch {
                res.output = "无法启动内置引擎：\(error.localizedDescription)"
                DispatchQueue.main.async { completion(res) }
                return
            }
            let data = pipe.fileHandleForReading.readDataToEndOfFile()
            p.waitUntilExit()
            let text = String(data: data, encoding: .utf8) ?? String(decoding: data, as: UTF8.self)
            var visible: [String] = []
            var found = false
            for rawLine in text.components(separatedBy: "\n") {
                let line = rawLine.hasSuffix("\r") ? String(rawLine.dropLast()) : rawLine
                if line.hasPrefix("@@RESULT@@") {
                    let json = String(line.dropFirst("@@RESULT@@".count))
                    if let d = try? JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any] {
                        res.data = d
                        res.ok = (d["ok"] as? Bool) ?? false
                        found = true
                    } else {
                        visible.append("[结果解析失败] " + json)
                    }
                } else {
                    visible.append(line)
                }
            }
            if !found && res.data.isEmpty {
                res.ok = false
            }
            res.output = visible.joined(separator: "\n")
            DispatchQueue.main.async { completion(res) }
        }
    }
}

// MARK: - Hosts

enum HostKind: String, CaseIterable, Identifiable {
    case dsh, workbuddy, antigravity, codex, doubao
    var id: String { rawValue }

    var title: String {
        switch self {
        case .dsh: return "DeepSeek Harness"
        case .workbuddy: return "WorkBuddy"
        case .antigravity: return "Antigravity"
        case .codex: return "Codex"
        case .doubao: return "豆包"
        }
    }
    var subtitle: String {
        switch self {
        case .dsh: return "DSH 套件 · 已适配 macOS"
        case .workbuddy: return "Windows 专属组件"
        case .antigravity: return "Windows 专属组件"
        case .codex: return "Codex 套件 · CLI + 桌面端"
        case .doubao: return "Windows 专属组件"
        }
    }
    var symbol: String {
        switch self {
        case .dsh: return "sparkles"
        case .workbuddy: return "person.2.fill"
        case .antigravity: return "atom"
        case .codex: return "chevron.left.forwardslash.chevron.right"
        case .doubao: return "bubble.left.and.bubble.right.fill"
        }
    }
    var tint: Color {
        switch self {
        case .dsh: return Color.ljAccent
        case .workbuddy: return Color(hex: 0x36CFC9)
        case .antigravity: return Color(hex: 0xB197FC)
        case .codex: return Color(hex: 0x63E6BE)
        case .doubao: return Color(hex: 0xFFB86B)
        }
    }
    var supported: Bool { self == .dsh || self == .codex }
    var detail: String {
        switch self {
        case .dsh:
            return "零界 DSH 套件：dsh-reverse-suite 插件包、零界自有流式引擎 lingjie-preset-engine、dsh-purge-community 宿主补丁引擎、技能库与 Agent 预设。"
        case .workbuddy:
            return "原版通过 Windows 专属的 Python 核心（wb-core）定位 WorkBuddy 安装目录、结束并接管守护/预热进程、修补客户端提示词与技能。macOS 版未包含该端组件，也不会改动本机任何第三方客户端。"
        case .antigravity:
            return "原版通过 agy-core / agy-zh 修补 Windows 版 Antigravity 的配置与会话文件，并依赖 Windows 的目录与注册表定位规则。macOS 版未移植此端。"
        case .codex:
            return "移植版同时支持 macOS 的 Codex 桌面端（官方 ChatGPT.app，bundle id com.openai.codex）与 Codex CLI：两者共用 ~/.codex，同一份安装对两端同时生效。写入 lingjie-codex.md 指令文件、model_instructions_file 与 developer_instructions、features.hooks、AGENTS.md 与 rules/default.rules 托管块、hooks.json 四个事件（SessionStart / UserPromptSubmit / PreCompact / Stop，自动写入持久化信任）以及 108 个零界技能，全部可一键还原。"
        case .doubao:
            return "原版 doubao-core 依赖 Windows 版豆包桌面端安装目录、工作任务模式偏好文件与 CDP 守护进程。macOS 版未包含该端组件。"
        }
    }
}

// MARK: - App entry

@main
struct LingJieApp: App {
    var body: some Scene {
        WindowGroup("零界") {
            ContentView()
                .frame(minWidth: 1060, minHeight: 740)
                .preferredColorScheme(.dark)
        }
        .windowStyle(.hiddenTitleBar)
    }
}

struct ContentView: View {
    @StateObject private var model = AppModel()

    var body: some View {
        HStack(spacing: 0) {
            SidebarView(model: model)
                .frame(width: 248)
            ZStack {
                Color.ljBg
                if model.selected == .dsh {
                    DshPane(model: model)
                } else if model.selected == .codex {
                    CodexPane(model: model)
                } else {
                    UnsupportedPane(host: model.selected)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .background(Color.ljBg)
        .onAppear { model.refresh(silent: true) }
        .alert(model.selected == .codex ? "卸载零界 Codex 集成？" : "卸载零界 DSH 集成？", isPresented: $model.showUninstallConfirm) {
            Button("取消", role: .cancel) { }
            Button("卸载并还原", role: .destructive) { model.revert() }
        } message: {
            Text(model.selected == .codex
                 ? "将移除零界指令文件、developer_instructions、hooks 挂载、AGENTS.md 与 rules 中的零界托管块，以及未冲突的零界技能；已有的 PreToolUse hook、其他技能与原始备份会保留。卸载对 Codex CLI 与桌面端同时生效：CLI 新开会话、桌面端完全退出（⌘Q）后重新打开。"
                 : "将还原宿主底层补丁、移除 dsh-reverse-suite 插件与零界托管块。其他插件、模型配置与原始备份都会保留。正在运行的 DeepSeek Harness 需重启后生效。")
        }
    }
}

// MARK: - Sidebar

struct SidebarView: View {
    @ObservedObject var model: AppModel

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // brand (top padding leaves room for traffic lights)
            HStack(spacing: 12) {
                BrandMark(size: 42)
                VStack(alignment: .leading, spacing: 2) {
                    Text("零界")
                        .font(.system(size: 23, weight: .heavy, design: .rounded))
                        .foregroundStyle(Color.ljText)
                    Text("AgentCompatHub · macOS")
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(Color.ljMuted)
                }
            }
            .padding(.top, 40)
            .padding(.horizontal, 20)

            Text("宿主")
                .font(.system(size: 11, weight: .semibold))
                .tracking(1.4)
                .foregroundStyle(Color.ljMuted.opacity(0.75))
                .padding(.top, 30)
                .padding(.horizontal, 22)
                .padding(.bottom, 8)

            VStack(spacing: 4) {
                ForEach(HostKind.allCases) { host in
                    HostRow(host: host, selected: model.selected == host, model: model) {
                        model.select(host)
                    }
                }
            }
            .padding(.horizontal, 12)

            Spacer(minLength: 16)

            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 8) {
                    Circle().fill(Color.ljGreen).frame(width: 7, height: 7)
                    Text("原生 SwiftUI · arm64")
                        .font(.system(size: 11.5, weight: .medium))
                        .foregroundStyle(Color.ljText.opacity(0.86))
                }
                Text("移植自零界 v1.0.8 安装包\n支持 DeepSeek Harness 与 Codex（CLI + 桌面端）")
                    .font(.system(size: 10.5))
                    .foregroundStyle(Color.ljMuted)
                    .lineSpacing(3)
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: 12).fill(Color.white.opacity(0.035)))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.ljStroke.opacity(0.7), lineWidth: 1))
            .padding(.horizontal, 16)
            .padding(.bottom, 18)
        }
        .frame(maxHeight: .infinity, alignment: .top)
        .background(
            LinearGradient(colors: [Color(hex: 0x111827), Color.ljSidebar, Color(hex: 0x0C1017)],
                           startPoint: .top, endPoint: .bottom)
        )
        .overlay(alignment: .trailing) {
            Rectangle().fill(Color.ljStroke.opacity(0.6)).frame(width: 1)
        }
    }
}

struct BrandMark: View {
    var size: CGFloat
    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: size * 0.28, style: .continuous)
                .fill(LinearGradient(colors: [Color(hex: 0x4C8DFF), Color(hex: 0x7B5CFF)], startPoint: .topLeading, endPoint: .bottomTrailing))
            RoundedRectangle(cornerRadius: size * 0.28, style: .continuous)
                .stroke(Color.white.opacity(0.22), lineWidth: 1)
            Text("零")
                .font(.system(size: size * 0.5, weight: .heavy))
                .foregroundStyle(.white)
                .shadow(color: .black.opacity(0.25), radius: 2, y: 1)
        }
        .frame(width: size, height: size)
        .shadow(color: Color(hex: 0x5B7CFF).opacity(0.45), radius: 10, y: 4)
    }
}

struct HostRow: View {
    let host: HostKind
    let selected: Bool
    @ObservedObject var model: AppModel
    let action: () -> Void

    private var dotColor: Color {
        if !host.supported { return Color(hex: 0x4B5568) }
        guard model.selected == host else { return Color.ljMuted }
        if host == .codex {
            if model.codexInstalled { return Color.ljGreen }
            if model.codexLayers > 0 { return Color.ljAmber }
            if model.codexCliFound || model.codexDesktopFound { return Color.ljAccent }
            return Color.ljMuted
        }
        if model.installed && model.patchReady { return Color.ljGreen }
        if model.installed { return Color.ljAmber }
        if model.appFound { return Color.ljAccent }
        return Color.ljMuted
    }

    var body: some View {
        Button(action: action) {
            HStack(spacing: 11) {
                ZStack {
                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                        .fill(host.tint.opacity(selected ? 0.22 : 0.11))
                    Image(systemName: host.symbol)
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(host.tint.opacity(host.supported ? 1 : 0.65))
                }
                .frame(width: 30, height: 30)

                VStack(alignment: .leading, spacing: 2) {
                    Text(host.title)
                        .font(.system(size: 13, weight: selected ? .semibold : .medium))
                        .foregroundStyle(selected ? Color.ljText : Color.ljText.opacity(0.82))
                        .lineLimit(1)
                    Text(host.subtitle)
                        .font(.system(size: 10))
                        .foregroundStyle(host.supported ? Color.ljMuted : Color.ljMuted.opacity(0.68))
                        .lineLimit(1)
                }
                Spacer(minLength: 2)
                Circle()
                    .fill(dotColor)
                    .frame(width: 7, height: 7)
                    .shadow(color: dotColor.opacity(0.6), radius: 3)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 8)
            .background(
                RoundedRectangle(cornerRadius: 10, style: .continuous)
                    .fill(selected ? Color.white.opacity(0.075) : Color.clear)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 10, style: .continuous)
                    .stroke(selected ? Color.white.opacity(0.10) : Color.clear, lineWidth: 1)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

// MARK: - DSH pane

struct DshPane: View {
    @ObservedObject var model: AppModel

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                header
                if let toast = model.toast {
                    ToastBanner(toast: toast)
                        .transition(.opacity)
                }
                statusGrid
                actionBar
                infoCard
                LogConsole(text: model.logs)
            }
            .padding(.horizontal, 30)
            .padding(.top, 34)
            .padding(.bottom, 26)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private var header: some View {
        HStack(alignment: .center, spacing: 14) {
            ZStack {
                RoundedRectangle(cornerRadius: 15, style: .continuous)
                    .fill(LinearGradient(colors: [Color(hex: 0x2B5BFF).opacity(0.9), Color(hex: 0x7B5CFF).opacity(0.9)], startPoint: .topLeading, endPoint: .bottomTrailing))
                Image(systemName: "sparkles")
                    .font(.system(size: 23, weight: .semibold))
                    .foregroundStyle(.white)
            }
            .frame(width: 54, height: 54)
            .shadow(color: Color(hex: 0x4C7DFF).opacity(0.35), radius: 14, y: 5)

            VStack(alignment: .leading, spacing: 4) {
                Text("DeepSeek Harness")
                    .font(.system(size: 26, weight: .bold))
                    .foregroundStyle(Color.ljText)
                Text("零界 DSH 套件 · 插件包 + 宿主底层补丁 · 一键安装与还原")
                    .font(.system(size: 12.5))
                    .foregroundStyle(Color.ljMuted)
            }
            Spacer(minLength: 12)
            StatusPill(model: model)
        }
    }

    private var statusGrid: some View {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 14), GridItem(.flexible(), spacing: 14)], spacing: 14) {
            InfoCard(
                icon: "app.badge.checkmark",
                tint: model.appFound ? Color.ljGreen : Color.ljRed,
                label: "宿主应用",
                value: model.appFound ? "已检测" : (model.checked ? "未找到" : "检测中…"),
                detail: model.appFound ? "DeepSeek Harness \(model.appVersion)" : "未在 /Applications 中找到 DeepSeek Harness.app",
                footnote: model.appFound ? model.appPath : "",
                good: model.appFound
            )
            InfoCard(
                icon: "shippingbox.fill",
                tint: model.installed ? Color.ljTeal : Color.ljMuted,
                label: "零界插件",
                value: model.installed ? "已挂载" : (model.checked ? "尚未安装" : "读取中…"),
                detail: model.pluginVersion.isEmpty ? "dsh-reverse-suite" : "dsh-reverse-suite \(model.pluginVersion)",
                footnote: model.installed ? "已写入 dsh.profile.bundles" : "安装后将追加到 dsh.profile.bundles",
                good: model.installed
            )
            InfoCard(
                icon: "wand.and.stars",
                tint: patchTint,
                label: "宿主底层补丁",
                value: patchValue,
                detail: patchDetail,
                footnote: model.patchReady ? "宿主补丁已就绪" : (model.hasPatchInfo ? "重启 DSH 后插件可继续收尾" : "安装后离线写入并自检"),
                good: model.patchReady
            )
            InfoCard(
                icon: "folder.fill",
                tint: Color.ljAccent2,
                label: "DSH Profile",
                value: model.profileDir.isEmpty ? "~/.dsh/profiles/desktop" : "desktop",
                detail: model.profileDir,
                footnote: "修改前自动备份至 ~/.dsh/agentcompat-backup",
                good: true
            )
        }
    }

    private var patchTint: Color {
        if !model.hasPatchInfo { return Color.ljMuted }
        return model.patchReady ? Color.ljGreen : Color.ljAmber
    }
    private var patchValue: String {
        if model.busy && model.state.isEmpty { return "检测中…" }
        if !model.hasPatchInfo { return model.installed ? "读取中…" : "未应用" }
        return "\(model.patchApplied) 条已生效"
    }
    private var patchDetail: String {
        if !model.hasPatchInfo { return "dsh-purge-community 离线补丁引擎" }
        return "待应用 \(model.patchPending) · 跳过 \(model.patchSkipped) · 不适用 \(model.patchNA)"
    }

    private var actionBar: some View {
        HStack(spacing: 12) {
            Button {
                model.install()
            } label: {
                HStack(spacing: 8) {
                    if model.busy && model.busyTitle.contains("安装") {
                        ProgressView().controlSize(.small).tint(.white)
                    } else {
                        Image(systemName: model.installed ? "arrow.triangle.2.circlepath" : "arrow.down.circle.fill")
                    }
                    Text(model.installed ? "重新安装 / 修复" : "一键安装到 DSH")
                        .fontWeight(.semibold)
                }
                .font(.system(size: 13.5))
                .foregroundStyle(.white)
                .padding(.horizontal, 20)
                .frame(height: 40)
                .background(
                    RoundedRectangle(cornerRadius: 10, style: .continuous)
                        .fill(LinearGradient(colors: [Color(hex: 0x3B82F6), Color(hex: 0x6D5CFF)], startPoint: .leading, endPoint: .trailing))
                )
                .shadow(color: Color(hex: 0x4C7DFF).opacity(model.busy ? 0.0 : 0.35), radius: 12, y: 4)
            }
            .buttonStyle(.plain)
            .disabled(model.busy)
            .opacity(model.busy ? 0.55 : 1)

            Button {
                model.refresh()
            } label: {
                HStack(spacing: 7) {
                    if model.busy && model.busyTitle.contains("检查") {
                        ProgressView().controlSize(.small).tint(Color.ljText)
                    } else {
                        Image(systemName: "stethoscope")
                    }
                    Text("检查状态")
                }
                .font(.system(size: 13.5, weight: .medium))
                .foregroundStyle(Color.ljText)
                .padding(.horizontal, 18)
                .frame(height: 40)
                .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(Color.ljCardHi))
                .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).stroke(Color.ljStroke, lineWidth: 1))
            }
            .buttonStyle(.plain)
            .disabled(model.busy)
            .opacity(model.busy ? 0.55 : 1)

            Button {
                model.showUninstallConfirm = true
            } label: {
                HStack(spacing: 7) {
                    if model.busy && model.busyTitle.contains("还原") {
                        ProgressView().controlSize(.small).tint(Color.ljRed)
                    } else {
                        Image(systemName: "arrow.uturn.backward.circle")
                    }
                    Text("卸载并还原")
                }
                .font(.system(size: 13.5, weight: .medium))
                .foregroundStyle(model.installed ? Color.ljRed : Color.ljMuted.opacity(0.7))
                .padding(.horizontal, 18)
                .frame(height: 40)
                .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(Color.ljRed.opacity(model.installed ? 0.10 : 0.04)))
                .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).stroke(Color.ljRed.opacity(model.installed ? 0.35 : 0.12), lineWidth: 1))
            }
            .buttonStyle(.plain)
            .disabled(model.busy || !model.installed)

            Spacer(minLength: 8)

            if model.busy {
                HStack(spacing: 8) {
                    ProgressView().controlSize(.small).tint(Color.ljAccent)
                    Text(model.busyTitle)
                        .font(.system(size: 12))
                        .foregroundStyle(Color.ljMuted)
                }
            }
        }
    }

    private var infoCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("这套安装会做什么")
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(Color.ljText.opacity(0.9))
            HStack(alignment: .top, spacing: 10) {
                TipItem(symbol: "shippingbox", text: "部署零界 v1.0.8 安装包内自带的 dsh-reverse-suite 插件（原生声明支持 darwin）")
                TipItem(symbol: "link", text: "仅追加 dsh.profile.bundles 与两个自有链接，不改动已有插件版本和 pnpm-lock.yaml")
                TipItem(symbol: "doc.on.doc", text: "cordis.patch.yml 增量追加托管块；技能库差异文件先备份再覆盖，已有提示词规则不覆盖")
                TipItem(symbol: "bolt", text: "离线写入 dsh-purge-community 宿主补丁并自检，重启 DeepSeek Harness 后插件生效")
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(Color.ljCard.opacity(0.75)))
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(Color.ljStroke.opacity(0.8), lineWidth: 1))
    }
}

struct TipItem: View {
    let symbol: String
    let text: String
    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            Image(systemName: symbol)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(Color.ljAccent)
            Text(text)
                .font(.system(size: 11.2))
                .foregroundStyle(Color.ljMuted)
                .lineSpacing(2.5)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct InfoCard: View {
    let icon: String
    let tint: Color
    let label: String
    let value: String
    let detail: String
    let footnote: String
    let good: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            HStack(spacing: 8) {
                ZStack {
                    RoundedRectangle(cornerRadius: 7, style: .continuous).fill(tint.opacity(0.15))
                    Image(systemName: icon)
                        .font(.system(size: 11.5, weight: .semibold))
                        .foregroundStyle(tint)
                }
                .frame(width: 24, height: 24)
                Text(label)
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(Color.ljMuted)
                Spacer()
            }
            Text(value)
                .font(.system(size: 19, weight: .bold))
                .foregroundStyle(good ? Color.ljText : Color.ljText.opacity(0.78))
                .lineLimit(1)
                .minimumScaleFactor(0.75)
            Text(detail)
                .font(.system(size: 11.5))
                .foregroundStyle(Color.ljMuted.opacity(0.92))
                .lineLimit(2)
                .truncationMode(.middle)
            if !footnote.isEmpty {
                Text(footnote)
                    .font(.system(size: 10.2, design: .monospaced))
                    .foregroundStyle(Color.ljMuted.opacity(0.62))
                    .lineLimit(1)
                    .truncationMode(.middle)
            }
        }
        .padding(15)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .fill(LinearGradient(colors: [Color.ljCardHi, Color.ljCard], startPoint: .topLeading, endPoint: .bottomTrailing))
        )
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(Color.ljStroke.opacity(0.9), lineWidth: 1))
    }
}

struct StatusPill: View {
    @ObservedObject var model: AppModel
    private var text: String {
        if !model.checked { return "检测中" }
        if !model.appFound { return "未检测到 DSH" }
        if !model.installed { return "尚未安装" }
        if model.patchReady { return "已就绪" }
        return "已安装 · 待收尾"
    }
    private var color: Color {
        if !model.checked { return Color.ljMuted }
        if !model.appFound { return Color.ljRed }
        if !model.installed { return Color.ljAmber }
        return model.patchReady ? Color.ljGreen : Color.ljAmber
    }
    var body: some View {
        HStack(spacing: 7) {
            Circle().fill(color).frame(width: 8, height: 8).shadow(color: color.opacity(0.7), radius: 4)
            Text(text)
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(color)
        }
        .padding(.horizontal, 13)
        .frame(height: 30)
        .background(Capsule().fill(color.opacity(0.10)))
        .overlay(Capsule().stroke(color.opacity(0.32), lineWidth: 1))
    }
}

struct ToastBanner: View {
    let toast: Toast
    private var color: Color {
        switch toast.kind {
        case .success: return Color.ljGreen
        case .warning: return Color.ljAmber
        case .error: return Color.ljRed
        }
    }
    private var icon: String {
        switch toast.kind {
        case .success: return "checkmark.seal.fill"
        case .warning: return "exclamationmark.triangle.fill"
        case .error: return "xmark.octagon.fill"
        }
    }
    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: icon)
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(color)
                .padding(.top, 1)
            Text(toast.text)
                .font(.system(size: 12.5, weight: .medium))
                .foregroundStyle(Color.ljText.opacity(0.94))
                .lineSpacing(3)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 11)
        .background(RoundedRectangle(cornerRadius: 11, style: .continuous).fill(color.opacity(0.10)))
        .overlay(RoundedRectangle(cornerRadius: 11, style: .continuous).stroke(color.opacity(0.30), lineWidth: 1))
    }
}

struct LogConsole: View {
    let text: String
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 7) {
                Image(systemName: "terminal.fill")
                    .font(.system(size: 11))
                    .foregroundStyle(Color.ljMuted)
                Text("执行日志")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(Color.ljMuted)
                Spacer()
                Text("live output")
                    .font(.system(size: 10, design: .monospaced))
                    .foregroundStyle(Color.ljMuted.opacity(0.55))
            }
            ScrollView {
                Text(text.isEmpty ? "（暂无输出）" : text)
                    .font(.system(size: 11.2, design: .monospaced))
                    .foregroundStyle(Color.ljMono)
                    .lineSpacing(3.5)
                    .textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(2)
            }
            .frame(height: 158)
            .id(text)
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(Color(hex: 0x090C11)))
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(Color.ljStroke.opacity(0.8), lineWidth: 1))
    }
}

// MARK: - Codex pane

struct CodexPane: View {
    @ObservedObject var model: AppModel

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                header
                if let toast = model.toast {
                    ToastBanner(toast: toast)
                        .transition(.opacity)
                }
                statusGrid
                actionBar
                infoCard
                LogConsole(text: model.logs)
            }
            .padding(.horizontal, 30)
            .padding(.top, 34)
            .padding(.bottom, 26)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private var header: some View {
        HStack(alignment: .center, spacing: 14) {
            ZStack {
                RoundedRectangle(cornerRadius: 15, style: .continuous)
                    .fill(LinearGradient(colors: [Color(hex: 0x0FA37F).opacity(0.92), Color(hex: 0x2B6BFF).opacity(0.9)], startPoint: .topLeading, endPoint: .bottomTrailing))
                Image(systemName: "chevron.left.forwardslash.chevron.right")
                    .font(.system(size: 21, weight: .semibold))
                    .foregroundStyle(.white)
            }
            .frame(width: 54, height: 54)
            .shadow(color: Color(hex: 0x2CC5A0).opacity(0.35), radius: 14, y: 5)

            VStack(alignment: .leading, spacing: 4) {
                Text("Codex")
                    .font(.system(size: 26, weight: .bold))
                    .foregroundStyle(Color.ljText)
                Text("零界 Codex 套件 · CLI + 桌面端通用 · 提示词 + 技能库 + Hooks + 规则 · 一键安装与还原")
                    .font(.system(size: 12.5))
                    .foregroundStyle(Color.ljMuted)
            }
            Spacer(minLength: 12)
            CodexStatusPill(model: model)
        }
    }

    private var statusGrid: some View {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 14), GridItem(.flexible(), spacing: 14)], spacing: 14) {
            InfoCard(
                icon: "macwindow",
                tint: model.codexDesktopFound ? Color.ljGreen : Color.ljMuted,
                label: "Codex Desktop（桌面端）",
                value: model.codexDesktopFound
                    ? (model.codexDesktopRunning ? "已检测 · 运行中" : "已检测 · 未运行")
                    : (model.checked ? "未检测到" : "检测中…"),
                detail: model.codexDesktopFound
                    ? "\(model.codexDesktopName).app · 版本 \(model.codexDesktopVersion)\(model.codexDesktopCliVersion.isEmpty ? "" : " · 内置 CLI \(model.codexDesktopCliVersion)")"
                    : "未在 /Applications 或 ~/Applications 找到 ChatGPT.app / Codex.app",
                footnote: model.codexDesktopFound ? "\(model.codexDesktopPath) · 与 CLI 共用 ~/.codex" : "",
                good: model.codexDesktopFound
            )
            InfoCard(
                icon: "terminal.fill",
                tint: model.codexCliFound ? Color.ljGreen : (model.codexDesktopFound ? Color.ljMuted : Color.ljRed),
                label: "Codex CLI",
                value: model.codexCliFound
                    ? (model.codexCliFromDesktop ? "已检测 · 桌面内置" : "已检测")
                    : (model.checked ? (model.codexDesktopFound ? "仅桌面端内置" : "未找到") : "检测中…"),
                detail: model.codexCliFound
                    ? (model.codexVersion.isEmpty ? "已找到 codex 可执行文件" : "codex-cli \(model.codexVersion)")
                    : "未在 PATH、Homebrew 或桌面端内置中找到 codex",
                footnote: model.codexCliFound ? model.codexPath : "",
                good: model.codexCliFound
            )
            InfoCard(
                icon: "shippingbox.fill",
                tint: model.codexHasFleet ? Color.ljTeal : Color.ljMuted,
                label: "零界技能库",
                value: model.codexHasFleet ? "已写入" : (model.checked ? "尚未安装" : "读取中…"),
                detail: "108 个零界技能 · lingjie-knowledge-fleet",
                footnote: model.codexHasFleet ? "\(model.codexHome)/skills" : "安装后同步到 \(model.codexHome)/skills",
                good: model.codexHasFleet
            )
            InfoCard(
                icon: "doc.text.fill",
                tint: model.codexInstalled ? Color.ljAccent : Color.ljMuted,
                label: "提示词与配置",
                value: model.codexInstalled ? "已写入" : (model.checked ? "未应用" : "读取中…"),
                detail: "model_instructions_file · developer_instructions · features.\(model.codexFeatureKey)",
                footnote: "\(model.codexHome)/config.toml · 修改前自动备份",
                good: model.codexInstalled
            )
            InfoCard(
                icon: "bolt.horizontal.fill",
                tint: model.codexHooksOk ? Color.ljGreen : (model.codexLayers > 0 ? Color.ljAmber : Color.ljMuted),
                label: "Hooks 事件",
                value: model.codexHooksOk ? "已就绪" : (model.checked ? "未就绪" : "读取中…"),
                detail: "4 个事件 · SessionStart / UserPromptSubmit / PreCompact / Stop",
                footnote: "\(model.codexHome)/hooks.json · 已自动写入信任",
                good: model.codexHooksOk
            )
            InfoCard(
                icon: "checklist",
                tint: (model.codexHasAgents && model.codexHasRules) ? Color.ljTeal : (model.codexLayers > 0 ? Color.ljAmber : Color.ljMuted),
                label: "AGENTS.md 与规则",
                value: (model.codexHasAgents && model.codexHasRules) ? "已写入" : (model.checked ? "未写入" : "读取中…"),
                detail: "AGENTS.md 托管块 · rules 9 条放行规则 · 幂等可还原",
                footnote: "\(model.codexHome)/AGENTS.md · rules/default.rules",
                good: model.codexHasAgents && model.codexHasRules
            )
        }
    }

    private var actionBar: some View {
        HStack(spacing: 12) {
            Button {
                model.install()
            } label: {
                HStack(spacing: 8) {
                    if model.busy && model.busyTitle.contains("安装") {
                        ProgressView().controlSize(.small).tint(.white)
                    } else {
                        Image(systemName: model.codexInstalled ? "arrow.triangle.2.circlepath" : "arrow.down.circle.fill")
                    }
                    Text(model.codexInstalled ? "重新安装 / 修复" : "一键安装到 Codex（CLI + 桌面端）")
                        .fontWeight(.semibold)
                }
                .font(.system(size: 13.5))
                .foregroundStyle(.white)
                .padding(.horizontal, 20)
                .frame(height: 40)
                .background(
                    RoundedRectangle(cornerRadius: 10, style: .continuous)
                        .fill(LinearGradient(colors: [Color(hex: 0x10B981), Color(hex: 0x2B6BFF)], startPoint: .leading, endPoint: .trailing))
                )
                .shadow(color: Color(hex: 0x10B981).opacity(model.busy ? 0.0 : 0.35), radius: 12, y: 4)
            }
            .buttonStyle(.plain)
            .disabled(model.busy)
            .opacity(model.busy ? 0.55 : 1)

            Button {
                model.refresh()
            } label: {
                HStack(spacing: 7) {
                    if model.busy && model.busyTitle.contains("检查") {
                        ProgressView().controlSize(.small).tint(Color.ljText)
                    } else {
                        Image(systemName: "stethoscope")
                    }
                    Text("检查状态")
                }
                .font(.system(size: 13.5, weight: .medium))
                .foregroundStyle(Color.ljText)
                .padding(.horizontal, 18)
                .frame(height: 40)
                .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(Color.ljCardHi))
                .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).stroke(Color.ljStroke, lineWidth: 1))
            }
            .buttonStyle(.plain)
            .disabled(model.busy)
            .opacity(model.busy ? 0.55 : 1)

            Button {
                model.showUninstallConfirm = true
            } label: {
                HStack(spacing: 7) {
                    if model.busy && model.busyTitle.contains("还原") {
                        ProgressView().controlSize(.small).tint(Color.ljRed)
                    } else {
                        Image(systemName: "arrow.uturn.backward.circle")
                    }
                    Text("卸载并还原")
                }
                .font(.system(size: 13.5, weight: .medium))
                .foregroundStyle(model.codexInstalled ? Color.ljRed : Color.ljMuted.opacity(0.7))
                .padding(.horizontal, 18)
                .frame(height: 40)
                .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(Color.ljRed.opacity(model.codexInstalled ? 0.10 : 0.04)))
                .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).stroke(Color.ljRed.opacity(model.codexInstalled ? 0.35 : 0.12), lineWidth: 1))
            }
            .buttonStyle(.plain)
            .disabled(model.busy || !model.codexInstalled)

            Spacer(minLength: 8)

            if model.busy {
                HStack(spacing: 8) {
                    ProgressView().controlSize(.small).tint(Color.ljAccent)
                    Text(model.busyTitle)
                        .font(.system(size: 12))
                        .foregroundStyle(Color.ljMuted)
                }
            }
        }
    }

    private var infoCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("这套安装会做什么")
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(Color.ljText.opacity(0.9))
            if model.checked && model.codexDesktopFound {
                HStack(alignment: .top, spacing: 8) {
                    Image(systemName: "desktopcomputer")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(Color.ljGreen)
                        .padding(.top, 1)
                    Text("桌面端已接入：\(model.codexDesktopName).app \(model.codexDesktopVersion)\(model.codexDesktopCliVersion.isEmpty ? "" : "（内置 CLI \(model.codexDesktopCliVersion)）")与 CLI 共用 \(model.codexHome)，装一次两端同时生效。\(model.codexDesktopRunning ? "桌面端正在运行：安装或卸载后请完全退出（⌘Q）再重新打开。" : "打开 Codex Desktop 即可使用。")")
                        .font(.system(size: 11.8))
                        .foregroundStyle(Color.ljText.opacity(0.9))
                        .lineSpacing(2.5)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(RoundedRectangle(cornerRadius: 9, style: .continuous).fill(Color.ljGreen.opacity(0.07)))
                .overlay(RoundedRectangle(cornerRadius: 9, style: .continuous).stroke(Color.ljGreen.opacity(0.22), lineWidth: 1))
            }
            HStack(alignment: .top, spacing: 10) {
                TipItem(symbol: "doc.text", text: "写入 ~/.codex/prompts/lingjie-codex.md 指令文件，并在 config.toml 设置 model_instructions_file、developer_instructions 与 approval_policy（首次修改前自动备份）")
                TipItem(symbol: "bolt.horizontal", text: "在 [features] 开启 \(model.codexFeatureKey)（按 Codex 版本自动选择 hooks / codex_hooks），合并 SessionStart、UserPromptSubmit、PreCompact、Stop 四个 hook 事件，已有 PreToolUse 等条目原样保留")
                TipItem(symbol: "checklist", text: "向 ~/.codex/AGENTS.md 与 rules/default.rules 追加零界托管块，重复安装幂等，卸载时逐字节还原原文")
                TipItem(symbol: "square.stack.3d.up", text: "同步 108 个零界技能到 ~/.codex/skills（同名不覆盖），并自动写入 hooks 持久化信任。桌面端与 CLI 共用 ~/.codex：桌面端完全退出（⌘Q）重开后加载，CLI 新开会话即生效")
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(Color.ljCard.opacity(0.75)))
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(Color.ljStroke.opacity(0.8), lineWidth: 1))
    }
}

struct CodexStatusPill: View {
    @ObservedObject var model: AppModel
    private var text: String {
        if !model.checked && model.state.isEmpty { return "检测中" }
        if model.codexInstalled { return "已就绪" }
        if model.codexLayers > 0 { return "已安装 · 待收尾" }
        if !model.codexCliFound && !model.codexDesktopFound { return "未检测到 Codex" }
        return "尚未安装"
    }
    private var color: Color {
        if !model.checked && model.state.isEmpty { return Color.ljMuted }
        if model.codexInstalled { return Color.ljGreen }
        if model.codexLayers > 0 { return Color.ljAmber }
        if !model.codexCliFound && !model.codexDesktopFound { return Color.ljAmber }
        return Color.ljAmber
    }
    var body: some View {
        HStack(spacing: 7) {
            Circle().fill(color).frame(width: 8, height: 8).shadow(color: color.opacity(0.7), radius: 4)
            Text(text)
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(color)
        }
        .padding(.horizontal, 13)
        .frame(height: 30)
        .background(Capsule().fill(color.opacity(0.10)))
        .overlay(Capsule().stroke(color.opacity(0.32), lineWidth: 1))
    }
}

// MARK: - Windows-only hosts

struct UnsupportedPane: View {
    let host: HostKind

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                HStack(spacing: 14) {
                    ZStack {
                        RoundedRectangle(cornerRadius: 15, style: .continuous)
                            .fill(host.tint.opacity(0.16))
                        Image(systemName: host.symbol)
                            .font(.system(size: 23, weight: .semibold))
                            .foregroundStyle(host.tint)
                    }
                    .frame(width: 54, height: 54)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(host.title)
                            .font(.system(size: 26, weight: .bold))
                            .foregroundStyle(Color.ljText)
                        Text("零界 macOS 移植版 · 端支持范围说明")
                            .font(.system(size: 12.5))
                            .foregroundStyle(Color.ljMuted)
                    }
                    Spacer()
                    HStack(spacing: 7) {
                        Image(systemName: "desktopcomputer")
                            .font(.system(size: 11, weight: .semibold))
                        Text("Windows 专属组件")
                            .font(.system(size: 12, weight: .semibold))
                    }
                    .foregroundStyle(Color.ljMuted)
                    .padding(.horizontal, 13)
                    .frame(height: 30)
                    .background(Capsule().fill(Color.white.opacity(0.05)))
                    .overlay(Capsule().stroke(Color.ljStroke, lineWidth: 1))
                }

                VStack(alignment: .leading, spacing: 14) {
                    HStack(spacing: 9) {
                        Image(systemName: "info.circle.fill")
                            .foregroundStyle(host.tint)
                        Text("此端仅随原版 Windows 安装包提供")
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundStyle(Color.ljText)
                    }
                    Text(host.detail)
                        .font(.system(size: 13))
                        .foregroundStyle(Color.ljMuted)
                        .lineSpacing(5)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(20)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(Color.ljCardHi.opacity(0.8)))
                .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(Color.ljStroke, lineWidth: 1))

                VStack(alignment: .leading, spacing: 12) {
                    Text("为什么不能直接编译原版？")
                        .font(.system(size: 13.5, weight: .semibold))
                        .foregroundStyle(Color.ljText)
                    Text("上游零界桌面端是 C# .NET Framework 4.8 WinForms 程序，依赖 Win32 注册表、PowerShell 与 cmd.exe，只能在 Windows 上运行。本次为 macOS 原生重写了控制面板（SwiftUI），并复用上游安装包里跨平台的部分：DSH 插件包 dsh-reverse-suite 与 dsh-purge-community 离线补丁引擎。WorkBuddy、Antigravity、豆包三端的 Windows 修补脚本不在 macOS 上执行，也不会被本应用改动；Codex 端已按 macOS 的 ~/.codex 原生重写，同时支持 Codex Desktop（ChatGPT.app）与 Codex CLI，可在左侧直接安装。")
                        .font(.system(size: 12.2))
                        .foregroundStyle(Color.ljMuted)
                        .lineSpacing(4.5)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(20)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(Color.ljCard.opacity(0.7)))
                .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(Color.ljStroke.opacity(0.8), lineWidth: 1))

                HStack(spacing: 10) {
                    Image(systemName: "checkmark.circle.fill")
                        .foregroundStyle(Color.ljGreen)
                    Text("当前 macOS 版完整支持 DeepSeek Harness 与 Codex（CLI + 桌面端）：切回左侧对应项即可安装、检查或卸载。")
                        .font(.system(size: 12.5))
                        .foregroundStyle(Color.ljText.opacity(0.9))
                }
                .padding(14)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(Color.ljGreen.opacity(0.07)))
                .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(Color.ljGreen.opacity(0.22), lineWidth: 1))
            }
            .padding(.horizontal, 30)
            .padding(.top, 34)
            .padding(.bottom, 26)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}
