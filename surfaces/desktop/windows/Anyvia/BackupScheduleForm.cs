using System.Text.Json;

namespace Anyvia;

internal sealed class BackupScheduleForm : Form
{
    private readonly GatewayHost host;
    private readonly CheckBox enabled = new() { Text = "启用无人值守备份", AutoSize = true };
    private readonly NumericUpDown hours = new() { Minimum = 1, Maximum = 720, Value = 24 };
    private readonly NumericUpDown keep = new() { Minimum = 1, Maximum = 365, Value = 14 };
    private readonly TextBox directory = new() { Width = 540 };
    private readonly TextBox phrase = new() { UseSystemPasswordChar = true, Width = 400 };
    private readonly TextBox confirmation = new() { UseSystemPasswordChar = true, Width = 400 };
    private readonly Label status = new() { AutoSize = true, MaximumSize = new(570, 0) };
    private string revision = "";
    private bool busy;
    public BackupScheduleForm(GatewayHost host)
    {
        this.host = host; Text = "自动备份与口令托管"; ClientSize = new(620, 600); StartPosition = FormStartPosition.CenterParent;
        var body = new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.TopDown, WrapContents = false, AutoScroll = true, Padding = new(20) };
        body.Controls.Add(new Label { AutoSize = true, MaximumSize = new(570, 0), Text = "网关运行时按间隔备份，离线期间不执行，重新运行后补做一次。口令由当前 Windows 账号的 DPAPI 保护，不随备份迁移。请另外保管文件口令和原资料库口令。" });
        body.Controls.Add(enabled);
        void Field(string label, Control control) { body.Controls.Add(new Label { Text = label, AutoSize = true }); body.Controls.Add(control); }
        Field("间隔（小时）", hours); Field("保留的备份数量", keep); Field("本机目标目录", directory);
        var browse = new Button { Text = "选择目录…", AutoSize = true }; browse.Click += (_, _) => { using var picker = new FolderBrowserDialog(); if (picker.ShowDialog(this) == DialogResult.OK) directory.Text = picker.SelectedPath; }; body.Controls.Add(browse);
        Field("新文件口令（至少 12 字符；留空保留现有托管口令）", phrase); Field("再次输入新口令", confirmation);
        body.Controls.Add(status);
        var row = new FlowLayoutPanel { AutoSize = true, Width = 570 };
        foreach (var action in new[] { ("保存", "save"), ("立即备份并验证", "run"), ("移除已停用的托管口令", "forget") }) {
            var button = new Button { Text = action.Item1, AutoSize = true };
            button.Click += async (_, _) => await Act(async () => {
                var input = action.Item2 == "save" ? JsonSerializer.Serialize(new { action = "save", expectedRevision = revision, enabled = enabled.Checked, intervalHours = (int)hours.Value, keep = (int)keep.Value, directory = directory.Text, phrase = phrase.Text, confirmation = confirmation.Text }) : JsonSerializer.Serialize(new { action = action.Item2, expectedRevision = revision });
                await host.Tool("backup-schedule", input); phrase.Clear(); confirmation.Clear(); await Reload();
            }); row.Controls.Add(button);
        }
        body.Controls.Add(row); Controls.Add(body); Shown += async (_, _) => await Act(Reload);
        FormClosing += (_, e) => { if (busy) e.Cancel = true; };
    }
    private async Task Act(Func<Task> task) { if (busy) return; busy = true; Enabled = false; try { await task(); } catch (Exception e) { MessageBox.Show(this, e.Message, "自动备份未完成"); } finally { Enabled = true; busy = false; } }
    private async Task Reload() {
        using var result = JsonDocument.Parse(await host.Tool("backup-schedule", "{\"action\":\"read\"}")); var data = result.RootElement;
        revision = data.GetProperty("revision").GetString()!; enabled.Checked = data.GetProperty("enabled").GetBoolean(); hours.Value = data.GetProperty("intervalHours").GetInt32(); keep.Value = data.GetProperty("keep").GetInt32(); directory.Text = data.GetProperty("directory").GetString();
        string Time(string key) => data.GetProperty(key).ValueKind == JsonValueKind.Number && data.GetProperty(key).GetInt64() > 0 ? DateTimeOffset.FromUnixTimeMilliseconds(data.GetProperty(key).GetInt64()).ToLocalTime().ToString("g") : "尚无";
        status.Text = $"凭据服务：{data.GetProperty("provider")} · 已托管：{data.GetProperty("credentialConfigured")}\n状态：{data.GetProperty("state")} · 保留：{data.GetProperty("retained")}\n最近成功：{Time("lastSuccess")} · 下次：{Time("nextRun")}";
    }
}
