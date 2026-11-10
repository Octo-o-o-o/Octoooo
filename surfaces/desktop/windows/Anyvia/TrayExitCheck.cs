using System.Text.Json;

namespace Anyvia;

// A real desktop context with a synthetic gateway home. The test drives the
// same tray menu item as the user; no real gateway or account is accessed.
internal static class TrayExitCheck
{
    public static void Run(string home, string report, string scenario)
    {
        if (Directory.Exists(home)) throw new InvalidOperationException("Tray exit check requires a new synthetic home");
        if (scenario is not ("hidden" or "minimized" or "busy")) throw new ArgumentException("Unknown tray exit scenario");
        Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(report))!);
        using var host = new GatewayHost(home);
        using var desktop = new DesktopContext(host);
        var window = desktop.TestWindow;
        bool monitoring = false, reopened = false, clicked = false, quitEnabled = true;
        string? failure = null;
        void Mark(string phase) => File.WriteAllText(report + ".phase", phase);
        Mark("waiting-for-gateway");
        void ObserveWindow() { if (monitoring && window.Visible && window.WindowState != FormWindowState.Minimized) reopened = true; }
        window.VisibleChanged += (_, _) => ObserveWindow();
        window.Resize += (_, _) => ObserveWindow();
        window.Activated += (_, _) => ObserveWindow();
        Application.ThreadExit += (_, _) => {
            bool passed = clicked && quitEnabled && !reopened && failure is null && !host.Ready;
            File.WriteAllText(report, JsonSerializer.Serialize(new { scenario, passed, clicked, quitEnabled, reopened, gatewayStopped = !host.Ready, failure }));
            Environment.ExitCode = passed ? 0 : 1;
        };
        EventHandler? start = null;
        start = async (_, _) => {
            Application.Idle -= start;
            try {
                var deadline = DateTime.UtcNow.AddSeconds(45);
                while ((!host.Ready || desktop.TestBusy) && DateTime.UtcNow < deadline) await Task.Delay(100);
                if (!host.Ready || desktop.TestBusy) throw new InvalidOperationException("Synthetic gateway did not start");
                Mark("opening-full-panel");
                await desktop.TestOpenPanel();
                if (!window.PanelExpanded) throw new InvalidOperationException("Synthetic full panel did not open");
                if (scenario == "minimized") window.WindowState = FormWindowState.Minimized;
                else window.Hide();
                monitoring = true;
                Task? busy = null; TaskCompletionSource? release = null;
                if (scenario == "busy") {
                    release = new(TaskCreationOptions.RunContinuationsAsynchronously);
                    busy = desktop.TestHoldBusy(release.Task);
                    quitEnabled = desktop.TestQuitEnabled;
                }
                Mark("clicking-quit");
                clicked = true; desktop.TestQuit();
                if (release is not null) {
                    await Task.Delay(250);
                    release.SetResult();
                    if (busy is not null) await busy;
                    // Let the old implementation terminate so the report can
                    // record that its first click was unavailable while busy.
                    if (!quitEnabled) desktop.TestQuit();
                }
            } catch (Exception error) {
                failure = error.ToString();
                clicked = true; desktop.TestQuit();
            }
        };
        Application.Idle += start;
        Application.Run(desktop);
    }
}
