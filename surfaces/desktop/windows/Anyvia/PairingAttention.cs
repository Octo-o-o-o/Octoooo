using System.Globalization;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;

namespace Anyvia;

internal sealed record PairingReminder(string code, string deviceId, string expiresAt, bool ignored, string notificationKey);
internal sealed record PairingAttentionSummary(int schemaVersion, int pendingCount, int ignoredCount, bool complete, PairingReminder[] requests)
{
    public void Validate()
    {
        if (schemaVersion != 1 || pendingCount < 0 || ignoredCount < 0 || requests is null || requests.Length > 64 ||
            requests.Any(r => r is null || !Regex.IsMatch(r.code ?? "", "^[0-9]{6}$") ||
                !Regex.IsMatch(r.notificationKey ?? "", "^[a-f0-9]{64}$") || string.IsNullOrEmpty(r.deviceId) || r.deviceId.Length > 63 ||
                !DateTimeOffset.TryParse(r.expiresAt, CultureInfo.InvariantCulture, DateTimeStyles.None, out _)) ||
            requests.Select(r => r.notificationKey).Distinct().Count() != requests.Length ||
            (complete ? pendingCount != requests.Count(r => !r.ignored) : pendingCount < requests.Count(r => !r.ignored)))
            throw new InvalidDataException("设备授权提醒无效");
    }
}

internal sealed class PairingAttention : IDisposable
{
    private readonly Func<DateTimeOffset> now;
    private readonly Dictionary<string, DateTimeOffset> seen = new();
    private PairingReminder[] requests = [];
    private string identity = "";
    private DateTimeOffset nextPoll, acceptedAt;
    private bool polling, disposed;
    public PairingAttention(Func<DateTimeOffset>? clock = null) { now = clock ?? (() => DateTimeOffset.UtcNow); }
    public int PendingCount { get; private set; }
    public int Failures { get; private set; }
    public bool EndpointMissing { get; private set; }
    public bool Complete { get; private set; } = true;
    public bool Fresh { get; private set; }
    public string[] NewKeys => Fresh && now() - acceptedAt < TimeSpan.FromSeconds(15)
        ? requests.Where(r => !r.ignored && DateTimeOffset.Parse(r.expiresAt, CultureInfo.InvariantCulture) > now() && !seen.ContainsKey(r.notificationKey)).Select(r => r.notificationKey).ToArray() : [];
    public void Acknowledge(IEnumerable<string> keys)
    {
        foreach (var key in keys) if (requests.FirstOrDefault(r => r.notificationKey == key) is { } row)
            seen[key] = DateTimeOffset.Parse(row.expiresAt, CultureInfo.InvariantCulture);
    }
    internal void Accept(PairingAttentionSummary value)
    {
        value.Validate(); requests = value.requests; PendingCount = value.pendingCount; Complete = value.complete;
        Fresh = true; Failures = 0; EndpointMissing = false; acceptedAt = now();
        foreach (var key in seen.Where(p => p.Value <= now()).Select(p => p.Key).ToArray()) seen.Remove(key);
    }
    public void Observe(ITrayHost host)
    {
        var current = host.Origin + "\n" + host.OwnerToken;
        if (identity != current) { identity = current; seen.Clear(); requests = []; PendingCount = Failures = 0; Complete = true; Fresh = false; EndpointMissing = false; nextPoll = default; }
        if (!host.Ready) { Fresh = false; PendingCount = 0; Failures = 0; Complete = true; EndpointMissing = false; }
    }
    public async Task Poll(ITrayHost host, Func<Task<PairingAttentionSummary>> read)
    {
        Observe(host);
        if (disposed || polling || !host.Ready || now() < nextPoll) return;
        polling = true; nextPoll = now().AddSeconds(2);
        var generation = host.StateGeneration; var token = host.OwnerToken; var origin = host.Origin;
        bool Current() => !disposed && host.Ready && generation == host.StateGeneration && token == host.OwnerToken && origin == host.Origin;
        try {
            if (!await host.Probe()) throw new IOException("网关身份未验证");
            if (!Current()) return;
            var value = await read(); if (Current()) Accept(value);
        } catch (HttpRequestException error) { if (Current()) { Fresh = false; Failures++; EndpointMissing = error.StatusCode == System.Net.HttpStatusCode.NotFound; } }
        catch { if (Current()) { Fresh = false; Failures++; EndpointMissing = false; } }
        finally { polling = false; }
    }
    public void Dispose() { disposed = true; Fresh = false; }
}

internal static class PairingForeground
{
    public static void Show(Form window)
    {
        window.Show(); if (window.WindowState == FormWindowState.Minimized) window.WindowState = FormWindowState.Normal;
        window.Activate();
        // Windows may deny focus stealing; retain its standard taskbar attention signal.
        if (!SetForegroundWindow(window.Handle)) {
            var flash = new FlashInfo { size = (uint)Marshal.SizeOf<FlashInfo>(), window = window.Handle, flags = 3, count = 3 };
            FlashWindowEx(ref flash);
        }
    }
    [StructLayout(LayoutKind.Sequential)] private struct FlashInfo { public uint size; public IntPtr window; public uint flags, count, timeout; }
    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] private static extern bool FlashWindowEx(ref FlashInfo info);
}
