using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.Json;

namespace Anyvia;

public sealed class PanelState
{
    public string instance { get; set; } = "";
    public string id { get; set; } = "";
    public string? token { get; set; }
    public Dictionary<string, string> preferences { get; set; } = [];
    public bool run { get; set; }
}
public sealed class RestoreJob
{
    public string id { get; set; } = "";
    public int revision { get; set; }
    public string phase { get; set; } = "";
}
public sealed class GatewayHost : IDisposable, ITrayHost
{
    Task<TraySummary> ITrayHost.ReadTraySummary() => TrayTransport.Read(this);
    public string Home { get; }
    public string Root => AppContext.BaseDirectory;
    public string Node => Path.Combine(Root, "node.exe");
    public string Installer => Path.Combine(Root, "gateway", "runtime", "installer.mjs");
    public string Status { get; private set; } = "尚未初始化";
    public string Origin { get; private set; } = "";
    public string OwnerToken { get; private set; } = "";
    public string TlsSha256 { get; private set; } = "";
    public PanelState State { get; private set; } = new();
    public int? OwnedPid => owned?.Pid;
    private bool ready;
    public long StateGeneration { get; private set; }
    public bool Ready { get => ready; private set { ready = value; StateGeneration++; } }
    public bool GatewayWarning { get; private set; }
    public bool ConnectionLost { get; private set; }
    public void MarkConnectionLost() { ConnectionLost = true; GatewayWarning = true; Ready = false; Status = "连接已中断，请检查网关"; Unavailable?.Invoke(); Changed?.Invoke(); }
    public void MarkConnectionRestored() { ConnectionLost = false; GatewayWarning = false; Ready = true; Status = owned is null ? "已连接外部节点" : "运行中"; Changed?.Invoke(); }
    private JobProcess? owned;
    private JobProcess? maintenance;
    private CancellationTokenSource? restoreCancellation;
    public RestoreJob? Recovery { get; private set; }
    public event Action? Unavailable;
    private readonly SemaphoreSlim operations = new(1);
    private readonly SemaphoreSlim stateWrites = new(1);
    public event Action? Changed;
    public event Action<string, string, long, int?>? ToolDiagnostic;
    public GatewayHost(string home) { Home = Path.GetFullPath(home); }
    // Read only the existing appearance before the first visible native frame.
    public async Task ReadAppearance()
    {
        using var document=JsonDocument.Parse(await Tool("desktop-state"));
        if(document.RootElement.TryGetProperty("preferences",out var preferences)&&preferences.ValueKind==JsonValueKind.Object)
            foreach(var item in preferences.EnumerateObject())if(OwnerPanel.PreferenceKeys.Contains(item.Name)&&item.Value.ValueKind==JsonValueKind.String)State.preferences[item.Name]=item.Value.GetString()!;
    }
    public static Dictionary<string, string> CleanEnvironment() => Environment.GetEnvironmentVariables()
        .Cast<System.Collections.DictionaryEntry>().Where(x =>
            !new[] { "OCTO_", "DOTENV_", "NODE_", "ANYVIA_", "WEBVIEW2_" }.Any(p => ((string)x.Key).StartsWith(p, StringComparison.OrdinalIgnoreCase)))
        .ToDictionary(x => (string)x.Key, x => (string)x.Value!, StringComparer.OrdinalIgnoreCase);
    public async Task<string> Tool(string command, string? input = null, params string[] arguments)
    {
        // Node's JSON protocol is UTF-8 regardless of the Windows console code
        // page. Explicit encodings also keep Chinese settings/paths lossless.
        var utf8 = new UTF8Encoding(false, true);
        var start = new ProcessStartInfo(Node) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, RedirectStandardInput = true, StandardOutputEncoding = utf8, StandardErrorEncoding = utf8, StandardInputEncoding = utf8, WorkingDirectory = Root };
        start.Environment.Clear(); foreach (var pair in CleanEnvironment()) start.Environment[pair.Key] = pair.Value;
        foreach (var arg in new[] { Installer, command, "--home", Home }.Concat(arguments)) start.ArgumentList.Add(arg);
        var timing = Stopwatch.StartNew();
        using var process = Process.Start(start) ?? throw new InvalidOperationException("无法启动内置网关工具");
        ToolDiagnostic?.Invoke(command, "started", timing.ElapsedMilliseconds, null);
        var stdout = process.StandardOutput.ReadToEndAsync(); var stderr = process.StandardError.ReadToEndAsync();
        if (input is not null) await process.StandardInput.WriteAsync(input);
        process.StandardInput.Close();
        try { await process.WaitForExitAsync().WaitAsync(command is "backup-file" or "backup-schedule" ? TimeSpan.FromMinutes(16) : command == "tailscale-access" ? TimeSpan.FromSeconds(75) : TimeSpan.FromSeconds(20)); }
        catch { ToolDiagnostic?.Invoke(command, process.HasExited ? "wait-failed-exited" : "wait-failed-running", timing.ElapsedMilliseconds, process.HasExited ? process.ExitCode : null); if (!process.HasExited) process.Kill(true); throw; }
        ToolDiagnostic?.Invoke(command, "exited", timing.ElapsedMilliseconds, process.ExitCode);
        var result = await stdout; var error = await stderr;
        ToolDiagnostic?.Invoke(command, "pipes-drained", timing.ElapsedMilliseconds, process.ExitCode);
        if (process.ExitCode != 0) throw new InvalidOperationException(error.Trim().Length > 0 ? error.Trim() : "网关工具失败");
        return result.Trim();
    }
    public async Task Initialize()
    {
        StateGeneration++;
        try {
            ConnectionLost = false; GatewayWarning = false;
            await ReadRecovery();
            if (Recovery is not null) { Ready = false; OwnerToken = ""; Status = "恢复尚未完成，请核对并继续或安全回退"; Changed?.Invoke(); return; }
            await Tool("init");
            using (var tls = JsonDocument.Parse(await Tool("desktop-tls"))) {
                if (!tls.RootElement.GetProperty("installed").GetBoolean()) {
                    using var key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
                    var request = new CertificateRequest("CN=Anyvia-" + Guid.NewGuid().ToString("N"), key, HashAlgorithmName.SHA256);
                    var names = new SubjectAlternativeNameBuilder(); names.AddIpAddress(System.Net.IPAddress.Loopback); names.AddDnsName("localhost");
                    request.CertificateExtensions.Add(names.Build());
                    request.CertificateExtensions.Add(new X509BasicConstraintsExtension(false, false, 0, true));
                    request.CertificateExtensions.Add(new X509KeyUsageExtension(X509KeyUsageFlags.DigitalSignature, true));
                    request.CertificateExtensions.Add(new X509EnhancedKeyUsageExtension(new OidCollection { new("1.3.6.1.5.5.7.3.1") }, true));
                    using var certificate = request.CreateSelfSigned(DateTimeOffset.UtcNow.AddMinutes(-5), DateTimeOffset.UtcNow.AddYears(5));
                    await Tool("desktop-tls", JsonSerializer.Serialize(new { cert = certificate.ExportCertificatePem(), key = key.ExportPkcs8PrivateKeyPem() }));
                }
            }
            using var description = JsonDocument.Parse(await Tool("describe"));
            SelectDescription(description.RootElement);
            OwnerToken = await Tool("owner-token");
            State = JsonSerializer.Deserialize<PanelState>(await Tool("desktop-state"))!;
            var fingerprint = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(OwnerToken)));
            if (State.instance != fingerprint) State = new() { instance = fingerprint, id = "web-desktop-" + Guid.NewGuid().ToString() };
            await SaveState();
            Ready = await Probe(); Status = Ready ? (owned is null ? "已连接外部节点" : "运行中") : "已停止"; Changed?.Invoke();
        } catch(Exception e) { GatewayWarning = true; Ready = false; Status = "故障：" + e.Message; Changed?.Invoke(); throw; }
    }
    public async Task SaveState()
    {
        await stateWrites.WaitAsync();
        try { await Tool("desktop-state", JsonSerializer.Serialize(State)); }
        finally { stateWrites.Release(); }
    }
    public async Task ReloadPanelState()
    {
        await stateWrites.WaitAsync();
        try {
            var restored = JsonSerializer.Deserialize<PanelState>(await Tool("desktop-state"));
            if (restored is null || restored.instance != State.instance) throw new InvalidOperationException("本机实例身份已变化，请重新连接。");
            State = restored;
        } finally { stateWrites.Release(); }
    }
    public async Task<bool> Probe()
    {
        if (Origin.Length == 0) return false;
        var challenge = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(32));
        using var client = CreateHttpClient();
        try {
            using var response = await client.GetAsync(Origin + "/v1/local/identity?challenge=" + challenge);
            if (!response.IsSuccessStatusCode) return false;
            using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            var proof = body.RootElement.GetProperty("proof").GetString();
            if (proof?.Length != 64) return false;
            var expected = HMACSHA256.HashData(Encoding.UTF8.GetBytes(OwnerToken), Encoding.UTF8.GetBytes("anyvia-desktop-v1:" + challenge));
            return CryptographicOperations.FixedTimeEquals(expected, Convert.FromHexString(proof));
        } catch { return false; }
    }
    private void SelectDescription(JsonElement description)
    {
        var origin = description.GetProperty("url").GetString() ?? "";
        var pin = description.GetProperty("tlsSha256").GetString() ?? "";
        if (!Uri.TryCreate(origin, UriKind.Absolute, out var uri) || uri.Scheme != "https" || uri.Host != "127.0.0.1" || uri.UserInfo.Length != 0 || uri.AbsolutePath != "/" || uri.Query.Length != 0 || uri.Fragment.Length != 0 || pin.Length != 64 || !pin.All(Uri.IsHexDigit)) throw new InvalidOperationException("桌面宿主需要绑定私有证书的 IPv4 loopback HTTPS 网关");
        Origin = origin; TlsSha256 = pin;
    }
    public bool MatchesCertificate(string requestUri, X509Certificate2 certificate)
    {
        if (TlsSha256.Length != 64 || !Uri.TryCreate(requestUri, UriKind.Absolute, out var uri) || uri.UserInfo.Length != 0 ||
            (uri.Scheme != "https" && uri.Scheme != "wss") || uri.Host != "127.0.0.1" || uri.Port != new Uri(Origin).Port ||
            DateTime.UtcNow < certificate.NotBefore.ToUniversalTime() || DateTime.UtcNow >= certificate.NotAfter.ToUniversalTime() || !certificate.MatchesHostname("127.0.0.1", false, false)) return false;
        return CryptographicOperations.FixedTimeEquals(certificate.GetCertHash(HashAlgorithmName.SHA256), Convert.FromHexString(TlsSha256));
    }
    internal HttpClient CreateHttpClient() => new(new HttpClientHandler {
        AllowAutoRedirect = false, UseProxy = false,
        ServerCertificateCustomValidationCallback = (request, certificate, _, _) => certificate is not null && request.RequestUri is not null && MatchesCertificate(request.RequestUri.AbsoluteUri, certificate)
    }) { Timeout = TimeSpan.FromSeconds(2) };
    public async Task<string?> ActiveTailscaleAddress()
    {
        if (!Ready) return null;
        long generation = StateGeneration;
        using var json = JsonDocument.Parse(await Tool("tailscale-access", "{\"action\":\"preview\"}"));
        var result = json.RootElement;
        if (!Ready || generation != StateGeneration || !result.TryGetProperty("supported", out var supported) || !supported.GetBoolean() ||
            !result.GetProperty("owned").GetBoolean() || !result.GetProperty("ready").GetBoolean()) return null;
        var value = result.GetProperty("url").GetString();
        if (!Uri.TryCreate(value, UriKind.Absolute, out var uri) || uri.Scheme != "https" || uri.UserInfo.Length != 0 ||
            uri.AbsolutePath != "/" || uri.Query.Length != 0 || uri.Fragment.Length != 0 || uri.IsLoopback) return null;
        return uri.GetLeftPart(UriPartial.Authority) + "/";
    }
    public async Task Start()
    {
        await operations.WaitAsync();
        try {
            ConnectionLost = false; GatewayWarning = false; StateGeneration++; Status = "正在启动"; Changed?.Invoke();
            if (OwnerToken.Length == 0) await Initialize();
            if (Recovery is not null) throw new InvalidOperationException("请先处理未完成的恢复任务");
            if (await Probe()) { Ready = true; Status = owned is null ? "已连接外部实例（只连接）" : "运行中"; State.run = true; await SaveState(); return; }
            if (owned is not null) { owned.Dispose(); owned = null; }
            owned = new JobProcess(Node, [Installer, "start", "--home", Home], Root, CleanEnvironment());
            for (int attempt = 0; attempt < 50; attempt++) {
                if (owned.Exited) throw new InvalidOperationException("网关启动失败；请检查端口占用及私有目录权限");
                if (await Probe()) { Ready = true; Status = "运行中"; State.run = true; await SaveState(); return; }
                await Task.Delay(200);
            }
            throw new InvalidOperationException("网关启动超时");
        } catch (Exception e) { GatewayWarning = true; owned?.Dispose(); owned = null; Ready = false; Status = "故障：" + e.Message; throw; }
        finally { operations.Release(); Changed?.Invoke(); }
    }
    private async Task ReadRecovery(string? id = null)
    {
        using var json = JsonDocument.Parse(id is null ? await Tool("restore-status") : await Tool("restore-status", null, "--restore-operation", id));
        var value = json.RootElement.GetProperty("pending");
        Recovery = value.ValueKind == JsonValueKind.Null ? null : value.Deserialize<RestoreJob>();
    }
    public void CancelRecovery() => restoreCancellation?.Cancel();
    public async Task ApplyNodeSettings(string input, bool imported = false)
    {
        if (Ready && owned is null) throw new InvalidOperationException("外部启动的节点请由原启动方式停止后修改。");
        bool restart = Ready;
        if (restart) await Stop();
        await Tool(imported ? "settings-import-apply" : "settings-apply", input);
        await Initialize();
        if (restart) await Start();
    }
    public async Task Restore(string backupDirectory, string expectedBackupDatabaseHash)
    {
        // A first-use restore still starts an app-owned empty instance, giving
        // us a real original process handle; an external instance is never stopped.
        if (!File.Exists(Path.Combine(Home, "gateway.env"))) { await Initialize(); await Start(); }
        else if (owned is null && !await Probe()) await Start();
        await operations.WaitAsync();
        try {
            if (Recovery is not null) throw new InvalidOperationException("已有未完成恢复，请先核对该任务");
            if (owned is null || owned.Exited || !await Probe()) throw new InvalidOperationException("恢复需要此 App 当前拥有并核对的网关；外部实例请先通过原启动方式停止，再明确由此 App 启动");
            var pid = owned.Pid; var instance = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(OwnerToken)));
            Ready = false; Unavailable?.Invoke(); OwnerToken = ""; State.token = null;
            Status = "正在确认原网关退出；原资料保留"; Changed?.Invoke();
            owned.StopAndVerify(); owned.Dispose(); owned = null;
            var result = await Tool("restore-begin", JsonSerializer.Serialize(new {backupDirectory = Path.GetFullPath(backupDirectory), expectedInstance = instance, originalProcessId = pid, originalExitObserved = true, expectedBackupDatabaseHash}));
            Recovery = JsonSerializer.Deserialize<RestoreJob>(result) ?? throw new InvalidOperationException("缺少恢复任务");
            Status = "已记录恢复任务；即将准备独立副本"; Changed?.Invoke();
            await ContinueRecovery();
        } catch { Ready = false; OwnerToken = ""; await ReadRecovery(); Status = "恢复未完成，原资料和恢复副本已保留；请核对任务后继续"; throw; }
        finally { operations.Release(); Changed?.Invoke(); }
    }
    public async Task ResumeRecovery()
    {
        await operations.WaitAsync();
        try { await ReadRecovery(); if (Recovery is null) throw new InvalidOperationException("没有待处理恢复任务"); Ready = false; Unavailable?.Invoke(); OwnerToken = ""; await ContinueRecovery(); }
        catch { Ready = false; OwnerToken = ""; Status = "恢复未完成；请保留原资料与副本，核对后继续"; throw; }
        finally { operations.Release(); Changed?.Invoke(); }
    }
    private async Task ContinueRecovery()
    {
        var current = Recovery ?? throw new InvalidOperationException("恢复任务不存在");
        using var cancellation = new CancellationTokenSource(); restoreCancellation = cancellation;
        try {
            if (current.phase is "preparing" or "prepared" or "selected") {
                Status = "正在认证备份并准备独立恢复副本；可以取消，原资料不会覆盖"; Changed?.Invoke();
                maintenance = new JobProcess(Node, [Installer, "restore-prepare", "--home", Home, "--operation", current.id, "--revision", current.revision.ToString()], Root, CleanEnvironment());
                var deadline = DateTime.UtcNow.AddMinutes(30);
                while (!maintenance.Exited) { cancellation.Token.ThrowIfCancellationRequested(); if (DateTime.UtcNow > deadline) throw new TimeoutException("恢复准备仍未完成，任务状态已保留"); await Task.Delay(200, cancellation.Token); }
                var code = maintenance.ExitCode; maintenance.Dispose(); maintenance = null;
                await ReadRecovery(current.id); current = Recovery!;
                if (code != 0) throw new InvalidOperationException("恢复准备失败；部分副本保留，不能自动重用或覆盖");
            }
            if (current.phase != "started") throw new InvalidOperationException("此恢复阶段需保留资料并人工核对，不能直接启动");
            Status = "独立恢复副本已选中；正在核对新实例，尚未完成恢复"; Changed?.Invoke();
            using (var description = JsonDocument.Parse(await Tool("describe", null, "--restore-operation", current.id))) {
                SelectDescription(description.RootElement);
            }
            OwnerToken = await Tool("owner-token", null, "--restore-operation", current.id);
            if (owned is not null) { owned.StopAndVerify(); owned.Dispose(); owned = null; }
            if (await Probe()) throw new InvalidOperationException("恢复实例已由外部进程运行；不会接管或宣布恢复完成");
            owned = new JobProcess(Node, [Installer, "start", "--home", Home, "--restore-operation", current.id], Root, CleanEnvironment());
            for (var attempt = 0; attempt < 100; attempt++) { cancellation.Token.ThrowIfCancellationRequested(); if (owned.Exited) throw new InvalidOperationException("恢复后的网关启动失败；请保留资料并继续修复"); if (await Probe()) break; await Task.Delay(200, cancellation.Token); }
            var result = await Tool("restore-verify", JsonSerializer.Serialize(new {id = current.id, revision = current.revision}));
            if (JsonSerializer.Deserialize<RestoreJob>(result)?.phase != "verified") throw new InvalidOperationException("恢复状态尚未核对完成");
            Recovery = null; await Initialize(); Ready = true; State.run = true; await SaveState();
            Status = "已恢复并隔离旧授权；资料仍锁定，请用独立恢复口令解锁";
        } catch {
            if (maintenance is not null) { maintenance.StopAndVerify(); maintenance.Dispose(); maintenance = null; }
            if (owned is not null) { owned.StopAndVerify(); owned.Dispose(); owned = null; }
            Ready = false; OwnerToken = ""; throw;
        } finally { restoreCancellation = null; Changed?.Invoke(); }
    }
    public async Task RollbackRecoveryBeforeStart()
    {
        await operations.WaitAsync();
        try { await ReadRecovery(); var current = Recovery ?? throw new InvalidOperationException("恢复任务不存在"); if (owned is not null || maintenance is not null) throw new InvalidOperationException("仍有当前 App 子进程，不能回退"); await Tool("restore-rollback", JsonSerializer.Serialize(new {id = current.id, revision = current.revision})); Recovery = null; await Initialize(); Status = "已选择原配置，保留恢复副本；请明确启动原实例"; }
        finally { operations.Release(); Changed?.Invoke(); }
    }
    public async Task Stop(bool remember = true)
    {
        await operations.WaitAsync();
        try { ConnectionLost = false; GatewayWarning = false; Ready = false; Unavailable?.Invoke(); Status = "正在停止"; Changed?.Invoke(); owned?.StopAndVerify(); owned?.Dispose(); owned = null; Status = Recovery is null ? "已停止" : "恢复尚未完成，原资料与副本保留"; if (remember && Recovery is null && State.instance.Length > 0) { State.run = false; await SaveState(); } }
        catch(Exception e) { GatewayWarning = true; Status = "故障：" + e.Message; throw; }
        finally { operations.Release(); Changed?.Invoke(); }
    }
    public void CheckChild() { if (restoreCancellation is not null) return; if (owned?.Exited == true) { GatewayWarning = true; ConnectionLost = false; Ready = false; Unavailable?.Invoke(); owned.Dispose(); owned = null; Status = "故障：网关意外退出，可以停止或重试"; Changed?.Invoke(); } }
    public void Dispose() { CancelRecovery(); maintenance?.Dispose(); maintenance = null; owned?.Dispose(); owned = null; }
}

// Create suspended, assign to kill-on-close job, then resume: there is no
// unowned startup interval if the desktop process is terminated unexpectedly.
public sealed class JobProcess : IDisposable
{
    private IntPtr job;
    private IntPtr processHandle;
    public int Pid { get; private set; }
    public bool Exited {
        get { if (processHandle == IntPtr.Zero) return true; var wait = WaitForSingleObject(processHandle, 0); if (wait == uint.MaxValue) throw new System.ComponentModel.Win32Exception(); return wait == 0; }
    }
    public int ExitCode {
        get { if (processHandle == IntPtr.Zero || !Exited) throw new InvalidOperationException("缺少已退出子进程的原始句柄"); if (!GetExitCodeProcess(processHandle, out var code)) throw new System.ComponentModel.Win32Exception(); return unchecked((int)code); }
    }
    public JobProcess(string executable, string[] args, string cwd, Dictionary<string, string> environment)
    {
        job = CreateJobObject(IntPtr.Zero, null);
        if (job == IntPtr.Zero) throw new System.ComponentModel.Win32Exception();
        var limits = new ExtendedLimit { Basic = new BasicLimit { LimitFlags = 0x2000 } };
        int length = Marshal.SizeOf<ExtendedLimit>(); var pointer = Marshal.AllocHGlobal(length);
        try { Marshal.StructureToPtr(limits, pointer, false); if (!SetInformationJobObject(job, 9, pointer, (uint)length)) throw new System.ComponentModel.Win32Exception(); }
        finally { Marshal.FreeHGlobal(pointer); }
        var block = string.Join('\0', environment.OrderBy(p => p.Key, StringComparer.OrdinalIgnoreCase).Select(p => p.Key + "=" + p.Value)) + "\0\0";
        var env = Marshal.StringToHGlobalUni(block); var startup = new Startup { cb = Marshal.SizeOf<Startup>() };
        ProcessInfo info = default;
        try {
            var command = new StringBuilder(string.Join(" ", new[] { executable }.Concat(args).Select(Quote)));
            if (!CreateProcess(executable, command, IntPtr.Zero, IntPtr.Zero, false, 0x08000404, env, cwd, ref startup, out info)) throw new System.ComponentModel.Win32Exception();
            if (!AssignProcessToJobObject(job, info.process)) { TerminateProcess(info.process, 1); throw new System.ComponentModel.Win32Exception(); }
            Pid = (int)info.pid; processHandle = info.process; info.process = IntPtr.Zero;
            if (ResumeThread(info.thread) == uint.MaxValue) throw new System.ComponentModel.Win32Exception();
        } catch { Dispose(); throw; }
        finally { Marshal.FreeHGlobal(env); if (info.thread != IntPtr.Zero) CloseHandle(info.thread); if (info.process != IntPtr.Zero) CloseHandle(info.process); }
    }
    private static string Quote(string value) => "\"" + System.Text.RegularExpressions.Regex.Replace(value, "(\\\\*)\"", "$1$1\\\"").TrimEnd('\\') + new string('\\', value.Length - value.TrimEnd('\\').Length) + new string('\\', value.Length - value.TrimEnd('\\').Length) + "\"";
    // A closed job handle alone is not an observed exit. Restoration may proceed
    // only after the exact child handle confirms termination; PID lookup is not proof.
    public void StopAndVerify()
    {
        if (processHandle == IntPtr.Zero) throw new InvalidOperationException("没有可核对的原网关进程句柄");
        if (job != IntPtr.Zero) {
            if (!CloseHandle(job)) throw new System.ComponentModel.Win32Exception();
            job = IntPtr.Zero;
        }
        var wait = WaitForSingleObject(processHandle, 15000);
        if (wait == uint.MaxValue) throw new System.ComponentModel.Win32Exception();
        if (wait != 0) throw new InvalidOperationException("原网关尚未确认退出；恢复未提交，请保留当前资料目录");
    }
    public void Dispose() { if (job != IntPtr.Zero) { CloseHandle(job); job = IntPtr.Zero; } if(processHandle != IntPtr.Zero){WaitForSingleObject(processHandle,5000);CloseHandle(processHandle);processHandle=IntPtr.Zero;} }
    [StructLayout(LayoutKind.Sequential)] private struct BasicLimit { public long ProcessUserTime, JobUserTime; public uint LimitFlags; public UIntPtr MinWorking, MaxWorking; public uint ActiveProcessLimit; public UIntPtr Affinity; public uint Priority, Scheduling; }
    [StructLayout(LayoutKind.Sequential)] private struct IoCounters { public ulong ReadOps, WriteOps, OtherOps, ReadBytes, WriteBytes, OtherBytes; }
    [StructLayout(LayoutKind.Sequential)] private struct ExtendedLimit { public BasicLimit Basic; public IoCounters Io; public UIntPtr ProcessMemory, JobMemory, PeakProcess, PeakJob; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] private struct Startup { public int cb; public string? reserved, desktop, title; public int x,y,cx,cy,xchars,ychars,fill,flags; public short show, reserved2; public IntPtr reservedPointer, stdin, stdout, stderr; }
    [StructLayout(LayoutKind.Sequential)] private struct ProcessInfo { public IntPtr process, thread; public uint pid, tid; }
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] private static extern IntPtr CreateJobObject(IntPtr attrs, string? name);
    [DllImport("kernel32.dll", SetLastError=true)] private static extern bool SetInformationJobObject(IntPtr job, int type, IntPtr data, uint length);
    [DllImport("kernel32.dll", SetLastError=true)] private static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true, EntryPoint="CreateProcessW")] private static extern bool CreateProcess(string application, StringBuilder command, IntPtr processAttrs, IntPtr threadAttrs, bool inherit, uint flags, IntPtr environment, string cwd, ref Startup startup, out ProcessInfo info);
    [DllImport("kernel32.dll")] private static extern uint ResumeThread(IntPtr thread);
    [DllImport("kernel32.dll")] private static extern bool TerminateProcess(IntPtr process,uint code);
    [DllImport("kernel32.dll", SetLastError=true)] private static extern uint WaitForSingleObject(IntPtr handle,uint milliseconds);
    [DllImport("kernel32.dll", SetLastError=true)] private static extern bool GetExitCodeProcess(IntPtr handle,out uint exitCode);
    [DllImport("kernel32.dll", SetLastError=true)] private static extern bool CloseHandle(IntPtr handle);
}
