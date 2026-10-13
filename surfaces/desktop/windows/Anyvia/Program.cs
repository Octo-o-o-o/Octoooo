using Microsoft.Win32;
using System.Security.Cryptography;
using System.Text;

namespace Anyvia;
internal static class Program
{
    [STAThread] static void Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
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
    private readonly Form setup;
    private OwnerPanel? panel;
    private readonly Label status=new(){AutoSize=true,MaximumSize=new(600,0)};
    private readonly NumericUpDown port=new(){Minimum=1,Maximum=65535,Value=8787,Width=100};
    private readonly System.Windows.Forms.Timer timer=new(){Interval=1000};
    private bool exiting;
    private bool busy;
    public DesktopContext(GatewayHost host)
    {
        this.host=host;
        setup=new Form{Text="Anyvia · 本机网关",Width=850,Height=520,StartPosition=FormStartPosition.CenterScreen};
        var body=new FlowLayoutPanel{Dock=DockStyle.Fill,FlowDirection=FlowDirection.TopDown,Padding=new(26),WrapContents=false};
        body.Controls.Add(new Label{Text="Anyvia",Font=new Font("Segoe UI",24,FontStyle.Bold),AutoSize=true});
        body.Controls.Add(new Label{Text="一个本机网关，连接你的设备与事项。\n首次连接仅允许事项查看、已读和测试回发。默认不扫描会话，不启用语音或模型。",AutoSize=true,MaximumSize=new(630,0)});
        body.Controls.Add(new Label{Text="数据目录："+host.Home,AutoSize=true,MaximumSize=new(630,0),Margin=new(0,14,0,8)});
        body.Controls.Add(status);
        var row=new FlowLayoutPanel{AutoSize=true}; row.Controls.Add(new Label{Text="本机端口",AutoSize=true,Padding=new(0,7,0,0)}); row.Controls.Add(port);
        var start=new Button{Text="初始化并启动",AutoSize=true}; start.Click+=async(_,_)=>await Run(async()=>{ await host.Initialize(); await host.Tool("configure",null,"--port",port.Value.ToString()); await host.Initialize(); await host.Start(); }); row.Controls.Add(start);
        var stop=new Button{Text="停止",AutoSize=true}; stop.Click+=async(_,_)=>await Run(async()=>{panel?.Close();await host.Stop();}); row.Controls.Add(stop);
        var open=new Button{Text="打开完整面板",AutoSize=true};open.Click+=async(_,_)=>await OpenPanel();row.Controls.Add(open); body.Controls.Add(row);
        var login=new CheckBox{Text="登录 Windows 时启动",AutoSize=true};
        using(var key=Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run"))login.Checked=Equals(key?.GetValue("Anyvia"),LoginCommand());
        login.CheckedChanged+=(_,_)=>{using var key=Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run"); if(login.Checked)key.SetValue("Anyvia",LoginCommand());else if(Equals(key.GetValue("Anyvia"),LoginCommand()))key.DeleteValue("Anyvia",false);};body.Controls.Add(login);
        body.Controls.Add(new Label{Text="关闭窗口后仍在托盘运行；退出只停止本 App 启动的网关。",AutoSize=true,Margin=new(0,16,0,0)});
        setup.Controls.Add(body);
        setup.FormClosing+=(_,e)=>{if(!exiting){e.Cancel=true;setup.Hide();}};
        var menu=new ContextMenuStrip();
        menu.Items.Add("打开完整面板",null,async(_,_)=>await OpenPanel());
        menu.Items.Add("网关与设置",null,(_,_)=>{setup.Show();setup.Activate();});
        menu.Items.Add("启动 / 重试",null,async(_,_)=>await Run(host.Start));
        menu.Items.Add("停止",null,async(_,_)=>await Run(async()=>{panel?.Close();await host.Stop();}));
        menu.Items.Add("退出 Anyvia",null,async(_,_)=>{exiting=true;panel?.Close();await host.Stop(false);tray!.Visible=false;timer.Stop();setup.Close();ExitThread();});
        tray=new NotifyIcon{Icon=SystemIcons.Application,Text="Anyvia · 尚未初始化",ContextMenuStrip=menu,Visible=true};
        tray.MouseClick+=async(_,e)=>{if(e.Button==MouseButtons.Left){if(host.Ready)await OpenPanel();else {setup.Show();setup.Activate();}}};
        host.Changed+=Refresh;
        timer.Tick+=(_,_)=>host.CheckChild();timer.Start();Refresh();
        setup.Shown+=async(_,_)=>{if(File.Exists(Path.Combine(host.Home,"gateway.env")))await Run(async()=>{await host.Initialize();port.Value=new Uri(host.Origin).Port;if(host.State.run)await host.Start();});};
        setup.Show();
    }
    private string LoginCommand()=>"\""+Environment.ProcessPath+"\" --home \""+host.Home+"\"";
    private void Refresh(){status.Text=host.Status;tray.Text=("Anyvia · "+host.Status)[..Math.Min(63,("Anyvia · "+host.Status).Length)];}
    private async Task Run(Func<Task> action){if(busy)return;busy=true;try{await action();}catch(Exception ex){MessageBox.Show(setup,ex.Message,"Anyvia");}finally{busy=false;Refresh();}}
    private async Task OpenPanel()=>await Run(async()=>{if(!host.Ready || !await host.Probe())throw new InvalidOperationException("请先启动并验证本机网关");if(panel is null || panel.IsDisposed)panel=new OwnerPanel(host);panel.Show();panel.Activate();});
    protected override void Dispose(bool disposing){if(disposing){timer.Dispose();tray.Dispose();host.Dispose();}base.Dispose(disposing);}
}
