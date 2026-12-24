using System.Diagnostics;
using System.Reflection;
using System.Text;
using System.Windows.Forms;

namespace AgentCompatHub;

internal static class Program
{
    public static string CurrentExePath =>
        Assembly.GetEntryAssembly()?.Location ?? Process.GetCurrentProcess().MainModule?.FileName ?? Application.ExecutablePath;

    [STAThread]
    private static int Main(string[] args)
    {
        // Win10/11 启用 TLS 1.2 确保国内镜像 HTTPS 与地区探测稳定
        try { System.Net.ServicePointManager.SecurityProtocol = System.Net.SecurityProtocolType.Tls12 | (System.Net.SecurityProtocolType)12288; } catch { }

        string exePath = CurrentExePath;
        if (!PayloadStore.TryOpen(exePath, out PayloadStore? store, out string error) || store == null)
        {
            if (args.Contains("--self-check"))
            {
                Console.Error.WriteLine($"FAIL: {error}");
                return 2;
            }
            MessageBox.Show(
                $"无法读取内置集成载荷：\n{error}\n\n请确认使用的是打包完成后的发布版 EXE。",
                "零界",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
            return 2;
        }

        using (store)
        {
            if (args.Contains("--self-check"))
            {
                var sb = new StringBuilder();
                var integrators = new Integrators(store);
                void Log(string m) => sb.AppendLine(m);

                var rDsh = integrators.CheckDsh(Log);
                var rWb = integrators.CheckWorkBuddy(Log);
                var rAgy = integrators.CheckAntigravity(Log);
                var rReg = integrators.CheckAntigravityRegion(Log);

                sb.AppendLine($"CHECK_DSH={rDsh.Success} | {rDsh.Summary}");
                sb.AppendLine($"CHECK_WB={rWb.Success} | {rWb.Summary}");
                sb.AppendLine($"CHECK_AGY={rAgy.Success} | {rAgy.Summary}");
                sb.AppendLine($"CHECK_REGION={rReg.Success} | {rReg.Summary}");

                string reportFile = Path.Combine(Path.GetDirectoryName(exePath)!, "self-check-report.txt");
                File.WriteAllText(reportFile, sb.ToString(), new UTF8Encoding(false));
                return 0;
            }

            string? screenshotPath = null;
            int ssIdx = Array.IndexOf(args, "--screenshot");
            if (ssIdx >= 0 && ssIdx + 1 < args.Length) screenshotPath = args[ssIdx + 1];

            string initialTab = "dsh";
            int tabIdx = Array.IndexOf(args, "--tab");
            if (tabIdx >= 0 && tabIdx + 1 < args.Length) initialTab = args[tabIdx + 1].ToLowerInvariant();

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new MainForm(store, screenshotPath, initialTab));
            return 0;
        }
    }
}
