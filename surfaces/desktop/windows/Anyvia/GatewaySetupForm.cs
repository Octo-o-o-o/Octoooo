namespace Anyvia;

internal sealed class GatewaySetupForm : Form
{
    public NumericUpDown Port { get; } = new() { Minimum = 1, Maximum = 65535, Value = 8787, Width = 112 };
    public Button StartGateway { get; } = new BrandButton("初始化并启动", true);
    public Button StopGateway { get; } = new BrandButton("停止网关");
    public Button OpenPanel { get; } = new BrandButton("打开完整面板");
    public Button TailscaleSettings { get; } = new BrandButton("Tailscale 接入…");
    public Button AgentProfiles { get; } = new BrandButton("Agent profiles…");
    public Button BackupSchedule { get; } = new BrandButton("自动备份与口令托管…");
    public Button NodeSettings { get; } = new BrandButton("节点参数…");
    public Button RestoreBackup { get; } = new BrandButton("从备份恢复…");
    public Button CreateBackup { get; } = new BrandButton("备份到文件…");
    public Button ExportSettings { get; } = new BrandButton("备份所选参数…");
    public Button ImportSettings { get; } = new BrandButton("恢复所选参数…");
    public Button RestoreLegacy { get; } = new BrandButton("恢复旧版目录…");
    public Button ResumeRecovery { get; } = new BrandButton("核对并继续恢复");
    public Button RollbackRecovery { get; } = new BrandButton("启动前回退原配置");
    public Button CancelRecovery { get; } = new BrandButton("取消恢复，保留现场");
    public CheckBox LoginStartup { get; } = new() { Text = "登录 Windows 时启动", AutoSize = true, Margin = new(0, 4, 0, 12) };
    private readonly Label status = DesktopStyle.Label("尚未初始化", 13, true);
    private readonly Label address = DesktopStyle.Label("初始化后可连接本机网关。", muted: true);
    private readonly Label recoveryNote = DesktopStyle.Label("从备份恢复资料，或核对上次未完成的恢复任务。", muted: true);
    private readonly FlowLayoutPanel recoveryActions;
    private readonly List<Label> wrapping = [];
    private readonly PictureBox brand;
    private readonly Panel scroll;
    private readonly TableLayoutPanel body;

    public GatewaySetupForm(string home)
    {
        DesktopStyle.Apply(this);
        Text = "Anyvia · 本机网关";
        ClientSize = new(780, 820); MinimumSize = new(650, 580);
        StartPosition = FormStartPosition.CenterScreen;
        scroll = new Panel { Dock = DockStyle.Fill, AutoScroll = true, BackColor = DesktopStyle.Paper };
        body = Stack(); body.Padding = new(28, 24, 28, 16); body.BackColor = DesktopStyle.Paper;
        scroll.Controls.Add(body); Controls.Add(scroll);

        var header = new TableLayoutPanel { AutoSize = true, Dock = DockStyle.Fill, ColumnCount = 2, Margin = new(0, 0, 0, 20) };
        header.ColumnStyles.Add(new(SizeType.Absolute, 64)); header.ColumnStyles.Add(new(SizeType.Percent, 100));
        brand = new PictureBox { Image = DesktopStyle.CreateBrandImage(), Size = new(52, 52), SizeMode = PictureBoxSizeMode.Zoom, Margin = new(0, 4, 12, 0), TabStop = false };
        var heading = Stack(); heading.BackColor = DesktopStyle.Paper;
        heading.Controls.Add(DesktopStyle.Label("Anyvia", 25, true));
        heading.Controls.Add(DesktopStyle.Label("本机网关 · 连接你的设备与事项", 11, muted: true));
        header.Controls.Add(brand, 0, 0); header.Controls.Add(heading, 1, 0); body.Controls.Add(header);

        var gateway = Section("网关状态");
        gateway.Controls.Add(Wrap(status)); gateway.Controls.Add(Wrap(address));
        var portRow = new FlowLayoutPanel { AutoSize = true, Dock = DockStyle.Fill, Margin = new(0, 8, 0, 12), BackColor = DesktopStyle.Panel };
        var portLabel = DesktopStyle.Label("本机端口"); portLabel.Margin = new(0, 4, 12, 0);
        Port.Font = new("Consolas", 12); Port.BackColor = DesktopStyle.Panel; Port.ForeColor = DesktopStyle.Ink;
        Port.BorderStyle = BorderStyle.FixedSingle; Port.Margin = new(0, 0, 16, 0); Port.AccessibleName = "本机端口";
        var local = DesktopStyle.Label("仅本机连接", muted: true); local.Margin = new(0, 4, 0, 0);
        portRow.Controls.AddRange([portLabel, Port, local]); gateway.Controls.Add(portRow);
        gateway.Controls.Add(Actions(StartGateway, StopGateway, OpenPanel));
        gateway.Controls.Add(Wrap(DesktopStyle.Label("首次连接可查看事项、标为已读及测试回发。默认不扫描会话，不启用语音或模型。", muted: true)));

        var preferences = Section("本机设置");
        preferences.Controls.Add(Actions(NodeSettings, AgentProfiles, TailscaleSettings));
        preferences.Controls.Add(DesktopStyle.Label("数据目录", 9, muted: true));
        var directory = DesktopStyle.Label(home); directory.AutoEllipsis = false;
        preferences.Controls.Add(Wrap(directory)); preferences.Controls.Add(LoginStartup);

        var recovery = Section("备份与恢复");
        recovery.Controls.Add(Wrap(recoveryNote)); recovery.Controls.Add(Actions(CreateBackup, RestoreBackup, RestoreLegacy));
        recovery.Controls.Add(Actions(ExportSettings, ImportSettings, BackupSchedule));
        recoveryActions = Actions(ResumeRecovery, RollbackRecovery, CancelRecovery);
        recovery.Controls.Add(recoveryActions);
        recovery.Controls.Add(Wrap(DesktopStyle.Label("恢复中断时会保留任务记录与两份资料。已尝试启动的恢复实例需先核对，再继续恢复或保留现场修复。", 9, muted: true)));

        var footer = DesktopStyle.Label("关闭窗口后仍在托盘运行。退出 Anyvia 只停止本 App 启动的网关。", 9, muted: true);
        footer.Margin = new(0, 0, 0, 8); body.Controls.Add(Wrap(footer));
        scroll.ClientSizeChanged += (_, _) => FitContent();
        Shown += (_, _) => FitContent();
        DesktopStyle.CompleteLayout(this);
        FitContent();
    }

    private static TableLayoutPanel Stack() => new()
    {
        AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, Dock = DockStyle.Top,
        ColumnCount = 1, GrowStyle = TableLayoutPanelGrowStyle.AddRows,
        Margin = Padding.Empty, BackColor = DesktopStyle.Panel,
        ColumnStyles = { new(SizeType.Percent, 100) }
    };
    private TableLayoutPanel Section(string title)
    {
        var card = new BrandCard(); var contents = Stack();
        var label = DesktopStyle.Label(title, 10, true); label.Margin = new(0, 0, 0, 12);
        contents.Controls.Add(label); card.Controls.Add(contents); body.Controls.Add(card);
        return contents;
    }
    private Label Wrap(Label label) { wrapping.Add(label); return label; }
    private static FlowLayoutPanel Actions(params Button[] buttons)
    {
        var row = new FlowLayoutPanel { AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, Dock = DockStyle.Fill, Margin = Padding.Empty, BackColor = DesktopStyle.Panel, WrapContents = true };
        row.Controls.AddRange(buttons); return row;
    }
    private void FitContent()
    {
        // WinForms autoscroll does not automatically constrain an autosized table.
        // Keep widths in device pixels after DPI scaling so labels and actions wrap.
        int width = Math.Max(1, scroll.ClientSize.Width - (scroll.VerticalScroll.Visible ? SystemInformation.VerticalScrollBarWidth : 0));
        body.Width = width;
        int content = Math.Max(1, width - body.Padding.Horizontal - (int)(40 * DeviceDpi / 96f));
        foreach (var label in wrapping) label.MaximumSize = new(content, 0);
    }
    public void RefreshState(GatewayHost host, bool busy)
    {
        status.Text = host.Status;
        status.ForeColor = host.Ready ? DesktopStyle.Accent : DesktopStyle.Ink;
        address.Text = host.Origin.Length > 0 ? host.Origin : "初始化后可连接本机网关。";
        StartGateway.Text = busy ? "正在处理…" : host.Ready ? "网关运行中" : host.OwnerToken.Length == 0 ? "初始化并启动" : "启动网关";
        StartGateway.Enabled = !busy && !host.Ready && host.Recovery is null;
        StopGateway.Enabled = !busy && host.Ready;
        OpenPanel.Enabled = !busy && host.Ready;
        TailscaleSettings.Enabled = !busy && host.Recovery is null;
        AgentProfiles.Enabled = BackupSchedule.Enabled = !busy && host.Recovery is null;
        NodeSettings.Enabled = !busy && host.Recovery is null;
        Port.Enabled = !busy && !host.Ready && host.Recovery is null;
        RestoreBackup.Enabled = !busy && host.Recovery is null;
        CreateBackup.Enabled = !busy && host.Ready && host.Recovery is null;
        ExportSettings.Enabled = ImportSettings.Enabled = !busy && host.Recovery is null;
        RestoreLegacy.Enabled = RestoreBackup.Enabled;
        ResumeRecovery.Enabled = !busy && host.Recovery is not null;
        RollbackRecovery.Enabled = !busy && host.Recovery is not null;
        CancelRecovery.Enabled = busy && host.Recovery is not null;
        recoveryActions.Visible = host.Recovery is not null;
        recoveryNote.Text = host.Recovery is null ? "从备份恢复资料，原资料目录会保留。" : "有一项恢复尚未完成，请核对任务后继续。";
        FitContent();
    }
    protected override void Dispose(bool disposing)
    {
        if (disposing) brand.Image?.Dispose();
        base.Dispose(disposing);
    }
}
