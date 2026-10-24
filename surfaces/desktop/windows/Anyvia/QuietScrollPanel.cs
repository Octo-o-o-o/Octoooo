namespace Anyvia;

// Clip the native scrollbar outside the viewport, retaining WinForms' own
// scrolling, accessibility and ScrollControlIntoView behavior. Do not toggle
// WS_VSCROLL/ShowScrollBar: those change the scroll range during layout.
internal class QuietViewport : Panel
{
    public Control Surface { get; }
    private bool arranging;

    public QuietViewport(Control surface)
    {
        Surface = surface;
        TabStop = false;
        Surface.BackColor = BackColor;
        Controls.Add(Surface);
        Surface.ClientSizeChanged += (_, _) => ArrangeViewport();
        Surface.Layout += (_, _) => ArrangeViewport();
        Surface.ControlAdded += (_, e) => { if (e.Control is ScrollBar bar) { bar.VisibleChanged += (_, _) => ArrangeViewport(); bar.SizeChanged += (_, _) => ArrangeViewport(); } };
        foreach (var bar in Surface.Controls.OfType<ScrollBar>()) { bar.VisibleChanged += (_, _) => ArrangeViewport(); bar.SizeChanged += (_, _) => ArrangeViewport(); }
    }

    protected override void OnBackColorChanged(EventArgs e)
    {
        base.OnBackColorChanged(e);
        if (Surface is not null) Surface.BackColor = BackColor;
    }

    protected override void OnLayout(LayoutEventArgs e)
    {
        base.OnLayout(e);
        ArrangeViewport();
    }

    private void ArrangeViewport()
    {
        if (arranging || Surface is null) return;
        arranging = true;
        try {
            // Measure the actual non-client bar, including the current monitor DPI.
            // With no overflow this is zero; the content width stays unchanged.
            for (int i = 0; i < 3; i++) {
                int vertical = Math.Max(0, Surface.Width - Surface.ClientSize.Width) + Surface.Controls.OfType<VScrollBar>().Where(bar => bar.Visible).Select(bar => bar.Width).DefaultIfEmpty(0).Max();
                int horizontal = Math.Max(0, Surface.Height - Surface.ClientSize.Height) + Surface.Controls.OfType<HScrollBar>().Where(bar => bar.Visible).Select(bar => bar.Height).DefaultIfEmpty(0).Max();
                var bounds = new Rectangle(0, 0, ClientSize.Width + vertical, ClientSize.Height + horizontal);
                if (Surface.Bounds == bounds) break;
                Surface.Bounds = bounds;
            }
        } finally { arranging = false; }
    }

}

internal sealed class QuietScrollPanel : QuietViewport
{
    public Panel Content => (Panel)Surface;
    public QuietScrollPanel() : base(new ScrollSurface { AutoScroll = true, TabStop = false, BorderStyle = BorderStyle.None }) { }

    private sealed class ScrollSurface : Panel
    {
        protected override bool ProcessCmdKey(ref Message message, Keys keyData)
        {
            Control? focused = FindForm()?.ActiveControl;
            while (focused is ContainerControl container && container.ActiveControl is not null) focused = container.ActiveControl;
            // Leave editing/navigation keys with numeric and text inputs.
            if (focused is TextBoxBase or UpDownBase or ComboBox) return base.ProcessCmdKey(ref message, keyData);
            int current = -AutoScrollPosition.Y;
            int page = Math.Max(1, ClientSize.Height - Font.Height * 2);
            int? next = keyData switch {
                Keys.PageDown => current + page, Keys.PageUp => current - page,
                Keys.Home or (Keys.Control | Keys.Home) => 0,
                Keys.End or (Keys.Control | Keys.End) => DisplayRectangle.Height,
                _ => null
            };
            if (next is null || !VerticalScroll.Visible) return base.ProcessCmdKey(ref message, keyData);
            AutoScrollPosition = new(0, Math.Clamp(next.Value, 0, Math.Max(0, DisplayRectangle.Height - ClientSize.Height)));
            return true;
        }
    }
}
