using System.Diagnostics;
using System.Runtime.InteropServices;

namespace Anyvia;

// Animate only the native frame; GatewaySetupForm pins the content viewport.
// No nested message loop, WebView transform, extra window or global timer change.
internal sealed class WindowBoundsTransition : IDisposable
{
    internal const int DurationMilliseconds = 250;
    private readonly Form form;
    private readonly Func<bool> motionAllowed;
    private readonly System.Windows.Forms.Timer timer = new() { Interval = 15 };
    private readonly Stopwatch clock = new();
    private Rectangle start, target;
    private Action? finished;
    private TaskCompletionSource? completion;
    private bool disposed;
    public Task Settled => completion?.Task ?? Task.CompletedTask;
    public bool Running => finished is not null;

    [DllImport("user32.dll", EntryPoint = "SystemParametersInfoW")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SystemParametersInfo(uint action, uint parameter, [MarshalAs(UnmanagedType.Bool)] out bool value, uint flags);
    internal static bool SystemMotionAllowed() => SystemParametersInfo(0x1042, 0, out bool enabled, 0) && enabled;

    public WindowBoundsTransition(Form form, Func<bool>? motionAllowed = null)
    {
        this.form = form; this.motionAllowed = motionAllowed ?? SystemMotionAllowed;
        timer.Tick += (_, _) => {
            if (form.IsDisposed) { Dispose(); return; }
            if (!form.Visible || form.WindowState != FormWindowState.Normal) { Finish(false); return; }
            double progress = clock.Elapsed.TotalMilliseconds / DurationMilliseconds;
            if (progress >= 1 || !this.motionAllowed()) { Finish(); return; }
            form.Bounds = Interpolate(start, target, progress);
        };
    }

    public void MoveTo(Rectangle bounds, bool animate, Action onFinished)
    {
        if (disposed || form.IsDisposed) return;
        timer.Stop(); clock.Reset();
        // Superseding a request starts from the frame's actual current bounds.
        // Resolve old waiters; only the newest request may reveal its content.
        completion?.TrySetResult(); completion = new(TaskCreationOptions.RunContinuationsAsynchronously);
        start = form.Bounds; target = bounds; finished = onFinished;
        if (!animate || start == target || !form.Visible || form.WindowState != FormWindowState.Normal || !motionAllowed()) { Finish(); return; }
        clock.Start(); timer.Start();
    }

    public void Finish(bool snapToTarget = true)
    {
        if (disposed) return;
        timer.Stop(); clock.Stop();
        var reveal = finished; var waiter = completion; finished = null;
        if (reveal is null) return;
        try { if (snapToTarget && !form.IsDisposed) form.Bounds = target; if (!form.IsDisposed) reveal(); }
        finally { waiter?.TrySetResult(); }
    }

    internal static Rectangle Interpolate(Rectangle from, Rectangle to, double progress)
    {
        if (progress <= 0) return from; if (progress >= 1) return to;
        // Fluent point-to-point curve: cubic-bezier(.55, .55, 0, 1).
        double low = 0, high = 1, t = progress;
        for (int i = 0; i < 16; i++) {
            t = (low + high) / 2; double inverse = 1 - t;
            double x = 3 * inverse * inverse * t * .55 + t * t * t;
            if (x < progress) low = t; else high = t;
        }
        double rest = 1 - t, eased = 3 * rest * rest * t * .55 + 3 * rest * t * t + t * t * t;
        int Blend(int a, int b) => (int)Math.Round(a + (b - a) * eased);
        return new(Blend(from.X, to.X), Blend(from.Y, to.Y), Blend(from.Width, to.Width), Blend(from.Height, to.Height));
    }

    public void Dispose()
    {
        if (disposed) return; disposed = true;
        timer.Stop(); timer.Dispose(); clock.Stop(); finished = null; completion?.TrySetResult();
    }
}
