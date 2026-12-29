using System.Diagnostics;
using System.IO.Compression;
using System.Text;
using System.Web.Script.Serialization;

namespace AgentCompatHub;

/// <summary>
/// 读取追加在 EXE 尾部的自包含载荷包（魔数 ACHUB001 + 8 字节长度，兼容 Authenticode 数字签名），
/// 并智能定位独立 tools/ 目录或系统中的 Node / Python 运行时。
/// </summary>
internal sealed class PayloadStore : IDisposable
{
    private const string MagicZip = "ACHUB001";
    private const string MagicLzma = "ACHUB002";
    private const string MagicLzmaWb = "ACHUB2WB";
    private const int TrailerSize = 16;

    private readonly string _exePath;
    private readonly long _payloadStart;
    private readonly long _payloadLen;
    private readonly bool _isLzma;
    private readonly string _edition;
    private readonly string _cacheSig;
    private readonly object _archiveLock = new();
    private ZipArchive? _archive;
    private FileStream? _sliceFile;
    private Dictionary<string, string>? _meta;

    public string ExeDir { get; }
    public string ToolsDir => Path.Combine(ExeDir, "tools");
    public string PersistRoot { get; }

    public string WbCoreDir => Path.Combine(PersistRoot, "wb-core");
    public string AgyCoreDir => Path.Combine(PersistRoot, "agy-core");
    public string AgyZhDir => Path.Combine(PersistRoot, "agy-zh");
    public string DoubaoCoreDir => Path.Combine(PersistRoot, "doubao-core");
    public string DshOfflineScript => Path.Combine(PersistRoot, "dsh-core", "apply-offline.mjs");
    public string BuildId => _cacheSig;

    public string NodeExePath => ResolveNodeExe().Path;
    public string PythonExePath => ResolvePythonExe().Path;

    private PayloadStore(string exePath, string exeDir, long payloadStart, long payloadLen, bool isLzma, string edition, string cacheSig)
    {
        _exePath = exePath;
        ExeDir = exeDir;
        _payloadStart = payloadStart;
        _payloadLen = payloadLen;
        _isLzma = isLzma;
        _edition = edition;
        _cacheSig = cacheSig;
        PersistRoot = ResolveWritablePersistRoot(exeDir);
    }

    private static string ResolveWritablePersistRoot(string exeDir)
    {
        string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        string[] candidates =
        {
            Path.Combine(localAppData, "AgentCompatHub"),
            Path.Combine(exeDir, ".lingjie-data"),
            Path.Combine(Path.GetTempPath(), "LingJieHub")
        };

        foreach (string dir in candidates)
        {
            if (IsDirectoryWritable(dir)) return dir;
        }
        return candidates[0];
    }

    private static bool IsDirectoryWritable(string root)
    {
        try
        {
            Directory.CreateDirectory(root);
            string probeDir = Path.Combine(root, ".write-probe");
            Directory.CreateDirectory(probeDir);
            string probeFile = Path.Combine(probeDir, "ok.tmp");
            File.WriteAllText(probeFile, "1", Encoding.UTF8);
            File.Delete(probeFile);
            Directory.Delete(probeDir, false);
            return true;
        }
        catch
        {
            return false;
        }
    }

    public static bool TryOpen(string exePath, out PayloadStore? store, out string error)
    {
        store = null;
        error = string.Empty;
        try
        {
            var fi = new FileInfo(exePath);
            using var fs = new FileStream(exePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
            if (fs.Length <= TrailerSize)
            {
                error = "当前可执行文件尚未附加集成载荷数据。";
                return false;
            }

            // 兼容 Authenticode 数字签名（签名块追加在文件末尾），逆向扫描末尾 256 KB 定位魔数
            int scanSize = (int)Math.Min(fs.Length, 256 * 1024);
            long scanStart = fs.Length - scanSize;
            fs.Seek(scanStart, SeekOrigin.Begin);
            byte[] tailBuf = new byte[scanSize];
            ReadExact(fs, tailBuf, scanSize);

            byte[] magicWbBytes = Encoding.ASCII.GetBytes(MagicLzmaWb);
            byte[] magicLzmaBytes = Encoding.ASCII.GetBytes(MagicLzma);
            byte[] magicZipBytes = Encoding.ASCII.GetBytes(MagicZip);
            int hitIdx = -1;
            bool isLzma = false;
            string edition = "all";
            for (int i = tailBuf.Length - TrailerSize; i >= 0; i--)
            {
                if (MatchAt(tailBuf, i, magicWbBytes)) { hitIdx = i; isLzma = true; edition = "wb"; break; }
                if (MatchAt(tailBuf, i, magicLzmaBytes)) { hitIdx = i; isLzma = true; edition = "all"; break; }
                if (MatchAt(tailBuf, i, magicZipBytes)) { hitIdx = i; isLzma = false; edition = "all"; break; }
            }

            if (hitIdx < 0)
            {
                error = "未检测到有效的集成载荷标记（ACHUB002/ACHUB2WB/ACHUB001）。";
                return false;
            }

            long trailerOffset = scanStart + hitIdx;
            long payloadLen = BitConverter.ToInt64(tailBuf, hitIdx + 8);
            long payloadStart = trailerOffset - payloadLen;
            if (payloadLen <= 0 || payloadStart <= 0)
            {
                error = "集成载荷长度异常，文件可能已损坏。";
                return false;
            }

            // 启动零解压：仅记录偏移并生成稳定缓存签名，真正释放文件时才按需解压并缓存
            string cacheSig = $"{edition}-{payloadLen}-{fi.LastWriteTimeUtc.Ticks:x}";
            string exeDir = Path.GetDirectoryName(Path.GetFullPath(exePath)) ?? Environment.CurrentDirectory;
            store = new PayloadStore(Path.GetFullPath(exePath), exeDir, payloadStart, payloadLen, isLzma, edition, cacheSig);
            return true;
        }
        catch (Exception ex)
        {
            error = ex.Message;
            return false;
        }
    }

    private static bool MatchAt(byte[] buf, int offset, byte[] pat)
    {
        for (int j = 0; j < pat.Length; j++)
        {
            if (buf[offset + j] != pat[j]) return false;
        }
        return true;
    }

    private ZipArchive EnsureArchiveLoaded()
    {
        lock (_archiveLock)
        {
            if (_archive != null) return _archive;

            string cacheDir = Path.Combine(PersistRoot, "cache");
            Directory.CreateDirectory(cacheDir);
            string cacheZip = Path.Combine(cacheDir, $"payload-{_cacheSig}.zip");

            if (!File.Exists(cacheZip) || new FileInfo(cacheZip).Length < 256)
            {
                // 清理旧版本缓存，避免残留占用磁盘
                try
                {
                    foreach (string old in Directory.EnumerateFiles(cacheDir, "payload-*.zip"))
                    {
                        if (!string.Equals(old, cacheZip, StringComparison.OrdinalIgnoreCase))
                        {
                            try { File.Delete(old); } catch { }
                        }
                    }
                }
                catch { }

                string tmpZip = cacheZip + ".tmp";
                using (var fs = new FileStream(_exePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                {
                    fs.Seek(_payloadStart, SeekOrigin.Begin);
                    if (_isLzma)
                    {
                        byte[] lzmaBuf = new byte[_payloadLen];
                        ReadExact(fs, lzmaBuf, (int)_payloadLen);
                        using var ms = new MemoryStream(lzmaBuf, false);
                        byte[] props = new byte[5];
                        ReadExact(ms, props, 5);
                        byte[] sizeBytes = new byte[8];
                        ReadExact(ms, sizeBytes, 8);
                        long outSize = BitConverter.ToInt64(sizeBytes, 0);
                        var decoder = new SevenZip.Compression.LZMA.Decoder();
                        decoder.SetDecoderProperties(props);
                        using var outFs = new FileStream(tmpZip, FileMode.Create, FileAccess.Write, FileShare.None, 1 << 20);
                        decoder.Code(ms, outFs, _payloadLen - 13, outSize, null);
                    }
                    else
                    {
                        using var outFs = new FileStream(tmpZip, FileMode.Create, FileAccess.Write, FileShare.None, 1 << 20);
                        byte[] buf = new byte[1 << 20];
                        long remain = _payloadLen;
                        while (remain > 0)
                        {
                            int n = fs.Read(buf, 0, (int)Math.Min(buf.Length, remain));
                            if (n <= 0) break;
                            outFs.Write(buf, 0, n);
                            remain -= n;
                        }
                    }
                }
                if (File.Exists(cacheZip)) File.Delete(cacheZip);
                File.Move(tmpZip, cacheZip);
            }

            _sliceFile = new FileStream(cacheZip, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
            _archive = new ZipArchive(_sliceFile, ZipArchiveMode.Read);
            _meta = ReadMetaDict(_archive);
            return _archive;
        }
    }

    private static void ReadExact(Stream s, byte[] buf, int count)
    {
        int total = 0;
        while (total < count)
        {
            int n = s.Read(buf, total, count - total);
            if (n <= 0) throw new EndOfStreamException();
            total += n;
        }
    }

    private static Dictionary<string, string> ReadMetaDict(ZipArchive zip)
    {
        var dict = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var entry = zip.GetEntry("meta.json");
        if (entry == null) return dict;
        using var sr = new StreamReader(entry.Open(), Encoding.UTF8);
        var js = new JavaScriptSerializer();
        if (js.DeserializeObject(sr.ReadToEnd()) is Dictionary<string, object> obj)
        {
            foreach (var kv in obj)
            {
                dict[kv.Key] = kv.Value?.ToString() ?? "";
            }
        }
        return dict;
    }

    public string ReadMeta(string key)
    {
        if (string.Equals(key, "edition", StringComparison.OrdinalIgnoreCase)) return _edition;
        if (string.Equals(key, "buildId", StringComparison.OrdinalIgnoreCase)) return _cacheSig;
        if (_meta == null) EnsureArchiveLoaded();
        return _meta != null && _meta.TryGetValue(key, out string? v) ? v : string.Empty;
    }

    public Stream? OpenEntry(string name) => EnsureArchiveLoaded().GetEntry(name)?.Open();

    // ── 六项依赖与工具智能定位（tools/ → 客户端自带 → 本地缓存 → 系统 PATH） ──

    public (bool Found, string Path, string Source) ResolveNodeExe()
    {
        string inTools = System.IO.Path.Combine(ToolsDir, "node", "node.exe");
        if (File.Exists(inTools)) return (true, inTools, "tools 文件夹");

        // 复用 DSH 安装目录或数据目录自带 Node
        string dshNode = FindDshBundledExe("node", "node.exe");
        if (!string.IsNullOrEmpty(dshNode)) return (true, dshNode, "DSH 自带");

        // 复用 WorkBuddy 客户端自带 Node
        string wbNode = FindWorkBuddyBundledExe("node", "node.exe");
        if (!string.IsNullOrEmpty(wbNode)) return (true, wbNode, "WB 自带");

        string inPersist = System.IO.Path.Combine(PersistRoot, "runtime", "node", "node.exe");
        if (File.Exists(inPersist)) return (true, inPersist, "本地缓存");

        string? fromPath = FindInSystemPath("node.exe");
        if (!string.IsNullOrEmpty(fromPath)) return (true, fromPath, "系统 PATH");

        return (false, "", "未安装");
    }

    public (bool Found, string Path, string Source) ResolvePythonExe()
    {
        string inTools = System.IO.Path.Combine(ToolsDir, "python", "python.exe");
        if (File.Exists(inTools)) return (true, inTools, "tools 文件夹");

        // 复用 DSH 安装目录或数据目录自带 Python
        string dshPy = FindDshBundledExe("python", "python.exe");
        if (!string.IsNullOrEmpty(dshPy)) return (true, dshPy, "DSH 自带");

        // 复用 WorkBuddy 客户端自带 Python
        string wbPy = FindWorkBuddyBundledExe("python", "python.exe");
        if (!string.IsNullOrEmpty(wbPy)) return (true, wbPy, "WB 自带");

        string inPersist = System.IO.Path.Combine(PersistRoot, "runtime", "python", "python.exe");
        if (File.Exists(inPersist)) return (true, inPersist, "本地缓存");

        string? fromPath = FindInSystemPath("python.exe");
        if (!string.IsNullOrEmpty(fromPath) && fromPath!.IndexOf("WindowsApps", StringComparison.OrdinalIgnoreCase) < 0)
            return (true, fromPath, "系统 PATH");

        return (false, "", "未安装");
    }

    public (bool Found, string Path, string Source) ResolveJavaExe()
    {
        string inTools = System.IO.Path.Combine(ToolsDir, "jdk", "bin", "java.exe");
        if (File.Exists(inTools)) return (true, inTools, "tools 文件夹");

        string? javaHome = Environment.GetEnvironmentVariable("JAVA_HOME");
        if (!string.IsNullOrWhiteSpace(javaHome))
        {
            string cand = System.IO.Path.Combine(javaHome.Trim(), "bin", "java.exe");
            if (File.Exists(cand)) return (true, cand, "JAVA_HOME");
        }

        string? fromPath = FindInSystemPath("java.exe");
        if (!string.IsNullOrEmpty(fromPath)) return (true, fromPath, "系统 PATH");

        string[] roots = { @"C:\Program Files\Java", @"C:\Program Files\Eclipse Adoptium", @"D:\Tools\Reverse\jdk" };
        foreach (string r in roots)
        {
            if (!Directory.Exists(r)) continue;
            try
            {
                string? hit = Directory.EnumerateFiles(r, "java.exe", SearchOption.AllDirectories).FirstOrDefault();
                if (!string.IsNullOrEmpty(hit)) return (true, hit, "本机 JDK");
            }
            catch { }
        }
        return (false, "", "未安装");
    }

    public (bool Found, string Path, string Source) ResolveReaEngine()
    {
        string[] roots =
        {
            System.IO.Path.Combine(ToolsDir, "engines"),
            @"D:\DSH依赖\engines",
            System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".rea")
        };
        foreach (string r in roots)
        {
            if (!Directory.Exists(r)) continue;
            if (Directory.EnumerateDirectories(r, "rea-agents*").Any() || File.Exists(System.IO.Path.Combine(r, "package.json")))
                return (true, r, r.StartsWith(ToolsDir, StringComparison.OrdinalIgnoreCase) ? "tools 文件夹" : "本机引擎目录");
        }
        return (false, "", "未安装");
    }

    public (bool Found, string Path, string Source) ResolveMobileTools()
    {
        return ProbeToolSuite(
            new[] { ("adb", "adb.exe"), ("jadx", "jadx.bat"), ("apktool", "apktool.jar") },
            new[] { "adb.cmd", "jadx.cmd", "apktool.cmd", "aapt2.cmd" });
    }

    public (bool Found, string Path, string Source) ResolveNativeTools()
    {
        return ProbeToolSuite(
            new[] { ("r2", "radare2.exe"), ("die", "diec.exe"), ("x64dbg", "x64dbg.exe"), ("dnSpyEx", "dnSpy.exe") },
            new[] { "r2.cmd", "die.cmd", "x64dbg.cmd", "ghidra.cmd", "dnspy.cmd" });
    }

    private (bool Found, string Path, string Source) ProbeToolSuite((string Name, string File)[] targets, string[] binCmds)
    {
        string[] roots =
        {
            System.IO.Path.Combine(ToolsDir, "ext"),
            System.IO.Path.Combine(ToolsDir, "Reverse"),
            @"D:\Tools\Reverse"
        };

        foreach (string r in roots)
        {
            if (!Directory.Exists(r)) continue;
            string binDir = System.IO.Path.Combine(r, "bin");
            int hits = 0;
            if (Directory.Exists(binDir))
            {
                hits = binCmds.Count(c => File.Exists(System.IO.Path.Combine(binDir, c)));
            }
            if (hits == 0)
            {
                foreach (var (_, fn) in targets)
                {
                    try
                    {
                        if (Directory.EnumerateFiles(r, fn, SearchOption.AllDirectories).Any()) hits++;
                    }
                    catch { }
                }
            }
            if (hits > 0)
            {
                string src = r.StartsWith(ToolsDir, StringComparison.OrdinalIgnoreCase) ? "tools 文件夹" : r;
                return (true, Directory.Exists(binDir) ? binDir : r, $"{src} ({hits}项)");
            }
        }

        int pathHits = targets.Count(t => !string.IsNullOrEmpty(FindInSystemPath(t.File)));
        if (pathHits > 0) return (true, "PATH", $"系统 PATH ({pathHits}项)");
        return (false, "", "未安装");
    }

    private static string FindDshBundledExe(string subFolder, string exeName)
    {
        try
        {
            var host = HostLocator.LocateDsh();
            var candidates = new List<string>();
            if (!string.IsNullOrEmpty(host.InstallDir))
                candidates.Add(System.IO.Path.Combine(host.InstallDir, "resources", "runtime", "primary-runtime", "dependencies", subFolder, exeName));
            if (!string.IsNullOrEmpty(host.DataDir))
                candidates.Add(System.IO.Path.Combine(host.DataDir, "dsh-runtimes", "dsh-primary-runtime", "dependencies", subFolder, exeName));

            string userDsh = System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".dsh", "dsh-runtimes", "dsh-primary-runtime", "dependencies", subFolder, exeName);
            candidates.Add(userDsh);

            foreach (string c in candidates)
            {
                if (File.Exists(c)) return c;
            }
        }
        catch { }
        return "";
    }

    private static string FindWorkBuddyBundledExe(string subFolder, string exeName)
    {
        try
        {
            string user = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            foreach (string rootName in new[] { ".workbuddy", ".workbuddy-ai" })
            {
                string verDir = System.IO.Path.Combine(user, rootName, "binaries", subFolder, "versions");
                if (!Directory.Exists(verDir)) continue;
                foreach (string d in Directory.EnumerateDirectories(verDir).OrderByDescending(x => x))
                {
                    string cand = System.IO.Path.Combine(d, exeName);
                    if (File.Exists(cand)) return cand;
                }
            }
        }
        catch { }
        return "";
    }

    private static string? FindInSystemPath(string fileName)
    {
        string? envPath = Environment.GetEnvironmentVariable("Path");
        if (string.IsNullOrEmpty(envPath)) return null;
        foreach (string dir in envPath.Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries))
        {
            try
            {
                string cand = System.IO.Path.Combine(dir.Trim(), fileName);
                if (File.Exists(cand)) return cand;
            }
            catch { }
        }
        return null;
    }

    public bool EnsureNodeRuntime(Action<string> log)
    {
        var r = ResolveNodeExe();
        if (r.Found) return true;
        log("[依赖] 未找到 Node.js，请先在「依赖环境」页勾选安装 Node，或把 tools 文件夹放到零界.exe 同目录。");
        return false;
    }

    public bool EnsurePythonRuntime(Action<string> log)
    {
        var r = ResolvePythonExe();
        if (r.Found) return true;
        log("[依赖] 未找到 Python，请先在「依赖环境」页勾选安装 Python，或把 tools 文件夹放到零界.exe 同目录。");
        return false;
    }

    public void EnsureWbCore(Action<string> log)
    {
        string stampFile = System.IO.Path.Combine(WbCoreDir, ".stamp");
        string script = System.IO.Path.Combine(WbCoreDir, "wb_patcher.py");
        if (File.Exists(script) && File.Exists(stampFile) && File.ReadAllText(stampFile).Trim() == BuildId) return;
        log("首次运行，正在初始化 WorkBuddy 核心模块...");
        ExtractTree("wb-core/", WbCoreDir);
        File.WriteAllText(stampFile, BuildId, Encoding.UTF8);
    }

    public void EnsureDoubaoCore(Action<string> log)
    {
        string stampFile = System.IO.Path.Combine(DoubaoCoreDir, ".stamp");
        string script = System.IO.Path.Combine(DoubaoCoreDir, "doubao_tool.py");
        if (File.Exists(script) && File.Exists(stampFile) && File.ReadAllText(stampFile).Trim() == BuildId) return;
        log("首次运行，正在初始化豆包桌面端双模式内核...");
        ExtractTree("doubao-core/", DoubaoCoreDir);
        File.WriteAllText(stampFile, BuildId, Encoding.UTF8);
    }

    public void EnsureAgyCore(Action<string> log)
    {
        string stampFile = System.IO.Path.Combine(AgyCoreDir, ".stamp");
        string cli = System.IO.Path.Combine(AgyCoreDir, "bin", "agarmor.mjs");
        if (File.Exists(cli) && File.Exists(stampFile) && File.ReadAllText(stampFile).Trim() == BuildId) return;
        log("首次运行，正在初始化 Antigravity 核心引擎...");
        ExtractTree("agy-core/", AgyCoreDir);
        File.WriteAllText(stampFile, BuildId, Encoding.UTF8);
    }

    public void EnsureAgyZhCore(Action<string> log)
    {
        string stampFile = System.IO.Path.Combine(AgyZhDir, ".stamp");
        string cli = System.IO.Path.Combine(AgyZhDir, "cli.mjs");
        if (File.Exists(cli) && File.Exists(stampFile) && File.ReadAllText(stampFile).Trim() == BuildId) return;
        log("首次运行，正在初始化 Antigravity 全界面中文模块...");
        ExtractTree("agy-zh/", AgyZhDir);
        File.WriteAllText(stampFile, BuildId, Encoding.UTF8);
    }

    public void EnsureDshHelper()
    {
        string dir = System.IO.Path.Combine(PersistRoot, "dsh-core");
        string stampFile = System.IO.Path.Combine(dir, ".stamp");
        if (File.Exists(DshOfflineScript) && File.Exists(stampFile) && File.ReadAllText(stampFile).Trim() == BuildId) return;
        ExtractTree("dsh-core/", dir);
        File.WriteAllText(stampFile, BuildId, Encoding.UTF8);
    }

    public (int Files, int Backups) ExtractTree(
        string prefix,
        string targetRoot,
        string? backupDir = null,
        string? backupSubdir = null)
    {
        Directory.CreateDirectory(targetRoot);
        string norm = prefix.EndsWith("/") ? prefix : prefix + "/";
        int files = 0;
        int backups = 0;

        var archive = EnsureArchiveLoaded();
        foreach (var entry in archive.Entries)
        {
            if (!entry.FullName.StartsWith(norm, StringComparison.Ordinal)) continue;
            string rel = entry.FullName.Substring(norm.Length);
            if (rel.Length == 0 || entry.FullName.EndsWith("/")) continue;

            string dest = System.IO.Path.Combine(targetRoot, rel.Replace('/', System.IO.Path.DirectorySeparatorChar));
            Directory.CreateDirectory(System.IO.Path.GetDirectoryName(dest)!);

            if (backupDir != null && File.Exists(dest))
            {
                long existingLen = new FileInfo(dest).Length;
                if (existingLen != entry.Length)
                {
                    string relToRoot = dest.StartsWith(targetRoot, StringComparison.OrdinalIgnoreCase)
                        ? dest.Substring(targetRoot.Length).TrimStart('\\', '/')
                        : System.IO.Path.GetFileName(dest);
                    string bk = System.IO.Path.Combine(backupDir, backupSubdir ?? "", relToRoot);
                    Directory.CreateDirectory(System.IO.Path.GetDirectoryName(bk)!);
                    File.Copy(dest, bk, true);
                    backups++;
                }
            }

            try
            {
                if (File.Exists(dest))
                {
                    try { File.SetAttributes(dest, FileAttributes.Normal); } catch { }
                }
                entry.ExtractToFile(dest, true);
                files++;
            }
            catch (IOException) when (dest.EndsWith(".log", StringComparison.OrdinalIgnoreCase))
            {
                // 日志文件被旧后台进程占用时安全跳过，避免中断升级
            }
            catch (UnauthorizedAccessException ex)
            {
                throw new UnauthorizedAccessException(
                    $"写入目录受阻（{dest}）：请点击左下角「以管理员重启（提权）」后重试；若仍报错，请检查杀毒软件/Windows Defender 是否拦截了 {targetRoot}。", ex);
            }
        }

        return (files, backups);
    }

    public void Dispose()
    {
        try { _archive?.Dispose(); } catch { }
        try { _sliceFile?.Dispose(); } catch { }
    }
}
