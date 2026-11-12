using System.Drawing.Drawing2D;
using System.Reflection;
using Microsoft.Win32;

namespace Anyvia;

// Matches apps/web/src/owner/product-owner.css and docs/brand/README.md.
internal static class DesktopStyle
{
    public static Color Paper => DesktopTheme.Palette.Canvas;
    public static Color Panel => DesktopTheme.Palette.Surface;
    public static Color Ink => DesktopTheme.Palette.Text;
    public static Color Muted => DesktopTheme.Palette.Muted;
    public static Color Border => DesktopTheme.Palette.Border;
    public static Color ControlBorder => DesktopTheme.Palette.ControlBorder;
    public static Color Accent => DesktopTheme.Palette.Action;
    public static Color OnAccent => DesktopTheme.Palette.OnAction;
    public static Color Hover => DesktopTheme.Palette.ActionHover;
    public static Color Pressed => DesktopTheme.Palette.ActionPressed;
    public static Color Focus => DesktopTheme.Palette.Focus;
    public static Color Selection => DesktopTheme.Palette.Selection;
    public static Color OnSelection => DesktopTheme.Palette.OnSelection;
    public static Color Soft => DesktopTheme.Palette.Inset;
    // 12pt = 16 logical CSS px; DPI scaling happens once in WinForms.
    public const float BodySize = 12;
    public const float CaptionSize = 10.5f;
    public const float TitleSize = 18;
    public static Font UiFont { get; } = new("Microsoft YaHei UI", BodySize);
    public static string AppIconName => DesktopTheme.Dark ? "anyvia-app-dark.ico" : "anyvia-app.ico";
    public static Icon AppIcon => LoadIcon(AppIconName, new(256, 256));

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

    public static Image CreateBrandImage() {
        string resource = DesktopTheme.Monochrome ? "anyvia-header-mono.png" : Paper.GetBrightness() < 0.5f ? "anyvia-header-dark.png" : "anyvia-header.png";
        using var source = Assembly.GetExecutingAssembly().GetManifestResourceStream("Anyvia.Assets." + resource)
            ?? throw new InvalidOperationException("安装包缺少 Anyvia 品牌标志");
        using var image = Image.FromStream(source); return new Bitmap(image);
    }

    public static void Apply(Form form)
    {
        // Programmatic forms must finish adding their controls before the first
        // DPI layout, just as a designer-generated InitializeComponent does.
        form.SuspendLayout();
        form.Font = UiFont;
        form.BackColor = Paper;
        form.ForeColor = Ink;
        form.Icon = AppIcon;
        DesktopTheme.Register(form);
        form.HandleCreated += (_, _) => { if (form.TopLevel) DesktopShell.ConfigureWindow(form.Handle); DesktopShell.ConfigureCaption(form); };
        form.Activated += (_, _) => DesktopShell.ConfigureCaption(form, true);
        form.Deactivate += (_, _) => DesktopShell.ConfigureCaption(form, false);
        form.BackColorChanged += (_, _) => DesktopShell.ConfigureCaption(form);
        form.SystemColorsChanged += (_, _) => DesktopShell.ConfigureCaption(form);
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

    public static Label Label(string text, float size = BodySize, bool bold = false, bool muted = false) => new()
    {
        Text = text, AutoSize = true, ForeColor = muted ? Muted : Ink,
        Font = new Font(UiFont.FontFamily, size, bold ? FontStyle.Bold : FontStyle.Regular),
        Margin = new(0, 0, 0, 8), UseMnemonic = false
    };
}

// TableLayoutPanel otherwise stretches its last automatic row into the old
// height after wrapped text shrinks. Measure a stack from its controls, never
// from the rows' previously allocated heights.
internal sealed class ContentStack : TableLayoutPanel
{
    public ContentStack()
    {
        AutoSize = true; AutoSizeMode = AutoSizeMode.GrowAndShrink; Dock = DockStyle.Top;
        ColumnCount = 1; GrowStyle = TableLayoutPanelGrowStyle.AddRows; Margin = Padding.Empty;
        ColumnStyles.Add(new(SizeType.Percent, 100)); BackColor = DesktopStyle.Paper;
    }
    public override Size GetPreferredSize(Size proposedSize)
    {
        if (!Visible) return base.GetPreferredSize(proposedSize);
        int width = proposedSize.Width > 0 ? proposedSize.Width : Width;
        int height = Padding.Vertical;
        foreach (Control child in Controls) {
            if (!child.Visible) continue;
            int available = Math.Max(1, width - Padding.Horizontal - child.Margin.Horizontal);
            height += (child.AutoSize ? child.GetPreferredSize(new(available, 0)).Height : Math.Max(child.Height, child.MinimumSize.Height)) + child.Margin.Vertical;
        }
        return new(Math.Max(1, width), Math.Max(MinimumSize.Height, height));
    }
}

internal sealed class BrandCard : TableLayoutPanel
{
    public BrandCard()
    {
        DoubleBuffered = true; ResizeRedraw = true;
        BackColor = DesktopStyle.Paper;
        Padding = new(24); Margin = new(0, 0, 0, 16);
        AutoSize = true; AutoSizeMode = AutoSizeMode.GrowAndShrink;
        Dock = DockStyle.Fill; ColumnCount = 1; RowCount = 1;
        ColumnStyles.Add(new(SizeType.Percent, 100)); RowStyles.Add(new(SizeType.AutoSize));
    }
    public override Size GetPreferredSize(Size proposedSize)
    {
        if (!Visible) return base.GetPreferredSize(proposedSize);
        int width = proposedSize.Width > 0 ? proposedSize.Width : Width;
        int height = Padding.Vertical;
        foreach (Control child in Controls) if (child.Visible) height += child.GetPreferredSize(new(Math.Max(1, width - Padding.Horizontal), 0)).Height + child.Margin.Vertical;
        return new(Math.Max(1, width), height);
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
    private string? shortcutHint;
    [System.ComponentModel.DesignerSerializationVisibility(System.ComponentModel.DesignerSerializationVisibility.Hidden)]
    public string? ShortcutHint { get => shortcutHint; set { if (shortcutHint == value) return; shortcutHint = value; Parent?.PerformLayout(this, nameof(ShortcutHint)); Invalidate(); } }
    private Font HintFont() => new("Consolas", DesktopStyle.CaptionSize * Font.Size / DesktopStyle.BodySize);
    public bool Primary { get; }
    public BrandButton(string text, bool primary = false)
    {
        Text = text; Primary = primary; AutoSize = true;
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
        int hint = 0;
        if (!string.IsNullOrEmpty(ShortcutHint)) { using var hintFont = HintFont(); hint = TextRenderer.MeasureText(ShortcutHint, hintFont).Width + (int)(28 * scale); }
        return new(Math.Max((int)(80 * scale), text.Width + (int)(32 * scale) + hint),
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
        var background = !Enabled ? DesktopStyle.Soft : Primary ? pressed ? DesktopStyle.Pressed : hovered ? DesktopStyle.Hover : DesktopStyle.Accent : hovered || pressed ? DesktopStyle.Soft : DesktopStyle.Panel;
        var foreground = !Enabled ? DesktopStyle.Muted : Primary ? DesktopStyle.OnAccent : DesktopStyle.Ink;
        using var fill = new SolidBrush(background);
        using var stroke = new Pen(Primary && Enabled ? background : DesktopStyle.ControlBorder);
        e.Graphics.FillPath(fill, path); e.Graphics.DrawPath(stroke, path);
        if (string.IsNullOrEmpty(ShortcutHint)) TextRenderer.DrawText(e.Graphics, Text, Font, ClientRectangle, foreground,
            TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine | (ShowKeyboardCues ? 0 : TextFormatFlags.HidePrefix));
        else {
            float scale = DeviceDpi / 96f;
            using var hintFont = HintFont(); int hintWidth = TextRenderer.MeasureText(ShortcutHint, hintFont).Width + (int)(16 * scale);
            var hintBox = new Rectangle(Width - (int)(16 * scale) - hintWidth, (Height - (int)(28 * scale)) / 2, hintWidth, (int)(28 * scale));
            using var hintPath = DesktopStyle.Rounded(hintBox, (int)(4 * scale)); e.Graphics.DrawPath(stroke, hintPath);
            TextRenderer.DrawText(e.Graphics, ShortcutHint, hintFont, hintBox, Enabled ? DesktopStyle.Muted : foreground, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine);
            var textBox = new Rectangle((int)(16 * scale), 0, hintBox.Left - (int)(28 * scale), Height);
            TextRenderer.DrawText(e.Graphics, Text, Font, textBox, foreground, TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine);
        }
        if (Focused && ShowFocusCues)
        {
            var focus = ClientRectangle; focus.Inflate(-6, -6);
            ControlPaint.DrawFocusRectangle(e.Graphics, focus, foreground, background);
        }
    }
}
