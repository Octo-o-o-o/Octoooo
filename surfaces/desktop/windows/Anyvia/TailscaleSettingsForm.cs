using System.Text.Json;

namespace Anyvia;

internal sealed class TailscaleSettingsForm : Form
{
    private readonly GatewayHost host;
    private readonly Label status = SettingsLayout.Note("正在读取本机 Tailscale 状态…");
    private readonly Label address = DesktopStyle.Label("");
    private readonly Button apply = new BrandButton("启用 Tailscale 接入", true) { Enabled = false };
    private readonly Button stop = new BrandButton("停止此映射") { Enabled = false };
    private string expected = "";
    private bool busy;
    public TailscaleSettingsForm(GatewayHost host)
    {
        this.host = host;
        SettingsLayout.Initialize(this, "Tailscale 接入", new(680, 480), new(540, 380));
        var header = SettingsLayout.Header("Tailscale 接入", "向你的 tailnet 提供完整网关入口。访问仍需 Owner、Source 或设备凭据；此处不会开启公网 Funnel，也不会自动登录 Tailscale。");
        var viewport = SettingsLayout.ScrollBody(out var body);
        body.Controls.Add(status); body.Controls.Add(SettingsLayout.FieldLabel("tailnet HTTPS 地址")); body.Controls.Add(address);
        body.Controls.Add(SettingsLayout.Note("映射只属于当前节点。恢复到另一台电脑后，需要在该机单独确认启用。"));
        async Task Change(string action)
        {
            if (busy) return; busy = true; Enabled = false;
            try { await host.Tool("tailscale-access", JsonSerializer.Serialize(new { action, expected })); await Reload(); }
            catch (Exception error) { MessageBox.Show(this, error.Message, "Tailscale 接入未完成"); }
            finally { busy = false; Enabled = true; }
        }
        apply.Click += async (_, _) => await Change("apply"); stop.Click += async (_, _) => await Change("disable");
        Shown += async (_, _) => { try { await Reload(); } catch (Exception error) { status.Text = error.Message; } };
        FormClosing += (_, e) => { if (busy) e.Cancel = true; };
        SettingsLayout.Mount(this, viewport, header, apply, stop, SettingsLayout.Cancel(this, "关闭"));
    }
    private async Task Reload()
    {
        using var data = JsonDocument.Parse(await host.Tool("tailscale-access", "{\"action\":\"preview\"}"));
        var result = data.RootElement;
        if (!result.GetProperty("supported").GetBoolean()) { status.Text = result.GetProperty("message").GetString(); address.Text = "暂不可用"; apply.Enabled = stop.Enabled = false; return; }
        bool owned = result.GetProperty("owned").GetBoolean();
        expected = result.GetProperty("expected").GetString()!;
        address.Text = result.GetProperty("url").GetString(); status.Text = owned ? "此节点已登记接入映射。" : "尚未为此节点启用映射。";
        bool ready = result.GetProperty("ready").GetBoolean();
        if (!ready) status.Text += " 本机入口尚未就绪，请先启动节点并核对接入端口。";
        apply.Text = owned ? "更新映射" : "启用 Tailscale 接入"; apply.Enabled = ready; stop.Enabled = owned;
    }
}
