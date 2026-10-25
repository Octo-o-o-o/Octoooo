using System.Drawing.Drawing2D;

namespace Anyvia;

// Native radio buttons retain their checked state and accessibility semantics.
// The shell owns selection so a failed asynchronous open cannot leave a false mode.
internal sealed class PanelModeSwitch : UserControl
{
    private Font? selectedFont;
    public RadioButton Compact { get; }
    public RadioButton Full { get; }
    public bool Expanded => Full.Checked;
    public event Action<bool>? ModeRequested;

    public PanelModeSwitch()
    {
        DoubleBuffered = true; ResizeRedraw = true;
        AutoSize = true; AutoSizeMode = AutoSizeMode.GrowAndShrink;
        MinimumSize = new(216, 52); Margin = Padding.Empty; TabStop = false;
        BackColor = DesktopStyle.Paper; Font = DesktopStyle.UiFont;
        AccessibleName = "面板模式"; AccessibleRole = AccessibleRole.Grouping;
        AccessibleDescription = "简洁面板与完整面板在同一窗口切换；完整面板在本机网关启动后可用。";
        Compact = new ModeOption(this, "简洁面板", false) { Checked = true, TabStop = true };
        Full = new ModeOption(this, "完整面板", true) { Enabled = false, TabStop = false };
        Controls.Add(Compact); Controls.Add(Full);
    }

    public void SetExpanded(bool expanded)
    {
        Compact.Checked = !expanded; Full.Checked = expanded;
        Compact.TabStop = !expanded; Full.TabStop = expanded;
        Invalidate(true);
    }

    public void SetAvailability(bool ready, bool busy)
    {
        Compact.Enabled = !busy; Full.Enabled = ready && !busy;
    }

    public void FocusSelected() => (Expanded ? Full : Compact).Focus();

    private void Request(bool expanded)
    {
        var choice = expanded ? Full : Compact;
        if (choice.Enabled && expanded != Expanded) ModeRequested?.Invoke(expanded);
    }

    protected override void OnFontChanged(EventArgs e)
    {
        selectedFont?.Dispose(); selectedFont = new Font(Font, FontStyle.Bold);
        base.OnFontChanged(e); PerformLayout(); Invalidate(true);
    }

    public override Size GetPreferredSize(Size proposedSize)
    {
        float scale = DeviceDpi / 96f;
        var text = TextRenderer.MeasureText("完整面板", selectedFont ?? Font);
        return new(Math.Max(MinimumSize.Width, 2 * (text.Width + (int)(32 * scale)) + (int)(8 * scale)),
            Math.Max(MinimumSize.Height, Math.Max((int)(44 * scale), text.Height + (int)(16 * scale)) + (int)(8 * scale)));
    }

    protected override void OnLayout(LayoutEventArgs e)
    {
        base.OnLayout(e);
        if (Compact is null || Full is null) return;
        int inset = Math.Max(1, (int)(4 * DeviceDpi / 96f)), width = Math.Max(0, Width - inset * 2);
        Compact.Bounds = new(inset, inset, width / 2, Math.Max(0, Height - inset * 2));
        Full.Bounds = new(inset + width / 2, inset, width - width / 2, Math.Max(0, Height - inset * 2));
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        e.Graphics.Clear(Parent?.BackColor ?? DesktopStyle.Paper);
        if (Width < 2 || Height < 2) return;
        e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
        using var path = DesktopStyle.Rounded(new(0, 0, Width - 1, Height - 1), (int)(12 * DeviceDpi / 96f));
        using var fill = new SolidBrush(DesktopStyle.Soft);
        using var stroke = new Pen(DesktopStyle.Border);
        e.Graphics.FillPath(fill, path); e.Graphics.DrawPath(stroke, path);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) selectedFont?.Dispose();
        base.Dispose(disposing);
    }

    private sealed class ModeOption : RadioButton
    {
        private readonly PanelModeSwitch owner;
        private readonly bool expanded;
        private bool hovered;

        public ModeOption(PanelModeSwitch owner, string text, bool expanded)
        {
            this.owner = owner; this.expanded = expanded;
            Text = AccessibleName = text; AccessibleRole = AccessibleRole.RadioButton;
            AccessibleDescription = expanded ? "在当前窗口展开完整面板，保留已有页面和输入" : "在当前窗口显示网关与本机设置，保留完整面板中的页面和输入";
            Appearance = Appearance.Button; AutoCheck = false; AutoSize = false;
            FlatStyle = FlatStyle.Flat; FlatAppearance.BorderSize = 0;
            UseVisualStyleBackColor = false; BackColor = DesktopStyle.Soft;
            Margin = Padding.Empty; Cursor = Cursors.Hand; DoubleBuffered = true; ResizeRedraw = true;
        }

        protected override void OnClick(EventArgs e) { base.OnClick(e); owner.Request(expanded); }
        protected override void OnCheckedChanged(EventArgs e) { base.OnCheckedChanged(e); Invalidate(); }
        protected override void OnMouseEnter(EventArgs e) { hovered = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hovered = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnGotFocus(EventArgs e) { Invalidate(); base.OnGotFocus(e); }
        protected override void OnLostFocus(EventArgs e) { Invalidate(); base.OnLostFocus(e); }

        protected override bool ProcessCmdKey(ref Message message, Keys keyData)
        {
            if (keyData is Keys.Left or Keys.Up or Keys.Home) { owner.Request(false); return true; }
            if (keyData is Keys.Right or Keys.Down or Keys.End) { owner.Request(true); return true; }
            return base.ProcessCmdKey(ref message, keyData);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            e.Graphics.Clear(DesktopStyle.Soft);
            if (Width < 3 || Height < 3) return;
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            var background = Checked ? DesktopStyle.Panel : hovered && Enabled ? ControlPaint.Dark(DesktopStyle.Soft, .03f) : DesktopStyle.Soft;
            using var path = DesktopStyle.Rounded(new(0, 0, Width - 1, Height - 1), (int)(8 * DeviceDpi / 96f));
            using var fill = new SolidBrush(background);
            e.Graphics.FillPath(fill, path);
            if (Checked) { using var stroke = new Pen(DesktopStyle.Border); e.Graphics.DrawPath(stroke, path); }
            var foreground = Enabled ? Checked ? DesktopStyle.Ink : DesktopStyle.Muted : SystemColors.GrayText;
            TextRenderer.DrawText(e.Graphics, Text, Checked ? owner.selectedFont ?? Font : Font, ClientRectangle, foreground,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine);
            if (Focused && ShowFocusCues) { var focus = ClientRectangle; focus.Inflate(-5, -5); ControlPaint.DrawFocusRectangle(e.Graphics, focus, foreground, background); }
        }
    }
}
