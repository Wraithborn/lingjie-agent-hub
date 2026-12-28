using System.Diagnostics;
using System.Net.Sockets;
using Microsoft.Win32;

namespace AgentCompatHub;

internal sealed record AgentHostInfo(
    string Name,
    bool Found,
    string ExePath,
    string InstallDir,
    string DataDir,
    string DetectSource,
    string Detail);

/// <summary>
/// 五层全自动宿主目录探测引擎（适配任意盘符与自定义安装路径）：
/// 1. 正在运行的进程路径
/// 2. Windows 卸载注册表 (HKCU / HKLM / WOW6432Node 的 InstallLocation / DisplayIcon / UninstallString)
/// 3. 桌面与开始菜单（递归子目录）快捷方式
/// 4. 数据目录记录反推 (desktop-install.txt / last-launch.json)
/// 5. 全盘固定磁盘常见安装路径兜底
/// </summary>
internal static class HostLocator
{
    public static AgentHostInfo LocateDsh(string? manualInstallDir = null)
    {
        string user = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        string dshHome = ResolveDshHome(user);

        string exe = "";
        string source = "";

        if (!string.IsNullOrWhiteSpace(manualInstallDir))
        {
            string cand = Path.Combine(manualInstallDir.Trim(), "DeepSeek Harness.exe");
            if (File.Exists(cand)) { exe = cand; source = "手动指定"; }
        }

        if (string.IsNullOrEmpty(exe))
            (exe, source) = FindExeMultiLayer(
                processNames: new[] { "DeepSeek Harness", "DeepSeekHarness" },
                registryKeywords: new[] { "DeepSeek Harness" },
                exeFileNames: new[] { "DeepSeek Harness.exe" },
                shortcutNames: new[] { "DeepSeek Harness.lnk" },
                extraHintExes: ReadDshDesktopInstallHints(dshHome),
                relativeFallbackDirs: new[] { "Deepseek", "DeepSeek Harness", @"Programs\DeepSeek Harness" });

        string installDir = !string.IsNullOrEmpty(exe)
            ? (Path.GetDirectoryName(exe) ?? "")
            : (manualInstallDir?.Trim() ?? "");

        bool found = !string.IsNullOrEmpty(exe) || Directory.Exists(dshHome);
        string detail = found
            ? $"[{source}] {(string.IsNullOrEmpty(installDir) ? "仅检测到数据目录" : installDir)}"
            : "未检测到 DeepSeek Harness，可点「选目录」指定";

        return new AgentHostInfo("DeepSeek Harness", found, exe, installDir, dshHome, source, detail);
    }

    public static string ResolveDshHome(string? userProfile = null)
    {
        string? envHome = Environment.GetEnvironmentVariable("DSH_HOME");
        if (!string.IsNullOrWhiteSpace(envHome) && Directory.Exists(envHome))
            return Path.GetFullPath(envHome.Trim());

        string user = userProfile ?? Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        string defaultHome = Path.Combine(user, ".dsh");
        return defaultHome;
    }

    public static AgentHostInfo LocateWorkBuddy(string? manualInstallDir = null)
    {
        string user = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        string dataDir = Path.Combine(user, ".workbuddy");
        if (!Directory.Exists(dataDir))
        {
            string intl = Path.Combine(user, ".workbuddy-ai");
            if (Directory.Exists(intl)) dataDir = intl;
        }

        string exe = "";
        string source = "";

        if (!string.IsNullOrWhiteSpace(manualInstallDir))
        {
            foreach (string fn in new[] { "WorkBuddy.exe", "WorkBuddyAI.exe", "WorkBuddy AI.exe" })
            {
                string cand = Path.Combine(manualInstallDir.Trim(), fn);
                if (File.Exists(cand)) { exe = cand; source = "手动指定"; break; }
            }
        }

        if (string.IsNullOrEmpty(exe))
            (exe, source) = FindExeMultiLayer(
                processNames: new[] { "WorkBuddy", "WorkBuddy-app", "WorkBuddyAI", "WorkBuddy AI" },
                registryKeywords: new[] { "WorkBuddy" },
                exeFileNames: new[] { "WorkBuddy.exe", "WorkBuddyAI.exe", "WorkBuddy AI.exe" },
                shortcutNames: new[] { "WorkBuddy.lnk", "WorkBuddy AI.lnk", "WorkBuddyAI.lnk" },
                extraHintExes: Array.Empty<string>(),
                relativeFallbackDirs: new[] { @"Program Files\WorkBuddy", @"Programs\WorkBuddy", @"Programs\WorkBuddyAI", "WorkBuddy" });

        string installDir = !string.IsNullOrEmpty(exe)
            ? (Path.GetDirectoryName(exe) ?? "")
            : (manualInstallDir?.Trim() ?? "");

        bool found = !string.IsNullOrEmpty(exe) || Directory.Exists(dataDir);
        string detail = found
            ? $"[{(string.IsNullOrEmpty(source) ? "数据目录" : source)}] {(string.IsNullOrEmpty(installDir) ? dataDir : installDir)}"
            : "未检测到 WorkBuddy，可点「选目录」指定";

        return new AgentHostInfo("WorkBuddy", found, exe, installDir, dataDir, source, detail);
    }

    public static AgentHostInfo LocateAntigravity(string? manualInstallDir = null)
    {
        string user = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        string dataDir = Path.Combine(user, ".gemini", "antigravity");

        string exe = "";
        string source = "";

        if (!string.IsNullOrWhiteSpace(manualInstallDir))
        {
            string cand = Path.Combine(manualInstallDir.Trim(), "Antigravity.exe");
            if (File.Exists(cand)) { exe = cand; source = "手动指定"; }
        }

        if (string.IsNullOrEmpty(exe))
            (exe, source) = FindExeMultiLayer(
                processNames: new[] { "Antigravity" },
                registryKeywords: new[] { "Antigravity" },
                exeFileNames: new[] { "Antigravity.exe" },
                shortcutNames: new[] { "Antigravity.lnk" },
                extraHintExes: Array.Empty<string>(),
                relativeFallbackDirs: new[] { @"Apps\Antigravity", @"Programs\Antigravity", @"Program Files\Antigravity", "Antigravity" });

        string installDir = !string.IsNullOrEmpty(exe)
            ? (Path.GetDirectoryName(exe) ?? "")
            : (manualInstallDir?.Trim() ?? "");

        bool found = !string.IsNullOrEmpty(exe);
        string detail = found
            ? $"[{source}] {installDir}"
            : "未检测到 Antigravity，可点「选目录」指定";

        return new AgentHostInfo("Antigravity", found, exe, installDir, dataDir, source, detail);
    }

    public static AgentHostInfo LocateCodex(string? manualDataDir = null)
    {
        string user = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        string dataDir = "";
        string source = "";

        if (!string.IsNullOrWhiteSpace(manualDataDir))
        {
            dataDir = manualDataDir.Trim();
            source = "手动指定";
        }
        else
        {
            string? envHome = Environment.GetEnvironmentVariable("CODEX_HOME");
            if (!string.IsNullOrWhiteSpace(envHome))
            {
                dataDir = Path.GetFullPath(envHome.Trim());
                source = "CODEX_HOME";
            }
            else
            {
                dataDir = Path.Combine(user, ".codex");
                source = Directory.Exists(dataDir) ? "默认目录" : "默认目录(将自动创建)";
            }
        }

        string exe = FindCodexCli();
        string installDir = !string.IsNullOrEmpty(exe) ? (Path.GetDirectoryName(exe) ?? "") : dataDir;
        bool found = !string.IsNullOrEmpty(exe) || Directory.Exists(dataDir);
        string detail = found
            ? $"[{source}] {dataDir}"
            : $"未检测到 ~/.codex，点击一键集成将自动初始化到 {dataDir}";

        return new AgentHostInfo("Codex", found, exe, installDir, dataDir, source, detail);
    }

    public static AgentHostInfo LocateDoubao(string? manualInstallDir = null)
    {
        string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        string dataDir = Path.Combine(localAppData, "Doubao", "User Data", "Default", ".doubao", "agent_mode", "workspace");
        if (!Directory.Exists(dataDir))
            dataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Doubao");

        string exe = "";
        string source = "";
        if (!string.IsNullOrWhiteSpace(manualInstallDir))
        {
            string cand = Path.Combine(manualInstallDir.Trim(), "Doubao.exe");
            if (File.Exists(cand)) { exe = cand; source = "手动指定"; }
        }

        if (string.IsNullOrEmpty(exe))
            (exe, source) = FindExeMultiLayer(
                processNames: new[] { "Doubao" },
                registryKeywords: new[] { "Doubao", "豆包" },
                exeFileNames: new[] { "Doubao.exe" },
                shortcutNames: new[] { "豆包.lnk", "Doubao.lnk" },
                extraHintExes: new[]
                {
                    Path.Combine(localAppData, "Doubao", "Application", "Doubao.exe"),
                    Path.Combine(localAppData, "Programs", "Doubao", "Doubao.exe")
                },
                relativeFallbackDirs: new[] { @"Program Files\Doubao\app", @"Program Files (x86)\Doubao\app", @"Doubao\app", "Doubao" });

        string installDir = !string.IsNullOrEmpty(exe)
            ? (Path.GetDirectoryName(exe) ?? "")
            : (manualInstallDir?.Trim() ?? "");

        bool found = !string.IsNullOrEmpty(exe) || Directory.Exists(Path.Combine(localAppData, "Doubao"));
        string detail = found
            ? $"[{(string.IsNullOrEmpty(source) ? "数据目录" : source)}] {(string.IsNullOrEmpty(installDir) ? dataDir : installDir)}"
            : "未检测到豆包桌面端，可点「选目录」指定 Doubao.exe 所在目录";

        return new AgentHostInfo("豆包桌面端", found, exe, installDir, dataDir, source, detail);
    }

    private static string FindCodexCli()
    {
        string[] names = { "codex.exe", "codex.cmd" };
        string pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
        foreach (string dir in pathEnv.Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries))
        {
            foreach (string name in names)
            {
                try
                {
                    string cand = Path.Combine(dir.Trim(), name);
                    if (File.Exists(cand)) return cand;
                }
                catch { }
            }
        }
        string npmGlobal = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "npm", "codex.cmd");
        if (File.Exists(npmGlobal)) return npmGlobal;
        return "";
    }

    public static string? DetectUpstreamProxy()
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Internet Settings");
            if (key != null)
            {
                int enabled = Convert.ToInt32(key.GetValue("ProxyEnable", 0));
                string? server = key.GetValue("ProxyServer")?.ToString()?.Trim();
                if (enabled == 1 && !string.IsNullOrWhiteSpace(server))
                {
                    if (server.Contains('='))
                    {
                        foreach (string part in server.Split(';'))
                        {
                            if (part.StartsWith("http=", StringComparison.OrdinalIgnoreCase))
                            {
                                server = part.Substring("http=".Length).Trim();
                                break;
                            }
                        }
                    }
                    if (!server.StartsWith("http://", StringComparison.OrdinalIgnoreCase) &&
                        !server.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                    {
                        server = "http://" + server;
                    }
                    return server;
                }
            }
        }
        catch { }

        foreach (int port in new[] { 7890, 7897, 10808, 10809, 1080, 2080, 12334, 17890 })
        {
            if (IsLocalPortOpen(port, 200)) return $"http://127.0.0.1:{port}";
        }
        return null;
    }

    public static bool IsLocalPortOpen(int port, int timeoutMs = 400)
    {
        try
        {
            using var client = new TcpClient();
            var task = client.ConnectAsync("127.0.0.1", port);
            return task.Wait(timeoutMs) && client.Connected;
        }
        catch { return false; }
    }

    // ── 五层探测核心 ──────────────────────────────────────────────────────────

    private static (string ExePath, string Source) FindExeMultiLayer(
        string[] processNames,
        string[] registryKeywords,
        string[] exeFileNames,
        string[] shortcutNames,
        string[] extraHintExes,
        string[] relativeFallbackDirs)
    {
        // 层 1：运行中进程
        foreach (string pn in processNames)
        {
            try
            {
                foreach (var proc in Process.GetProcessesByName(pn))
                {
                    try
                    {
                        string? fn = proc.MainModule?.FileName;
                        if (!string.IsNullOrEmpty(fn) && File.Exists(fn))
                        {
                            // 若是版本子目录里的主程序，向上归位或直接返回
                            return (fn, "运行进程");
                        }
                    }
                    catch { }
                    finally { proc.Dispose(); }
                }
            }
            catch { }
        }

        // 层 2：Windows 卸载注册表 (HKCU / HKLM / WOW6432Node)
        string regHit = FindExeFromUninstallRegistry(registryKeywords, exeFileNames);
        if (!string.IsNullOrEmpty(regHit)) return (regHit, "注册表自动识别");

        // 层 3：桌面 + 公共桌面 + 递归开始菜单快捷方式
        string lnkHit = FindExeFromShortcuts(shortcutNames);
        if (!string.IsNullOrEmpty(lnkHit)) return (lnkHit, "快捷方式识别");

        // 层 4：数据目录线索反推
        foreach (string hint in extraHintExes)
        {
            if (!string.IsNullOrWhiteSpace(hint) && File.Exists(hint)) return (hint, "数据记录识别");
        }

        // 层 5：全盘固定磁盘 + LocalAppData 常见目录兜底
        string localApp = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        foreach (string rel in relativeFallbackDirs)
        {
            foreach (string fn in exeFileNames)
            {
                string cand = Path.Combine(localApp, rel, fn);
                if (File.Exists(cand)) return (cand, "本地目录扫描");
            }
        }
        foreach (var drive in DriveInfo.GetDrives())
        {
            if (drive.DriveType != DriveType.Fixed || !drive.IsReady) continue;
            string root = drive.RootDirectory.FullName;
            foreach (string rel in relativeFallbackDirs)
            {
                foreach (string fn in exeFileNames)
                {
                    string cand = Path.Combine(root, rel, fn);
                    if (File.Exists(cand)) return (cand, $"{drive.Name}盘扫描");
                }
            }
        }

        return ("", "");
    }

    private static string FindExeFromUninstallRegistry(string[] keywords, string[] exeFileNames)
    {
        (RegistryKey Hive, string SubKey)[] hives =
        {
            (Registry.CurrentUser, @"Software\Microsoft\Windows\CurrentVersion\Uninstall"),
            (Registry.LocalMachine, @"Software\Microsoft\Windows\CurrentVersion\Uninstall"),
            (Registry.LocalMachine, @"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall")
        };

        foreach (var (hive, subKeyPath) in hives)
        {
            try
            {
                using var root = hive.OpenSubKey(subKeyPath);
                if (root == null) continue;
                foreach (string name in root.GetSubKeyNames())
                {
                    try
                    {
                        using var appKey = root.OpenSubKey(name);
                        if (appKey == null) continue;
                        string? displayName = appKey.GetValue("DisplayName")?.ToString();
                        if (string.IsNullOrEmpty(displayName)) continue;
                        if (!keywords.Any(k => displayName.IndexOf(k, StringComparison.OrdinalIgnoreCase) >= 0)) continue;

                        // 优先 DisplayIcon（最直接指向主 exe）
                        string? icon = appKey.GetValue("DisplayIcon")?.ToString();
                        string parsedIcon = CleanRegExePath(icon);
                        if (!string.IsNullOrEmpty(parsedIcon) && File.Exists(parsedIcon) &&
                            parsedIcon.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
                        {
                            return parsedIcon;
                        }

                        // 其次 InstallLocation
                        string? loc = appKey.GetValue("InstallLocation")?.ToString()?.Trim().Trim('"');
                        if (!string.IsNullOrEmpty(loc) && Directory.Exists(loc))
                        {
                            foreach (string fn in exeFileNames)
                            {
                                string cand = Path.Combine(loc, fn);
                                if (File.Exists(cand)) return cand;
                            }
                        }

                        // 最后 UninstallString 所在目录
                        string? uninst = appKey.GetValue("UninstallString")?.ToString();
                        string parsedUninst = CleanRegExePath(uninst);
                        if (!string.IsNullOrEmpty(parsedUninst))
                        {
                            string? dir = Path.GetDirectoryName(parsedUninst);
                            if (!string.IsNullOrEmpty(dir) && Directory.Exists(dir))
                            {
                                foreach (string fn in exeFileNames)
                                {
                                    string cand = Path.Combine(dir, fn);
                                    if (File.Exists(cand)) return cand;
                                }
                            }
                        }
                    }
                    catch { }
                }
            }
            catch { }
        }
        return "";
    }

    private static string CleanRegExePath(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return "";
        string s = raw.Trim();
        if (s.StartsWith("\""))
        {
            int end = s.IndexOf('"', 1);
            if (end > 1) s = s.Substring(1, end - 1);
        }
        else
        {
            int comma = s.IndexOf(',');
            if (comma > 0) s = s.Substring(0, comma);
            int exeIdx = s.IndexOf(".exe", StringComparison.OrdinalIgnoreCase);
            if (exeIdx > 0) s = s.Substring(0, exeIdx + 4);
        }
        return s.Trim();
    }

    private static string FindExeFromShortcuts(string[] shortcutNames)
    {
        string[] roots =
        {
            Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
            Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), @"Microsoft\Windows\Start Menu\Programs"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), @"Microsoft\Windows\Start Menu\Programs")
        };

        var wanted = new HashSet<string>(shortcutNames, StringComparer.OrdinalIgnoreCase);
        foreach (string dir in roots)
        {
            if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) continue;
            try
            {
                foreach (string lnk in Directory.EnumerateFiles(dir, "*.lnk", SearchOption.AllDirectories))
                {
                    if (!wanted.Contains(Path.GetFileName(lnk))) continue;
                    string target = ResolveShortcutTarget(lnk);
                    if (!string.IsNullOrEmpty(target) && File.Exists(target)) return target;
                }
            }
            catch { }
        }
        return "";
    }

    private static string[] ReadDshDesktopInstallHints(string dshHome)
    {
        var list = new List<string>();
        try
        {
            string f = Path.Combine(dshHome, "dsh-purge", "desktop-install.txt");
            if (File.Exists(f))
            {
                string dir = File.ReadAllText(f).Trim().Replace('/', '\\');
                if (!string.IsNullOrEmpty(dir))
                    list.Add(Path.Combine(dir, "DeepSeek Harness.exe"));
            }
        }
        catch { }
        return list.ToArray();
    }

    private static string ResolveShortcutTarget(string lnkPath)
    {
        try
        {
            var psi = new ProcessStartInfo("powershell.exe",
                $"-NoProfile -NonInteractive -Command \"(New-Object -ComObject WScript.Shell).CreateShortcut('{lnkPath.Replace("'", "''")}').TargetPath\"")
            {
                CreateNoWindow = true,
                UseShellExecute = false,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };
            using var p = Process.Start(psi);
            if (p == null) return "";
            string output = p.StandardOutput.ReadToEnd().Trim();
            p.WaitForExit(3500);
            return output;
        }
        catch { return ""; }
    }
}
