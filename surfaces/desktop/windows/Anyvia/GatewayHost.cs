using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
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
public sealed class GatewayHost : IDisposable
{
    public string Home { get; }
    public string Root => AppContext.BaseDirectory;
    public string Node => Path.Combine(Root, "node.exe");
    public string Installer => Path.Combine(Root, "gateway", "runtime", "installer.mjs");
    public string Status { get; private set; } = "尚未初始化";
    public string Origin { get; private set; } = "";
    public string OwnerToken { get; private set; } = "";
    public PanelState State { get; private set; } = new();
    public int? OwnedPid => owned?.Pid;
    public bool Ready { get; private set; }
    private JobProcess? owned;
    private readonly SemaphoreSlim operations = new(1);
    public event Action? Changed;
    public GatewayHost(string home) { Home = Path.GetFullPath(home); }
    public static Dictionary<string, string> CleanEnvironment() => Environment.GetEnvironmentVariables()
        .Cast<System.Collections.DictionaryEntry>().Where(x =>
            !new[] { "OCTO_", "DOTENV_", "NODE_", "ANYVIA_", "WEBVIEW2_" }.Any(p => ((string)x.Key).StartsWith(p, StringComparison.OrdinalIgnoreCase)))
        .ToDictionary(x => (string)x.Key, x => (string)x.Value!, StringComparer.OrdinalIgnoreCase);
    public async Task<string> Tool(string command, string? input = null, params string[] arguments)
    {
        var start = new ProcessStartInfo(Node) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, RedirectStandardInput = true, WorkingDirectory = Root };
        start.Environment.Clear(); foreach (var pair in CleanEnvironment()) start.Environment[pair.Key] = pair.Value;
        foreach (var arg in new[] { Installer, command, "--home", Home }.Concat(arguments)) start.ArgumentList.Add(arg);
        using var process = Process.Start(start) ?? throw new InvalidOperationException("无法启动内置网关工具");
        var stdout = process.StandardOutput.ReadToEndAsync(); var stderr = process.StandardError.ReadToEndAsync();
        if (input is not null) await process.StandardInput.WriteAsync(input);
        process.StandardInput.Close();
        try { await process.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(20)); }
        catch { if (!process.HasExited) process.Kill(true); throw; }
        var result = await stdout; var error = await stderr;
        if (process.ExitCode != 0) throw new InvalidOperationException(error.Trim().Length > 0 ? error.Trim() : "网关工具失败");
        return result.Trim();
    }
    public async Task Initialize()
    {
        await Tool("init");
        using var description = JsonDocument.Parse(await Tool("describe"));
        Origin = description.RootElement.GetProperty("url").GetString()!;
        if (!Uri.TryCreate(Origin, UriKind.Absolute, out var uri) || uri.Scheme != "http" || uri.Host != "127.0.0.1" || uri.UserInfo.Length != 0 || uri.AbsolutePath != "/") throw new InvalidOperationException("桌面宿主只允许 IPv4 loopback 网关");
        OwnerToken = await Tool("owner-token");
        State = JsonSerializer.Deserialize<PanelState>(await Tool("desktop-state"))!;
        var fingerprint = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(OwnerToken)));
        if (State.instance != fingerprint) State = new() { instance = fingerprint, id = "web-desktop-" + Guid.NewGuid().ToString() };
        await SaveState();
        Status = "已停止"; Changed?.Invoke();
    }
    public async Task SaveState() => await Tool("desktop-state", JsonSerializer.Serialize(State));
    public async Task<bool> Probe()
    {
        if (Origin.Length == 0) return false;
        var challenge = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(32));
        using var handler = new HttpClientHandler { AllowAutoRedirect = false, UseProxy = false };
        using var client = new HttpClient(handler) { Timeout = TimeSpan.FromSeconds(2) };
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
    public async Task Start()
    {
        await operations.WaitAsync();
        try {
            Status = "正在启动"; Changed?.Invoke();
            if (OwnerToken.Length == 0) await Initialize();
            if (await Probe()) { Ready = true; Status = owned is null ? "已连接外部实例（只连接）" : "运行中"; State.run = true; await SaveState(); return; }
            if (owned is not null) { owned.Dispose(); owned = null; }
            owned = new JobProcess(Node, [Installer, "start", "--home", Home], Root, CleanEnvironment());
            for (int attempt = 0; attempt < 50; attempt++) {
                if (owned.Exited) throw new InvalidOperationException("网关启动失败；请检查端口占用及私有目录权限");
                if (await Probe()) { Ready = true; Status = "运行中"; State.run = true; await SaveState(); return; }
                await Task.Delay(200);
            }
            throw new InvalidOperationException("网关启动超时");
        } catch (Exception e) { owned?.Dispose(); owned = null; Ready = false; Status = "故障：" + e.Message; throw; }
        finally { operations.Release(); Changed?.Invoke(); }
    }
    public async Task Stop(bool remember = true)
    {
        await operations.WaitAsync();
        try { Status = "正在停止"; Changed?.Invoke(); owned?.Dispose(); owned = null; Ready = false; Status = "已停止"; if (remember && State.instance.Length > 0) { State.run = false; await SaveState(); } }
        finally { operations.Release(); Changed?.Invoke(); }
    }
    public void CheckChild() { if (owned?.Exited == true) { owned.Dispose(); owned = null; Ready = false; Status = "故障：网关意外退出，可以停止或重试"; Changed?.Invoke(); } }
    public void Dispose() { owned?.Dispose(); owned = null; }
}

// Create suspended, assign to kill-on-close job, then resume: there is no
// unowned startup interval if the desktop process is terminated unexpectedly.
public sealed class JobProcess : IDisposable
{
    private IntPtr job;
    private Process? process;
    public int Pid { get; private set; }
    public bool Exited => process?.HasExited ?? true;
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
            Pid = (int)info.pid; process = Process.GetProcessById(Pid);
            if (ResumeThread(info.thread) == uint.MaxValue) throw new System.ComponentModel.Win32Exception();
        } catch { Dispose(); throw; }
        finally { Marshal.FreeHGlobal(env); if (info.thread != IntPtr.Zero) CloseHandle(info.thread); if (info.process != IntPtr.Zero) CloseHandle(info.process); }
    }
    private static string Quote(string value) => "\"" + System.Text.RegularExpressions.Regex.Replace(value, "(\\\\*)\"", "$1$1\\\"").TrimEnd('\\') + new string('\\', value.Length - value.TrimEnd('\\').Length) + new string('\\', value.Length - value.TrimEnd('\\').Length) + "\"";
    public void Dispose() { if (job != IntPtr.Zero) { CloseHandle(job); job = IntPtr.Zero; } if(process is not null){try{process.WaitForExit(5000);}catch(InvalidOperationException){}process.Dispose();process=null;} }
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
    [DllImport("kernel32.dll")] private static extern bool CloseHandle(IntPtr handle);
}
