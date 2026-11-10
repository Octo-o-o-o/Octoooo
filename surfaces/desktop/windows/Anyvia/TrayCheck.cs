using System.Text.Json;
using Microsoft.Win32;

namespace Anyvia;

internal static class TrayCheck
{
    public static void Run(string fixture, string output)
    {
        Directory.CreateDirectory(output);
        using var json = JsonDocument.Parse(File.ReadAllText(fixture));
        var results = new List<object>();
        using var sheet = new Bitmap(700, json.RootElement.GetArrayLength() * 48 + 36);
        using var graphics = Graphics.FromImage(sheet); graphics.Clear(Color.White);
        using var font = new Font("Segoe UI", 10);
        graphics.DrawString("16 / 20 / 24 / 32 px   Light                         Dark",font,Brushes.Black,235,5);
        int row = 0;
        foreach (var item in json.RootElement.EnumerateArray()) {
            using var state = new TrayState();
            state.Accept(item.GetProperty("summary").Deserialize<TraySummary>()!);
            if(item.GetProperty("stale").GetBoolean())state.Invalidate();
            for(int i=0;i<item.GetProperty("failures").GetInt32();i++)state.Failed();
            string name=item.GetProperty("name").GetString()!;
            bool running=item.GetProperty("running").GetBoolean();
            var badge=state.Badge(item.GetProperty("gatewayWarning").GetBoolean());
            if(badge.ToString()!=item.GetProperty("expected").GetString())throw new InvalidDataException(name+": wrong priority");
            float y=36+row++*48; graphics.DrawString(name,font,Brushes.Black,6,y+8);
            foreach(bool dark in new[]{false,true}) {
                int left=dark?455:235;
                using var background=new SolidBrush(dark?Color.FromArgb(32,32,32):Color.White);
                graphics.FillRectangle(background,left,y,220,45);
                int column=0;
                foreach(int size in new[]{16,20,24,32}) {
                    using var source=DesktopStyle.LoadIcon(dark?"anyvia-tray-dark.ico":"anyvia-tray-light.ico",new(size,size));
                    using var icon=TrayArtwork.Render(source,running,badge);
                    if(icon.Width!=size)throw new InvalidDataException("DPI frame mismatch");
                    using var pixels=icon.ToBitmap();
                    if(!running) {
                        var pixel=pixels.GetPixel(size/2,size/3);
                        if(pixel.A>0 && (pixel.R!=pixel.G || pixel.G!=pixel.B))throw new InvalidDataException("Stopped base must be gray");
                    }
                    graphics.DrawIcon(icon,left+column++*52,(int)y+5);
                }
            }
            results.Add(new{name,badge=badge.ToString(),running,state.Fresh,state.PendingCount,state.WarningCount,passed=true});
        }
        using(var state=new TrayState()) {
            state.Accept(new(1,"fixture","ready",3,1,0,null,true));
            state.Accept(new(1,"fixture","ready",3,0,0,null,true));
            if(state.Badge(false)!=TrayBadge.Pending)throw new InvalidDataException("Resolved warning must reveal pending");
            state.Failed();state.Failed();state.Failed();state.Accept(new(1,"fixture","ready",0,0,0,null,true));
            if(state.Badge(false)!=TrayBadge.None || !state.Fresh)throw new InvalidDataException("Reconnect must clear sync failure");
            state.Failed(true); if (!state.EndpointMissing) throw new InvalidDataException("Missing endpoint was not retained");
            state.Accept(new(1,"fixture","setup",0,0,0,null,false));
            if (state.EndpointMissing || state.Badge(false)!=TrayBadge.None) throw new InvalidDataException("Successful setup summary did not clear endpoint failure");
            try { state.Accept(new(1,"fixture","ready",-1,0,0,null,true));throw new Exception("Accepted malformed data"); } catch(InvalidDataException) { }
        }
        sheet.Save(Path.Combine(output,"tray-states.png"));
        CheckDetails();
        CheckPolling().GetAwaiter().GetResult();
        CheckPairing().GetAwaiter().GetResult();
        CheckStartupPreference();
        File.WriteAllText(Path.Combine(output,"results.json"),JsonSerializer.Serialize(new{passed=true,cases=results,transitions=true,malformedRejected=true,detailChecks=true,asyncPolling=true,pairingReminders=true},new JsonSerializerOptions{WriteIndented=true}));
    }
    private static void CheckStartupPreference()
    {
        var preference = new GatewayStartupPreference(Path.Combine(Path.GetTempPath(), "anyvia-startup-check-" + Guid.NewGuid()));
        try {
            if (!preference.Read()) throw new InvalidDataException("Automatic gateway startup must default to enabled");
            preference.Write(false);
            if (preference.Read()) throw new InvalidDataException("Disabled startup was not persisted");
            preference.Write(true);
            if (!preference.Read()) throw new InvalidDataException("Enabled startup was not persisted");
        } finally { Registry.CurrentUser.DeleteSubKeyTree(preference.KeyPath, false); }
    }
    private static void CheckDetails()
    {
        using var initial = new TrayState();
        if (initial.Detail != "待处理待同步") throw new InvalidDataException("Initial detail must remain unknown");
        var cases = new (string Availability, int Pending, int Warnings, bool Complete, bool Stale, string Expected)[] {
            ("ready", 0, 0, true, false, "0 项待处理"),
            ("ready", 3, 0, true, false, "3 项待处理"),
            ("ready", 3, 1, true, false, "3 项待处理 · 1 项异常"),
            ("ready", 3, 0, false, false, "3+ 项待处理 · 摘要未完整"),
            ("ready", 3, 1, false, false, "3+ 项待处理 · 1+ 项异常 · 摘要未完整"),
            ("ready", 3, 1, false, true, "3+ 项待处理 · 1+ 项异常 · 待同步"),
            ("ready", 3, 1, true, true, "3 项待处理 · 1 项异常 · 待同步"),
            ("locked", 3, 1, false, false, "资料库已锁定 · 待处理待同步"),
            ("setup", 3, 1, false, false, "待初始化资料库"),
        };
        foreach (var item in cases) {
            using var state = new TrayState();
            state.Accept(new(1, "fixture", item.Availability, item.Pending, item.Warnings, 0, null, item.Complete));
            if (item.Stale) state.Invalidate();
            if (state.Detail != item.Expected) throw new InvalidDataException("Wrong tray detail: " + item.Expected);
        }
        initial.Accept(new(1, "fixture", "ready", 3, 1, 0, null, true));
        initial.ObserveIdentity("changed");
        if (initial.Detail != "待处理待同步") throw new InvalidDataException("Changed identity retained tray detail");
    }
    private sealed class Host : ITrayHost
    {
        public bool Ready { get; set; } = true;
        public bool ConnectionLost { get; set; }
        public long StateGeneration { get; set; }
        public string OwnerToken { get; set; } = "fixture-one";
        public string Origin => "https://127.0.0.1:12345";
        public Func<Task<bool>> ProbeResult = () => Task.FromResult(true);
        public Func<Task<TraySummary>> ReadResult = () => Task.FromResult(new TraySummary(1,"fixture","ready",3,0,0,null,true));
        public int Reads;
        public Task<bool> Probe() => ProbeResult();
        public Task<TraySummary> ReadTraySummary() { Reads++; return ReadResult(); }
        public void MarkConnectionLost() { ConnectionLost=true;Ready=false;StateGeneration++; }
        public void MarkConnectionRestored() { ConnectionLost=false;Ready=true;StateGeneration++; }
    }
    private static async Task CheckPairing()
    {
        void Check(bool value,string message) { if(!value)throw new InvalidDataException(message); }
        var now=DateTimeOffset.UtcNow;var host=new Host();using var state=new PairingAttention(()=>now);state.Observe(host);
        var row=new PairingReminder("123456","fixture-device",now.AddMinutes(2).ToString("O"),false,new string('a',64));
        var summary=new PairingAttentionSummary(1,1,0,true,[row]);
        state.Accept(summary);Check(state.NewKeys.Length==1,"New request did not notify");state.Acknowledge(state.NewKeys);
        state.Accept(summary);Check(state.NewKeys.Length==0,"Repeat poll steals focus");
        state.Accept(new(1,0,0,true,[]));state.Accept(summary);Check(state.NewKeys.Length==0,"Reconnect reannounced same request");
        state.Accept(new(1,0,1,true,[row with {ignored=true}]));Check(state.NewKeys.Length==0,"Ignored device notified");
        var cleared=summary with {requests=[row with {notificationKey=new string('b',64)}]};state.Accept(cleared);Check(state.NewKeys.Length==1,"Clear did not reannounce");
        now=now.AddMinutes(3);state.Accept(cleared);Check(state.NewKeys.Length==0,"Expired request notified");
        try {state.Accept(summary with {pendingCount=-1});throw new Exception("Malformed accepted");}catch(InvalidDataException){}
        now=DateTimeOffset.UtcNow;host.OwnerToken="changed";state.Observe(host);Check(!state.Fresh && state.PendingCount==0,"Identity leaked reminders");
        var response=new TaskCompletionSource<PairingAttentionSummary>();int reads=0;
        Task<PairingAttentionSummary> Read(){reads++;return response.Task;}
        var first=state.Poll(host,Read);await state.Poll(host,Read);Check(reads==1,"Pairing poll overlapped");
        host.Ready=false;host.StateGeneration++;response.SetResult(summary);await first;Check(!state.Fresh,"Stop accepted pairing response");
        host.Ready=true;host.StateGeneration++;now=now.AddSeconds(6);await state.Poll(host,()=>Task.FromResult(summary));Check(state.NewKeys.Length==1,"Restart lost request");
        now=now.AddSeconds(6);await state.Poll(host,()=>Task.FromException<PairingAttentionSummary>(new HttpRequestException("missing",null,System.Net.HttpStatusCode.NotFound)));
        Check(state.EndpointMissing && state.Failures==1,"Missing pairing endpoint was not retained");
        now=now.AddSeconds(6);await state.Poll(host,()=>Task.FromResult(summary));Check(!state.EndpointMissing && state.Failures==0,"Pairing recovery did not clear endpoint failure");
        state.Dispose();Check(state.NewKeys.Length==0,"Disposed state notified");
    }
    private static async Task CheckPolling()
    {
        void Check(bool value,string message) { if(!value)throw new InvalidDataException(message); }
        var now=DateTime.UtcNow; var host=new Host(); using var state=new TrayState(()=>now);
        var response=new TaskCompletionSource<TraySummary>(); host.ReadResult=()=>response.Task;
        var first=state.Poll(host); await state.Poll(host);Check(host.Reads==1,"Overlapping polls");
        host.Ready=false;host.StateGeneration++;
        response.SetResult(new(1,"fixture","ready",8,0,0,null,true));await first;
        Check(!state.Fresh && state.PendingCount==0,"Stop accepted stale response");
        host.Ready=true;host.StateGeneration++;now=now.AddSeconds(6);
        host.ReadResult=()=>Task.FromResult(new TraySummary(1,"fixture","ready",3,0,0,null,true));await state.Poll(host);
        Check(state.Fresh&&state.PendingCount==3,"Restart did not refresh");
        now=now.AddSeconds(6);response=new();host.ReadResult=()=>response.Task;first=state.Poll(host);
        host.OwnerToken="fixture-two";response.SetResult(new(1,"fixture","ready",9,0,0,null,true));await first;
        Check(state.PendingCount==3,"Old identity overwrote snapshot");
        host.ProbeResult=()=>Task.FromResult(false);await state.Poll(host);
        Check(state.PendingCount==0&&!host.ConnectionLost,"Identity cache or first-failure policy");
        now=now.AddSeconds(6);await state.Poll(host);Check(!host.ConnectionLost,"Second failure disconnected host");
        now=now.AddSeconds(6);await state.Poll(host);Check(host.ConnectionLost&&state.Badge(false)==TrayBadge.Warning,"Third failure missing warning");
        host.ProbeResult=()=>Task.FromResult(true);host.ReadResult=()=>Task.FromResult(new TraySummary(1,"fixture","ready",2,0,0,null,true));
        now=now.AddSeconds(6);await state.Poll(host);Check(host.Ready&&state.Fresh&&state.PendingCount==2,"Reconnect failed");
        host.ReadResult=()=>throw new IOException("fixture summary failure");
        for(int i=0;i<3;i++){now=now.AddSeconds(6);await state.Poll(host);}
        Check(host.Ready&&state.Badge(false)==TrayBadge.Warning,"Summary failure misclassified as gateway shutdown");
        host.ProbeResult=()=>Task.FromResult(false);now=now.AddSeconds(6);await state.Poll(host);
        Check(!host.ConnectionLost,"Summary failures counted as health failures");
        state.Dispose();now=now.AddSeconds(6);int reads=host.Reads;await state.Poll(host);Check(host.Reads==reads,"Disposed poll still reads");
    }
}
