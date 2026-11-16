namespace Anyvia;

internal sealed class GatewaySetupForm : Form
{
    public NumericUpDown Port { get; } = new() { Minimum = 1, Maximum = 65535, Value = 8787, Width = 112 };
    public Button StartGateway { get; } = new BrandButton("初始化并启动", true);
    public Button StopGateway { get; } = new BrandButton("停止网关");
    public Button AddDevice { get; } = new BrandButton("添加设备…");
    public PanelModeSwitch ModeSwitch { get; } = new();
    internal BrandButton HeaderSearch { get; } = new("搜索页面") { Name = "HeaderSearch", Margin = Padding.Empty, Enabled = false, AccessibleDescription = "搜索当前可用页面（Ctrl+K）" };
    private readonly Label headerPageTitle = DesktopStyle.Label("", DesktopStyle.BodySize, true);
    private readonly Label headerConnection = DesktopStyle.Label("", DesktopStyle.CaptionSize, muted: true);
    private readonly FlowLayoutPanel headerTools;
    private readonly ToolTip headerTip = new();
    private bool headerInteractionAllowed;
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
    public CheckBox LoginStartup { get; } = new BrandCheckBox() { Text = "登录 Windows 时启动", AutoSize = true, MinimumSize = new(0, 44), Margin = new(0, 8, 0, 0), TextAlign = ContentAlignment.MiddleLeft, CheckAlign = ContentAlignment.MiddleLeft };
    public CheckBox AutoStartGateway { get; } = new BrandCheckBox() { Text = "启动后自动运行网关", AutoSize = true, MinimumSize = new(0, 44), Margin = new(16, 8, 0, 0), TextAlign = ContentAlignment.MiddleLeft, CheckAlign = ContentAlignment.MiddleLeft };
    private readonly Label status = DesktopStyle.Label("尚未初始化", DesktopStyle.TitleSize, true);
    private readonly Label address = DesktopStyle.Label("初始化后可连接本机网关。", muted: true);
    private readonly Label recoveryNote = DesktopStyle.Label("从备份恢复资料，或核对上次未完成的恢复任务。", muted: true);
    private readonly FlowLayoutPanel recoveryActions;
    private readonly List<Label> wrapping = [];
    private readonly PictureBox brand;
    private readonly QuietScrollPanel scroll;
    private readonly TableLayoutPanel body;
    private readonly Panel expanded;
    private readonly Panel panelContainer;
    private readonly WindowBoundsTransition transition;
    private readonly PanelContentTransition contentTransition = new();
    private readonly Func<bool> motionAllowed;
    private TaskCompletionSource? viewSettled;
    private Action? pendingReveal;
    private Task<Bitmap?>? pendingFrame;
    private int viewVersion;
    private bool settlingImmediately;
    private Rectangle compactBounds;
    private Rectangle fullBounds;
    private bool fullMaximized;
    private bool compactMaximized;
    private FormWindowState lastNonMinimizedState;
    public bool PanelExpanded { get; private set; }
    internal Task WhenTransitionSettled => viewSettled?.Task ?? Task.CompletedTask;
    internal bool IsTransitioning => !WhenTransitionSettled.IsCompleted;
    public event Action? ViewChanged;
    public event Action? FullPanelRequested;
    public event Action? ActivationRequested;
    [System.ComponentModel.DesignerSerializationVisibility(System.ComponentModel.DesignerSerializationVisibility.Hidden)]
    public uint ActivationMessage { get; set; }

    public GatewaySetupForm(string home, Func<bool>? motionAllowed = null)
    {
        DesktopStyle.Apply(this);
        this.motionAllowed = motionAllowed ?? WindowBoundsTransition.SystemMotionAllowed;
        contentTransition.MotionAllowed = this.motionAllowed;
        transition = new(this, this.motionAllowed);
        Text = "Anyvia · 简洁面板";
        ClientSize = new(680, 760); MinimumSize = new(560, 520);
        StartPosition = FormStartPosition.CenterScreen;
        scroll = new QuietScrollPanel { Name = "CompactPanelViewport", Dock = DockStyle.Fill, BackColor = DesktopStyle.Paper };
        body = Stack(); body.Padding = new(24, 16, 24, 16); body.BackColor = DesktopStyle.Paper;
        scroll.Content.Controls.Add(body);

        expanded = new Panel { Name = "FullPanelViewport", Dock = DockStyle.Fill, Visible = false, BackColor = DesktopStyle.Paper };
        panelContainer = new Panel { Dock = DockStyle.Fill, BackColor = DesktopStyle.Paper };
        var toolbar = new TableLayoutPanel { Name = "AppToolbar", Dock = DockStyle.Fill, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, ColumnCount = 3, RowCount = 1, Padding = new(24, 16, 24, 8), Margin = Padding.Empty, BackColor = DesktopStyle.Paper };
        toolbar.ColumnStyles.Add(new(SizeType.Percent, 100)); toolbar.ColumnStyles.Add(new(SizeType.AutoSize)); toolbar.ColumnStyles.Add(new(SizeType.AutoSize));
        toolbar.RowStyles.Add(new(SizeType.AutoSize));
        var identity = new TableLayoutPanel { Name = "AppBrand", Dock = DockStyle.Fill, ColumnCount = 3, RowCount = 1, Margin = new(0, 0, 16, 0), BackColor = DesktopStyle.Paper };
        identity.ColumnStyles.Add(new(SizeType.Absolute, 56)); identity.ColumnStyles.Add(new(SizeType.AutoSize)); identity.ColumnStyles.Add(new(SizeType.Percent, 100));
        identity.RowStyles.Add(new(SizeType.Percent, 100));
        brand = new PictureBox { Name = "AppBrandMark", Image = DesktopStyle.CreateBrandImage(), Size = new(44, 44), SizeMode = PictureBoxSizeMode.Zoom, Anchor = AnchorStyles.Left, Margin = Padding.Empty, TabStop = false };
        var name = DesktopStyle.Label("Anyvia", DesktopStyle.TitleSize, true); name.Name = "AppBrandName"; name.Anchor = AnchorStyles.Left; name.Margin = Padding.Empty;
        headerPageTitle.Name = "HeaderPageTitle"; headerPageTitle.AutoSize = false; headerPageTitle.Dock = DockStyle.Fill;
        headerPageTitle.TextAlign = ContentAlignment.MiddleLeft; headerPageTitle.AutoEllipsis = true;
        headerPageTitle.ForeColor = DesktopStyle.Muted; headerPageTitle.Margin = new(12, 0, 0, 0); headerPageTitle.Visible = false;
        identity.Controls.Add(brand, 0, 0); identity.Controls.Add(name, 1, 0); identity.Controls.Add(headerPageTitle, 2, 0);
        headerConnection.Name = "HeaderConnectionStatus"; headerConnection.AutoSize = false; headerConnection.Size = new(160, 44); headerConnection.Visible = false;
        headerConnection.ForeColor = DesktopStyle.Accent;
        headerConnection.TextAlign = ContentAlignment.MiddleRight; headerConnection.AutoEllipsis = true; headerConnection.Margin = new(0, 0, 12, 0);
        headerTools = new FlowLayoutPanel { Name = "FullPanelTools", AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, WrapContents = false, Anchor = AnchorStyles.Right, Margin = new(0, 0, 16, 0), BackColor = DesktopStyle.Paper, Visible = false };
        headerTools.Controls.Add(headerConnection); headerTools.Controls.Add(HeaderSearch);
        headerTip.SetToolTip(HeaderSearch, "搜索当前可用页面");
        HeaderSearch.Click += async (_, _) => await SearchPanel();
        ModeSwitch.Anchor = AnchorStyles.Right;
        toolbar.Controls.Add(identity, 0, 0); toolbar.Controls.Add(headerTools, 1, 0); toolbar.Controls.Add(ModeSwitch, 2, 0);
        expanded.Controls.Add(panelContainer);
        var views = new PanelViewport { Dock = DockStyle.Fill, Margin = Padding.Empty };
        views.Controls.Add(scroll); views.Controls.Add(expanded); views.Controls.Add(contentTransition);
        var layout = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 2, Margin = Padding.Empty, Padding = Padding.Empty };
        layout.ColumnStyles.Add(new(SizeType.Percent, 100));
        layout.RowStyles.Add(new(SizeType.AutoSize)); layout.RowStyles.Add(new(SizeType.Percent, 100));
        layout.Controls.Add(toolbar, 0, 0); layout.Controls.Add(views, 0, 1); Controls.Add(layout);
        ModeSwitch.ModeRequested += full => { if (full) FullPanelRequested?.Invoke(); else ShowCompact(); };

        var gateway = Section("网关状态");
        gateway.Controls.Add(Wrap(status)); gateway.Controls.Add(Wrap(address));
        var portRow = new TableLayoutPanel { AutoSize = true, Dock = DockStyle.Fill, ColumnCount = 3, Margin = new(0, 8, 0, 16), BackColor = DesktopStyle.Panel };
        portRow.ColumnStyles.Add(new(SizeType.AutoSize)); portRow.ColumnStyles.Add(new(SizeType.AutoSize)); portRow.ColumnStyles.Add(new(SizeType.Percent, 100));
        var portLabel = DesktopStyle.Label("本机端口"); portLabel.Margin = new(0, 0, 12, 0); portLabel.Anchor = AnchorStyles.Left;
        Port.Font = new("Consolas", 12); Port.BackColor = DesktopStyle.Panel; Port.ForeColor = DesktopStyle.Ink;
        Port.BorderStyle = BorderStyle.FixedSingle; Port.Margin = new(0, 0, 16, 0); Port.AccessibleName = "本机端口"; Port.Anchor = AnchorStyles.Left;
        var local = DesktopStyle.Label("仅本机连接", muted: true); local.Margin = Padding.Empty; local.Anchor = AnchorStyles.Left;
        portRow.Controls.Add(portLabel, 0, 0); portRow.Controls.Add(Port, 1, 0); portRow.Controls.Add(local, 2, 0); gateway.Controls.Add(portRow);
        gateway.Controls.Add(Actions(StartGateway, StopGateway, AddDevice));
        gateway.Controls.Add(Wrap(DesktopStyle.Label("首次连接可查看事项、标为已读及测试回发。默认不扫描会话，不启用语音或模型。", muted: true)));

        var preferences = Section("本机设置");
        preferences.Controls.Add(Actions(NodeSettings, AgentProfiles, TailscaleSettings));
        var directoryLabel = DesktopStyle.Label("数据目录", DesktopStyle.CaptionSize, muted: true); directoryLabel.Name = "DataDirectoryLabel"; directoryLabel.Margin = new(0, 8, 0, 8);
        preferences.Controls.Add(directoryLabel);
        var directory = DesktopStyle.Label(home); directory.Name = "DataDirectoryPath"; directory.Margin = Padding.Empty; directory.AutoEllipsis = false;
        preferences.Controls.Add(Wrap(directory));
        var startupOptions = new FlowLayoutPanel { AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, Dock = DockStyle.Fill, WrapContents = true, Margin = Padding.Empty, BackColor = DesktopStyle.Panel };
        startupOptions.Controls.Add(LoginStartup); startupOptions.Controls.Add(AutoStartGateway); preferences.Controls.Add(startupOptions);

        var recovery = Section("备份与恢复");
        recovery.Controls.Add(Wrap(recoveryNote)); recovery.Controls.Add(Actions(CreateBackup, RestoreBackup, RestoreLegacy));
        recovery.Controls.Add(Actions(ExportSettings, ImportSettings, BackupSchedule));
        recoveryActions = Actions(ResumeRecovery, RollbackRecovery, CancelRecovery);
        recovery.Controls.Add(recoveryActions);
        recovery.Controls.Add(Wrap(DesktopStyle.Label("恢复中断时会保留任务记录与两份资料。已尝试启动的恢复实例需先核对，再继续恢复或保留现场修复。", DesktopStyle.CaptionSize, muted: true)));

        var footer = DesktopStyle.Label("关闭窗口后仍在托盘运行。退出 Anyvia 只停止本 App 启动的网关。", DesktopStyle.CaptionSize, muted: true);
        footer.Margin = new(0, 0, 0, 8); body.Controls.Add(Wrap(footer));
        foreach (var card in body.Controls.OfType<BrandCard>()) {
            var content = card.Controls[0]; var last = content.Controls[content.Controls.Count - 1];
            last.Margin = new(last.Margin.Left, last.Margin.Top, last.Margin.Right, 0);
        }
        scroll.ClientSizeChanged += (_, _) => FitContent();
        Resize += (_, _) => { if (WindowState != FormWindowState.Minimized) lastNonMinimizedState = WindowState; };
        Shown += (_, _) => FitContent();
        DesktopStyle.CompleteLayout(this);
        Shown += (_, _) => { Bounds = FitToScreen(Bounds); if (!PanelExpanded && compactBounds.IsEmpty) compactBounds = Bounds; };
        VisibleChanged += (_, _) => { if (!Visible) SettleImmediately(); };
        ResizeBegin += (_, _) => SettleImmediately(false);
        DpiChanged += (_, _) => SettleImmediately(false);
        FitContent();
    }

    public void MountPanel(OwnerPanel panel)
    {
        panel.TopLevel = false; panel.FormBorderStyle = FormBorderStyle.None;
        panel.ShowInTaskbar = false; panel.MinimumSize = Size.Empty; panel.Dock = DockStyle.Fill;
        panelContainer.Controls.Add(panel);
        void HeaderChanged() => UpdateHeader(panel);
        void SearchClosed(bool returnFocus) { if (PanelExpanded && headerTools.Visible && !IsDisposed && Visible) { if (returnFocus && HeaderSearch.Enabled) HeaderSearch.Focus(); else panel.Focus(); } }
        panel.HeaderChanged += HeaderChanged; panel.HeaderSearchClosed += SearchClosed;
        UpdateHeader(panel);
        panel.FormClosed += (_, _) => { panel.HeaderChanged -= HeaderChanged; panel.HeaderSearchClosed -= SearchClosed; panelContainer.Controls.Remove(panel); HeaderSearch.Enabled = false; if (!IsDisposed && panelContainer.Controls.Count == 0) ShowCompact(false); };
    }

    public void ShowFull()
    {
        if (!PanelExpanded) {
            bool wasMaximized = WasMaximized();
            if (!IsTransitioning) {
                compactMaximized = wasMaximized;
                compactBounds = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
            }
            if (fullBounds.IsEmpty) {
                var size = ScaledSize(1200, 820);
                fullBounds = new(compactBounds.Left + (compactBounds.Width - size.Width) / 2,
                    compactBounds.Top + (compactBounds.Height - size.Height) / 2, size.Width, size.Height);
            }
            bool animate = Visible && WindowState == FormWindowState.Normal && !wasMaximized && !fullMaximized;
            PinViewports(); WindowState = FormWindowState.Normal;
            // Raising the minimum before the first frame would jump directly
            // from compact width to the full panel's minimum width.
            MinimumSize = ScaledSize(560, 520); PanelExpanded = true;
            ModeSwitch.SetExpanded(true); Text = "Anyvia · 完整面板"; ViewChanged?.Invoke();
            MoveToView(FitToScreen(fullBounds), animate, true, () => {
                SuspendLayout();
                scroll.Visible = false; expanded.Dock = DockStyle.Fill; expanded.Visible = true; expanded.BringToFront();
                headerTools.Visible = true;
                var activePanel = panelContainer.Controls.OfType<OwnerPanel>().FirstOrDefault();
                if (activePanel is not null) UpdateHeader(activePanel);
                MinimumSize = ScaledSize(760, 560);
                if (fullMaximized) WindowState = FormWindowState.Maximized;
                ResumeLayout(true); ViewChanged?.Invoke();
            });
        }
        RestoreWindow();
    }

    public void ShowCompact(bool restoreWindow = true)
    {
        if (PanelExpanded) {
            bool wasMaximized = WasMaximized();
            if (!IsTransitioning) {
                fullMaximized = wasMaximized;
                fullBounds = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
            }
            bool animate = restoreWindow && Visible && WindowState == FormWindowState.Normal && !wasMaximized && !compactMaximized;
            PinViewports();
            WindowState = FormWindowState.Normal; MinimumSize = ScaledSize(560, 520);
            PanelExpanded = false; ModeSwitch.SetExpanded(false); Text = "Anyvia · 简洁面板"; ViewChanged?.Invoke();
            headerTools.Visible = false; headerPageTitle.Visible = false;
            MoveToView(FitToScreen(compactBounds), animate, false, () => {
                SuspendLayout();
                expanded.Visible = false; expanded.Dock = DockStyle.None;
                scroll.Dock = DockStyle.Fill; scroll.Visible = true; scroll.BringToFront();
                if (compactMaximized) WindowState = FormWindowState.Maximized;
                ResumeLayout(true); FitContent();
                if (restoreWindow && Visible) ModeSwitch.FocusSelected();
                ViewChanged?.Invoke();
            });
        }
        else if (!restoreWindow) SettleImmediately();
        if (restoreWindow) { RestoreWindow(); if (!IsTransitioning) ModeSwitch.FocusSelected(); }
    }

    private void UpdateHeader(OwnerPanel panel)
    {
        if (IsDisposed) return;
        headerPageTitle.Text = string.IsNullOrWhiteSpace(panel.HeaderPageTitle) ? "" : "·  " + panel.HeaderPageTitle;
        headerPageTitle.Visible = PanelExpanded && !string.IsNullOrWhiteSpace(panel.HeaderPageTitle);
        headerTip.SetToolTip(headerPageTitle, panel.HeaderPageTitle);
        headerConnection.Text = panel.HeaderConnectionStatus;
        headerConnection.Visible = !string.IsNullOrWhiteSpace(panel.HeaderConnectionStatus) && panel.HeaderConnectionStatus != "已连接";
        headerTip.SetToolTip(headerConnection, panel.HeaderConnectionStatus);
        HeaderSearch.Text = panel.HeaderSearchKind == "device" ? "搜索" : "搜索页面";
        HeaderSearch.Enabled = headerInteractionAllowed && panel.HeaderSearchKind is not null;
    }
    private async Task SearchPanel()
    {
        var panel = panelContainer.Controls.OfType<OwnerPanel>().FirstOrDefault();
        if (!PanelExpanded || !HeaderSearch.Enabled || panel is null) return;
        await WhenTransitionSettled;
        if (IsDisposed || !PanelExpanded || panel.IsDisposed) return;
        try { await panel.OpenHeaderSearch(); }
        catch (Exception error) when (error is InvalidOperationException or System.Runtime.InteropServices.ExternalException) { if (!IsDisposed && HeaderSearch.Visible) HeaderSearch.Focus(); }
    }
    protected override bool ProcessCmdKey(ref Message message, Keys keyData)
    {
        if (keyData == (Keys.Control | Keys.K) && PanelExpanded && HeaderSearch.Enabled) { _ = SearchPanel(); return true; }
        return base.ProcessCmdKey(ref message, keyData);
    }

    private void MoveToView(Rectangle target, bool animate, bool full, Action reveal)
    {
        int version = ++viewVersion;
        if (pendingFrame is not null) { _ = DisposeFrameWhenReady(pendingFrame); pendingFrame = null; }
        viewSettled?.TrySetResult(); viewSettled = new(TaskCreationOptions.RunContinuationsAsynchronously);
        pendingReveal = reveal;
        animate &= motionAllowed();
        Task<Bitmap?> outgoing = animate ? CaptureVisibleFrame() : Task.FromResult<Bitmap?>(null);
        pendingFrame = outgoing;
        transition.MoveTo(target, animate, () => {
            pendingFrame = null;
            if (!animate || settlingImmediately || !motionAllowed() || !Visible || WindowState != FormWindowState.Normal) {
                RevealPending(); contentTransition.Clear(); viewSettled.TrySetResult(); _ = DisposeFrameWhenReady(outgoing);
            } else _ = HandoffContent(version, full, outgoing);
        });
    }

    private async Task<Bitmap?> CaptureVisibleFrame()
    {
        try {
            if (contentTransition.Visible) { var frame = PanelContentTransition.Snapshot(contentTransition); contentTransition.Freeze(); return frame; }
            if (expanded.Visible) {
                var panel = panelContainer.Controls.OfType<OwnerPanel>().FirstOrDefault();
                return panel is null ? PanelContentTransition.Snapshot(expanded) : await panel.CaptureTransitionFrame(false);
            }
            return PanelContentTransition.Snapshot(scroll);
        } catch (Exception error) when (error is ArgumentException or InvalidOperationException or System.Runtime.InteropServices.ExternalException) { return null; }
    }

    private async Task HandoffContent(int version, bool full, Task<Bitmap?> outgoing)
    {
        Bitmap? frame = await outgoing;
        if (IsDisposed || version != viewVersion) { frame?.Dispose(); return; }
        try {
            if (!motionAllowed() || !Visible || WindowState != FormWindowState.Normal) { RevealPending(); return; }
            if (frame is not null) { contentTransition.Hold(frame); frame = null; }
            RevealPending();
            if (contentTransition.Visible) contentTransition.BringToFront();
            if (contentTransition.Visible) {
                var panel = full ? panelContainer.Controls.OfType<OwnerPanel>().FirstOrDefault() : null;
                Bitmap? incoming = panel is null ? PanelContentTransition.Snapshot(full ? expanded : scroll) : await panel.CaptureTransitionFrame(true);
                if (IsDisposed || version != viewVersion) { incoming?.Dispose(); return; }
                if (incoming is not null) await contentTransition.BlendTo(incoming);
            }
        } finally {
            frame?.Dispose();
            if (!IsDisposed && version == viewVersion) {
                contentTransition.Clear(); viewSettled?.TrySetResult();
                if (!full && Visible) ModeSwitch.FocusSelected();
            }
        }
    }

    private void RevealPending() { var reveal = pendingReveal; pendingReveal = null; reveal?.Invoke(); }
    private static async Task DisposeFrameWhenReady(Task<Bitmap?> capture) { (await capture)?.Dispose(); }
    private void SettleImmediately(bool snapToTarget = true)
    {
        settlingImmediately = true;
        try { transition.Finish(snapToTarget); ++viewVersion; RevealPending(); contentTransition.Clear(); viewSettled?.TrySetResult(); }
        finally { settlingImmediately = false; }
    }

    private bool WasMaximized() => (WindowState == FormWindowState.Minimized ? lastNonMinimizedState : WindowState) == FormWindowState.Maximized;
    private void PinViewports()
    {
        foreach (var viewport in new Control[] { scroll, expanded }) {
            var bounds = viewport.Bounds;
            // Undocking restores WinForms' old specified bounds. Suspend the
            // viewport's child layout and explicitly keep its actual bounds so
            // the WebView never receives that temporary, narrow viewport.
            viewport.SuspendLayout(); viewport.Dock = DockStyle.None;
            viewport.Bounds = bounds; viewport.ResumeLayout(false);
        }
    }

    public void RestoreWindow()
    {
        if (!Visible) Show();
        if (WindowState == FormWindowState.Minimized) WindowState = lastNonMinimizedState;
        if (WindowState == FormWindowState.Normal) Bounds = FitToScreen(Bounds);
        Activate();
    }

    public async void ShowSettings()
    {
        ShowCompact();
        await WhenTransitionSettled;
        if (IsDisposed || PanelExpanded || !Visible) return;
        scroll.Content.ScrollControlIntoView(NodeSettings);
        NodeSettings.Focus();
    }

    private Size ScaledSize(int width, int height) => new((int)(width * DeviceDpi / 96f), (int)(height * DeviceDpi / 96f));
    private Rectangle FitToScreen(Rectangle bounds)
    {
        var area = Screen.FromRectangle(bounds).WorkingArea;
        int width = Math.Min(bounds.Width, area.Width), height = Math.Min(bounds.Height, area.Height);
        return new(Math.Clamp(bounds.Left, area.Left, area.Right - width), Math.Clamp(bounds.Top, area.Top, area.Bottom - height), width, height);
    }

    protected override void WndProc(ref Message message)
    {
        // Settle before the OS captures the normal rectangle for its own
        // minimize/maximize/restore animation and future taskbar restoration.
        if (message.Msg == 0x0112 && (message.WParam.ToInt64() & 0xfff0) is 0xf020 or 0xf030 or 0xf120 && transition is not null) SettleImmediately();
        if (ActivationMessage != 0 && message.Msg == ActivationMessage) ActivationRequested?.Invoke();
        base.WndProc(ref message);
    }

    private static TableLayoutPanel Stack() => new ContentStack { BackColor = DesktopStyle.Panel };
    private TableLayoutPanel Section(string title)
    {
        var card = new BrandCard(); var contents = Stack();
        var label = DesktopStyle.Label(title, DesktopStyle.BodySize, true); label.Margin = new(0, 0, 0, 12);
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
        int width = Math.Max(1, scroll.ClientSize.Width);
        body.Width = width;
        int cardPadding = body.Controls.OfType<BrandCard>().Select(card => card.Padding.Horizontal).DefaultIfEmpty(0).Max();
        int content = Math.Max(1, width - body.Padding.Horizontal - cardPadding);
        foreach (var label in wrapping) label.MaximumSize = new(content, 0);
    }
    public void RefreshState(GatewayHost host, bool busy)
    {
        status.Text = host.Status;
        status.ForeColor = host.GatewayWarning ? DesktopStyle.Accent : DesktopStyle.Ink;
        address.Text = host.Origin.Length > 0 ? host.Origin : "初始化后可连接本机网关。";
        StartGateway.Text = busy ? "正在处理…" : host.Ready ? "网关运行中" : host.OwnerToken.Length == 0 ? "初始化并启动" : "启动网关";
        StartGateway.Enabled = !busy && !host.Ready && host.Recovery is null;
        StartGateway.Visible = !host.Ready;
        StopGateway.Enabled = !busy && host.Ready;
        StopGateway.Visible = host.Ready;
        AddDevice.Enabled = !busy && host.Ready;
        ModeSwitch.SetAvailability(host.Ready, busy);
        headerInteractionAllowed = host.Ready && !busy;
        HeaderSearch.Enabled = headerInteractionAllowed && panelContainer.Controls.OfType<OwnerPanel>().FirstOrDefault()?.HeaderSearchKind is not null;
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
        if (disposing) { ++viewVersion; if (pendingFrame is not null) { _ = DisposeFrameWhenReady(pendingFrame); pendingFrame = null; } viewSettled?.TrySetResult(); transition.Dispose(); contentTransition.Dispose(); headerTip.Dispose(); brand.Image?.Dispose(); }
        base.Dispose(disposing);
    }
}
