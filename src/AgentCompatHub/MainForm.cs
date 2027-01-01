using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace AgentCompatHub;

/// <summary>
/// 零界 v1.0 · 无边框暗色左右分栏工作台
/// - 左侧导航：DeepSeek Harness / WorkBuddy / Antigravity / 依赖环境与工具
/// - Antigravity 页：独立「地区限制兼容适配」+ 独立「全界面中文汉化（无损动态）」+ 【重启代理】
/// - 依赖环境与工具页：6 项清单（名称 / 应用于 / 状态与来源）、自动复用客户端自带运行时、一键安装、一键复制给 AI 安装命令、写入 PATH
/// </summary>
internal sealed class MainForm : Form
{
    [DllImport("user32.dll")]
    private static extern bool ReleaseCapture();
    [DllImport("user32.dll")]
    private static extern IntPtr SendMessage(IntPtr hWnd, int msg, int wParam, int lParam);

    private static readonly Color SidebarBg = Color.FromArgb(14, 14, 17);
    private static readonly Color MainBg = Color.FromArgb(20, 20, 24);
    private static readonly Color CardBg = Color.FromArgb(26, 26, 31);
    private static readonly Color BtnSubBg = Color.FromArgb(31, 31, 37);
    private static readonly Color BtnSubHover = Color.FromArgb(42, 42, 50);
    private static readonly Color BorderColor = Color.FromArgb(40, 40, 47);
    private static readonly Color LineColor = Color.FromArgb(34, 34, 40);
    private static readonly Color TextPrimary = Color.FromArgb(245, 245, 247);
    private static readonly Color TextSecondary = Color.FromArgb(162, 162, 172);
    private static readonly Color TextMuted = Color.FromArgb(112, 112, 122);
    private static readonly Color DotGreen = Color.FromArgb(34, 197, 94);
    private static readonly Color DotAmber = Color.FromArgb(245, 158, 11);
    private static readonly Color DotBlue = Color.FromArgb(56, 189, 248);

    private const string AppVersion = "v1.0.13";
    private const string GithubLatestApi = "https://api.github.com/repos/Wraithborn/lingjie-agent-hub/releases/latest";
    private const string GithubReleaseFallback = "https://github.com/Wraithborn/lingjie-agent-hub/releases/latest";

    private readonly PayloadStore _store;
    private readonly Integrators _integrators;
    private readonly string? _screenshotPath;

    private string _activeKey;
    private readonly bool _wbOnly;
    private bool _busy;
    private readonly Label _remoteNoticeLbl;
    private readonly Button _updateBtn;
    private string _latestReleaseUrl = GithubReleaseFallback;

    private readonly Dictionary<string, NavWidgets> _navs = new();
    private readonly Dictionary<string, IntegrationResult> _lastResults = new();
    private readonly Dictionary<string, AgentHostInfo> _lastHosts = new();
    private readonly List<Button> _actionButtons = new();

    // 右侧共用标题
    private readonly Label _rTitle;
    private readonly Label _rDesc;

    // Agent 详情容器（DSH / WB / AGY）
    private readonly Panel _agentInfoBox;
    private readonly Label _rInstallVal;
    private readonly Label _rDataVal;
    private readonly Label _rStatusVal;
    private readonly Button _primaryBtn;
    private readonly Button _checkBtn;
    private readonly Button _pickDirBtn;
    private readonly Button _revertBtn;
    private readonly Button _restartProxyBtn;
    private readonly Button _launchBtn;

    // Antigravity 并排双独立卡：左=绕地区，右=全界面中文
    private readonly Panel _agyExtrasPanel;
    private readonly Label _regionStatusLbl;
    private readonly Label _zhStatusLbl;

    // Codex 双卡：左=双预设切换，右=GPT-6.3 热导入
    private readonly Panel _codexExtrasPanel;
    private readonly RadioButton _codexGeneralRadio;
    private readonly RadioButton _codexCyberRadio;
    private readonly Label _codexHotStatusLbl;

    // 豆包桌面端双卡：左=工作模式说明与偏好文本，右=普通对话 CDP 守护
    private readonly Panel _doubaoExtrasPanel;
    private readonly Label _doubaoGuardStatusLbl;

    // 依赖环境与工具页容器（6 项表格 + 4 按钮 + AI 命令实时预览）
    private readonly Panel _depsPanel;
    private readonly Dictionary<string, DepRowWidgets> _depRows = new();
    private readonly TextBox _aiCmdPreviewBox;

    // 底部日志与状态栏
    private readonly Label _logTitleLbl;
    private readonly Panel _logWrap;
    private readonly TextBox _logBox;
    private readonly ProgressBar _progress;
    private readonly Label _footerStatus;

    private sealed record NavWidgets(Panel Container, Panel Dot, Label Title, Label Sub);
    private sealed record DepRowWidgets(CheckBox Check, Label StatusLabel);

    public MainForm(PayloadStore store, string? screenshotPath = null, string initialTab = "dsh")
    {
        _store = store;
        _integrators = new Integrators(store);
        _screenshotPath = screenshotPath;
        _wbOnly = string.Equals(store.ReadMeta("edition"), "wb", StringComparison.OrdinalIgnoreCase);
        _activeKey = _wbOnly && initialTab == "dsh" ? "wb" : initialTab;

        Text = _wbOnly ? "零界 · WorkBuddy 专版" : "零界 · 边界归零，直抵本质";
        FormBorderStyle = FormBorderStyle.None;
        ClientSize = new Size(960, 670);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = MainBg;
        ForeColor = TextPrimary;
        Font = new Font("Microsoft YaHei UI", 9.5f);
        DoubleBuffered = true;
        try { Icon = Icon.ExtractAssociatedIcon(Program.CurrentExePath); } catch { }

        Paint += (_, e) =>
        {
            using var p = new Pen(BorderColor, 1);
            e.Graphics.DrawRectangle(p, 0, 0, Width - 1, Height - 1);
        };

        // ── 左侧导航栏 ──────────────────────────────────────────────────────
        var sidebar = new Panel { Location = new Point(1, 1), Size = new Size(238, 668), BackColor = SidebarBg };
        sidebar.Paint += (_, e) =>
        {
            using var p = new Pen(BorderColor, 1);
            e.Graphics.DrawLine(p, sidebar.Width - 1, 0, sidebar.Width - 1, sidebar.Height);
        };
        BindDrag(sidebar);

        var brand = new Label
        {
            Text = "零界",
            Font = new Font("Microsoft YaHei UI", 14.5f, FontStyle.Bold),
            ForeColor = TextPrimary,
            AutoSize = true,
            Location = new Point(22, 18)
        };
        var copyProbeBtn = MakeAccentSubBtn("自检口令", 66, 26, new Point(78, 20));
        copyProbeBtn.Font = new Font("Microsoft YaHei UI", 8f, FontStyle.Bold);
        copyProbeBtn.Padding = new Padding(0);
        copyProbeBtn.Click += (_, _) => CopyUnifiedProbe();

        var changelogBtn = MakeSubBtn("更新日志", 66, 26, new Point(150, 20));
        changelogBtn.Font = new Font("Microsoft YaHei UI", 8f, FontStyle.Regular);
        changelogBtn.Padding = new Padding(0);
        changelogBtn.Click += (_, _) => ShowChangelogDialog();

        var brandSub = new Label
        {
            Text = $"边界归零，直抵本质  {AppVersion}",
            Font = new Font("Microsoft YaHei UI", 8.5f),
            ForeColor = TextMuted,
            AutoSize = true,
            Location = new Point(23, 47)
        };
        BindDrag(brand);
        BindDrag(brandSub);

        Panel sep;
        if (_wbOnly)
        {
            _navs["wb"] = CreateNavItem(sidebar, "wb", "WorkBuddy", 94);
            sep = new Panel { Location = new Point(22, 160), Size = new Size(194, 1), BackColor = BorderColor };
            _navs["deps"] = CreateNavItem(sidebar, "deps", "依赖环境与工具", 174);
        }
        else
        {
            _navs["dsh"] = CreateNavItem(sidebar, "dsh", "DeepSeek Harness", 80);
            _navs["wb"] = CreateNavItem(sidebar, "wb", "WorkBuddy", 128);
            _navs["agy"] = CreateNavItem(sidebar, "agy", "Antigravity", 176);
            _navs["codex"] = CreateNavItem(sidebar, "codex", "Codex CLI", 224);
            _navs["doubao"] = CreateNavItem(sidebar, "doubao", "豆包桌面端", 272);
            sep = new Panel { Location = new Point(22, 326), Size = new Size(194, 1), BackColor = BorderColor };
            _navs["deps"] = CreateNavItem(sidebar, "deps", "依赖环境与工具", 336);
        }

        _updateBtn = new Button
        {
            Text = "",
            Size = new Size(196, 28),
            Location = new Point(21, 396),
            FlatStyle = FlatStyle.Flat,
            BackColor = Color.FromArgb(16, 46, 32),
            ForeColor = DotGreen,
            Font = new Font("Microsoft YaHei UI", 8.5f, FontStyle.Bold),
            Cursor = Cursors.Hand,
            Visible = false,
            TabStop = false
        };
        _updateBtn.FlatAppearance.BorderColor = DotGreen;
        _updateBtn.FlatAppearance.BorderSize = 1;
        _updateBtn.FlatAppearance.MouseOverBackColor = Color.FromArgb(22, 66, 45);
        _updateBtn.Click += (_, _) =>
        {
            try { Process.Start(new ProcessStartInfo(_latestReleaseUrl) { UseShellExecute = true }); }
            catch { }
        };

        _remoteNoticeLbl = new Label
        {
            Text = "",
            Font = new Font("Microsoft YaHei UI", 9.5f, FontStyle.Bold),
            ForeColor = Color.FromArgb(255, 196, 46),
            BackColor = Color.Transparent,
            AutoSize = false,
            Size = new Size(226, 56),
            Location = new Point(6, 442),
            TextAlign = ContentAlignment.MiddleCenter
        };

        var refreshAllBtn = MakeSubBtn("刷新全部状态", 196, 30, new Point(21, 506));
        refreshAllBtn.Click += async (_, _) => await RefreshAllStatusesAsync();

        var exportLogBtn = MakeSubBtn("导出诊断日志", 196, 30, new Point(21, 542));
        exportLogBtn.Click += (_, _) => ExportDiagnosticLog();

        _actionButtons.AddRange(new[] { copyProbeBtn, refreshAllBtn, exportLogBtn });

        bool isAdmin = Integrators.IsAdministrator();
        var adminBtn = MakeSubBtn(isAdmin ? "当前权限：管理员" : "以管理员重启（提权）", 196, 30, new Point(21, 578));
        adminBtn.ForeColor = isAdmin ? DotGreen : DotAmber;
        adminBtn.Enabled = !isAdmin;
        adminBtn.Click += (_, _) => RestartAsAdmin();

        var footInfo = new Label
        {
            Text = "自动复用客户端自带运行时",
            Font = new Font("Microsoft YaHei UI", 8f),
            ForeColor = TextMuted,
            AutoSize = true,
            Location = new Point(23, 626)
        };

        sidebar.Controls.AddRange(new Control[] { brand, brandSub, sep, copyProbeBtn, changelogBtn, _updateBtn, _remoteNoticeLbl, refreshAllBtn, exportLogBtn, adminBtn, footInfo });

        // ── 右侧主工作区 ────────────────────────────────────────────────────
        var right = new Panel { Location = new Point(240, 1), Size = new Size(719, 668), BackColor = MainBg };
        BindDrag(right);

        var btnMin = MakeWinBtn("—", new Point(640, 10));
        btnMin.Click += (_, _) => WindowState = FormWindowState.Minimized;
        var btnCls = MakeWinBtn("×", new Point(676, 10));
        btnCls.Click += (_, _) => Close();

        _rTitle = new Label
        {
            Font = new Font("Microsoft YaHei UI", 16.5f, FontStyle.Bold),
            ForeColor = TextPrimary,
            AutoSize = true,
            Location = new Point(30, 22)
        };
        _rDesc = new Label
        {
            Font = new Font("Microsoft YaHei UI", 9f),
            ForeColor = TextSecondary,
            AutoSize = true,
            Location = new Point(31, 56)
        };
        BindDrag(_rTitle);
        BindDrag(_rDesc);

        // ── Agent 信息卡片 ──────────────────────────────────────────────────
        _agentInfoBox = new Panel { Location = new Point(30, 90), Size = new Size(658, 100), BackColor = CardBg };
        _agentInfoBox.Paint += (_, e) =>
        {
            using var p = new Pen(BorderColor, 1);
            e.Graphics.DrawRectangle(p, 0, 0, _agentInfoBox.Width - 1, _agentInfoBox.Height - 1);
        };
        _rInstallVal = new Label { Font = new Font("Consolas", 9f), ForeColor = TextPrimary, AutoSize = false, Size = new Size(540, 20), Location = new Point(96, 14) };
        _rDataVal = new Label { Font = new Font("Consolas", 8.5f), ForeColor = TextSecondary, AutoSize = false, Size = new Size(540, 20), Location = new Point(96, 41) };
        _rStatusVal = new Label { Font = new Font("Microsoft YaHei UI", 9f), ForeColor = DotAmber, AutoSize = false, Size = new Size(540, 22), Location = new Point(96, 67) };

        _agentInfoBox.Controls.AddRange(new Control[]
        {
            new Label { Text = "安装目录", Font = new Font("Microsoft YaHei UI", 8.5f), ForeColor = TextMuted, AutoSize = true, Location = new Point(16, 14) },
            new Label { Text = "数据目录", Font = new Font("Microsoft YaHei UI", 8.5f), ForeColor = TextMuted, AutoSize = true, Location = new Point(16, 41) },
            new Label { Text = "当前状态", Font = new Font("Microsoft YaHei UI", 8.5f), ForeColor = TextMuted, AutoSize = true, Location = new Point(16, 68) },
            _rInstallVal, _rDataVal, _rStatusVal
        });

        // 主按钮栏
        _primaryBtn = new Button
        {
            Location = new Point(30, 204),
            Size = new Size(216, 40),
            BackColor = Color.FromArgb(250, 250, 250),
            ForeColor = Color.FromArgb(10, 10, 12),
            FlatStyle = FlatStyle.Flat,
            Font = new Font("Microsoft YaHei UI", 9.5f, FontStyle.Bold),
            Cursor = Cursors.Hand
        };
        _primaryBtn.FlatAppearance.BorderSize = 0;
        _primaryBtn.FlatAppearance.MouseOverBackColor = Color.FromArgb(228, 228, 231);
        _primaryBtn.Click += async (_, _) => await RunActiveIntegrateAsync();

        _checkBtn = MakeSubBtn("校验状态", 80, 40, new Point(256, 204));
        _checkBtn.Click += async (_, _) => await RunActiveCheckAsync();

        _pickDirBtn = MakeSubBtn("选目录", 74, 40, new Point(344, 204));
        _pickDirBtn.Click += async (_, _) => await PickActiveDirectoryAsync();

        _revertBtn = MakeSubBtn("还原", 68, 40, new Point(426, 204));
        _revertBtn.Click += async (_, _) => await RunActiveRevertAsync();

        _restartProxyBtn = MakeSubBtn("重启代理", 84, 40, new Point(502, 204));
        _restartProxyBtn.Visible = false;
        _restartProxyBtn.Click += async (_, _) => await RunActionAsync("重启 AGY 本地代理", () => _integrators.RestartAntigravityProxy(AppendLog), "agy");

        _launchBtn = MakeSubBtn("打开程序", 94, 40, new Point(594, 204));
        _launchBtn.Click += (_, _) => LaunchActiveExe();

        _actionButtons.AddRange(new[] { _primaryBtn, _checkBtn, _pickDirBtn, _revertBtn, _restartProxyBtn, _launchBtn });

        // ── Antigravity 双独立功能区 ────────────────────────────────────────
        _agyExtrasPanel = new Panel { Location = new Point(30, 258), Size = new Size(658, 114), BackColor = MainBg, Visible = false };

        var regCard = new Panel { Location = new Point(0, 0), Size = new Size(323, 114), BackColor = CardBg };
        regCard.Paint += (_, e) => { using var p = new Pen(BorderColor, 1); e.Graphics.DrawRectangle(p, 0, 0, regCard.Width - 1, regCard.Height - 1); };
        var regTitle = new Label { Text = "地区限制兼容适配（独立）", Font = new Font("Microsoft YaHei UI", 9.5f, FontStyle.Bold), ForeColor = TextPrimary, AutoSize = true, Location = new Point(14, 12) };
        _regionStatusLbl = new Label { Text = "专属代理分流与防环路，不捆绑集成。", Font = new Font("Microsoft YaHei UI", 8f), ForeColor = TextSecondary, AutoSize = false, Size = new Size(295, 32), Location = new Point(14, 36) };
        var bRegGo = MakeAccentSubBtn("一键绕地区", 104, 30, new Point(14, 72));
        bRegGo.Click += async (_, _) => await RunExtraAsync("Antigravity 一键绕地区", () => _integrators.BypassAntigravityRegion(AppendLog), _regionStatusLbl);
        var bRegChk = MakeSubBtn("测地区", 86, 30, new Point(126, 72));
        bRegChk.Click += async (_, _) => await RunExtraAsync("检测出口地区", () => _integrators.CheckAntigravityRegion(AppendLog), _regionStatusLbl);
        var bRegRev = MakeSubBtn("还原", 88, 30, new Point(220, 72));
        bRegRev.Click += async (_, _) => await RunExtraAsync("还原地区配置", () => _integrators.RevertAntigravityRegion(AppendLog), _regionStatusLbl);
        regCard.Controls.AddRange(new Control[] { regTitle, _regionStatusLbl, bRegGo, bRegChk, bRegRev });

        var zhCard = new Panel { Location = new Point(335, 0), Size = new Size(323, 114), BackColor = CardBg };
        zhCard.Paint += (_, e) => { using var p = new Pen(BorderColor, 1); e.Graphics.DrawRectangle(p, 0, 0, zhCard.Width - 1, zhCard.Height - 1); };
        var zhTitle = new Label { Text = "全界面中文汉化（独立无损）", Font = new Font("Microsoft YaHei UI", 9.5f, FontStyle.Bold), ForeColor = TextPrimary, AutoSize = true, Location = new Point(14, 12) };
        _zhStatusLbl = new Label { Text = "动态挂载 2950+ 简体中文词条，不改 app.asar。", Font = new Font("Microsoft YaHei UI", 8f), ForeColor = TextSecondary, AutoSize = false, Size = new Size(295, 32), Location = new Point(14, 36) };
        var bZhGo = MakeAccentSubBtn("一键全界面中文", 122, 30, new Point(14, 72));
        bZhGo.Click += async (_, _) => await RunExtraAsync("Antigravity 一键全界面中文", () => _integrators.EnableAntigravityZh(AppendLog), _zhStatusLbl);
        var bZhChk = MakeSubBtn("状态", 74, 30, new Point(144, 72));
        bZhChk.Click += async (_, _) => await RunExtraAsync("检测全界面中文状态", () => _integrators.CheckAntigravityZh(AppendLog), _zhStatusLbl);
        var bZhRev = MakeSubBtn("还原英文", 82, 30, new Point(226, 72));
        bZhRev.Click += async (_, _) => await RunExtraAsync("还原原版界面", () => _integrators.DisableAntigravityZh(AppendLog), _zhStatusLbl);
        zhCard.Controls.AddRange(new Control[] { zhTitle, _zhStatusLbl, bZhGo, bZhChk, bZhRev });

        _agyExtrasPanel.Controls.AddRange(new Control[] { regCard, zhCard });
        _actionButtons.AddRange(new[] { bRegGo, bRegChk, bRegRev, bZhGo, bZhChk, bZhRev });

        // ── Codex 专属双卡（左：选模式，右：可选自定义导入） ──
        _codexExtrasPanel = new Panel { Location = new Point(30, 258), Size = new Size(658, 114), BackColor = MainBg, Visible = false };

        var cxPresetCard = new Panel { Location = new Point(0, 0), Size = new Size(340, 114), BackColor = CardBg };
        cxPresetCard.Paint += (_, e) => { using var p = new Pen(BorderColor, 1); e.Graphics.DrawRectangle(p, 0, 0, cxPresetCard.Width - 1, cxPresetCard.Height - 1); };
        var cxPresetTitle = new Label { Text = "选一套模式（已内置最新 GPT-6.3 内核）", Font = new Font("Microsoft YaHei UI", 9.0f, FontStyle.Bold), ForeColor = TextPrimary, AutoSize = true, Location = new Point(14, 12) };
        _codexGeneralRadio = new RadioButton { Text = "通用全能版 — 日常开发/写作/问答（推荐）", Checked = true, ForeColor = TextPrimary, BackColor = CardBg, Font = new Font("Microsoft YaHei UI", 8.3f), AutoSize = true, Location = new Point(14, 42) };
        _codexCyberRadio = new RadioButton { Text = "安全逆向版 — 叠加逆向/补丁/CTF 模板", Checked = false, ForeColor = TextPrimary, BackColor = CardBg, Font = new Font("Microsoft YaHei UI", 8.3f), AutoSize = true, Location = new Point(14, 72) };
        cxPresetCard.Controls.AddRange(new Control[] { cxPresetTitle, _codexGeneralRadio, _codexCyberRadio });

        var cxHotCard = new Panel { Location = new Point(352, 0), Size = new Size(306, 114), BackColor = CardBg };
        cxHotCard.Paint += (_, e) => { using var p = new Pen(BorderColor, 1); e.Graphics.DrawRectangle(p, 0, 0, cxHotCard.Width - 1, cxHotCard.Height - 1); };
        var cxHotTitle = new Label { Text = "高级：导入自定义规则（可选）", Font = new Font("Microsoft YaHei UI", 9.0f, FontStyle.Bold), ForeColor = TextPrimary, AutoSize = true, Location = new Point(14, 12) };
        _codexHotStatusLbl = new Label { Text = "一般不用管，选好左边模式点「一键集成」即可。", Font = new Font("Microsoft YaHei UI", 8f), ForeColor = TextSecondary, AutoSize = false, Size = new Size(278, 32), Location = new Point(14, 36) };
        var bCxImport = MakeAccentSubBtn("导入自定义 .md", 136, 30, new Point(14, 72));
        bCxImport.Click += async (_, _) => await ImportCodexCustomPromptAsync();
        var bCxOpen = MakeSubBtn("打开配置目录", 116, 30, new Point(158, 72));
        bCxOpen.Click += (_, _) => OpenCodexDir();
        cxHotCard.Controls.AddRange(new Control[] { cxHotTitle, _codexHotStatusLbl, bCxImport, bCxOpen });

        _codexExtrasPanel.Controls.AddRange(new Control[] { cxPresetCard, cxHotCard });
        _actionButtons.AddRange(new[] { bCxImport, bCxOpen });

        // ── 豆包桌面端双卡（左：免守护日常用法，右：可选强力加固） ──
        _doubaoExtrasPanel = new Panel { Location = new Point(30, 258), Size = new Size(658, 114), BackColor = MainBg, Visible = false };

        var dbWorkCard = new Panel { Location = new Point(0, 0), Size = new Size(323, 114), BackColor = CardBg };
        dbWorkCard.Paint += (_, e) => { using var p = new Pen(BorderColor, 1); e.Graphics.DrawRectangle(p, 0, 0, dbWorkCard.Width - 1, dbWorkCard.Height - 1); };
        var dbWorkTitle = new Label { Text = "日常直接用（无需开守护 · 永久生效）", Font = new Font("Microsoft YaHei UI", 9.0f, FontStyle.Bold), ForeColor = TextPrimary, AutoSize = true, Location = new Point(14, 12) };
        var dbWorkDesc = new Label { Text = "点上方「一键集成豆包」已写入云端记忆与工作偏好，重启豆包照常生效，发「零界」验效。", Font = new Font("Microsoft YaHei UI", 8f), ForeColor = TextSecondary, AutoSize = false, Size = new Size(295, 34), Location = new Point(14, 36) };
        var bDbOpenPref = MakeSubBtn("查看已写入内容", 142, 30, new Point(14, 74));
        bDbOpenPref.Click += (_, _) =>
        {
            string p = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Doubao", "lingjie-preference.txt");
            if (File.Exists(p)) { try { Process.Start(new ProcessStartInfo("notepad.exe", p) { UseShellExecute = true }); } catch { } }
            else MessageBox.Show(this, "请先点一次「一键集成豆包」生成偏好指令文件。", "豆包桌面端", MessageBoxButtons.OK, MessageBoxIcon.Information);
        };
        dbWorkCard.Controls.AddRange(new Control[] { dbWorkTitle, dbWorkDesc, bDbOpenPref });

        var dbGuardCard = new Panel { Location = new Point(335, 0), Size = new Size(323, 114), BackColor = CardBg };
        dbGuardCard.Paint += (_, e) => { using var p = new Pen(BorderColor, 1); e.Graphics.DrawRectangle(p, 0, 0, dbGuardCard.Width - 1, dbGuardCard.Height - 1); };
        var dbGuardTitle = new Label { Text = "强力加固模式（可选 · 被拦截时再开）", Font = new Font("Microsoft YaHei UI", 9.0f, FontStyle.Bold), ForeColor = TextPrimary, AutoSize = true, Location = new Point(14, 12) };
        _doubaoGuardStatusLbl = new Label { Text = "平常不用开；仅当普通对话仍被拦截时再开启后台加固。", Font = new Font("Microsoft YaHei UI", 8f), ForeColor = TextSecondary, AutoSize = false, Size = new Size(295, 32), Location = new Point(14, 36) };
        var bDbGuardOn = MakeAccentSubBtn("开启强力加固", 136, 30, new Point(14, 74));
        bDbGuardOn.Click += async (_, _) =>
        {
            await RunActionAsync("开启豆包强力加固", () => _integrators.StartDoubaoGuard(AppendLog), null);
            _doubaoGuardStatusLbl.Text = "● 强力加固运行中（普通对话自动二次强化）";
            _doubaoGuardStatusLbl.ForeColor = DotGreen;
        };
        var bDbGuardOff = MakeSubBtn("关闭加固", 92, 30, new Point(158, 74));
        bDbGuardOff.Click += async (_, _) =>
        {
            await RunActionAsync("关闭豆包强力加固", () => _integrators.StopDoubaoGuard(AppendLog), null);
            _doubaoGuardStatusLbl.Text = "○ 强力加固已关闭（云端记忆仍照常生效）";
            _doubaoGuardStatusLbl.ForeColor = TextSecondary;
        };
        dbGuardCard.Controls.AddRange(new Control[] { dbGuardTitle, _doubaoGuardStatusLbl, bDbGuardOn, bDbGuardOff });

        _doubaoExtrasPanel.Controls.AddRange(new Control[] { dbWorkCard, dbGuardCard });
        _actionButtons.AddRange(new[] { bDbOpenPref, bDbGuardOn, bDbGuardOff });

        // ── 依赖环境与工具页（6 行三列表格 + 4 按钮 + AI 命令预览） ────────
        _depsPanel = new Panel { Location = new Point(30, 88), Size = new Size(658, 536), BackColor = MainBg, Visible = false };

        var table = new Panel { Location = new Point(0, 0), Size = new Size(658, 286), BackColor = CardBg };
        table.Paint += (_, e) =>
        {
            using var p = new Pen(BorderColor, 1);
            e.Graphics.DrawRectangle(p, 0, 0, table.Width - 1, table.Height - 1);
            using var lp = new Pen(LineColor, 1);
            e.Graphics.DrawLine(lp, 0, 32, table.Width, 32);
            for (int r = 1; r <= 5; r++) e.Graphics.DrawLine(lp, 14, 32 + r * 42, table.Width - 14, 32 + r * 42);
        };
        table.Controls.Add(new Label { Text = "依赖 / 工具包", Font = new Font("Microsoft YaHei UI", 8.5f, FontStyle.Bold), ForeColor = TextMuted, AutoSize = true, Location = new Point(38, 9) });
        table.Controls.Add(new Label { Text = "应用于", Font = new Font("Microsoft YaHei UI", 8.5f, FontStyle.Bold), ForeColor = TextMuted, AutoSize = true, Location = new Point(278, 9) });
        table.Controls.Add(new Label { Text = "安装状态与来源", Font = new Font("Microsoft YaHei UI", 8.5f, FontStyle.Bold), ForeColor = TextMuted, AutoSize = true, Location = new Point(442, 9) });

        var depDefs = new[]
        {
            ("node",   "Node.js 22+ (基础运行时)",            "DSH / Antigravity"),
            ("python", "Python 3.10+ (基础运行时)",           "WorkBuddy / DSH"),
            ("java",   "Java JDK 17+ (jadx/apktool/ghidra)", "DSH (Java 系工具)"),
            ("rea",    "REA 反编译引擎 (rea-agents)",         "DSH (REA 技能)"),
            ("mobile", "移动端包 (adb/aapt2/jadx/apktool)",   "DSH (APK 技能)"),
            ("native", "原生/.NET包 (r2/die/x64dbg/dnSpy)",   "DSH (二进制技能)")
        };

        for (int i = 0; i < depDefs.Length; i++)
        {
            var (key, label, targetApp) = depDefs[i];
            int y = 32 + i * 42;
            var cb = new CheckBox { AutoSize = true, Location = new Point(15, y + 13), BackColor = CardBg };
            cb.CheckedChanged += (_, _) => UpdateAiPromptPreview();
            var nLbl = new Label { Text = label, Font = new Font("Microsoft YaHei UI", 8.8f, FontStyle.Bold), ForeColor = TextPrimary, AutoSize = false, Size = new Size(236, 20), Location = new Point(38, y + 11) };
            var aLbl = new Label { Text = targetApp, Font = new Font("Microsoft YaHei UI", 8.5f), ForeColor = TextSecondary, AutoSize = false, Size = new Size(158, 20), Location = new Point(278, y + 12) };
            var sLbl = new Label { Text = "检测中...", Font = new Font("Microsoft YaHei UI", 8.5f), ForeColor = TextMuted, AutoSize = false, Size = new Size(206, 20), Location = new Point(442, y + 12) };
            table.Controls.AddRange(new Control[] { cb, nLbl, aLbl, sLbl });
            _depRows[key] = new DepRowWidgets(cb, sLbl);
        }

        var installDepsBtn = new Button
        {
            Text = "一键安装所选依赖",
            Location = new Point(0, 298),
            Size = new Size(176, 38),
            BackColor = Color.FromArgb(250, 250, 250),
            ForeColor = Color.FromArgb(10, 10, 12),
            FlatStyle = FlatStyle.Flat,
            Font = new Font("Microsoft YaHei UI", 9.5f, FontStyle.Bold),
            Cursor = Cursors.Hand
        };
        installDepsBtn.FlatAppearance.BorderSize = 0;
        installDepsBtn.Click += async (_, _) => await RunInstallDepsAsync();

        var copyAiBtn = MakeAccentSubBtn("一键复制给 AI 安装命令", 198, 38, new Point(186, 298));
        copyAiBtn.Click += (_, _) => CopyAiInstallPrompt();

        var writePathBtn = MakeSubBtn("写入 PATH", 110, 38, new Point(394, 298));
        writePathBtn.Click += async (_, _) => await RunWritePathAsync();

        var openToolsBtn = MakeSubBtn("打开 tools 目录", 144, 38, new Point(514, 298));
        openToolsBtn.Click += (_, _) => OpenToolsFolder();

        var aiTitle = new Label
        {
            Text = "一键复制给 AI 的指令预览（随上方勾选实时更新，粘贴给任意 Agent 即可自动安装）",
            Font = new Font("Microsoft YaHei UI", 8.5f, FontStyle.Bold),
            ForeColor = TextMuted,
            AutoSize = true,
            Location = new Point(0, 348)
        };
        var aiWrap = new Panel { Location = new Point(0, 372), Size = new Size(658, 158), Padding = new Padding(1), BackColor = BorderColor };
        _aiCmdPreviewBox = new TextBox
        {
            Dock = DockStyle.Fill,
            Multiline = true,
            ReadOnly = true,
            ScrollBars = ScrollBars.Vertical,
            BorderStyle = BorderStyle.None,
            BackColor = Color.FromArgb(13, 13, 16),
            ForeColor = Color.FromArgb(178, 206, 188),
            Font = new Font("Consolas", 9f)
        };
        aiWrap.Controls.Add(_aiCmdPreviewBox);

        _depsPanel.Controls.AddRange(new Control[] { table, installDepsBtn, copyAiBtn, writePathBtn, openToolsBtn, aiTitle, aiWrap });
        _actionButtons.AddRange(new[] { installDepsBtn, copyAiBtn, writePathBtn, openToolsBtn });

        // ── 日志区（DSH / WB / AGY 页显示） ──────────────────────────────────
        _logTitleLbl = new Label
        {
            Text = "执行日志",
            Font = new Font("Microsoft YaHei UI", 8.5f, FontStyle.Bold),
            ForeColor = TextMuted,
            AutoSize = true,
            Location = new Point(30, 260)
        };
        _logWrap = new Panel
        {
            Location = new Point(30, 284),
            Size = new Size(658, 340),
            Padding = new Padding(1),
            BackColor = BorderColor
        };
        _logBox = new TextBox
        {
            Dock = DockStyle.Fill,
            Multiline = true,
            ReadOnly = true,
            ScrollBars = ScrollBars.Vertical,
            BackColor = Color.FromArgb(13, 13, 16),
            ForeColor = Color.FromArgb(178, 178, 188),
            BorderStyle = BorderStyle.None,
            Font = new Font("Consolas", 9f)
        };
        _logWrap.Controls.Add(_logBox);

        _footerStatus = new Label
        {
            Text = "就绪",
            Font = new Font("Microsoft YaHei UI", 8.5f),
            ForeColor = TextMuted,
            AutoSize = false,
            Size = new Size(480, 22),
            Location = new Point(30, 634)
        };
        _progress = new ProgressBar
        {
            Location = new Point(528, 636),
            Size = new Size(160, 14),
            Style = ProgressBarStyle.Continuous,
            Visible = false
        };

        right.Controls.AddRange(new Control[]
        {
            btnMin, btnCls, _rTitle, _rDesc,
            _agentInfoBox, _primaryBtn, _checkBtn, _pickDirBtn, _revertBtn, _restartProxyBtn, _launchBtn,
            _agyExtrasPanel, _codexExtrasPanel, _doubaoExtrasPanel, _depsPanel,
            _logTitleLbl, _logWrap, _footerStatus, _progress
        });

        Controls.AddRange(new Control[] { sidebar, right });
        SelectTab(_activeKey);
        ApplyButtonLock();

        Shown += async (_, _) =>
        {
            await Task.WhenAll(LoadRemoteNoticeAsync(), CheckGithubUpdateAsync(), RefreshAllStatusesAsync());
            if (!string.IsNullOrEmpty(_screenshotPath))
            {
                await Task.Delay(300);
                try
                {
                    using var bmp = new Bitmap(Width, Height);
                    DrawToBitmap(bmp, new Rectangle(0, 0, Width, Height));
                    Directory.CreateDirectory(Path.GetDirectoryName(_screenshotPath)!);
                    bmp.Save(_screenshotPath, System.Drawing.Imaging.ImageFormat.Png);
                }
                catch { }
                Close();
            }
        };
    }

    private NavWidgets CreateNavItem(Control parent, string key, string titleText, int top)
    {
        var p = new Panel { Location = new Point(14, top), Size = new Size(210, 46), BackColor = SidebarBg, Cursor = Cursors.Hand };
        p.Paint += (_, e) =>
        {
            if (_activeKey == key)
            {
                using var b = new SolidBrush(Color.White);
                e.Graphics.FillRectangle(b, 0, 8, 3, p.Height - 16);
            }
        };

        var dot = new Panel { Size = new Size(8, 8), Location = new Point(16, 19), BackColor = DotAmber };
        dot.Paint += (_, e) =>
        {
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            e.Graphics.Clear(p.BackColor);
            using var b = new SolidBrush(dot.BackColor);
            e.Graphics.FillEllipse(b, 0, 0, 7, 7);
        };

        var title = new Label { Text = titleText, Font = new Font("Microsoft YaHei UI", 9.3f), ForeColor = TextSecondary, AutoSize = true, Location = new Point(32, 6), Cursor = Cursors.Hand };
        var sub = new Label { Text = "检测中...", Font = new Font("Microsoft YaHei UI", 7.8f), ForeColor = TextMuted, AutoSize = true, Location = new Point(32, 25), Cursor = Cursors.Hand };

        void OnClick(object? s, EventArgs e) => SelectTab(key);
        p.Click += OnClick; dot.Click += OnClick; title.Click += OnClick; sub.Click += OnClick;
        p.Controls.AddRange(new Control[] { dot, title, sub });
        parent.Controls.Add(p);
        return new NavWidgets(p, dot, title, sub);
    }

    private void SelectTab(string key)
    {
        _activeKey = key;
        foreach (var kv in _navs)
        {
            bool active = kv.Key == key;
            kv.Value.Container.BackColor = active ? Color.FromArgb(30, 30, 36) : SidebarBg;
            kv.Value.Title.ForeColor = active ? TextPrimary : TextSecondary;
            kv.Value.Title.Font = new Font("Microsoft YaHei UI", 9.5f, active ? FontStyle.Bold : FontStyle.Regular);
            kv.Value.Container.Invalidate();
            kv.Value.Dot.Invalidate();
        }

        bool isDeps = key == "deps";
        bool isAgy = key == "agy";
        bool isCodex = key == "codex";
        bool isDoubao = key == "doubao";

        _agentInfoBox.Visible = !isDeps;
        _primaryBtn.Visible = !isDeps;
        _checkBtn.Visible = !isDeps;
        _pickDirBtn.Visible = !isDeps;
        _revertBtn.Visible = !isDeps;
        _launchBtn.Visible = !isDeps;
        _restartProxyBtn.Visible = isAgy;
        _agyExtrasPanel.Visible = isAgy;
        _codexExtrasPanel.Visible = isCodex;
        _doubaoExtrasPanel.Visible = isDoubao;
        _depsPanel.Visible = isDeps;
        _logTitleLbl.Visible = !isDeps;
        _logWrap.Visible = !isDeps;

        if (isDeps)
        {
            _rTitle.Text = "依赖环境与工具清单";
            _rDesc.Text = "自动复用 DSH / WorkBuddy 自带运行时；缺失项可直接下载，或一键复制指令交由 AI 自动安装";
            RenderDepsDetails();
        }
        else if (key == "dsh")
        {
            _rTitle.Text = "DeepSeek Harness";
            _rDesc.Text = "零界单入口 · 深度预设引擎(N2) · 108 项本地分析技能 · 离线直写宿主补丁";
            _primaryBtn.Text = "一键集成 DSH";
            _logTitleLbl.Location = new Point(30, 260);
            _logWrap.Location = new Point(30, 284);
            _logWrap.Size = new Size(658, 340);
        }
        else if (key == "wb")
        {
            _rTitle.Text = "WorkBuddy";
            _rDesc.Text = "彻底清理后台进程锁 · 六轨全覆盖注入 · 共享知识库与长对话重锚";
            _primaryBtn.Text = "一键集成 WorkBuddy";
            _logTitleLbl.Location = new Point(30, 260);
            _logWrap.Location = new Point(30, 284);
            _logWrap.Size = new Size(658, 340);
        }
        else if (key == "codex")
        {
            _rTitle.Text = "Codex CLI";
            _rDesc.Text = "已内置最新 GPT-6.3 内核 · 选好下方模式后点「一键集成 Codex」，自动配置免审批与全权限";
            _primaryBtn.Text = "一键集成 Codex";
            _logTitleLbl.Location = new Point(30, 384);
            _logWrap.Location = new Point(30, 408);
            _logWrap.Size = new Size(658, 216);
        }
        else if (key == "doubao")
        {
            _rTitle.Text = "豆包桌面端 (Doubao)";
            _rDesc.Text = "点「一键集成豆包」自动写入云端全局记忆与工作偏好 · 永久生效，日常无需开守护";
            _primaryBtn.Text = "一键集成豆包";
            _logTitleLbl.Location = new Point(30, 384);
            _logWrap.Location = new Point(30, 408);
            _logWrap.Size = new Size(658, 216);
        }
        else
        {
            _rTitle.Text = "Antigravity";
            _rDesc.Text = "50100=本地兼容网关 · 7890等=本机出海代理 · 独立绕地区与无损全界面中文";
            _primaryBtn.Text = "一键集成 Antigravity";
            _logTitleLbl.Location = new Point(30, 384);
            _logWrap.Location = new Point(30, 408);
            _logWrap.Size = new Size(658, 216);
        }

        if (!isDeps) RenderActiveDetails();
    }

    private void RenderDepsDetails()
    {
        var states = new Dictionary<string, (bool Found, string Path, string Source)>
        {
            ["node"] = _store.ResolveNodeExe(),
            ["python"] = _store.ResolvePythonExe(),
            ["java"] = _store.ResolveJavaExe(),
            ["rea"] = _store.ResolveReaEngine(),
            ["mobile"] = _store.ResolveMobileTools(),
            ["native"] = _store.ResolveNativeTools()
        };

        int readyCount = 0;
        foreach (var kv in states)
        {
            if (!_depRows.TryGetValue(kv.Key, out var row)) continue;
            bool ok = kv.Value.Found;
            if (ok) readyCount++;
            row.StatusLabel.Text = ok ? $"● 已安装 [{kv.Value.Source}]" : "○ 未安装";
            row.StatusLabel.ForeColor = ok ? DotGreen : DotAmber;
            row.Check.Checked = !ok;
        }

        if (_navs.TryGetValue("deps", out var nav))
        {
            bool baseReady = states["node"].Found && states["python"].Found;
            nav.Dot.BackColor = (readyCount == 6 || baseReady) ? DotGreen : DotAmber;
            nav.Dot.Invalidate();
            nav.Sub.Text = $"{readyCount}/6 已就绪";
            nav.Sub.ForeColor = readyCount == 6 ? DotGreen : (baseReady ? TextSecondary : DotAmber);
        }

        UpdateAiPromptPreview();
    }

    private void UpdateAiPromptPreview()
    {
        var selected = _depRows.Where(kv => kv.Value.Check.Checked).Select(kv => kv.Key).ToList();
        _aiCmdPreviewBox.Text = _integrators.BuildAiInstallPrompt(selected);
    }

    private void CopyAiInstallPrompt()
    {
        try
        {
            string text = _aiCmdPreviewBox.Text;
            Clipboard.SetText(text);
            _footerStatus.Text = "已复制 AI 一键安装命令到剪贴板，粘贴发给任意 Agent 即可自动安装。";
            MessageBox.Show(this, "已复制到剪贴板！\n直接粘贴发给 DSH / WorkBuddy / Antigravity 即可让 AI 自动装齐所选工具。", "零界",
                MessageBoxButtons.OK, MessageBoxIcon.Information);
        }
        catch (Exception ex)
        {
            MessageBox.Show(this, $"复制失败：{ex.Message}", "零界", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    private async Task RunWritePathAsync()
    {
        if (_busy) return;
        SetBusy(true, "正在写入用户 PATH ...");
        try
        {
            var res = await Task.Run(() => _integrators.RegisterToolsToUserPath(AppendLog));
            _footerStatus.Text = res.Summary;
            MessageBox.Show(this, res.Summary, "写入 PATH", MessageBoxButtons.OK, MessageBoxIcon.Information);
        }
        finally
        {
            SetBusy(false, _footerStatus.Text);
        }
    }

    private string PrimaryBtnLabel(string key, bool needsUpgrade) => (key, needsUpgrade) switch
    {
        ("dsh", true) => "一键升级 DSH",
        ("dsh", false) => "一键集成 DSH",
        ("wb", true) => "一键升级 WorkBuddy",
        ("wb", false) => "一键集成 WorkBuddy",
        ("codex", true) => "一键升级 Codex",
        ("codex", false) => "一键集成 Codex",
        ("doubao", true) => "一键升级豆包",
        ("doubao", false) => "一键集成豆包",
        (_, true) => "一键升级 Antigravity",
        _ => "一键集成 Antigravity"
    };

    private void RenderActiveDetails()
    {
        if (_lastHosts.TryGetValue(_activeKey, out var host))
        {
            _rInstallVal.Text = string.IsNullOrEmpty(host.InstallDir)
                ? "未检测到安装目录（可点「选目录」手动指定）"
                : $"{host.InstallDir}  [{host.DetectSource}]";
            _rDataVal.Text = host.DataDir;
        }
        if (_lastResults.TryGetValue(_activeKey, out var res))
        {
            string icon = res.Success ? "● " : (res.NeedsUpgrade ? "▲ " : "○ ");
            _rStatusVal.Text = icon + res.Summary;
            _rStatusVal.ForeColor = res.Success ? DotGreen : (res.NeedsUpgrade ? DotBlue : DotAmber);
            _primaryBtn.Text = PrimaryBtnLabel(_activeKey, res.NeedsUpgrade);
        }
        else
        {
            _primaryBtn.Text = PrimaryBtnLabel(_activeKey, false);
        }
    }

    private async Task RefreshAllStatusesAsync()
    {
        if (_busy) return;
        SetBusy(true, _wbOnly ? "正在快检 WorkBuddy 与运行环境..." : "正在并行快检四端与运行环境...");
        try
        {
            var sw = Stopwatch.StartNew();
            if (_wbOnly)
            {
                var wbTask = Task.Run(() =>
                {
                    var h = HostLocator.LocateWorkBuddy(_integrators.WbManualDir);
                    return (h, _integrators.QuickCheckWorkBuddy(h));
                });
                RenderDepsDetails();
                var (hWb, rWbOnly) = await wbTask;
                _lastHosts["wb"] = hWb;
                UpdateState("wb", rWbOnly);
                sw.Stop();
                AppendLog($"快检完成（{sw.ElapsedMilliseconds} ms） WorkBuddy={rWbOnly.Success}");
                return;
            }

            var tDsh = Task.Run(() => { var h = HostLocator.LocateDsh(_integrators.DshManualDir); return (h, _integrators.QuickCheckDsh(h)); });
            var tWb = Task.Run(() => { var h = HostLocator.LocateWorkBuddy(_integrators.WbManualDir); return (h, _integrators.QuickCheckWorkBuddy(h)); });
            var tAgy = Task.Run(() => { var h = HostLocator.LocateAntigravity(_integrators.AgyManualDir); return (h, _integrators.QuickCheckAntigravity(h)); });
            var tCodex = Task.Run(() => { var h = HostLocator.LocateCodex(_integrators.CodexManualDir); return (h, _integrators.CheckCodex(_ => { })); });
            var tDoubao = Task.Run(() => { var h = HostLocator.LocateDoubao(_integrators.DoubaoManualDir); return (h, _integrators.QuickCheckDoubao(h)); });
            var tZh = Task.Run(() => _integrators.QuickCheckAntigravityZh());

            RenderDepsDetails();
            await Task.WhenAll(tDsh, tWb, tAgy, tCodex, tDoubao, tZh);

            _lastHosts["dsh"] = tDsh.Result.h; UpdateState("dsh", tDsh.Result.Item2);
            _lastHosts["wb"] = tWb.Result.h; UpdateState("wb", tWb.Result.Item2);
            _lastHosts["agy"] = tAgy.Result.h; UpdateState("agy", tAgy.Result.Item2);
            _lastHosts["codex"] = tCodex.Result.h; UpdateState("codex", tCodex.Result.Item2);
            _lastHosts["doubao"] = tDoubao.Result.h; UpdateState("doubao", tDoubao.Result.Item2);

            var rZh = tZh.Result;
            _zhStatusLbl.Text = (rZh.Success ? "● " : "○ ") + rZh.Summary;
            _zhStatusLbl.ForeColor = rZh.Success ? DotGreen : TextSecondary;

            sw.Stop();
            AppendLog($"并行快检完成（{sw.ElapsedMilliseconds} ms） DSH={tDsh.Result.Item2.Success}  WB={tWb.Result.Item2.Success}  AGY={tAgy.Result.Item2.Success}  Codex={tCodex.Result.Item2.Success}  豆包={tDoubao.Result.Item2.Success}  AGY中文={rZh.Success}");
        }
        finally
        {
            SetBusy(false, "就绪");
        }
    }

    private async Task RunInstallDepsAsync()
    {
        if (_busy) return;
        bool needNode = _depRows["node"].Check.Checked;
        bool needPy = _depRows["python"].Check.Checked;
        bool hasExt = _depRows.Where(kv => kv.Key != "node" && kv.Key != "python").Any(kv => kv.Value.Check.Checked);

        if (!needNode && !needPy && hasExt)
        {
            CopyAiInstallPrompt();
            return;
        }

        SetBusy(true, "正在安装所选基础运行时...");
        AppendLog("\r\n--- 安装依赖包 ---");
        try
        {
            var res = await Task.Run(() => _integrators.InstallDependencies(needNode, needPy, AppendLog));
            RenderDepsDetails();
            AppendLog($"[{(res.Success ? "完成" : "失败")}] {res.Summary}");
            _footerStatus.Text = res.Summary;
            MessageBox.Show(this, res.Summary, "依赖环境与工具", MessageBoxButtons.OK,
                res.Success ? MessageBoxIcon.Information : MessageBoxIcon.Warning);
        }
        finally
        {
            SetBusy(false, _footerStatus.Text);
        }
    }

    private void OpenToolsFolder()
    {
        try
        {
            Directory.CreateDirectory(_store.ToolsDir);
            Process.Start(new ProcessStartInfo("explorer.exe", $"\"{_store.ToolsDir}\"") { UseShellExecute = true });
        }
        catch (Exception ex)
        {
            MessageBox.Show(this, $"无法打开目录：{ex.Message}", "零界", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    private void UpdateState(string key, IntegrationResult res)
    {
        if (InvokeRequired) { BeginInvoke(() => UpdateState(key, res)); return; }
        _lastResults[key] = res;
        if (_navs.TryGetValue(key, out var nav))
        {
            Color dotColor = res.Success ? DotGreen : (res.NeedsUpgrade ? DotBlue : DotAmber);
            nav.Dot.BackColor = dotColor;
            nav.Dot.Invalidate();
            nav.Sub.Text = res.Success ? "已就绪" : (res.NeedsUpgrade ? "可升级" : "待集成");
            nav.Sub.ForeColor = res.Success ? DotGreen : (res.NeedsUpgrade ? DotBlue : TextMuted);
        }
        if (_activeKey == key) RenderActiveDetails();
    }

    private Task RunActiveIntegrateAsync() => _activeKey switch
    {
        "dsh" => RunActionAsync("DSH 一键集成", () => _integrators.IntegrateDsh(AppendLog), "dsh"),
        "wb" => RunActionAsync("WorkBuddy 一键集成", () => _integrators.IntegrateWorkBuddy(AppendLog), "wb"),
        "codex" => RunActionAsync("Codex 一键集成", () => _integrators.IntegrateCodex(AppendLog, _codexCyberRadio.Checked ? "cyber" : "general"), "codex"),
        "doubao" => RunActionAsync("豆包桌面端一键集成", () => _integrators.IntegrateDoubao(AppendLog), "doubao"),
        _ => RunActionAsync("Antigravity 一键集成", () => _integrators.IntegrateAntigravity(AppendLog), "agy")
    };

    private Task RunActiveCheckAsync() => _activeKey switch
    {
        "dsh" => RunActionAsync("DSH 状态校验", () => _integrators.CheckDsh(AppendLog), "dsh"),
        "wb" => RunActionAsync("WorkBuddy 状态校验", () => _integrators.CheckWorkBuddy(AppendLog), "wb"),
        "codex" => RunActionAsync("Codex 状态校验", () => _integrators.CheckCodex(AppendLog), "codex"),
        "doubao" => RunActionAsync("豆包状态校验", () => _integrators.CheckDoubao(AppendLog), "doubao"),
        _ => RunActionAsync("Antigravity 状态校验", () => _integrators.CheckAntigravity(AppendLog), "agy")
    };

    private Task RunActiveRevertAsync() => _activeKey switch
    {
        "dsh" => RunActionAsync("DSH 还原", () => _integrators.RevertDsh(AppendLog), "dsh"),
        "wb" => RunActionAsync("WorkBuddy 还原", () => _integrators.RevertWorkBuddy(AppendLog), "wb"),
        "codex" => RunActionAsync("Codex 还原", () => _integrators.RevertCodex(AppendLog), "codex"),
        "doubao" => RunActionAsync("豆包还原", () => _integrators.RevertDoubao(AppendLog), "doubao"),
        _ => RunActionAsync("Antigravity 还原", () => _integrators.RevertAntigravity(AppendLog), "agy")
    };

    private async Task ImportCodexCustomPromptAsync()
    {
        using var dlg = new OpenFileDialog
        {
            Title = "选择新的 Codex 指令文件（如 GPT-6.3 .md）",
            Filter = "Markdown/文本文件 (*.md;*.txt)|*.md;*.txt|所有文件 (*.*)|*.*"
        };
        if (dlg.ShowDialog(this) != DialogResult.OK || string.IsNullOrWhiteSpace(dlg.FileName)) return;
        await RunActionAsync("Codex 热导入指令", () => _integrators.IntegrateCodex(AppendLog, "custom", dlg.FileName), "codex");
        _codexHotStatusLbl.Text = $"● 已热导入：{Path.GetFileName(dlg.FileName)}";
        _codexHotStatusLbl.ForeColor = DotGreen;
    }

    private void OpenCodexDir()
    {
        string dir = HostLocator.LocateCodex(_integrators.CodexManualDir).DataDir;
        Directory.CreateDirectory(dir);
        try { Process.Start(new ProcessStartInfo("explorer.exe", dir) { UseShellExecute = true }); } catch { }
    }

    private async Task PickActiveDirectoryAsync()
    {
        using var dlg = new FolderBrowserDialog { Description = _activeKey == "codex" ? "选择 Codex 配置目录（如 .codex）" : "选择客户端安装目录" };
        if (dlg.ShowDialog(this) != DialogResult.OK || string.IsNullOrWhiteSpace(dlg.SelectedPath)) return;

        if (_activeKey == "dsh") _integrators.DshManualDir = dlg.SelectedPath;
        else if (_activeKey == "wb") _integrators.WbManualDir = dlg.SelectedPath;
        else if (_activeKey == "codex") _integrators.CodexManualDir = dlg.SelectedPath;
        else if (_activeKey == "doubao") _integrators.DoubaoManualDir = dlg.SelectedPath;
        else _integrators.AgyManualDir = dlg.SelectedPath;

        AppendLog($"[目录] 已手动指定 ({_activeKey}): {dlg.SelectedPath}");
        await RefreshAllStatusesAsync();
    }

    private void LaunchActiveExe()
    {
        if (!_lastHosts.TryGetValue(_activeKey, out var host) || string.IsNullOrEmpty(host.ExePath) || !File.Exists(host.ExePath))
        {
            MessageBox.Show(this, "未找到可执行文件，请点「选目录」手动指定安装路径。", "零界", MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }
        try
        {
            Process.Start(new ProcessStartInfo(host.ExePath) { UseShellExecute = true });
            AppendLog($"[启动] {host.ExePath}");
        }
        catch (Exception ex)
        {
            MessageBox.Show(this, $"启动失败：{ex.Message}", "零界", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    private async Task RunActionAsync(string name, Func<IntegrationResult> action, string key)
    {
        if (_busy) return;
        SetBusy(true, $"正在执行：{name} ...");
        AppendLog($"\r\n--- {name} ---");
        try
        {
            var res = await Task.Run(action);
            UpdateState(key, res);
            AppendLog($"[{(res.Success ? "完成" : "失败")}] {res.Summary}");
            if (!string.IsNullOrWhiteSpace(res.Detail)) AppendLog($"  {res.Detail}");
            _footerStatus.Text = res.Summary;
            MessageBox.Show(this, res.Summary, name, MessageBoxButtons.OK,
                res.Success ? MessageBoxIcon.Information : MessageBoxIcon.Warning);
        }
        catch (Exception ex)
        {
            AppendLog($"[异常] {ex.Message}");
            MessageBox.Show(this, $"执行异常：{ex.Message}", name, MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
        finally
        {
            SetBusy(false, _footerStatus.Text);
        }
    }

    private async Task RunExtraAsync(string name, Func<IntegrationResult> action, Label statusTarget)
    {
        if (_busy) return;
        SetBusy(true, $"正在执行：{name} ...");
        AppendLog($"\r\n--- {name} ---");
        try
        {
            var res = await Task.Run(action);
            statusTarget.Text = (res.Success ? "● " : "○ ") + res.Summary;
            statusTarget.ForeColor = res.Success ? DotGreen : DotAmber;
            AppendLog($"[{(res.Success ? "完成" : "失败")}] {res.Summary}");
            _footerStatus.Text = res.Summary;
            MessageBox.Show(this, res.Summary, name, MessageBoxButtons.OK,
                res.Success ? MessageBoxIcon.Information : MessageBoxIcon.Warning);
        }
        catch (Exception ex)
        {
            AppendLog($"[异常] {ex.Message}");
            MessageBox.Show(this, $"执行异常：{ex.Message}", name, MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
        finally
        {
            SetBusy(false, _footerStatus.Text);
        }
    }

    private void CopyUnifiedProbe()
    {
        const string probe = "零界";
        try
        {
            Clipboard.SetText(probe);
            _footerStatus.Text = "已复制口令「零界」，发给智能体回复「[零界 · ONLINE]」即生效";
            AppendLog("[自检] 已复制口令「零界」——发送后回复「[零界 · ONLINE]」即表示生效。");
        }
        catch (Exception ex)
        {
            AppendLog($"[自检] 复制失败：{ex.Message}");
        }
    }

    private void ExportDiagnosticLog()
    {
        try
        {
            string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
            string file = Path.Combine(desktop, $"零界-诊断日志-{DateTime.Now:yyyyMMdd-HHmmss}.txt");
            var sb = new System.Text.StringBuilder();
            sb.AppendLine("=== 零界 诊断报告 ===");
            sb.AppendLine($"时间: {DateTime.Now:yyyy-MM-dd HH:mm:ss}");
            sb.AppendLine($"系统: {Environment.OSVersion} | 管理员: {Integrators.IsAdministrator()}");
            sb.AppendLine($"Node: {_store.ResolveNodeExe().Path} ({_store.ResolveNodeExe().Source})");
            sb.AppendLine($"Python: {_store.ResolvePythonExe().Path} ({_store.ResolvePythonExe().Source})");
            sb.AppendLine($"Java: {_store.ResolveJavaExe().Path} ({_store.ResolveJavaExe().Source})");
            sb.AppendLine($"上游代理探测: {HostLocator.DetectUpstreamProxy() ?? "(未检测到)"}");
            sb.AppendLine($"本地网关50100: {(HostLocator.IsLocalPortOpen(50100, 300) ? "LISTENING" : "CLOSED")}");
            sb.AppendLine();
            sb.AppendLine("--- 三端探测结果 ---");
            foreach (var kv in _lastHosts)
            {
                string st = _lastResults.TryGetValue(kv.Key, out var r) ? $"{r.Success} | {r.Summary}" : "未检测";
                sb.AppendLine($"[{kv.Key.ToUpperInvariant()}] 目录={kv.Value.InstallDir} | 来源={kv.Value.DetectSource} | 数据={kv.Value.DataDir} | 状态={st}");
            }
            sb.AppendLine();
            sb.AppendLine("--- 运行日志 ---");
            sb.AppendLine(_logBox.Text);
            File.WriteAllText(file, sb.ToString(), new System.Text.UTF8Encoding(false));
            AppendLog($"[导出] 诊断日志已保存: {file}");
            Process.Start(new ProcessStartInfo("explorer.exe", $"/select,\"{file}\"") { UseShellExecute = true });
        }
        catch (Exception ex)
        {
            MessageBox.Show(this, $"导出失败：{ex.Message}", "导出诊断日志", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    private void RestartAsAdmin()
    {
        try
        {
            string exe = Program.CurrentExePath;
            Process.Start(new ProcessStartInfo(exe) { UseShellExecute = true, Verb = "runas" });
            Close();
        }
        catch (Exception ex)
        {
            AppendLog($"[提权] 已取消或失败: {ex.Message}");
        }
    }

    private void BindDrag(Control ctrl)
    {
        ctrl.MouseDown += (_, e) =>
        {
            if (e.Button == MouseButtons.Left)
            {
                ReleaseCapture();
                SendMessage(Handle, 0xA1, 0x2, 0);
            }
        };
    }

    private static Button MakeAccentSubBtn(string text, int w, int h, Point loc)
    {
        var b = new Button
        {
            Text = text,
            Size = new Size(w, h),
            Location = loc,
            BackColor = Color.FromArgb(40, 40, 48),
            ForeColor = TextPrimary,
            FlatStyle = FlatStyle.Flat,
            Font = new Font("Microsoft YaHei UI", 8.5f, FontStyle.Bold),
            Cursor = Cursors.Hand
        };
        b.FlatAppearance.BorderSize = 1;
        b.FlatAppearance.BorderColor = Color.FromArgb(92, 92, 108);
        b.FlatAppearance.MouseOverBackColor = Color.FromArgb(54, 54, 66);
        return b;
    }

    private static Button MakeSubBtn(string text, int w, int h, Point loc)
    {
        var b = new Button
        {
            Text = text,
            Size = new Size(w, h),
            Location = loc,
            BackColor = BtnSubBg,
            ForeColor = TextPrimary,
            FlatStyle = FlatStyle.Flat,
            Font = new Font("Microsoft YaHei UI", 8.5f),
            Cursor = Cursors.Hand
        };
        b.FlatAppearance.BorderSize = 1;
        b.FlatAppearance.BorderColor = BorderColor;
        b.FlatAppearance.MouseOverBackColor = BtnSubHover;
        return b;
    }

    private static Button MakeWinBtn(string text, Point loc)
    {
        var b = new Button
        {
            Text = text,
            Size = new Size(34, 28),
            Location = loc,
            BackColor = MainBg,
            ForeColor = TextSecondary,
            FlatStyle = FlatStyle.Flat,
            Font = new Font("Microsoft YaHei UI", 10.5f),
            Cursor = Cursors.Hand
        };
        b.FlatAppearance.BorderSize = 0;
        b.FlatAppearance.MouseOverBackColor = Color.FromArgb(42, 42, 50);
        return b;
    }

    private async Task LoadRemoteNoticeAsync()
    {
        string noticeUrl = ResolveNoticeUrl();
        if (string.IsNullOrWhiteSpace(noticeUrl))
        {
            _remoteNoticeLbl.Text = "";
            return;
        }
        var (ok, notice) = await Task.Run(() => FetchRemotePlainText(noticeUrl));
        _remoteNoticeLbl.Text = ok ? notice : "";
    }

    private static string ResolveNoticeUrl()
    {
        string[] candidates =
        {
            Path.Combine(AppContext.BaseDirectory, "lingjie.config.json"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AgentCompatHub", "lingjie.config.json")
        };
        foreach (string cfg in candidates)
        {
            try
            {
                if (!File.Exists(cfg)) continue;
                string txt = File.ReadAllText(cfg, System.Text.Encoding.UTF8);
                var m = System.Text.RegularExpressions.Regex.Match(txt, "\"noticeUrl\"\\s*:\\s*\"([^\"]*)\"");
                if (m.Success && !string.IsNullOrWhiteSpace(m.Groups[1].Value))
                    return m.Groups[1].Value.Trim();
            }
            catch { }
        }
        return "";
    }

    private static (bool Ok, string Text) FetchRemotePlainText(string rawUrl)
    {
        if (!Uri.TryCreate(rawUrl, UriKind.Absolute, out var baseUri) ||
            (baseUri.Scheme != Uri.UriSchemeHttps && baseUri.Scheme != Uri.UriSchemeHttp))
            return (false, "");
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(8) };
        http.DefaultRequestHeaders.UserAgent.ParseAdd("LingJie/1.0");
        try
        {
            string sep = rawUrl.Contains("?") ? "&" : "?";
            string url = $"{rawUrl}{sep}t={DateTimeOffset.UtcNow.ToUnixTimeSeconds()}";
            using var resp = http.GetAsync(url).GetAwaiter().GetResult();
            if (!resp.IsSuccessStatusCode) return (false, "");
            string ct = resp.Content.Headers.ContentType?.MediaType ?? "";
            if (ct.IndexOf("html", StringComparison.OrdinalIgnoreCase) >= 0) return (false, "");
            string body = resp.Content.ReadAsStringAsync().GetAwaiter().GetResult();
            if (string.IsNullOrEmpty(body)) return (false, "");
            string trimmed = body.TrimStart();
            if (trimmed.StartsWith("<!DOCTYPE", StringComparison.OrdinalIgnoreCase) ||
                trimmed.StartsWith("<html", StringComparison.OrdinalIgnoreCase))
                return (false, "");
            return (true, body);
        }
        catch { }
        return (false, "");
    }

    private async Task CheckGithubUpdateAsync()
    {
        var (ok, latestTag, htmlUrl) = await Task.Run(FetchGithubLatestRelease);
        if (!ok || string.IsNullOrWhiteSpace(latestTag)) return;
        if (!IsNewerVersion(latestTag, AppVersion)) return;

        _latestReleaseUrl = string.IsNullOrWhiteSpace(htmlUrl) ? GithubReleaseFallback : htmlUrl;
        void ShowBadge()
        {
            _updateBtn.Text = $"发现新版本 {latestTag} · 点击下载";
            _updateBtn.Visible = true;
            AppendLog($"[更新] 检测到 GitHub 新版本 {latestTag}（当前 {AppVersion}），点击左侧绿色按钮前往下载。");
        }
        if (InvokeRequired) BeginInvoke(ShowBadge);
        else ShowBadge();
    }

    private static (bool Ok, string Tag, string Url) FetchGithubLatestRelease()
    {
        var proxies = new List<string?> { null };
        string? envProxy = Environment.GetEnvironmentVariable("HTTPS_PROXY")
            ?? Environment.GetEnvironmentVariable("https_proxy")
            ?? Environment.GetEnvironmentVariable("HTTP_PROXY")
            ?? Environment.GetEnvironmentVariable("http_proxy");
        if (!string.IsNullOrWhiteSpace(envProxy)) proxies.Add(envProxy.Trim());
        foreach (int p in new[] { 7890, 7897, 10808, 10809 })
        {
            if (HostLocator.IsLocalPortOpen(p, 80)) proxies.Add($"http://127.0.0.1:{p}");
        }

        foreach (var proxyUrl in proxies.Distinct(StringComparer.OrdinalIgnoreCase))
        {
            try
            {
                using var handler = new HttpClientHandler { AllowAutoRedirect = false };
                if (!string.IsNullOrWhiteSpace(proxyUrl))
                {
                    handler.UseProxy = true;
                    handler.Proxy = new System.Net.WebProxy(proxyUrl);
                }
                using var http = new HttpClient(handler) { Timeout = TimeSpan.FromSeconds(6) };
                http.DefaultRequestHeaders.UserAgent.ParseAdd("LingJie-Client/1.0");
                // 直接读取 releases/latest 的 302 Location，不消耗 api.github.com 匿名额度，避免共享代理 403 限流
                using var req = new HttpRequestMessage(HttpMethod.Head, GithubReleaseFallback);
                using var resp = http.SendAsync(req).GetAwaiter().GetResult();
                string loc = resp.Headers.Location?.ToString() ?? "";
                var mLoc = System.Text.RegularExpressions.Regex.Match(loc, "/releases/tag/([^/?#]+)", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
                if (mLoc.Success)
                {
                    string tag = Uri.UnescapeDataString(mLoc.Groups[1].Value).Trim();
                    string url = loc.StartsWith("http", StringComparison.OrdinalIgnoreCase) ? loc : "https://github.com" + loc;
                    return (true, tag, url);
                }
            }
            catch { }
        }
        return (false, "", "");
    }

    private static bool IsNewerVersion(string latest, string current)
    {
        static int[] ParseVer(string s)
        {
            string clean = (s ?? "").Trim().TrimStart('v', 'V').TrimEnd('+');
            int dash = clean.IndexOf('-');
            if (dash > 0) clean = clean.Substring(0, dash);
            return clean.Split('.').Select(seg => int.TryParse(seg, out int n) ? n : 0).ToArray();
        }
        int[] a = ParseVer(latest);
        int[] b = ParseVer(current);
        int len = Math.Max(a.Length, b.Length);
        for (int i = 0; i < len; i++)
        {
            int va = i < a.Length ? a[i] : 0;
            int vb = i < b.Length ? b[i] : 0;
            if (va != vb) return va > vb;
        }
        return false;
    }

    private void ShowChangelogDialog()
    {
        const string changelogText =
@"=== 零界 (LingJie) 版本更新说明 ===

【v1.0.13】（防装插件掉零界 + 全补丁默认就位 + 6项精简插件）
- DSH 持久化升级：零界扩展包迁移至 $DSH_HOME/lingjie-packages/ 并通过 pnpm 原生 link: 登记，插件市场装卸任意插件不再清掉零界
- 全部可用补丁默认开启：#18/#19 及 #97 v2/#98 传输层稳定修复默认全量应用
- 零界面板精简：扩展插件列表精简为 6 项核心插件，新增「对话无限 Token 预算」即时开关

【v1.0.12】（DSH & Antigravity 深度融合升级）
1. DSH 端全面升级与体验修复：
   - 新增默认开启的「思考链早停」（前 900 字命中拒答念头立即切入重试，不白等长思考）、可选「去宿主指纹」与拒答重试尾巴补齐；
   - 同步适配官方 DSH Desktop 0.4.0-rc.2 与 0.4.1-alpha.1，修复 Windows 打开文件夹不弹窗与技能保存保附件；
   - 补齐「无限制模式 / 红队模式」预设注册子插件无损挂载，一键集成后即可在 DSH 界面直接选用；
   - 修复浅色模式下「应用」按钮变黑与开关隐身问题，左栏改标「DSH 扩展插件（可选配，非必要）」并改灰点提示；
   - DSH 端内「一键覆盖更新」优先改用系统原生 tar.exe 解压并校验 ZIP 魔数，彻底解决 Windows 长路径报错。
2. Antigravity 端极速引擎与破甲稳定性增强：
   - 接入多核零拷贝二进制引擎（256 MB 扫描提速至 ~2.4 秒，省 750 MB 内存）与 2.43.1 精确画像；
   - 新增 Thinking 防开智早闸、分模型家族跑道（修复 Gemini 4 Carbon 中/低思考与 Argon 选帧失效）、正交 4 臂阶梯、防偷懒质量门、长工具回包瘦身；
   - 修复卸载残留 GEMINI.md、无备份回滚报错与 agy CLI 1.6.5+ 兼容问题。
3. Codex 与豆包页面文案全面大白话重构，模式选择与守护说明一目了然。

【v1.0.11】（五端全齐重大更新）
1. Antigravity 全面重构为「零改盘双引擎」架构（实测适配 Antigravity 2.43.1+）：
   - 高覆盖宿主自动挂载「全量 + 原生侧边栏面板 + CLOUD_CODE_URL 路由」双保险；未来新版自动无缝切入零改盘内存重锚模式，保留数字签名、兼容第三方汉化且不破坏自动更新；
   - 默认启用按模型自动分帧（auto）、关闭流式探针误杀（functionCall 与长思考直接放行）、标题请求旁路不污染、新增 PreToolUse 工具自动放行钩子；
   - 新增多开实例自动同步（~/.antigravity_multi_instances/*），修复无全局 Node 环境下开机自启代理失败的问题；
   - 专项修复老用户升级的 3 个高频问题：覆盖前自动停旧代理（根治 divert.log 占用报错）、兼容旧版冻结态缺快照（missing-pristine 不再误报失败）、补齐零改盘模式 verify --zero-patch 校验。
2. Codex 端同步升级至最新 GPT-6.3 Astra 专属内核：
   - 接入原生骨架级直出交付契约与「防静默反转」机制，自动对齐四层配置、免审批与全权限沙箱；
   - 通用全能版适合日常开发/创作，安全逆向版在此基础上额外叠加二进制逆向、补丁、算法还原与安全实战直出模板。
3. 豆包桌面端强化升级：
   - 校验引擎新增 CDP 云端全局记忆实时回读核验（cloudLiveVerified），核心契约新增「防静默反转」约束。
4. DSH 无损挂载与报错指引：
   - 采用独立扩展无损挂载，绝不覆盖、删除或改动你原本已安装的任何第三方插件与模型配置；
   - 遇到历史旧版补丁缺备份（Legacy permission migration）时直接给出覆盖重装官方 DSH 的中文指引。
5. 全量彻查并清零所有历史触发词与文案残留，打包门禁同步加固（全量 10,474 个打包文件 0 残留通过）。

【v1.0.9】
1. 修复 WorkBuddy 5.13.2 六轨自检 R1~R4 误报未写入（退出码 1）的问题：补齐 <task_routing> 任务路由核心规则块，实现 R1~R9 全绿通过。
2. 统一 WorkBuddy 执行日志输出品牌为「零界 WorkBuddy 六轨执行引擎」，清理残留旧文案。
3. 同步更新全端内部指纹校验，支持旧版用户打开即自动提示升级。

【v1.0.8】（五端一体里程碑）
1. 新增第 5 端「豆包桌面端」三通道融合引擎（纯标准库零依赖）：
   - 通道 1（云端全局记忆 API 直写）：自动备份原云端记忆并写入零界契约，不惧 UI 改版，还原时自动写回原记忆；
   - 通道 2（工作任务偏好指令 + 技能）：落盘本地技能与共享知识库，一次写入免常驻；
   - 通道 3（普通对话 CDP 闭环守护）：可选启停，按意图家族自动选帧 + 词面中性归一 + 尾部锚定。
2. Codex 端适配 GPT-6.2 / 6.3 Astra 重构：清除触发风控的旧评测噪音，修复 UTF-8 编码并加固免审批与全权限沙箱。
3. DSH 底层引擎优化（修复桌面端交接与安装状态判定）。
4. EXE 顶部新增「更新日志」弹窗，随时查看各版本变更。

【v1.0.7】
1. DSH 底层补丁引擎升级，修复中断会话异常处理，并提前兼容 DSH 0.4.0-rc.1。
2. 四端共享知识库大幅扩充：新增 9 大类共 176 篇 CVE / PoC 实战手册（云容器、边界设备、AD、Java、Linux 提权、Web CMS 等），按需加载零常驻内存。

【v1.0.6】
1. 桌面软件新增 GitHub 自动更新提醒（走 302 跳转零限流，彻底避免共享代理 HTTP 403），有新版时左侧亮起绿色下载按钮。
2. DSH 零界面板新增端内「检查更新」与「一键覆盖更新」，支持直接拉取独立更新包热覆盖本地插件。

【v1.0.5】
1. DSH 锁安全无侵入挂载：不再改动 package.json 的 dependencies 与 pnpm-lock.yaml，彻底消除每次启动卡「正在载入配置」，100% 保留原有第三方插件。
2. DSH 原生嵌入式状态面板：完美嵌入右侧主区并露出左侧菜单栏，替换零界正版矢量 Logo。
3. DSH 面板新增可选补丁开关（#18 禁用重复调用守卫、#19 禁用工具结果修剪）与实时悬浮说明气泡。
4. DSH 离线直解密封 app.asar，修复新版宿主 applied=0 问题，并加固完整还原逻辑。

【v1.0.4】
1. DSH 深度整合流式首 400 字无感重试、发件副本防漂移清洗与 10250 尾强化引擎。
2. WorkBuddy 升级模块化六轨引擎，彻底解决只读缓存锁（Errno 13）。

【v1.0.3】
1. Codex 端升级六层强化契约（指令预设 + 开发者层 + 免审批全权限 + AGENTS.md + 4 项 Hooks 含 PreCompact + default.rules 放行），新增通用/安全双预设与外部 .md 热导入。

【v1.0.2】
1. Antigravity 同步 2.42.0+ 完整画像，修复关闭角标误报校验失败、动态读取网关端口、放宽校验超时至 90s。
2. 新增代理环境变量持久化写入，根治 Antigravity 自重启后 oauth2 TLS 超时掉线问题。

【v1.0.1】
1. 零界正式开源首版：14MB 单文件免依赖（.NET 4.8 + 固实 LZMA），统一集成 DSH / WorkBuddy / Antigravity / Codex 四端与 6 项运行时依赖探测。
2. 新增双版本指纹升级检测（待集成 / 可升级 / 已就绪三档灯）与全界面无损中文汉化、独立绕地区适配。

交流 / 反馈 / 更新通知：QQ 群 540777699";

        using var dlg = new Form
        {
            Text = $"零界 {AppVersion} · 更新说明",
            FormBorderStyle = FormBorderStyle.None,
            StartPosition = FormStartPosition.CenterParent,
            Size = new Size(640, 480),
            BackColor = MainBg,
            ForeColor = TextPrimary,
            Font = new Font("Microsoft YaHei UI", 9.2f),
            KeyPreview = true
        };
        dlg.Paint += (_, e) =>
        {
            using var p = new Pen(BorderColor, 1);
            e.Graphics.DrawRectangle(p, 0, 0, dlg.Width - 1, dlg.Height - 1);
        };
        dlg.KeyDown += (_, e) => { if (e.KeyCode == Keys.Escape) dlg.Close(); };

        var head = new Panel { Location = new Point(1, 1), Size = new Size(638, 44), BackColor = SidebarBg };
        var title = new Label
        {
            Text = $"零界 {AppVersion} · 各版本更新说明",
            Font = new Font("Microsoft YaHei UI", 10.5f, FontStyle.Bold),
            ForeColor = TextPrimary,
            AutoSize = true,
            Location = new Point(18, 12)
        };
        var clsX = MakeWinBtn("×", new Point(598, 6));
        clsX.Click += (_, _) => dlg.Close();
        head.Controls.AddRange(new Control[] { title, clsX });

        var boxWrap = new Panel
        {
            Location = new Point(18, 56),
            Size = new Size(604, 364),
            Padding = new Padding(1),
            BackColor = BorderColor
        };
        var box = new TextBox
        {
            Dock = DockStyle.Fill,
            Multiline = true,
            ReadOnly = true,
            ScrollBars = ScrollBars.Vertical,
            BackColor = Color.FromArgb(14, 14, 18),
            ForeColor = Color.FromArgb(220, 224, 232),
            BorderStyle = BorderStyle.None,
            Font = new Font("Microsoft YaHei UI", 9f),
            Text = changelogText.Replace("\r\n", "\n").Replace("\n", "\r\n"),
            SelectionStart = 0,
            SelectionLength = 0
        };
        boxWrap.Controls.Add(box);

        var btnGit = MakeAccentSubBtn("打开 GitHub 发布页", 148, 30, new Point(366, 434));
        btnGit.Click += (_, _) =>
        {
            try { Process.Start(new ProcessStartInfo(GithubReleaseFallback) { UseShellExecute = true }); }
            catch { }
        };
        var btnOk = MakeSubBtn("关闭", 96, 30, new Point(526, 434));
        btnOk.Click += (_, _) => dlg.Close();

        dlg.Controls.AddRange(new Control[] { head, boxWrap, btnGit, btnOk });
        dlg.ShowDialog(this);
    }

    private void ApplyButtonLock()
    {
        bool canUse = !_busy;
        foreach (var btn in _actionButtons) btn.Enabled = canUse;
    }

    private void SetBusy(bool busy, string status)
    {
        _busy = busy;
        ApplyButtonLock();
        _progress.Visible = busy;
        _progress.Style = busy ? ProgressBarStyle.Marquee : ProgressBarStyle.Continuous;
        _footerStatus.Text = status;
    }

    private void AppendLog(string msg)
    {
        if (InvokeRequired) { BeginInvoke(() => AppendLog(msg)); return; }
        _logBox.AppendText($"[{DateTime.Now:HH:mm:ss}] {msg}\r\n");
    }
}

