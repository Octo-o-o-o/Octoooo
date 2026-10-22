using System.Net;
using System.Net.Sockets;
using System.Text.Json;
using System.Net.Security;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;

namespace Anyvia;

// Explicit synthetic integration runner. It uses the actual host, Job Object,
// Fixed WebView2 and gateway. DOM actions are reported as programmatic, not clicks.
internal static class Walkthrough
{
    public static void JobProbe(string home,string report)
    {
        if(Directory.Exists(home))throw new InvalidOperationException("Job probe requires a new synthetic home");
        using var host=new GatewayHost(home);using var form=new Form{Text="Anyvia · 父进程故障测试"};
        form.Shown+=async(_,_)=>{
            try{await host.Initialize();var listener=new TcpListener(IPAddress.Loopback,0);listener.Start();int port=((IPEndPoint)listener.LocalEndpoint).Port;listener.Stop();await host.Tool("configure",null,"--port",port.ToString());await host.Initialize();await host.Start();File.WriteAllText(report,JsonSerializer.Serialize(new{parent=Environment.ProcessId,child=host.OwnedPid,origin=host.Origin}));}
            catch(Exception e){File.WriteAllText(report,JsonSerializer.Serialize(new{error=e.Message}));form.Close();}
        };
        Application.Run(form);
    }
    public static void Run(string home, string output)
    {
        var results=new List<object>();
        var context=new ApplicationContext();
        var fixture=new Form{Text="Anyvia · 合成安装走查",Width=600,Height=200};
        using var host=new GatewayHost(home);
        OwnerPanel? panel=null;
        async Task Check(string name,Func<Task> action){try{await action();results.Add(new{name,passed=true});}catch(Exception e){results.Add(new{name,passed=false,error=e.Message});throw;}}
        static void Require(bool value,string message){if(!value)throw new InvalidOperationException(message);}
        async Task<string> Eval(string js)=>await panel!.Evaluate(js);
        async Task WaitFor(string expression){for(int i=0;i<120;i++){if(panel?.Loaded==true && await Eval("Boolean("+expression+")")=="true")return;if(panel?.LoadError is not null)throw new InvalidOperationException(panel.LoadError);await Task.Delay(250);}throw new InvalidOperationException("Panel condition timed out: "+expression);}
        fixture.Shown+=async(_,_)=>{
            int exit=0;
            try{
                Require(!Directory.Exists(home),"Walkthrough requires a NEW synthetic home");
                await Check("initialize-private-home",async()=>await host.Initialize());
                var listener=new TcpListener(IPAddress.Loopback,0);listener.Start();int port=((IPEndPoint)listener.LocalEndpoint).Port;listener.Stop();
                await host.Tool("configure",null,"--port",port.ToString());await host.Initialize();
                await Check("job-start-and-hmac",async()=>{await host.Start();Require(host.Ready && host.OwnedPid>0,"Gateway unavailable");});
                await Check("repeat-start-one-owned-process",async()=>{int? pid=host.OwnedPid;await host.Start();Require(pid==host.OwnedPid,"Duplicate owned process");});
                await Check("fixed-runtime-owner-panel",async()=>{
                    panel=new OwnerPanel(host);panel.Show();
                    for(int i=0;i<120;i++){await Task.Delay(250);if(panel.Loaded && (await Eval("String(!!document.querySelector('[data-nav=device]'))")).Contains("true"))break;}
                    Require(panel.Loaded,"Panel did not load: "+(panel.LoadError ?? "navigation incomplete"));
                    Require(panel.ClientSize.Width >= 1150 * panel.DeviceDpi / 96f,"Owner panel initial width lost monitor DPI scaling");
                    await Task.Delay(1500);
                    Require((await Eval("String(window.__ANYVIA_DESKTOP__===true && sessionStorage.getItem('octoooo.ownerToken')===null && localStorage.getItem('octoooo.ownerToken')===null && window.__ANYVIA_DESKTOP_BRIDGE__.takeOwnerToken()==='')")).Contains("true"),"Owner bootstrap missing");
                });
                await Check("programmatic-first-connect",async()=>{
                    await Eval("document.querySelector('[data-nav=device]').click()");
                    await WaitFor("document.querySelector('#desktop-connect') && !document.querySelector('#desktop-connect').disabled");
                    string response=await Eval("JSON.stringify([...document.querySelectorAll('button')].map(b=>({id:b.id,text:b.textContent})))");
                    File.WriteAllText(Path.Combine(output,"panel-buttons.json"),response);
                    string clicked=await Eval("(()=>{const b=document.querySelector('#desktop-connect');if(!b||b.disabled)return false;b.click();return true;})()");
                    Require(clicked=="true","Connect button not found");
                    for(int i=0;i<80;i++){await Task.Delay(250);if(host.State.token is not null)break;}
                    Require(host.State.token is not null,"No paired device credential");
                });
                await Check("synthetic-message-rendered",async()=>{
                    await host.Tool("cli",null,"send","Windows 安装验收合成消息","--title","本机连接已就绪");
                    await Eval("location.hash='#o-history'");
                    for(int i=0;i<60;i++){await Task.Delay(250);if((await Eval("document.body.innerText")).Contains("本机连接已就绪")){await panel!.CapturePanel(Path.Combine(output,"installed-panel-message.png"));return;}}
                    File.WriteAllText(Path.Combine(output,"panel-text-failure.json"),await Eval("document.body.innerText"));
                    throw new InvalidOperationException("Synthetic message not rendered");
                });
                await Check("preference-persistence",async()=>{
                    await Eval("localStorage.setItem('octoooo.fontStep','1')");await Task.Delay(1200);
                    Require(host.State.preferences.GetValueOrDefault("octoooo.fontStep")=="1","Preference not saved");
                    await Eval("location.reload()");await Task.Delay(1500);
                    Require(await Eval("localStorage.getItem('octoooo.fontStep')")=="\"1\"","Preference lost on reload");
                });
                await Check("preference-burst-immediate-close-drains-durable-final-values",async()=>{
                    int tools=0;
                    void Count(string command,string phase,long elapsed,int? code){if(command=="desktop-state"&&phase=="started")tools++;}
                    host.ToolDiagnostic+=Count;
                    try {
                        await Eval("(()=>{for(let i=0;i<30;i++)localStorage.setItem('octoooo.fontStep',String(i%3));localStorage.setItem('octoooo.fontStep','1');return true;})()");
                        await panel!.CloseAndDrain();
                        using var saved=JsonDocument.Parse(await host.Tool("desktop-state"));
                        Require(saved.RootElement.GetProperty("preferences").GetProperty("octoooo.fontStep").GetString()=="1","Immediate close lost the final preference");
                        Require(tools<=4,"Preference burst created excessive tool processes");
                    } finally {host.ToolDiagnostic-=Count;}
                    panel=new OwnerPanel(host);panel.Show();
                    await WaitFor("document.querySelector('[data-nav=device]') && localStorage.getItem('octoooo.fontStep')==='1'");
                });
                await Check("website-light-dark-and-reload",async()=>{
                    foreach(string skin in new[]{"dark","light"}){
                        await Eval("document.querySelector('[data-nav=devices]').click()");
                        await WaitFor("[...document.querySelectorAll('select')].some(s=>[...s.options].some(o=>o.value==='dark'))");
                        await Eval("(()=>{const s=[...document.querySelectorAll('select')].find(s=>[...s.options].some(o=>o.value==='dark'));s.value="+JsonSerializer.Serialize(skin)+";s.dispatchEvent(new Event('change',{bubbles:true}));})()");
                        await WaitFor("document.documentElement.dataset.skin==="+JsonSerializer.Serialize(skin));
                        for(int i=0;i<40 && host.State.preferences.GetValueOrDefault("octoooo.skin")!=skin;i++)await Task.Delay(100);
                        Require(host.State.preferences.GetValueOrDefault("octoooo.skin")==skin,"Theme not persisted");
                        await panel!.CapturePanel(Path.Combine(output,"theme-"+skin+".png"));
                        await Eval("location.reload()");
                        await WaitFor("document.documentElement.dataset.skin==="+JsonSerializer.Serialize(skin));
                    }
                });
                await Check("popup-iframe-navigation-blocked",async()=>{
                    int before=panel!.BlockedNavigations;
                    await Eval("(()=>{window.open('https://example.invalid');let f=document.createElement('iframe');f.src=location.origin+'/owner';document.body.append(f);return true;})()");await Task.Delay(600);
                    Require(panel.BlockedNavigations>=before+2,"Unsafe navigation was not rejected");
                });
                await Check("remote-main-navigation-and-http-redirect-no-token-leak",async()=>{
                    var receiver=new TcpListener(IPAddress.Loopback,0);receiver.Start();
                    int receiverPort=((IPEndPoint)receiver.LocalEndpoint).Port;int requests=0;
                    using var cancel=new CancellationTokenSource();
                    // Chromium may speculatively open an empty TCP connection.
                    // Inspect actual bytes rather than calling a preconnect an HTTP leak.
                    var listen=Task.Run(async()=>{try{while(true){using var client=await receiver.AcceptTcpClientAsync(cancel.Token);using var deadline=CancellationTokenSource.CreateLinkedTokenSource(cancel.Token);deadline.CancelAfter(1000);try{var buffer=new byte[1];if(await client.GetStream().ReadAsync(buffer,deadline.Token)>0)Interlocked.Increment(ref requests);}catch(OperationCanceledException){}}}catch(OperationCanceledException){}});
                    try{await panel!.ProbeNavigationIsolation("http://127.0.0.1:"+receiverPort);Require(requests==0,"Remote receiver observed HTTP bytes");}
                    finally{cancel.Cancel();receiver.Stop();try{await listen;}catch(SocketException){}}
                });
                await Check("pairing-scopes-and-revocation-reload",async()=>{
                    Require(await host.Probe(),"Instance changed before owner request");
                    using var client=host.CreateHttpClient();
                    client.DefaultRequestHeaders.Authorization=new("Bearer",host.OwnerToken);
                    using var devices=JsonDocument.Parse(await client.GetStringAsync(host.Origin+"/v1/devices"));
                    var device=devices.RootElement.GetProperty("devices").EnumerateArray().Single(d=>d.GetProperty("id").GetString()==host.State.id);
                    var scopes=device.GetProperty("scopes").EnumerateArray().Select(s=>s.GetString()).Order().ToArray();
                    Require(scopes.SequenceEqual(new[]{"activity:read","activity:view","reply:create"}),"Unexpected initial scopes");
                    using var response=await client.PostAsync(host.Origin+"/v1/devices/"+host.State.id+"/revoke",new StringContent("{}",System.Text.Encoding.UTF8,"application/json"));
                    response.EnsureSuccessStatusCode();
                    for(int i=0;i<80 && host.State.token is not null;i++)await Task.Delay(250);
                    Require(host.State.token is null,"Revoked device token persisted");
                    await Eval("location.reload()");await Task.Delay(1500);
                    Require(await Eval("JSON.parse(localStorage.getItem('anyvia.device.v1:'+location.origin)).token??null")=="null","Revoked token resurrected on reload");
                });
                await Check("reset-reload-does-not-restore-token",async()=>{
                    await Eval("window.__ANYVIA_DESKTOP_BRIDGE__.reset()");await Task.Delay(2000);
                    Require(host.State.token is null,"Reset token retained");
                    Require(await Eval("JSON.parse(localStorage.getItem('anyvia.device.v1:'+location.origin)).token??null")=="null","Old token restored after reload");
                });
                await panel!.CapturePanel(Path.Combine(output,"installed-panel-reset.png"));
                await Check("live-webview-rejects-port-replacement-certificate-before-http-or-websocket-credentials",async()=>{
                    using (var child=System.Diagnostics.Process.GetProcessById(host.OwnedPid!.Value)) { child.Kill(); await child.WaitForExitAsync(); }
                    // Deliberately keep Ready true: this exercises the old
                    // polling window, rather than relying on CheckChild.
                    Require(host.Ready,"Fixture must retain the stale ready flag");
                    using var key=ECDsa.Create(ECCurve.NamedCurves.nistP256);
                    var request=new CertificateRequest("CN=synthetic-port-holder",key,HashAlgorithmName.SHA256);
                    var san=new SubjectAlternativeNameBuilder();san.AddIpAddress(IPAddress.Loopback);request.CertificateExtensions.Add(san.Build());
                    using var certificate=request.CreateSelfSigned(DateTimeOffset.UtcNow.AddMinutes(-1),DateTimeOffset.UtcNow.AddDays(1));
                    var receiver=new TcpListener(IPAddress.Loopback,port);receiver.Start();
                    int connections=0,httpBytes=0;
                    using var cancel=new CancellationTokenSource();
                    var serve=Task.Run(async()=>{try{while(true){using var tcp=await receiver.AcceptTcpClientAsync(cancel.Token);Interlocked.Increment(ref connections);using var deadline=CancellationTokenSource.CreateLinkedTokenSource(cancel.Token);deadline.CancelAfter(1500);using var ssl=new SslStream(tcp.GetStream());try{await ssl.AuthenticateAsServerAsync(new SslServerAuthenticationOptions{ServerCertificate=certificate},deadline.Token);var bytes=new byte[8192];if(await ssl.ReadAsync(bytes,deadline.Token)>0)Interlocked.Increment(ref httpBytes);}catch(Exception e)when(e is IOException or System.Security.Authentication.AuthenticationException or OperationCanceledException){}}}catch(OperationCanceledException){}});
                    try {
                        await Eval("(()=>{fetch('/v1/devices',{headers:{Authorization:'Bearer '+"+JsonSerializer.Serialize(host.OwnerToken)+"}}).catch(()=>{});const ws=new WebSocket(location.origin.replace('https:','wss:')+'/ws');ws.onopen=()=>ws.send(JSON.stringify({type:'auth',device_id:'synthetic',token:'synthetic-credential'}));return true;})()");
                        await Task.Delay(4500);
                        Require(connections>0,"Replacement TLS server was not contacted");
                        Require(httpBytes==0,"Replacement certificate received application bytes");
                    } finally {cancel.Cancel();receiver.Stop();try{await serve;}catch(SocketException){}await host.Stop();await host.Start();}
                });
                panel.Close();
                await Check("close-panel-keeps-gateway",async()=>Require(await host.Probe(),"Closing panel stopped gateway"));
                await Check("stop-owned-gateway",async()=>{await host.Stop();await Task.Delay(500);Require(!await host.Probe(),"Owned gateway still running");});
                await Check("restart-preserves-instance",async()=>{string instance=host.State.instance;await host.Start();Require(host.State.instance==instance,"Instance identity changed");await host.Stop();});
                await Check("external-instance-connect-and-stop-does-not-kill",async()=>{
                    using var external=new JobProcess(host.Node,[host.Installer,"start","--home",home],host.Root,GatewayHost.CleanEnvironment());
                    for(int i=0;i<50 && !await host.Probe();i++)await Task.Delay(200);
                    await host.Start();Require(host.Ready && host.OwnedPid is null,"External instance taken over");
                    await host.Stop();Require(!external.Exited && await host.Probe(),"External instance was terminated");
                });
                await Check("port-conflict-receives-no-bearer-and-survives",async()=>{
                    var occupied=new TcpListener(IPAddress.Loopback,port);occupied.Start();
                    var requests=new List<string>();using var cancel=new CancellationTokenSource();
                    var serve=Task.Run(async()=>{try{while(!cancel.IsCancellationRequested){using var client=await occupied.AcceptTcpClientAsync(cancel.Token);using var stream=client.GetStream();var buffer=new byte[8192];int count=await stream.ReadAsync(buffer,cancel.Token);lock(requests)requests.Add(System.Text.Encoding.UTF8.GetString(buffer,0,count));await stream.WriteAsync(System.Text.Encoding.ASCII.GetBytes("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"),cancel.Token);}}catch(OperationCanceledException){}});
                    try{bool rejected=false;try{await host.Start();}catch{rejected=true;}Require(rejected && !host.Ready,"Unverified port accepted");lock(requests)Require(requests.Count>0 && requests.All(r=>!r.Contains("Authorization:",StringComparison.OrdinalIgnoreCase)),"Bearer leaked to occupied port");Require(occupied.Server.IsBound,"Port holder stopped");}
                    finally{cancel.Cancel();occupied.Stop();try{await serve;}catch(SocketException){}}
                });
                await Check("unexpected-owned-child-exit-is-fault-and-retryable",async()=>{
                    await host.Start();using(var child=System.Diagnostics.Process.GetProcessById(host.OwnedPid!.Value)){child.Kill();await child.WaitForExitAsync();}
                    // CLR 的等待返回与本机原始句柄变为 signaled 之间可有短暂间隔。
                    // 保持桌面一秒轮询的上限，再核对故障与重试，不修改产品退出判定。
                    var deadline=System.Diagnostics.Stopwatch.StartNew();
                    while(host.Ready && deadline.ElapsedMilliseconds<1000){host.CheckChild();if(host.Ready)await Task.Delay(25);}
                    Require(!host.Ready && host.Status.StartsWith("故障"),"Child failure not reflected within one polling interval");await host.Stop();await host.Start();Require(await host.Probe(),"Retry failed");await host.Stop();
                });
            }catch(Exception e){exit=1;results.Add(new{name="walkthrough-aborted",passed=false,error=e.ToString()});}
            finally{
                panel?.Close();host.Dispose();Directory.CreateDirectory(output);
                File.WriteAllText(Path.Combine(output,"windows-walkthrough.json"),JsonSerializer.Serialize(new{exitCode=exit,mode="programmatic WinForms/WebView2 integration; not physical UI clicks",results},new JsonSerializerOptions{WriteIndented=true}));
                Environment.ExitCode=exit;fixture.Close();context.ExitThread();
            }
        };
        Directory.CreateDirectory(output);fixture.Show();Application.Run(context);
    }
}
