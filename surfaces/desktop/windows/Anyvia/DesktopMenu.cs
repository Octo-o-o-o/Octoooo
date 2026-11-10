namespace Anyvia;

internal sealed class DesktopMenu : ContextMenuStrip
{
    public ToolStripMenuItem Pending { get; } = new("待处理事项");
    public ToolStripMenuItem DevicePending { get; } = new("设备待授权");
    public ToolStripMenuItem McpPending { get; } = new("MCP 待授权");
    public ToolStripMenuItem Warning { get; } = new("查看异常");
    public ToolStripMenuItem Status { get; } = new("Anyvia") { Enabled = false };
    public ToolStripMenuItem OpenWindow { get; } = new("打开 Anyvia (&O)") { Font = new(DesktopStyle.UiFont, FontStyle.Bold) };
    public ToolStripMenuItem Compact { get; } = new("简洁面板 (&S)");
    public ToolStripMenuItem Full { get; } = new("完整面板 (&F)");
    public ToolStripMenuItem Current { get; } = new("接续当前事项 (&C)");
    public ToolStripMenuItem StartGateway { get; } = new("启动网关 (&R)");
    public ToolStripMenuItem StopGateway { get; } = new("停止网关 (&T)");
    public ToolStripMenuItem HotKey { get; } = new("启用快捷键") { ShortcutKeyDisplayString = "Ctrl+Alt+Space" };
    public ToolStripMenuItem Quit { get; } = new("退出 Anyvia (&Q)");

    public DesktopMenu()
    {
        Items.AddRange([Status, Pending, DevicePending, McpPending, Warning, new ToolStripSeparator(), OpenWindow, Compact, Full, Current,
            new ToolStripSeparator(), StartGateway, StopGateway, HotKey, new ToolStripSeparator(), Quit]);
        Style(this);
        AccessibleName = "Anyvia 托盘菜单";
    }

    public static void Style(ContextMenuStrip menu)
    {
        menu.Font = DesktopStyle.UiFont;
        menu.ShowImageMargin = false; menu.ShowCheckMargin = true;
        menu.BackColor = DesktopStyle.Panel; menu.ForeColor = DesktopStyle.Ink;
        menu.Renderer = new MenuRenderer(); menu.Padding = new(4);
        menu.Opening += (_,_) => { menu.BackColor=DesktopStyle.Panel;menu.ForeColor=DesktopStyle.Ink; };
        // DropDownMenu measures horizontal text/check/shortcut columns itself.
        // Extra horizontal item padding is not included in that measurement.
        foreach (ToolStripItem item in menu.Items) if (item is ToolStripMenuItem) item.Padding = new(0, 7, 0, 7);
    }

    private sealed class MenuRenderer : ToolStripProfessionalRenderer
    {
        public MenuRenderer() : base(new MenuColors()) { }
        protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e)
        {
            e.TextColor=!e.Item.Enabled?DesktopStyle.Muted:e.Item.Selected?DesktopStyle.OnSelection:DesktopStyle.Ink;
            base.OnRenderItemText(e);
        }
        protected override void OnRenderItemCheck(ToolStripItemImageRenderEventArgs e)
        {
            var bounds = e.ImageRectangle;
            float x = bounds.Left + bounds.Width / 2f, y = bounds.Top + bounds.Height / 2f;
            float scale = e.Graphics.DpiX / 96f;
            e.Graphics.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
            using var pen = new Pen(DesktopStyle.Accent, 1.6f * scale) { StartCap = System.Drawing.Drawing2D.LineCap.Round, EndCap = System.Drawing.Drawing2D.LineCap.Round };
            e.Graphics.DrawLines(pen, [new PointF(x - 4 * scale, y), new PointF(x - scale, y + 3 * scale), new PointF(x + 5 * scale, y - 4 * scale)]);
        }
    }

    public void RefreshState(GatewayHost host, bool busy, bool expanded, bool hotKey, bool quitting = false)
    {
        Status.Text = "Anyvia · " + host.Status;
        Compact.Checked = !expanded; Full.Checked = expanded;
        Full.Enabled = Current.Enabled = !busy && host.Ready;
        StartGateway.Enabled = !busy && !host.Ready && host.Recovery is null;
        StartGateway.Text = host.OwnerToken.Length == 0 ? "初始化并启动 (&R)" : "启动网关 (&R)";
        StopGateway.Enabled = !busy && host.Ready;
        HotKey.Checked = hotKey; HotKey.Enabled = !busy;
        OpenWindow.Enabled = Compact.Enabled = !quitting;
        Quit.Enabled = !quitting;
    }

    private sealed class MenuColors : ProfessionalColorTable
    {
        public MenuColors() { UseSystemColors = SystemInformation.HighContrast; }
        public override Color ToolStripDropDownBackground => DesktopStyle.Panel;
        public override Color ImageMarginGradientBegin => DesktopStyle.Panel;
        public override Color ImageMarginGradientMiddle => DesktopStyle.Panel;
        public override Color ImageMarginGradientEnd => DesktopStyle.Panel;
        public override Color MenuItemSelected => DesktopStyle.Selection;
        public override Color MenuItemBorder => DesktopStyle.Border;
        public override Color MenuBorder => DesktopStyle.Border;
        public override Color SeparatorDark => DesktopStyle.Border;
        public override Color SeparatorLight => DesktopStyle.Panel;
        public override Color CheckBackground => DesktopStyle.Soft;
        public override Color CheckSelectedBackground => DesktopStyle.Soft;
    }
}
