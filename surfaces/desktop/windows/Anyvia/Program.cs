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
        if(args.Length==2 && args[0]=="--appearance-check") { AppearanceCheck.Run(args[1]); return; }
        foreach(System.Collections.DictionaryEntry pair in Environment.GetEnvironmentVariables())
            if(((string)pair.Key).StartsWith("WEBVIEW2_",StringComparison.OrdinalIgnoreCase))Environment.SetEnvironmentVariable((string)pair.Key,null);
        if(args.Length==3 && args[0]=="--walkthrough") { Walkthrough.Run(args[1],args[2]); return; }
        if(args.Length==3 && args[0]=="--job-probe") { Walkthrough.JobProbe(args[1],args[2]); return; }
        string home=Environment.GetEnvironmentVariable("ANYVIA_HOME") ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Anyvia");
        if(args.Length==2 && args[0]=="--home")home=args[1];
        string identity=Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(Path.GetFullPath(home).ToUpperInvariant())));
        using var mutex=new Mutex(true,"Local\\Anyvia-"+identity,out bool first);
        if(!first)return;
        using var host=new GatewayHost(home);
        Application.Run(new DesktopContext(host));
    }
}
public sealed class DesktopContext : ApplicationContext
{
    private readonly GatewayHost host;
    private readonly NotifyIcon tray;
    private Icon trayIcon;
    private readonly UserPreferenceChangedEventHandler themeChanged;
    private readonly GatewaySetupForm setup;
    private OwnerPanel? panel;
    private OwnerPanel? intentPanel;
    private IntentHotKey? intentHotKey;
    private readonly System.Windows.Forms.Timer timer=new(){Interval=1000};
    private bool exiting;
    private bool busy;
    private Task panelDrain = Task.CompletedTask;
    public DesktopContext(GatewayHost host)
    {
        this.host=host;
        setup=new GatewaySetupForm(host.Home);
        setup.StartGateway.Click+=async(_,_)=>await Run(async()=>{ await host.Initialize(); await host.Tool("configure",null,"--port",setup.Port.Value.ToString()); await host.Initialize(); await host.Start(); });
        setup.StopGateway.Click+=async(_,_)=>await Run(async()=>{await ClosePanels();await host.Stop();});
        setup.OpenPanel.Click+=async(_,_)=>await OpenPanel();
        setup.AgentProfiles.Click += async (_, _) => await Run(async () => { await host.Initialize(); using var form = new AgentProfilesForm(host, async input => { await ClosePanels(); await host.ApplyNodeSettings(input); }); form.ShowDialog(setup); });
        setup.BackupSchedule.Click += async (_, _) => await Run(async () => { await host.Initialize(); using var form = new BackupScheduleForm(host); form.ShowDialog(setup); });
        setup.NodeSettings.Click += async (_, _) => await Run(async () => { await host.Initialize(); using var document = System.Text.Json.JsonDocument.Parse(await host.Tool("settings-read")); using var form = new NodeSettingsForm(host, document.RootElement, async input => { await ClosePanels(); await host.ApplyNodeSettings(input); setup.Port.Value=new Uri(host.Origin).Port; }); form.ShowDialog(setup); });
        setup.TailscaleSettings.Click += async (_,_) => await Run(async () => {
            await host.Initialize(); using var data=System.Text.Json.JsonDocument.Parse(await host.Tool("tailscale-access", "{\"action\":\"preview\"}")); var result=data.RootElement;
            if(!result.GetProperty("supported").GetBoolean()){MessageBox.Show(setup,result.GetProperty("message").GetString(),"Tailscale");return;}
            bool owned=result.GetProperty("owned").GetBoolean();
            var answer=MessageBox.Show(setup,"向 tailnet 开放完整网关（仍需 Owner/Source/设备凭据）："+result.GetProperty("url").GetString()+"\n不会开启 Funnel。"+(owned?"是：更新映射；否：停止此映射；取消：保持。":"确认启用？"),"Tailscale 接入",owned?MessageBoxButtons.YesNoCancel:MessageBoxButtons.OKCancel);
            if(answer==DialogResult.Cancel)return;
            await host.Tool("tailscale-access",System.Text.Json.JsonSerializer.Serialize(new{action=answer==DialogResult.No?"disable":"apply",expected=result.GetProperty("expected").GetString()}));
        });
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
        setup.FormClosing+=(_,e)=>{if(!exiting){e.Cancel=true;setup.Hide();}};
        var menu=new ContextMenuStrip { Font = DesktopStyle.UiFont };
        menu.Items.Add("接续当前事项",null,async(_,_)=>await OpenIntent());
        var shortcut = new ToolStripMenuItem("快捷入口 Ctrl+Alt+Space");
        shortcut.Click += (_,_) => {
            if (intentHotKey is not null) { intentHotKey.Dispose(); intentHotKey = null; shortcut.Checked = false; return; }
            intentHotKey = new IntentHotKey(() => setup.BeginInvoke(async () => await OpenIntent()));
            if (!intentHotKey.Registered) { intentHotKey.Dispose(); intentHotKey = null; MessageBox.Show(setup,"快捷键已被占用，仍可从托盘打开当前事项。","快捷入口"); }
            shortcut.Checked = intentHotKey is not null;
        };
        menu.Items.Add(shortcut);
        menu.Items.Add("打开完整面板",null,async(_,_)=>await OpenPanel());
        menu.Items.Add("网关与设置",null,(_,_)=>{setup.Show();setup.Activate();});
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("启动 / 重试",null,async(_,_)=>await Run(host.Start));
        menu.Items.Add("停止",null,async(_,_)=>await Run(async()=>{await ClosePanels();await host.Stop();}));
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("退出 Anyvia",null,async(_,_)=>await Run(async()=>{host.CancelRecovery();await ClosePanels();await host.Stop(false);await panelDrain;exiting=true;tray!.Visible=false;timer.Stop();setup.Close();ExitThread();}));
        trayIcon=DesktopStyle.CreateTrayIcon();
        tray=new NotifyIcon{Icon=trayIcon,Text="Anyvia · 尚未初始化",ContextMenuStrip=menu,Visible=true};
        themeChanged=(_,_)=>{if(!setup.IsDisposed && setup.IsHandleCreated)setup.BeginInvoke(()=>{if(!exiting)RefreshTrayIcon();});};
        SystemEvents.UserPreferenceChanged+=themeChanged;
        setup.DpiChanged+=(_,_)=>RefreshTrayIcon();
        tray.MouseClick+=async(_,e)=>{if(e.Button==MouseButtons.Left){if(host.Ready)await OpenPanel();else {setup.Show();setup.Activate();}}};
        host.Changed+=Refresh;
        host.Unavailable += () => { _ = ClosePanels(); };
        timer.Tick+=(_,_)=>host.CheckChild();timer.Start();Refresh();
        setup.Shown+=async(_,_)=>{if(File.Exists(Path.Combine(host.Home,"gateway.env")))await Run(async()=>{await host.Initialize();if(host.Recovery is not null)return;setup.Port.Value=new Uri(host.Origin).Port;if(host.State.run)await host.Start();});};
        setup.Show();
    }
    private string LoginCommand()=>"\""+Environment.ProcessPath+"\" --home \""+host.Home+"\"";
    private void RefreshTrayIcon(){var previous=trayIcon;trayIcon=DesktopStyle.CreateTrayIcon();tray.Icon=trayIcon;previous.Dispose();}
    private Task ClosePanels()
    {
        var full = panel; var intent = intentPanel; panel = null; intentPanel = null;
        full?.Close(); intent?.Close();
        panelDrain = DrainPanelsAfter(panelDrain, full, intent); return panelDrain;
    }
    private static async Task DrainPanelsAfter(Task previous, OwnerPanel? full, OwnerPanel? intent)
    {
        var errors = new List<Exception>();
        try { await previous; } catch (Exception error) { errors.Add(error); }
        foreach (var value in new[] { full, intent }) if (value is not null) {
            try { await value.CloseAndDrain(); } catch (Exception error) { errors.Add(error); }
        }
        if (errors.Count > 0) throw new AggregateException("面板保存未完成，请核对后重试。", errors);
    }
    private void Refresh(){setup.RefreshState(host,busy);tray.Text=("Anyvia · "+host.Status)[..Math.Min(63,("Anyvia · "+host.Status).Length)];}
    private async Task Run(Func<Task> action){if(busy)return;busy=true;Refresh();try{await action();}catch(Exception ex){if(panelDrain.IsFaulted)panelDrain=Task.CompletedTask;MessageBox.Show(setup,ex.Message,"Anyvia");}finally{busy=false;if(!exiting)Refresh();}}
    private async Task OpenPanel()=>await Run(async()=>{
        await panelDrain;
        if(!host.Ready || !await host.Probe())throw new InvalidOperationException("请先启动并验证本机网关");
        if(intentPanel is not null) { await intentPanel.CloseAndDrain(); intentPanel = null; }
        if(panel is not null && (panel.IsDisposed || panel.IsClosingPanel)) { await panel.CloseAndDrain(); panel = null; }
        if(panel is null || panel.IsDisposed)panel=new OwnerPanel(host, openSettings: () => { setup.Show(); setup.Activate(); });panel.Show();panel.Activate();
    });
    private async Task OpenIntent()=>await Run(async()=>{
        await panelDrain;
        if(!host.Ready || !await host.Probe())throw new InvalidOperationException("请先启动并验证本机网关");
        // Keep one identity writer. An already-open full panel takes precedence and keeps its drafts.
        if(panel is not null && !panel.IsDisposed && !panel.IsClosingPanel) { panel.Show(); panel.Activate(); return; }
        if(panel is not null) { await panel.CloseAndDrain(); panel = null; }
        if(intentPanel is not null && (intentPanel.IsDisposed || intentPanel.IsClosingPanel)) { await intentPanel.CloseAndDrain(); intentPanel = null; }
        if(intentPanel is null || intentPanel.IsDisposed)intentPanel=new OwnerPanel(host,true,()=>setup.BeginInvoke(async()=>await OpenPanel()),()=>{ setup.Show();setup.Activate(); });
        intentPanel.Show();intentPanel.Activate();
    });
    protected override void Dispose(bool disposing){if(disposing){SystemEvents.UserPreferenceChanged-=themeChanged;intentHotKey?.Dispose();intentPanel?.Dispose();timer.Dispose();tray.Dispose();trayIcon.Dispose();setup.Dispose();host.Dispose();}base.Dispose(disposing);}
}
