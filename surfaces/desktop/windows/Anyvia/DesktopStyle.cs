using System.Drawing.Drawing2D;
using System.Reflection;
using Microsoft.Win32;

namespace Anyvia;

// Matches apps/web/src/owner/product-owner.css and docs/brand/README.md.
internal static class DesktopStyle
{
    public static Color Paper => SystemInformation.HighContrast ? SystemColors.Window : ColorTranslator.FromHtml("#F7F5F0");
    public static Color Panel => SystemInformation.HighContrast ? SystemColors.Window : ColorTranslator.FromHtml("#FFFDFA");
    public static Color Ink => SystemInformation.HighContrast ? SystemColors.WindowText : ColorTranslator.FromHtml("#202320");
    public static Color Muted => SystemInformation.HighContrast ? SystemColors.WindowText : ColorTranslator.FromHtml("#5E625D");
    public static Color Border => SystemInformation.HighContrast ? SystemColors.WindowText : ColorTranslator.FromHtml("#DCDED5");
    public static Color Accent => SystemInformation.HighContrast ? SystemColors.Highlight : ColorTranslator.FromHtml("#9E4F33");
    public static Color Soft => SystemInformation.HighContrast ? SystemColors.Window : ColorTranslator.FromHtml("#F0EDE5");
    public static Font UiFont { get; } = new("Microsoft YaHei UI", 10);
    public static Icon AppIcon { get; } = LoadIcon("anyvia.ico", new(256, 256));

    internal static Icon LoadIcon(string name, Size size)
    {
        using var source = Assembly.GetExecutingAssembly().GetManifestResourceStream("Anyvia.Assets." + name)
            ?? throw new InvalidOperationException("安装包缺少 Anyvia 品牌图标");
        using var icon = new Icon(source, size);
        return (Icon)icon.Clone();
    }

    public static Icon CreateTrayIcon()
    {
        bool light = SystemColors.Window.GetBrightness() >= 0.5f;
        if (!SystemInformation.HighContrast) {
            using var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");
            if (key?.GetValue("SystemUsesLightTheme") is int value) light = value != 0;
        }
        return LoadIcon(light ? "anyvia-tray-light.ico" : "anyvia-tray-dark.ico", new(DesktopShell.TrayIconSize, DesktopShell.TrayIconSize));
    }

    public static Image CreateBrandImage() { using var icon = LoadIcon("anyvia-tray-light.ico", new(256, 256)); return icon.ToBitmap(); }

    public static void Apply(Form form)
    {
        // Programmatic forms must finish adding their controls before the first
        // DPI layout, just as a designer-generated InitializeComponent does.
        form.SuspendLayout();
        form.Font = UiFont;
        form.BackColor = Paper;
        form.ForeColor = Ink;
        form.Icon = AppIcon;
        form.HandleCreated += (_, _) => DesktopShell.ConfigureWindow(form.Handle);
    }

    public static void CompleteLayout(Form form)
    {
        form.AutoScaleDimensions = new(96, 96);
        form.AutoScaleMode = AutoScaleMode.Dpi;
        form.ResumeLayout(false);
        form.PerformLayout();
    }

    public static GraphicsPath Rounded(Rectangle rectangle, int radius)
    {
        var path = new GraphicsPath();
        int diameter = Math.Min(radius * 2, Math.Min(rectangle.Width, rectangle.Height));
        path.AddArc(rectangle.Left, rectangle.Top, diameter, diameter, 180, 90);
        path.AddArc(rectangle.Right - diameter, rectangle.Top, diameter, diameter, 270, 90);
        path.AddArc(rectangle.Right - diameter, rectangle.Bottom - diameter, diameter, diameter, 0, 90);
        path.AddArc(rectangle.Left, rectangle.Bottom - diameter, diameter, diameter, 90, 90);
        path.CloseFigure();
        return path;
    }

    public static Label Label(string text, float size = 10, bool bold = false, bool muted = false) => new()
    {
        Text = text, AutoSize = true, ForeColor = muted ? Muted : Ink,
        Font = new Font(UiFont.FontFamily, size, bold ? FontStyle.Bold : FontStyle.Regular),
        Margin = new(0, 0, 0, 8), UseMnemonic = false
    };
}

internal sealed class BrandCard : Panel
{
    public BrandCard()
    {
        DoubleBuffered = true; ResizeRedraw = true;
        BackColor = DesktopStyle.Paper;
        Padding = new(20); Margin = new(0, 0, 0, 16);
        AutoSize = true; AutoSizeMode = AutoSizeMode.GrowAndShrink;
        Dock = DockStyle.Fill;
    }
    protected override void OnPaint(PaintEventArgs e)
    {
        e.Graphics.Clear(Parent?.BackColor ?? DesktopStyle.Panel);
        e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
        if (Width < 2 || Height < 2) return;
        using var path = DesktopStyle.Rounded(new(0, 0, Width - 1, Height - 1), (int)(14 * DeviceDpi / 96f));
        using var fill = new SolidBrush(DesktopStyle.Panel);
        using var stroke = new Pen(DesktopStyle.Border);
        e.Graphics.FillPath(fill, path); e.Graphics.DrawPath(stroke, path);
        base.OnPaint(e);
    }
}

internal sealed class BrandButton : Button
{
    private bool hovered;
    private bool pressed;
    private readonly bool primary;
    public BrandButton(string text, bool primary = false)
    {
        Text = text; this.primary = primary; AutoSize = true;
        AutoSizeMode = AutoSizeMode.GrowAndShrink; DoubleBuffered = true; ResizeRedraw = true;
        MinimumSize = new(80, 44); Padding = new(16, 8, 16, 8); Margin = new(0, 0, 8, 8);
        FlatStyle = FlatStyle.Flat; FlatAppearance.BorderSize = 0;
        UseVisualStyleBackColor = false; Cursor = Cursors.Hand;
        Font = DesktopStyle.UiFont;
    }
    public override Size GetPreferredSize(Size proposedSize)
    {
        float scale = DeviceDpi / 96f;
        var text = TextRenderer.MeasureText(Text, Font, Size.Empty, TextFormatFlags.SingleLine);
        return new(Math.Max((int)(80 * scale), text.Width + (int)(32 * scale)),
            Math.Max((int)(44 * scale), text.Height + (int)(16 * scale)));
    }
    protected override void OnMouseEnter(EventArgs e) { hovered = true; Invalidate(); base.OnMouseEnter(e); }
    protected override void OnMouseLeave(EventArgs e) { hovered = false; pressed = false; Invalidate(); base.OnMouseLeave(e); }
    protected override void OnMouseDown(MouseEventArgs e) { if (e.Button == MouseButtons.Left) pressed = true; Invalidate(); base.OnMouseDown(e); }
    protected override void OnMouseUp(MouseEventArgs e) { pressed = false; Invalidate(); base.OnMouseUp(e); }
    protected override void OnKeyDown(KeyEventArgs e) { if (e.KeyCode == Keys.Space) pressed = true; Invalidate(); base.OnKeyDown(e); }
    protected override void OnKeyUp(KeyEventArgs e) { pressed = false; Invalidate(); base.OnKeyUp(e); }
    protected override void OnLostFocus(EventArgs e) { pressed = false; Invalidate(); base.OnLostFocus(e); }
    protected override void OnPaint(PaintEventArgs e)
    {
        e.Graphics.Clear(Parent?.BackColor ?? DesktopStyle.Panel);
        e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
        if (Width < 2 || Height < 2) return;
        using var path = DesktopStyle.Rounded(new(1, 1, Width - 3, Height - 3), (int)(10 * DeviceDpi / 96f));
        var background = !Enabled ? DesktopStyle.Soft : primary ? DesktopStyle.Accent : hovered ? DesktopStyle.Soft : DesktopStyle.Panel;
        if (Enabled && (pressed || primary && hovered)) background = ControlPaint.Dark(background, pressed ? 0.12f : 0.05f);
        var foreground = !Enabled ? DesktopStyle.Muted : primary ? SystemColors.HighlightText : DesktopStyle.Ink;
        using var fill = new SolidBrush(background);
        using var stroke = new Pen(primary && Enabled ? DesktopStyle.Accent : DesktopStyle.Border);
        e.Graphics.FillPath(fill, path); e.Graphics.DrawPath(stroke, path);
        TextRenderer.DrawText(e.Graphics, Text, Font, ClientRectangle, foreground,
            TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine);
        if (Focused && ShowFocusCues)
        {
            var focus = ClientRectangle; focus.Inflate(-6, -6);
            ControlPaint.DrawFocusRectangle(e.Graphics, focus, foreground, background);
        }
    }
}
