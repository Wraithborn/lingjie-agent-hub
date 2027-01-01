import Cocoa
import WebKit

class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate {
    var window: NSWindow!
    var webView: WKWebView!
    var serverProcess: Process?
    let port = 50188

    func findNode(in bundleRes: String) -> String? {
        let envPath = ProcessInfo.processInfo.environment["PATH"] ?? ""
        var cands: [String] = []
        for dir in envPath.split(separator: ":") {
            cands.append("\(dir)/node")
        }
        let home = NSHomeDirectory()
        cands.append(contentsOf: [
            "/opt/homebrew/bin/node",
            "/usr/local/bin/node",
            "\(home)/.nvm/current/bin/node",
            "/Applications/DeepSeek Harness.app/Contents/Resources/runtime/bin/node",
            "\(home)/Applications/DeepSeek Harness.app/Contents/Resources/runtime/bin/node"
        ])
        for c in cands {
            if FileManager.default.isExecutableFile(atPath: c) {
                return c
            }
        }
        // Fallback: search DSH runtime folders
        let searchRoots = [
            "/Applications/DeepSeek Harness.app/Contents/Resources/runtime",
            "\(home)/.dsh/dsh-runtimes"
        ]
        for root in searchRoots {
            if let enumerator = FileManager.default.enumerator(atPath: root) {
                while let rel = enumerator.nextObject() as? String {
                    if rel.hasSuffix("/node") {
                        let full = (root as NSString).appendingPathComponent(rel)
                        if FileManager.default.isExecutableFile(atPath: full) {
                            return full
                        }
                    }
                }
            }
        }
        return nil
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let resPath = Bundle.main.resourcePath ?? "."
        let serverScript = (resPath as NSString).appendingPathComponent("server.mjs")

        guard let nodePath = findNode(in: resPath) else {
            let alert = NSAlert()
            alert.messageText = "未检测到 Node.js"
            alert.informativeText = "零界 macOS 版需要 Node.js (建议 20+)。请在终端运行 brew install node 或前往 nodejs.org 安装后重新打开。"
            alert.alertStyle = .warning
            alert.runModal()
            NSApp.terminate(nil)
            return
        }

        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: nodePath)
        proc.arguments = [serverScript]
        proc.currentDirectoryURL = URL(fileURLWithPath: resPath)
        var env = ProcessInfo.processInfo.environment
        env["LINGJIE_MAC_PORT"] = String(port)
        proc.environment = env
        do {
            try proc.run()
            self.serverProcess = proc
        } catch {
            let alert = NSAlert()
            alert.messageText = "启动本地引擎失败"
            alert.informativeText = error.localizedDescription
            alert.runModal()
            NSApp.terminate(nil)
            return
        }

        let rect = NSRect(x: 0, y: 0, width: 980, height: 680)
        window = NSWindow(
            contentRect: rect,
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.center()
        window.title = "零界 (LingJie) macOS 测试版"
        window.backgroundColor = NSColor(red: 0.043, green: 0.071, blue: 0.125, alpha: 1.0)
        window.delegate = self

        let config = WKWebViewConfiguration()
        webView = WKWebView(frame: rect, configuration: config)
        webView.autoresizingMask = [.width, .height]
        window.contentView = webView
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        loadWhenReady(attempt: 0)
    }

    func loadWhenReady(attempt: Int) {
        let url = URL(string: "http://127.0.0.1:\(port)/")!
        var req = URLRequest(url: url)
        req.timeoutInterval = 1.0
        URLSession.shared.dataTask(with: req) { _, resp, _ in
            if let http = resp as? HTTPURLResponse, http.statusCode == 200 {
                DispatchQueue.main.async {
                    self.webView.load(URLRequest(url: url))
                }
            } else if attempt < 30 {
                DispatchQueue.global().asyncAfter(deadline: .now() + 0.25) {
                    self.loadWhenReady(attempt: attempt + 1)
                }
            } else {
                DispatchQueue.main.async {
                    self.webView.load(URLRequest(url: url))
                }
            }
        }.resume()
    }

    func applicationWillTerminate(_ notification: Notification) {
        if let proc = serverProcess, proc.isRunning {
            proc.terminate()
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return true
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
