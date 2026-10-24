using System.Diagnostics;
using System.Drawing.Imaging;

namespace Anyvia;

// One child layer in the existing window. Frames stay in memory at their
// original pixel size; neither the live WebView nor its text is scaled.
internal sealed class PanelContentTransition : Control
{
    internal const int DurationMilliseconds = 100;
    private readonly System.Windows.Forms.Timer timer = new() { Interval = 15 };
    private readonly Stopwatch clock = new();
    private Bitmap? outgoing, incoming;
    private float progress;
    private TaskCompletionSource? completion;
    internal int PaintedBlendFrames { get; private set; }
    [System.ComponentModel.DesignerSerializationVisibility(System.ComponentModel.DesignerSerializationVisibility.Hidden)]
    internal Func<bool> MotionAllowed { get; set; } = WindowBoundsTransition.SystemMotionAllowed;

    public PanelContentTransition()
    {
        Name = "PanelContentTransition"; Dock = DockStyle.Fill; Visible = false; TabStop = false;
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.Opaque, true);
        BackColor = DesktopStyle.Paper;
        timer.Tick += (_, _) => {
            progress = MotionAllowed() ? Math.Clamp((float)clock.Elapsed.TotalMilliseconds / DurationMilliseconds, 0, 1) : 1;
            Invalidate();
            if (progress >= 1) { timer.Stop(); completion?.TrySetResult(); }
        };
    }

    internal static Bitmap Snapshot(Control control)
    {
        var image = new Bitmap(Math.Max(1, control.ClientSize.Width), Math.Max(1, control.ClientSize.Height));
        try { control.DrawToBitmap(image, new(Point.Empty, image.Size)); return image; }
        catch { image.Dispose(); throw; }
    }

    public void Hold(Bitmap frame)
    {
        Clear(); outgoing = frame; progress = 0; PaintedBlendFrames = 0;
        Visible = true; BringToFront(); Update();
    }

    public Task BlendTo(Bitmap frame)
    {
        incoming?.Dispose(); incoming = frame;
        completion = new(TaskCreationOptions.RunContinuationsAsynchronously);
        progress = 0; clock.Restart(); timer.Start(); return completion.Task;
    }

    public void Freeze() { timer.Stop(); clock.Stop(); completion?.TrySetResult(); }

    protected override void OnPaint(PaintEventArgs e)
    {
        e.Graphics.Clear(DesktopStyle.Paper);
        if (outgoing is not null) e.Graphics.DrawImageUnscaled(outgoing, Point.Empty);
        if (incoming is not null) {
            using var alpha = new ImageAttributes();
            alpha.SetColorMatrix(new ColorMatrix { Matrix33 = progress });
            e.Graphics.DrawImage(incoming, new Rectangle(Point.Empty, incoming.Size), 0, 0, incoming.Width, incoming.Height, GraphicsUnit.Pixel, alpha);
            if (progress > 0 && progress < 1) PaintedBlendFrames++;
        }
        base.OnPaint(e);
    }

    public void Clear()
    {
        timer.Stop(); clock.Reset(); Visible = false;
        outgoing?.Dispose(); outgoing = null; incoming?.Dispose(); incoming = null;
        completion?.TrySetResult(); completion = null;
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) { Clear(); timer.Dispose(); }
        base.Dispose(disposing);
    }
}

internal sealed class PanelViewport : Panel
{
    public PanelViewport() { DoubleBuffered = true; ResizeRedraw = true; BackColor = DesktopStyle.Paper; }
}
