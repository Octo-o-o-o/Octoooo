using System.Text.Json;

namespace Anyvia;

internal sealed class BackupScheduleForm : Form
{
    private readonly GatewayHost host;
    private readonly CheckBox enabled = new BrandCheckBox() { Text = "启用无人值守备份", AutoSize = true, MinimumSize = new(0, 44), Margin = new(0, 0, 0, 16) };
    private readonly NumericUpDown hours = new() { Minimum = 1, Maximum = 720, Value = 24 };
    private readonly NumericUpDown keep = new() { Minimum = 1, Maximum = 365, Value = 14 };
    private readonly TextBox directory = new();
    private readonly TextBox phrase = new() { UseSystemPasswordChar = true, MaxLength = 1024 };
    private readonly TextBox confirmation = new() { UseSystemPasswordChar = true, MaxLength = 1024 };
    private readonly Label status = SettingsLayout.Note("正在读取备份策略…");
    private string revision = "";
    private bool busy;
    public BackupScheduleForm(GatewayHost host)
    {
        this.host = host;
        SettingsLayout.Initialize(this, "自动备份与口令托管", new(680, 760), new(560, 480));
        var header = SettingsLayout.Header("自动备份与口令托管", "网关运行时按间隔备份，离线期间不执行，重新运行后补做一次。口令由当前 Windows 账号的 DPAPI 保护，不随备份迁移。请另行保管文件口令和原资料库口令。");
        var viewport = SettingsLayout.ScrollBody(out var body);
        body.Controls.Add(enabled);
        SettingsLayout.Field(body, "备份间隔（小时）", hours); SettingsLayout.Field(body, "保留的备份数量", keep);
        SettingsLayout.Field(body, "本机目标目录", directory);
        var browse = new BrandButton("选择目录…"); browse.Click += (_, _) => { using var picker = new FolderBrowserDialog(); if (picker.ShowDialog(this) == DialogResult.OK) directory.Text = picker.SelectedPath; };
        body.Controls.Add(SettingsLayout.Actions(browse));
        SettingsLayout.Field(body, "新文件口令（至少 12 字符；留空保留现有托管口令）", phrase);
        SettingsLayout.Field(body, "再次输入新口令", confirmation);
        body.Controls.Add(status);
        var save = new BrandButton("保存策略", true); var run = new BrandButton("立即备份并验证"); var forget = new BrandButton("移除已停用的托管口令");
        foreach (var action in new[] { (save, "save"), (run, "run"), (forget, "forget") }) {
            action.Item1.Click += async (_, _) => await Act(async () => {
                var input = action.Item2 == "save" ? JsonSerializer.Serialize(new { action = "save", expectedRevision = revision, enabled = enabled.Checked, intervalHours = (int)hours.Value, keep = (int)keep.Value, directory = directory.Text, phrase = phrase.Text, confirmation = confirmation.Text }) : JsonSerializer.Serialize(new { action = action.Item2, expectedRevision = revision });
                await host.Tool("backup-schedule", input); phrase.Clear(); confirmation.Clear(); await Reload();
            });
        }
        // Less frequent credential removal stays with the credential status.
        body.Controls.Add(SettingsLayout.Actions(forget));
        Shown += async (_, _) => await Act(Reload);
        FormClosing += (_, e) => { if (busy) e.Cancel = true; };
        SettingsLayout.Mount(this, viewport, header, save, run, SettingsLayout.Cancel(this, "关闭"));
    }
    private async Task Act(Func<Task> task) { if (busy) return; busy = true; Enabled = false; try { await task(); } catch (Exception e) { MessageBox.Show(this, e.Message, "自动备份未完成"); } finally { Enabled = true; busy = false; } }
    private async Task Reload() {
        using var result = JsonDocument.Parse(await host.Tool("backup-schedule", "{\"action\":\"read\"}")); var data = result.RootElement;
        revision = data.GetProperty("revision").GetString()!; enabled.Checked = data.GetProperty("enabled").GetBoolean(); hours.Value = data.GetProperty("intervalHours").GetInt32(); keep.Value = data.GetProperty("keep").GetInt32(); directory.Text = data.GetProperty("directory").GetString();
        string Time(string key) => data.GetProperty(key).ValueKind == JsonValueKind.Number && data.GetProperty(key).GetInt64() > 0 ? DateTimeOffset.FromUnixTimeMilliseconds(data.GetProperty(key).GetInt64()).ToLocalTime().ToString("g") : "尚无";
        string configured = data.GetProperty("credentialConfigured").GetBoolean() ? "已托管" : "未托管";
        status.Text = $"凭据服务：{data.GetProperty("provider")} · {configured}\n状态：{data.GetProperty("state")} · 已保留 {data.GetProperty("retained")} 份\n最近成功：{Time("lastSuccess")}\n下次执行：{Time("nextRun")}";
    }
    protected override void Dispose(bool disposing) { if (disposing) { phrase.Clear(); confirmation.Clear(); } base.Dispose(disposing); }
}
