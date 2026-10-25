using Microsoft.Win32;
using System.Security.Cryptography;
using System.Text;

namespace Anyvia;
internal static class Program
{
    [STAThread] static void Main(string[] args)
    {
        DesktopShell.InitializeProcess();
        ApplicationConfiguration.Initialize();
        if(args.Length==3 && args[0]=="--icon-check") { WindowsIconCheck.Run(args[1],args[2]); return; }
        if(args.Length==1 && args[0]=="--refresh-shell") { var result=DesktopShell.RefreshInstalledShortcuts(); Environment.ExitCode=System.Text.Json.JsonSerializer.SerializeToElement(result).GetProperty("passed").GetBoolean()?0:1; return; }
        if(args.Length==2 && args[0]=="--shell-check") {
            var installed=DesktopShell.InspectInstalled();
            var renders=new List<object>();var errors=new List<object>();
            string output=Path.Combine(Path.GetDirectoryName(Path.GetFullPath(args[1]))!,"shortcut-renders");Directory.CreateDirectory(output);
            int index=0;foreach(var path in DesktopShell.ShortcutPaths()) {
                DesktopShell.Shortcut? link;try{link=DesktopShell.InspectShortcut(path);}catch{continue;}
                if(DesktopShell.SamePath(link.Target,DesktopShell.Executable)||DesktopShell.SamePath(link.Target,DesktopShell.Uninstaller)) {
                    try { renders.Add(WindowsIconCheck.CheckShortcut(path,output,index++)); }
                    catch(Exception error) { errors.Add(new{shortcut=path,error=error.ToString()}); }
                }
            }
            bool passed=System.Text.Json.JsonSerializer.SerializeToElement(installed).GetProperty("passed").GetBoolean()&&errors.Count==0;
            File.WriteAllText(args[1],System.Text.Json.JsonSerializer.Serialize(new{passed,installed,shortcutRenders=renders,errors},new System.Text.Json.JsonSerializerOptions{WriteIndented=true}));
            Environment.ExitCode=passed?0:1;
            return;
        }
        if(args.Length==3 && args[0]=="--tray-check") { TrayCheck.Run(args[1],args[2]); return; }
        if(args.Length==2 && args[0]=="--appearance-check") { AppearanceCheck.Run(args[1]); return; }
        if(args.Length==2 && args[0]=="--palette-check") { PaletteCheck.Run(args[1]); return; }
        foreach(System.Collections.DictionaryEntry pair in Environment.GetEnvironmentVariables())
            if(((string)pair.Key).StartsWith("WEBVIEW2_",StringComparison.OrdinalIgnoreCase))Environment.SetEnvironmentVariable((string)pair.Key,null);
        if(args.Length==3 && args[0]=="--settings-check") { SettingsAppearanceCheck.Run(args[1],args[2]); return; }
        if(args.Length==3 && args[0]=="--settings-check-dark") { DesktopTheme.Select("dark");SettingsAppearanceCheck.Run(args[1],args[2]); return; }
        if(args.Length==3 && args[0]=="--walkthrough") { Walkthrough.Run(args[1],args[2]); return; }
        if(args.Length==3 && args[0]=="--job-probe") { Walkthrough.JobProbe(args[1],args[2]); return; }
        string home=Environment.GetEnvironmentVariable("ANYVIA_HOME") ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Anyvia");
        if(args.Length==2 && args[0]=="--home")home=args[1];
        string identity=Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(Path.GetFullPath(home).ToUpperInvariant())));
        uint activation=DesktopShell.RegisterWindowMessage("Anyvia.Activate."+identity);
        using var mutex=new Mutex(true,"Local\\Anyvia-"+identity,out bool first);
        if(!first){DesktopShell.RequestActivation(activation);return;}
        using var host=new GatewayHost(home);
        if(File.Exists(Path.Combine(home,"gateway.env")))try{host.ReadAppearance().GetAwaiter().GetResult();}catch{/* Normal initialization reports unavailable state. */}
        DesktopTheme.Select(host.State.preferences);
        Application.Run(new DesktopContext(host,activation));
    }
}
public sealed class DesktopContext : ApplicationContext
{
    private readonly GatewayHost host;
    private readonly NotifyIcon tray;
    private Icon trayIcon;
    private readonly TrayState attention = new();
    private readonly PairingAttention pairingAttention = new();
    private (bool, TrayBadge)? renderedTray;
    private readonly UserPreferenceChangedEventHandler themeChanged;
    private readonly GatewaySetupForm setup;
    private readonly DesktopMenu menu;
    private OwnerPanel? panel;
    private IntentHotKey? intentHotKey;
    private readonly System.Windows.Forms.Timer timer=new(){Interval=1000};
    private bool exiting;
    private DateTime nextPairingAttempt;
    private bool busy;
    private Task panelDrain = Task.CompletedTask;
    public DesktopContext(GatewayHost host, uint activation = 0)
    {
        this.host=host;
        setup=new GatewaySetupForm(host.Home);
        setup.ActivationMessage=activation;
        setup.ActivationRequested+=()=>setup.RestoreWindow();
        setup.StartGateway.Click+=async(_,_)=>await StartGateway();
        setup.StopGateway.Click+=async(_,_)=>await Run(async()=>{await ClosePanels();await host.Stop();});
        setup.FullPanelRequested+=async()=>{await OpenPanel();if(setup.PanelExpanded)setup.ModeSwitch.FocusSelected();};
        setup.AgentProfiles.Click += async (_, _) => await Run(async () => { await host.Initialize(); using var form = new AgentProfilesForm(host, async input => { await ClosePanels(); await host.ApplyNodeSettings(input); }); form.ShowDialog(setup); });
        setup.BackupSchedule.Click += async (_, _) => await Run(async () => { await host.Initialize(); using var form = new BackupScheduleForm(host); form.ShowDialog(setup); });
        setup.NodeSettings.Click += async (_, _) => await Run(async () => { await host.Initialize(); using var document = System.Text.Json.JsonDocument.Parse(await host.Tool("settings-read")); using var form = new NodeSettingsForm(host, document.RootElement, async input => { await ClosePanels(); await host.ApplyNodeSettings(input); setup.Port.Value=new Uri(host.Origin).Port; }); form.ShowDialog(setup); });
        setup.TailscaleSettings.Click += async (_, _) => await Run(async () => { await host.Initialize(); using var form = new TailscaleSettingsForm(host); form.ShowDialog(setup); });
        setup.ExportSettings.Click += async (_,_) => await Run(() => SettingsFiles.Export(host,setup));
        setup.ImportSettings.Click += async (_,_) => await Run(async () => { var input=await SettingsFiles.Import(host,setup);if(input is null)return;await ClosePanels();await host.ApplyNodeSettings(input,true);setup.Port.Value=new Uri(host.Origin).Port; });
        setup.CreateBackup.Click += async (_, _) => await Run(() => BackupFiles.Export(host, setup));
        setup.RestoreBackup.Click += async (_, _) => await Run(async () => { var source = await BackupFiles.Import(host, setup); if (source is null) return; await ClosePanels(); await host.Restore(source.Value.Directory, source.Value.DatabaseHash); });
        setup.RestoreLegacy.Click += async (_, _) => await Run(async () => { var source = await BackupFiles.Import(host, setup, true); if (source is null) return; await ClosePanels(); await host.Restore(source.Value.Directory, source.Value.DatabaseHash); });
        setup.ResumeRecovery.Click += async (_, _) => await Run(async()=>{await ClosePanels();await host.ResumeRecovery();});
        setup.RollbackRecovery.Click += async (_, _) => { if (MessageBox.Show(setup, "仅允许尚未尝试启动恢复实例的任务回退。原配置将重新选中，恢复副本仍保留；不会自动启动原实例。继续？", "核对恢复任务", MessageBoxButtons.OKCancel) == DialogResult.OK) await Run(host.RollbackRecoveryBeforeStart); };
        setup.CancelRecovery.Click += (_, _) => host.CancelRecovery();
        var login=setup.LoginStartup;
        using(var key=Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run"))login.Checked=Equals(key?.GetValue("Anyvia"),LoginCommand());
        login.CheckedChanged+=(_,_)=>{using var key=Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run"); if(login.Checked)key.SetValue("Anyvia",LoginCommand());else if(Equals(key.GetValue("Anyvia"),LoginCommand()))key.DeleteValue("Anyvia",false);};
        setup.FormClosing+=(_,e)=>{if(!exiting && e.CloseReason==CloseReason.UserClosing){e.Cancel=true;setup.Hide();}};
        menu=new DesktopMenu();
        menu.OpenWindow.Click+=(_,_)=>setup.RestoreWindow();
        menu.Compact.Click+=(_,_)=>setup.ShowCompact();
        menu.Full.Click+=async(_,_)=>await OpenPanel();
        menu.Current.Click+=async(_,_)=>await OpenIntent();
        menu.HotKey.Click += (_,_) => {
            if (intentHotKey is not null) { intentHotKey.Dispose(); intentHotKey = null; Refresh(); return; }
            intentHotKey = new IntentHotKey(() => setup.BeginInvoke(async () => await OpenIntent()));
            if (!intentHotKey.Registered) { intentHotKey.Dispose(); intentHotKey = null; MessageBox.Show(setup,"快捷键已被占用，仍可从托盘打开当前事项。","快捷入口"); }
            Refresh();
        };
        menu.StartGateway.Click+=async(_,_)=>await StartGateway();
        menu.StopGateway.Click+=async(_,_)=>await Run(async()=>{await ClosePanels();await host.Stop();});
        menu.Quit.Click+=async(_,_)=>await Run(async()=>{host.CancelRecovery();await ClosePanels();await host.Stop(false);await panelDrain;exiting=true;tray!.Visible=false;timer.Stop();setup.Close();ExitThread();});
        menu.DevicePending.Click+=async(_,_)=>await Run(async()=>{await ShowPanel();if(panel is not null)await panel.OpenDeviceAuthorization();});
        menu.Pending.Click+=async(_,_)=>await OpenIntent();
        menu.McpPending.Click+=async(_,_)=>await Run(async()=>{await ShowPanel();if(attention.McpRequestId is string id && panel is not null)await panel.OpenMcpConsent(id);});
        menu.Warning.Click+=async(_,_)=>{if(host.Ready && pairingAttention.Failures<3 && !pairingAttention.Complete)await Run(async()=>{await ShowPanel();if(panel is not null)await panel.OpenDeviceAuthorization();});else if(host.Ready && !host.GatewayWarning && host.Recovery is null && attention.Failures<3 && pairingAttention.Failures<3)await OpenIntent();else setup.ShowCompact(true);};
        menu.Opening+=(_,_)=>Refresh();
        setup.ViewChanged+=Refresh;
        trayIcon=DesktopStyle.CreateTrayIcon();
        tray=new NotifyIcon{Icon=trayIcon,Text="Anyvia · 尚未初始化",ContextMenuStrip=menu,Visible=true};
        themeChanged=(_,_)=>{if(!setup.IsDisposed && setup.IsHandleCreated)setup.BeginInvoke(()=>{if(!exiting){DesktopTheme.Refresh();RefreshTrayIcon();}});};
        SystemEvents.UserPreferenceChanged+=themeChanged;
        setup.DpiChanged+=(_,_)=>RefreshTrayIcon();
        tray.MouseClick+=(_,e)=>{if(e.Button==MouseButtons.Left)setup.RestoreWindow();};
        tray.MouseDoubleClick+=(_,e)=>{if(e.Button==MouseButtons.Left)setup.RestoreWindow();};
        host.Changed+=Refresh;
        host.Unavailable += () => { _ = ClosePanels(); };
        timer.Tick+=async(_,_)=>{host.CheckChild();await attention.Poll(host);await pairingAttention.Poll(host,()=>TrayTransport.ReadJson<PairingAttentionSummary>(host,"/v1/pairing-attention",32768));if(!exiting){Refresh();await PresentPairing();}};timer.Start();Refresh();
        setup.Shown+=async(_,_)=>{if(File.Exists(Path.Combine(host.Home,"gateway.env")))await Run(async()=>{await host.Initialize();if(host.Recovery is not null)return;setup.Port.Value=new Uri(host.Origin).Port;if(host.State.run)await host.Start();});};
        setup.Show();
    }
    private TrayBadge CurrentBadge() {
        var badge=attention.Badge(host.GatewayWarning || host.Recovery is not null || pairingAttention.Failures>=3 || !pairingAttention.Complete);
        return badge==TrayBadge.None && pairingAttention.PendingCount>0 ? TrayBadge.Pending : badge;
    }
    private async Task PresentPairing() {
        var keys=pairingAttention.NewKeys;
        if(exiting || busy || DateTime.UtcNow<nextPairingAttempt || !host.Ready || keys.Length==0 || Application.OpenForms.Cast<Form>().Any(form=>form.Modal))return;
        busy=true; nextPairingAttempt=DateTime.UtcNow.AddSeconds(5);
        try {
            await ShowPanel();
            if(exiting || !host.Ready || !pairingAttention.Fresh || !keys.Intersect(pairingAttention.NewKeys).Any() || panel is null)return;
            await panel.OpenDeviceAuthorization(); setup.RestoreWindow(); PairingForeground.Show(setup);
            pairingAttention.Acknowledge(keys);
        } catch { /* Keep unread; retry on the next poll, without a modal error loop. */ }
        finally { busy=false; }
    }
    private string LoginCommand()=>"\""+Environment.ProcessPath+"\" --home \""+host.Home+"\"";
    private Task StartGateway()=>Run(async()=>{await host.Initialize();if(host.Recovery is not null)return;await host.Tool("configure",null,"--port",setup.Port.Value.ToString());await host.Initialize();await host.Start();});
    private void RefreshTrayIcon(){using var source=DesktopStyle.CreateTrayIcon();var state=(host.Ready,CurrentBadge());var previous=trayIcon;trayIcon=TrayArtwork.Render(source,state.Item1,state.Item2);tray.Icon=trayIcon;previous.Dispose();renderedTray=state;}
    private Task ClosePanels()
    {
        var full = panel; panel = null;
        if(full is not null)setup.ShowCompact(setup.Visible);
        full?.Close();
        panelDrain = DrainPanelsAfter(panelDrain, full); return panelDrain;
    }
    private static async Task DrainPanelsAfter(Task previous, OwnerPanel? full)
    {
        var errors = new List<Exception>();
        try { await previous; } catch (Exception error) { errors.Add(error); }
        foreach (var value in new[] { full }) if (value is not null) {
            try { await value.CloseAndDrain(); } catch (Exception error) { errors.Add(error); }
        }
        if (errors.Count > 0) throw new AggregateException("面板保存未完成，请核对后重试。", errors);
    }
    private void Refresh(){
        DesktopTheme.Select(host.State.preferences);
        attention.ObserveIdentity(host.OwnerToken); pairingAttention.Observe(host);
        if(!host.Ready){attention.Invalidate();if(!host.ConnectionLost)attention.Suspend();}
        setup.RefreshState(host,busy);menu.RefreshState(host,busy,setup.PanelExpanded,intentHotKey is not null);
        var badge=CurrentBadge();
        var text="Anyvia · "+host.Status+" · 设备待授权 "+pairingAttention.PendingCount+" · "+attention.Detail;
        tray.Text=text[..Math.Min(63,text.Length)]; menu.Status.Text=text;
        menu.Pending.Text=$"待处理事项（{attention.PendingCount}{(attention.Complete ? "" : "+")}）";menu.Pending.Enabled=host.Ready&&!busy;
        menu.DevicePending.Text=$"设备待授权（{pairingAttention.PendingCount}）";menu.DevicePending.Visible=pairingAttention.PendingCount>0;menu.DevicePending.Enabled=host.Ready&&!busy;
        menu.McpPending.Text=$"MCP 待授权（{attention.McpPendingCount}）";menu.McpPending.Visible=attention.McpPendingCount>0;menu.McpPending.Enabled=host.Ready&&attention.Fresh&&!busy;
        menu.Warning.Visible=badge==TrayBadge.Warning;menu.Warning.Text=host.GatewayWarning||host.Recovery is not null?"查看网关异常":attention.Failures>=3||pairingAttention.Failures>=3?"待处理同步异常 · 查看连接":!pairingAttention.Complete?"设备授权摘要未完整 · 查看设备":!attention.Complete?"摘要未完整 · 查看事项":"查看事项异常";
        if(renderedTray!=(host.Ready,badge))RefreshTrayIcon();
    }
    private async Task Run(Func<Task> action){if(busy)return;busy=true;Refresh();try{await action();}catch(Exception ex){if(panelDrain.IsFaulted)panelDrain=Task.CompletedTask;setup.RestoreWindow();MessageBox.Show(setup,ex.Message,"Anyvia",MessageBoxButtons.OK,MessageBoxIcon.Warning);}finally{busy=false;if(!exiting)Refresh();}}
    private async Task ShowPanel(bool current=false){
        await panelDrain;
        if(!host.Ready || !await host.Probe())throw new InvalidOperationException("请先启动并验证本机网关");
        if(panel is not null && (panel.IsDisposed || panel.IsClosingPanel)) { await panel.CloseAndDrain(); panel = null; }
        if(panel is null || panel.IsDisposed){panel=new OwnerPanel(host, openSettings: () => setup.ShowSettings());setup.MountPanel(panel);}
        setup.ShowFull();panel.Show();
        try { await panel.EnsureLoaded(); }
        catch { await ClosePanels(); throw; }
        await setup.WhenTransitionSettled;
        if(panel is null || panel.IsDisposed || !setup.PanelExpanded) return;
        if(current)await panel.OpenCurrentMatter();
        panel.Focus();
    }
    private Task OpenPanel()=>Run(()=>ShowPanel());
    private Task OpenIntent()=>Run(()=>ShowPanel(true));
    protected override void Dispose(bool disposing){if(disposing){attention.Dispose();pairingAttention.Dispose();SystemEvents.UserPreferenceChanged-=themeChanged;intentHotKey?.Dispose();panel?.Dispose();timer.Dispose();tray.Dispose();menu.Dispose();trayIcon.Dispose();setup.Dispose();host.Dispose();}base.Dispose(disposing);}
}
