using System.Net.Http.Headers;
using System.Runtime.InteropServices;
using System.Text.Json;

namespace Anyvia;

internal enum TrayBadge { None, Pending, Warning }
internal interface ITrayHost
{
    bool Ready { get; }
    bool ConnectionLost { get; }
    long StateGeneration { get; }
    string OwnerToken { get; }
    string Origin { get; }
    Task<bool> Probe();
    Task<TraySummary> ReadTraySummary();
    void MarkConnectionLost();
    void MarkConnectionRestored();
}
internal sealed record TraySummary(int schemaVersion, string? nodeId, string availability, int pendingCount,
    int warningCount, int mcpPendingCount, string? mcpRequestId, bool complete)
{
    public void Validate()
    {
        if (schemaVersion != 1 || availability is not ("ready" or "locked" or "setup") || pendingCount < 0 || warningCount < 0 ||
            mcpPendingCount < 0 || mcpPendingCount > pendingCount || (mcpRequestId is not null && !Guid.TryParseExact(mcpRequestId, "D", out _)) ||
            (mcpPendingCount > 0) != (mcpRequestId is not null)) throw new InvalidDataException("待处理摘要无效");
    }
}
internal sealed class TrayState : IDisposable
{
    private readonly Func<DateTime> now;
    public TrayState(Func<DateTime>? clock = null) { now = clock ?? (() => DateTime.UtcNow); }
    public int PendingCount { get; private set; }
    public int WarningCount { get; private set; }
    public int McpPendingCount { get; private set; }
    public string? McpRequestId { get; private set; }
    public bool Fresh { get; private set; }
    public bool Complete { get; private set; }
    public string Availability { get; private set; } = "unknown";
    public int Failures { get; private set; }
    public bool EndpointMissing { get; private set; }
    private string identity = "";
    private bool polling, disposed;
    private int healthFailures;
    private DateTime nextPoll;
    public TrayBadge Badge(bool gatewayWarning)
    {
        if (gatewayWarning || WarningCount > 0 || Failures >= 3 ||
            (Availability == "ready" && !Complete)) return TrayBadge.Warning;
        return PendingCount > 0 ? TrayBadge.Pending : TrayBadge.None;
    }
    public string Detail
    {
        get
        {
            if (Availability == "unknown") return "待处理待同步";
            if (Availability == "locked") return "资料库已锁定 · 待处理待同步";
            if (Availability == "setup") return "待初始化资料库";

            var detail = $"{PendingCount}{(Complete ? "" : "+")} 项待处理";
            if (WarningCount > 0)
                detail += $" · {WarningCount}{(Complete ? "" : "+")} 项异常";
            if (!Fresh) return detail + " · 待同步";
            if (!Complete) return detail + " · 摘要未完整";
            return detail;
        }
    }
    public void Invalidate() { Fresh = false; }
    public void Suspend() { Fresh = false; Failures = 0; healthFailures = 0; }
    internal void Accept(TraySummary value)
    {
        value.Validate(); Availability = value.availability; Failures = 0; EndpointMissing = false;
        Fresh = value.availability == "ready"; Complete = value.complete;
        // Do not expose cached private counts after an explicit vault lock.
        PendingCount = value.pendingCount; WarningCount = value.warningCount;
        McpPendingCount = value.mcpPendingCount; McpRequestId = value.mcpRequestId;
    }
    internal void Failed(bool endpointMissing = false) { Fresh = false; Failures++; EndpointMissing = endpointMissing; }
    public void ObserveIdentity(string token)
    {
        if (identity == token) return;
        identity = token; PendingCount = WarningCount = McpPendingCount = Failures = healthFailures = 0; EndpointMissing = false;
        McpRequestId = null; Availability = "unknown"; Complete = false; nextPoll = DateTime.MinValue; Invalidate();
    }
    public async Task Poll(ITrayHost host)
    {
        if (disposed || polling) return;
        ObserveIdentity(host.OwnerToken);
        if (!host.Ready && !host.ConnectionLost) { Fresh = false; return; }
        if (now() < nextPoll) return;
        polling = true; nextPoll = now().AddSeconds(5);
        var generation = host.StateGeneration; var token = host.OwnerToken; var origin = host.Origin;
        bool Current() => !disposed && generation == host.StateGeneration && token == host.OwnerToken && origin == host.Origin;
        try {
            // Authenticate the gateway before sending Owner credentials; the client also pins TLS and rejects redirects.
            if (!await host.Probe()) {
                if (Current()) { Failed(); healthFailures++; if (healthFailures >= 3) host.MarkConnectionLost(); }
                return;
            }
            if (!Current()) return;
            healthFailures = 0;
            if (host.ConnectionLost) { host.MarkConnectionRestored(); generation = host.StateGeneration; }
            var summary = await host.ReadTraySummary();
            if (Current()) Accept(summary);
        } catch (HttpRequestException error) { if (Current()) Failed(error.StatusCode == System.Net.HttpStatusCode.NotFound); }
        catch { if (Current()) Failed(); }
        finally { polling = false; }
    }
    public void Dispose() { disposed = true; }
}

internal static class TrayTransport
{
    public static Task<TraySummary> Read(GatewayHost host) => ReadJson<TraySummary>(host, "/v3/owner/personal/tray-status");
    public static async Task<T> ReadJson<T>(GatewayHost host, string path, int limit = 8192) where T : class
    {
        using var client = host.CreateHttpClient();
        using var request = new HttpRequestMessage(HttpMethod.Get, host.Origin + path);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", host.OwnerToken);
        request.Headers.Add("Octoooo-Protocol-Version", "1.1.0");
        using var response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead);
        response.EnsureSuccessStatusCode();
        // Bound the response before buffering, including chunked responses.
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(2));
        using var stream = await response.Content.ReadAsStreamAsync(timeout.Token);
        var bytes = new byte[limit + 1]; int count = 0;
        while (count < bytes.Length) {
            int read = await stream.ReadAsync(bytes.AsMemory(count), timeout.Token);
            if (read == 0) break; count += read;
        }
        if (count > limit) throw new InvalidDataException("待处理摘要过大");
        return JsonSerializer.Deserialize<T>(bytes.AsSpan(0,count)) ?? throw new InvalidDataException("缺少待处理摘要");
    }
}

internal static class TrayArtwork
{
    public static Icon Render(Icon source, bool running, TrayBadge badge)
    {
        using var bitmap = source.ToBitmap();
        if (!running) for (int y = 0; y < bitmap.Height; y++) for (int x = 0; x < bitmap.Width; x++) {
            var c = bitmap.GetPixel(x,y); bitmap.SetPixel(x,y, Color.FromArgb(c.A, 140, 140, 140));
        }
        using (var g = Graphics.FromImage(bitmap)) {
            g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
            float s = bitmap.Width, d = Math.Max(6, s * .48f), x = s-d, y = s-d;
            using var outline = new Pen(SystemInformation.HighContrast ? SystemColors.Window : Color.White, Math.Max(1,s/24));
            if (badge == TrayBadge.Pending) {
                using var dot = new SolidBrush(SystemInformation.HighContrast ? SystemColors.Highlight : Color.FromArgb(48,119,213));
                g.FillEllipse(dot,x,y,d-1,d-1); g.DrawEllipse(outline,x,y,d-1,d-1);
            } else if (badge == TrayBadge.Warning) {
                PointF[] triangle = [new(x+d/2,y),new(x+d-1,s-1),new(x,s-1)];
                using var yellow = new SolidBrush(SystemInformation.HighContrast ? SystemColors.Highlight : Color.FromArgb(255,196,40));
                g.FillPolygon(yellow,triangle); g.DrawPolygon(outline,triangle);
                using var ink = new Pen(SystemInformation.HighContrast ? SystemColors.HighlightText : Color.FromArgb(35,35,35),Math.Max(1,s/20));
                g.DrawLine(ink,x+d/2,y+d*.35f,x+d/2,y+d*.62f);
                g.DrawLine(ink,x+d/2,y+d*.78f,x+d/2,y+d*.85f);
            }
        }
        var handle = bitmap.GetHicon();
        try { using var icon = Icon.FromHandle(handle); return (Icon)icon.Clone(); }
        finally { DestroyIcon(handle); }
    }
    [DllImport("user32.dll")] private static extern bool DestroyIcon(IntPtr icon);
}
