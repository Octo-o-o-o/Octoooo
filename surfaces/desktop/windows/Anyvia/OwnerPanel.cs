using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Text.Json;
using System.Security.Cryptography.X509Certificates;

namespace Anyvia;

public sealed class OwnerPanel : Form
{
    public static readonly HashSet<string> PreferenceKeys = ["octoooo.skin", "octoooo.eink", "octoooo.fontStep", "octoooo.deviceLabel", "octoooo.deskWidgets", "octoooo.pages"];
    private readonly GatewayHost host;
    private readonly bool focused;
    private readonly Action? openSettings;
    private readonly Action? openFullPanel;
    private string HomeUrl => host.Origin + "/owner" + (focused ? "?experience=focus" : "");
    private readonly WebView2 view = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = DesktopStyle.Paper, AccessibleName = "Anyvia 完整面板" };
    private readonly Label loadingNote = new() { Dock = DockStyle.Fill, Text = "正在连接完整面板…", TextAlign = ContentAlignment.MiddleCenter, BackColor = DesktopStyle.Paper, ForeColor = DesktopStyle.Muted };
    private Task? loading;
    private string? bootstrap;
    private string? offeredPairingAddress;
    private long offeredPairingGeneration;
    private Task persistence = Task.CompletedTask;
    private readonly Dictionary<string, JsonElement> pendingPreferences = [];
    private bool preferenceDrain;
    private bool closingPreferences;
    private bool closeAllowed;
    private Task? closing;
    private bool failed;
    private readonly TaskCompletionSource navigationReady = new(TaskCreationOptions.RunContinuationsAsynchronously);
    public bool IsClosingPanel => closingPreferences;
    internal string HeaderConnectionStatus { get; private set; } = "";
    internal string HeaderPageTitle { get; private set; } = "";
    internal string? HeaderSearchKind { get; private set; }
    public event Action? HeaderChanged;
    public event Action<bool>? HeaderSearchClosed;
    public int BlockedNavigations { get; private set; }
    public string? LoadError { get; private set; }
    public Task<string> Evaluate(string script) => view.CoreWebView2.ExecuteScriptAsync(script);
    public bool Loaded => view.CoreWebView2 is not null && Trusted(view.CoreWebView2.Source);
    public Task EnsureLoaded() => loading ??= LoadPanel();
    public async Task OpenMcpConsent(string id) { if(!Guid.TryParseExact(id,"D",out _))return;await EnsureLoaded();if(!IsDisposed)view.CoreWebView2.Navigate(HomeUrl + "#mcp-consent=" + id); }
    public async Task OpenDeviceAuthorization() {
        await EnsureLoaded(); if (IsDisposed) return;
        view.CoreWebView2.Navigate(HomeUrl + "#o-devices");
        if (Trusted(view.CoreWebView2.Source)) await view.CoreWebView2.ExecuteScriptAsync("window.dispatchEvent(new Event('anyvia:device-authorization'))");
    }
    public async Task OfferPairingAddress(string address) {
        offeredPairingAddress = address;
        offeredPairingGeneration = host.StateGeneration;
        await EnsureLoaded();
        await DeliverPairingAddress();
    }
    private async Task DeliverPairingAddress() {
        if (offeredPairingAddress is null || offeredPairingGeneration != host.StateGeneration || IsDisposed || view.CoreWebView2 is null || !Trusted(view.CoreWebView2.Source)) return;
        string value = JsonSerializer.Serialize(offeredPairingAddress);
        await view.CoreWebView2.ExecuteScriptAsync($"window.__ANYVIA_PAIRING_ADDRESS__={value};window.dispatchEvent(new Event('anyvia:pairing-address'))");
    }
    internal async Task OpenHeaderSearch()
    {
        if (IsDisposed || !Visible || HeaderSearchKind is null || !Loaded || closingPreferences) return;
        await Evaluate("window.dispatchEvent(new Event('anyvia:open-search'))");
        if (!IsDisposed && Visible && !closingPreferences) view.Focus();
    }
    public async Task OpenCurrentMatter() { await EnsureLoaded(); if (!IsDisposed) view.CoreWebView2.Navigate(HomeUrl + "#o-now"); }
    public async Task CloseAndDrain() {
        if (!IsDisposed) await BeginClose();
        await persistence;
        if (failed) { await host.ReloadPanelState(); failed = false; throw new InvalidOperationException("上次面板更改未保存，已重新读取磁盘身份；请再次打开。"); }
    }
    internal async Task ProbeNavigationIsolation(string remoteOrigin)
    {
        var core=view.CoreWebView2;var environment=core.Environment;
        await persistence;
        if (failed || IsDisposed || !Trusted(core.Source)) throw new InvalidOperationException("Panel is not ready for the navigation isolation probe");
        async Task WaitForBlock(int before, string operation) {
            for (int attempt = 0; attempt < 100; attempt++) {
                if (BlockedNavigations > before) return;
                await Task.Delay(100);
            }
            throw new InvalidOperationException(operation + " was not blocked");
        }
        int before=BlockedNavigations;
        core.Navigate(remoteOrigin+"/direct");
        await WaitForBlock(before, "Direct navigation");
        await Task.Delay(200);
        var fetchInjected = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        EventHandler<CoreWebView2WebResourceRequestedEventArgs> redirect=(_,e)=>{
            if(e.Request.Uri==host.Origin+"/__anyvia-redirect-test") {
                e.Response=environment.CreateWebResourceResponse(Stream.Null,302,"Found","Location: "+remoteOrigin+"/redirected\r\n");
                fetchInjected.TrySetResult();
            }
        };
        core.WebResourceRequested+=redirect;
        try {
            await Evaluate("window.__anyviaRedirectProbe='pending';void fetch('/__anyvia-redirect-test',{headers:{Authorization:'Bearer '+"+JsonSerializer.Serialize(host.OwnerToken)+"}}).then(()=>window.__anyviaRedirectProbe='resolved',()=>window.__anyviaRedirectProbe='rejected')");
            await fetchInjected.Task.WaitAsync(TimeSpan.FromSeconds(10));
            // Chromium may reject a redirected fetch itself before raising a
            // second WebResourceRequested event. Require a real rejection;
            // the caller separately checks the receiver saw no HTTP bytes.
            bool rejected = false;
            for (int attempt = 0; attempt < 100; attempt++) {
                if (await Evaluate("window.__anyviaRedirectProbe==='rejected'") == "true") { rejected = true; break; }
                if (await Evaluate("window.__anyviaRedirectProbe==='resolved'") == "true") throw new InvalidOperationException("Fetch redirect resolved");
                await Task.Delay(100);
            }
            if (!rejected) throw new InvalidOperationException("Fetch redirect did not finish");
        } finally {core.WebResourceRequested-=redirect;}
        int afterFetch=BlockedNavigations;
        var mainInjected = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        EventHandler<CoreWebView2WebResourceRequestedEventArgs> mainRedirect=(_,e)=>{
            if(e.ResourceContext==CoreWebView2WebResourceContext.Document && e.Request.Uri==host.Origin+"/owner") {
                e.Response=environment.CreateWebResourceResponse(Stream.Null,302,"Found","Location: "+remoteOrigin+"/main-redirect\r\n");
                mainInjected.TrySetResult();
            }
        };
        core.WebResourceRequested+=mainRedirect;
        try {
            core.Reload();
            await mainInjected.Task.WaitAsync(TimeSpan.FromSeconds(10));
            await WaitForBlock(afterFetch, "Main-frame redirect");
        } finally {core.WebResourceRequested-=mainRedirect;}
        core.Navigate(host.Origin+"/owner");await Task.Delay(1200);
    }
    public async Task CapturePanel(string path) { using var output=File.Create(path); await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,output); }
    internal async Task<Bitmap?> CaptureTransitionFrame(bool waitForReady)
    {
        if (IsDisposed || !Visible || !waitForReady && !Loaded) return null;
        try {
            if (waitForReady) { await EnsureLoaded(); await navigationReady.Task.WaitAsync(TimeSpan.FromSeconds(3)); }
            if (IsDisposed || !Visible || !Loaded || IsClosingPanel) return null;
            async Task<Bitmap> Capture()
            {
                using var stream = new MemoryStream();
                await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, stream);
                stream.Position = 0; using var image = new Bitmap(stream); return new(image);
            }
            var capture = Capture();
            try { return await capture.WaitAsync(TimeSpan.FromMilliseconds(300)); }
            catch (TimeoutException) { _ = DisposeLateFrame(capture); return null; }
        } catch (Exception error) when (error is InvalidOperationException or System.Runtime.InteropServices.ExternalException or TimeoutException or ObjectDisposedException or ArgumentException or IOException) { return null; }
    }
    private static async Task DisposeLateFrame(Task<Bitmap> capture)
    {
        try { (await capture).Dispose(); } catch { /* A closing WebView can reject a pending preview. */ }
    }
    public OwnerPanel(GatewayHost host, bool focused = false, Action? openFullPanel = null, Action? openSettings = null)
    {
        DesktopStyle.Apply(this);
        this.host = host; this.focused = focused; this.openSettings = openSettings; this.openFullPanel = openFullPanel;
        Text = focused ? "Anyvia · 现在" : "Anyvia · 完整面板";
        Width = focused ? 520 : 1200; Height = focused ? 740 : 820; MinimumSize = focused ? new(400, 560) : new(920,650);
        Controls.Add(view);
        Controls.Add(loadingNote); loadingNote.BringToFront();
        if (focused) {
            KeyPreview = true;
            KeyDown += (_,e) => { if (e.KeyCode == Keys.Escape) { e.Handled = true; Close(); } };
            Deactivate += (_,_) => { if (!IsDisposed) Close(); };
        }
        Shown += async (_,_) => { if (!TopLevel) return; try { await EnsureLoaded(); } catch(Exception ex) { if (IsDisposed) return; LoadError = ex.GetType().Name+": "+ex.Message; MessageBox.Show(this,ex.Message,"面板未打开"); Close(); } };
        FormClosing += (_,e) => { if (!closeAllowed) { e.Cancel = true; Hide(); _ = BeginClose(); } };
        FormClosed += (_,_) => view.Dispose();
        DesktopStyle.CompleteLayout(this);
    }
    private bool OwnerSource(string? value) => Uri.TryCreate(value, UriKind.Absolute, out var uri) &&
        uri.GetLeftPart(UriPartial.Authority) == host.Origin && uri.AbsolutePath == "/owner" && uri.UserInfo.Length == 0 && uri.Query == (focused ? "?experience=focus" : "");
    public bool Trusted(string? value) => host.Ready && OwnerSource(value);
    private Task BeginClose() => closing ??= FinishClose();
    private async Task FinishClose()
    {
        closingPreferences = true;
        try {
            if (view.CoreWebView2 is not null && OwnerSource(view.CoreWebView2.Source)) {
                // Snapshot the final allowlisted values before disposing the
                // WebView, including messages still waiting on the native UI.
                var script = "JSON.stringify(Object.fromEntries(" + JsonSerializer.Serialize(PreferenceKeys) + ".map(k=>[k,localStorage.getItem(k)])))";
                var raw = JsonSerializer.Deserialize<string>(await view.CoreWebView2.ExecuteScriptAsync(script)) ?? throw new InvalidOperationException("外观设置快照无效");
                using var document = JsonDocument.Parse(raw);
                if (document.RootElement.ValueKind != JsonValueKind.Object || document.RootElement.EnumerateObject().Count() != PreferenceKeys.Count) throw new InvalidOperationException("外观设置快照无效");
                foreach (var field in document.RootElement.EnumerateObject()) {
                    if (!PreferenceKeys.Contains(field.Name) || !(field.Value.ValueKind == JsonValueKind.Null || field.Value.ValueKind == JsonValueKind.String && System.Text.Encoding.UTF8.GetByteCount(field.Value.GetString()!) <= 8192)) throw new InvalidOperationException("外观设置快照无效");
                    pendingPreferences[field.Name] = field.Value.Clone();
                }
                if (!preferenceDrain) { preferenceDrain = true; persistence = PersistPreferencesAfter(persistence); }
            }
            await persistence;
        } catch { failed = true; }
        finally { closeAllowed = true; if (!IsDisposed) Close(); }
    }
    private async Task LoadPanel()
    {
        if (!await host.Probe()) throw new InvalidOperationException("本机实例身份验证失败");
        if (IsDisposed) return;
        string runtime = Path.Combine(host.Root,"WebView2");
        if (!File.Exists(Path.Combine(runtime,"msedgewebview2.exe"))) throw new InvalidOperationException("安装包缺少固定版 WebView2，请重新安装");
        // Profile directory is inside the private home; InPrivate keeps tokens
        // out of the browser's persistent storage.
        var environment = await CoreWebView2Environment.CreateAsync(runtime, Path.Combine(host.Home,"webview-profile"));
        if (IsDisposed) return;
        var options = environment.CreateCoreWebView2ControllerOptions(); options.IsInPrivateModeEnabled = true;
        await view.EnsureCoreWebView2Async(environment, options);
        if (IsDisposed) return;
        var core = view.CoreWebView2;
        core.Settings.AreDevToolsEnabled = false;
        core.Settings.AreDefaultContextMenusEnabled = true;
        core.Settings.AreBrowserAcceleratorKeysEnabled = false;
        core.Settings.IsPasswordAutosaveEnabled = false;
        core.Settings.IsGeneralAutofillEnabled = false;
        core.Settings.AreHostObjectsAllowed = false;
        // Keep standard editing commands without browser navigation, account,
        // search-provider or developer entries in the application surface.
        core.ContextMenuRequested += (_, e) => {
            var allowed = new HashSet<string>(StringComparer.Ordinal) { "undo", "redo", "cut", "copy", "paste", "pasteAndMatchStyle", "selectAll" };
            for (int i = e.MenuItems.Count - 1; i >= 0; i--) if (!allowed.Contains(e.MenuItems[i].Name)) e.MenuItems.RemoveAt(i);
            if (e.MenuItems.Count == 0) e.Handled = true;
        };
        core.NavigationCompleted += async (_, e) => {
            if (IsDisposed) return;
            navigationReady.TrySetResult();
            loadingNote.Visible = !e.IsSuccess && !Trusted(core.Source);
            if (loadingNote.Visible) loadingNote.Text = "面板连接失败，请返回简洁面板检查网关后重试。";
            if (e.IsSuccess) try { await DeliverPairingAddress(); } catch { /* A closing or navigating panel can reject a pending offer. */ }
        };
        core.NavigationStarting += (_,e) => {
            if (failed || !Trusted(e.Uri)) { e.Cancel=true; BlockedNavigations++; return; }
            if (!persistence.IsCompleted) { e.Cancel=true; _ = NavigateAfterSave(e.Uri); }
        };
        core.FrameNavigationStarting += (_,e) => { e.Cancel=true; BlockedNavigations++; };
        core.NewWindowRequested += (_,e) => { e.Handled=true; BlockedNavigations++; };
        core.PermissionRequested += (_,e) => e.State = CoreWebView2PermissionState.Deny;
        await core.ClearServerCertificateErrorActionsAsync();
        core.ServerCertificateErrorDetected += (_,e) => {
            e.Action = CoreWebView2ServerCertificateErrorAction.Cancel;
            if (!host.Ready) return;
            try {
                using var certificate = X509Certificate2.CreateFromPem(e.ServerCertificate.ToPemEncoding());
                if (host.MatchesCertificate(e.RequestUri, certificate)) e.Action = CoreWebView2ServerCertificateErrorAction.AlwaysAllow;
            } catch { /* A malformed or different certificate cannot receive credentials. */ }
        };
        core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
        core.WebResourceRequested += (_,e) => {
            if (!host.Ready || !Uri.TryCreate(e.Request.Uri,UriKind.Absolute,out var uri) ||
                (uri.GetLeftPart(UriPartial.Authority) != host.Origin &&
                 !(uri.Scheme == "wss" && uri.Host == "127.0.0.1" && uri.Port == new Uri(host.Origin).Port && uri.UserInfo.Length == 0 && uri.AbsolutePath == "/ws") && uri.Scheme != "blob" && uri.Scheme != "data")) {
                e.Response=environment.CreateWebResourceResponse(Stream.Null,403,"Blocked","Content-Type: text/plain"); BlockedNavigations++;
            }
        };
        core.DownloadStarting += (_,e) => {
            e.Handled=true;
            if (!Trusted(core.Source) || !e.DownloadOperation.Uri.StartsWith("blob:"+host.Origin+"/",StringComparison.Ordinal)) { e.Cancel=true; return; }
            using var picker = new SaveFileDialog { FileName = Path.GetFileName(e.ResultFilePath), OverwritePrompt = true };
            if (picker.ShowDialog(this) == DialogResult.OK) e.ResultFilePath=picker.FileName; else e.Cancel=true;
        };
        core.WebMessageReceived += (_,e) => {
            if (IsDisposed || failed || !Trusted(e.Source) || !Trusted(core.Source)) return;
            try {
                using var document = JsonDocument.Parse(e.WebMessageAsJson);
                var message = document.RootElement.Clone();
                if (focused && !closingPreferences && message.EnumerateObject().Count() == 1 && message.TryGetProperty("kind", out var fullKind) && fullKind.GetString() == "fullPanel") { Close(); openFullPanel?.Invoke(); return; }
                if (!focused && !closingPreferences && message.TryGetProperty("kind", out var headerKind)) {
                    if (headerKind.GetString() == "header") {
                        if (message.EnumerateObject().Count() < 2 || message.EnumerateObject().Any(field => field.Name is not ("kind" or "status" or "search" or "title"))) return;
                        string nextStatus = HeaderConnectionStatus; string nextTitle = HeaderPageTitle; string? nextSearch = HeaderSearchKind;
                        if (message.TryGetProperty("status", out var headerStatus)) {
                            if (headerStatus.ValueKind != JsonValueKind.String || System.Text.Encoding.UTF8.GetByteCount(headerStatus.GetString()!) > 128 || headerStatus.GetString()!.Any(char.IsControl)) return;
                            nextStatus = headerStatus.GetString()!;
                        }
                        if (message.TryGetProperty("title", out var headerTitle)) {
                            if (headerTitle.ValueKind != JsonValueKind.String || System.Text.Encoding.UTF8.GetByteCount(headerTitle.GetString()!) > 128 || headerTitle.GetString()!.Any(char.IsControl)) return;
                            nextTitle = headerTitle.GetString()!;
                        }
                        if (message.TryGetProperty("search", out var search)) {
                            if (search.ValueKind == JsonValueKind.False) nextSearch = null;
                            else if (search.ValueKind == JsonValueKind.String && search.GetString() is "pages" or "device") nextSearch = search.GetString();
                            else return;
                        }
                        HeaderConnectionStatus = nextStatus; HeaderPageTitle = nextTitle; HeaderSearchKind = nextSearch; HeaderChanged?.Invoke(); return;
                    }
                    if (headerKind.GetString() == "searchClosed") {
                        if (message.EnumerateObject().Count() == 2 && message.TryGetProperty("returnFocus", out var focusReturn) && focusReturn.ValueKind is JsonValueKind.True or JsonValueKind.False) HeaderSearchClosed?.Invoke(focusReturn.GetBoolean());
                        return;
                    }
                }
                if (message.TryGetProperty("kind", out var kind) && kind.GetString() == "preference" && message.EnumerateObject().Count() == 3 &&
                    message.TryGetProperty("key", out var key) && key.ValueKind == JsonValueKind.String && PreferenceKeys.Contains(key.GetString()!) &&
                    message.TryGetProperty("value", out var value) && (value.ValueKind == JsonValueKind.Null || value.ValueKind == JsonValueKind.String && System.Text.Encoding.UTF8.GetByteCount(value.GetString()!) <= 8192)) {
                    if (closingPreferences) return;
                    pendingPreferences[key.GetString()!] = value.Clone();
                    if (!preferenceDrain) { preferenceDrain = true; persistence = PersistPreferencesAfter(persistence); }
                    return;
                }
                if (!closingPreferences && message.EnumerateObject().Count() == 1 && message.TryGetProperty("kind", out var operation) && operation.GetString() == "settings") { openSettings?.Invoke(); return; }
                persistence = PersistAfter(persistence,message);
            } catch { /* Ignore malformed/untrusted bridge input. */ }
        };
        await UpdateBootstrap();
        if (IsDisposed) return;
        core.Navigate(HomeUrl);
    }
    private async Task NavigateAfterSave(string target) { try { await persistence; if (!failed && !IsDisposed && !closingPreferences && Trusted(target)) view.CoreWebView2.Navigate(target); } catch { } }
    private async Task PersistPreferencesAfter(Task previous)
    {
        try {
            await previous;
            while (!failed && pendingPreferences.Count > 0) {
                // At most six allowlisted values remain pending while the tool
                // runs. A burst saves its latest complete appearance once.
                await Task.Delay(100);
                var batch = pendingPreferences.ToArray(); pendingPreferences.Clear();
                foreach (var (key, value) in batch) {
                    if (value.ValueKind == JsonValueKind.Null) host.State.preferences.Remove(key);
                    else host.State.preferences[key] = value.GetString()!;
                }
                DesktopTheme.Select(host.State.preferences);
                await host.SaveState();
                if (!IsDisposed && !failed) await UpdateBootstrap();
            }
        } catch {
            failed = true;
            if (!IsDisposed) { view.CoreWebView2.Stop(); MessageBox.Show(this,"外观设置无法安全保存。请关闭面板后重试。","设置未保存"); }
        } finally { preferenceDrain = false; pendingPreferences.Clear(); }
    }
    private async Task PersistAfter(Task previous, JsonElement message)
    {
        try {
            await previous;
            if (failed) return;
            if (!message.TryGetProperty("kind",out var kind)) return;
            string type=kind.GetString() ?? "";
            if (type == "identity" && message.EnumerateObject().Count()==3 && message.GetProperty("id").GetString()==host.State.id) {
                var token = message.GetProperty("token");
                if (token.ValueKind==JsonValueKind.Null) host.State.token=null;
                else if (token.ValueKind==JsonValueKind.String && token.GetString()!.Length is >=16 and <=256) host.State.token=token.GetString(); else return;
            } else if (type=="preference" && message.EnumerateObject().Count()==3) {
                var key=message.GetProperty("key").GetString()!; if (!PreferenceKeys.Contains(key)) return;
                var value=message.GetProperty("value");
                if (value.ValueKind==JsonValueKind.Null) host.State.preferences.Remove(key);
                else if (value.ValueKind==JsonValueKind.String && System.Text.Encoding.UTF8.GetByteCount(value.GetString()!)<=8192) host.State.preferences[key]=value.GetString()!; else return;
            } else if(type=="reset" && message.EnumerateObject().Count()==1) { host.State.id="web-desktop-"+Guid.NewGuid(); host.State.token=null; }
            else return;
            DesktopTheme.Select(host.State.preferences);
            await host.SaveState();
            if (IsDisposed) return;
            try { await UpdateBootstrap(); } catch when (IsDisposed) { return; }
            if(!IsDisposed && type=="reset") BeginInvoke(()=>{ if(!IsDisposed) view.CoreWebView2.Reload(); });
        } catch(Exception) {
            failed=true;
            if (!IsDisposed) { view.CoreWebView2.Stop(); MessageBox.Show(this,"面板身份无法安全保存。请关闭面板后重试。","连接信息未保存"); }
        }
    }
    private async Task UpdateBootstrap()
    {
        if (IsDisposed) return;
        static string Json(object? value)=>JsonSerializer.Serialize(value);
        if (bootstrap is not null) view.CoreWebView2.RemoveScriptToExecuteOnDocumentCreated(bootstrap);
        var script = $$$$"""
        if(window.top===window && location.origin==={{{{Json(host.Origin)}}}} && location.pathname==='/owner') {
          Object.defineProperty(window,'__ANYVIA_DESKTOP__',{value:true});
          let credential={{{{Json(host.OwnerToken)}}}};
          const send=value=>window.chrome.webview.postMessage(value);
          Object.defineProperty(window,'__ANYVIA_DESKTOP_BRIDGE__',{value:Object.freeze({
            takeOwnerToken:()=>{const value=credential;credential='';return value;},
            reset:()=>send({kind:'reset'}),
            openSettings:()=>send({kind:'settings'}),
            ...({{{{Json(!focused)}}}} ? {updateHeader:value=>send({kind:'header',...value}),searchClosed:returnFocus=>send({kind:'searchClosed',returnFocus})} : {openFullPanel:()=>send({kind:'fullPanel'})})
          })});
          const identityKey='anyvia.device.v1:'+location.origin;
          localStorage.setItem(identityKey,JSON.stringify({id:{{{{Json(host.State.id)}}}},token:{{{{Json(host.State.token)}}}}}));
          localStorage.setItem('octoooo.deviceId',{{{{Json(host.State.id)}}}});
          const token={{{{Json(host.State.token)}}}};
          if(token) localStorage.setItem('octoooo.deviceToken',token); else localStorage.removeItem('octoooo.deviceToken');
          const keys={{{{Json(PreferenceKeys)}}}};
          const prefs={{{{Json(host.State.preferences)}}}};
          for(const key of keys) { if(Object.hasOwn(prefs,key)) localStorage.setItem(key,prefs[key]); else localStorage.removeItem(key); }

          const put=Storage.prototype.setItem, remove=Storage.prototype.removeItem, clear=Storage.prototype.clear;
          function report(key){
            if(keys.includes(key))send({kind:'preference',key,value:localStorage.getItem(key)});
            if(key===identityKey){try{const value=JSON.parse(localStorage.getItem(identityKey));if(value)send({kind:'identity',id:value.id,token:value.token??null});}catch{}}
          }
          Storage.prototype.setItem=function(key,value){put.call(this,key,value);if(this===localStorage)report(key);};
          Storage.prototype.removeItem=function(key){remove.call(this,key);if(this===localStorage)report(key);};
          Storage.prototype.clear=function(){clear.call(this);if(this===localStorage)send({kind:'reset'});};
        }
        """;
        bootstrap=await view.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(script);
    }
}
