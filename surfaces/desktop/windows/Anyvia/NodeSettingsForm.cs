using System.Text.Json;

namespace Anyvia;

internal sealed class NodeSettingsForm : Form
{
    private readonly DataGridView grid = new() { Dock = DockStyle.Fill, AllowUserToAddRows = false, AllowUserToDeleteRows = false, AutoSizeColumnsMode = DataGridViewAutoSizeColumnsMode.Fill, RowHeadersVisible = false };
    private readonly Dictionary<string, string?> updates = new();
    private readonly string revision;
    private bool saving;
    public NodeSettingsForm(GatewayHost host, JsonElement settings, Func<string, Task> apply)
    {
        Text = "节点参数"; ClientSize = new(900, 620); MinimumSize = new(700, 450); StartPosition = FormStartPosition.CenterParent;
        revision = settings.GetProperty("revision").GetString()!;
        var note = new Label { Dock = DockStyle.Top, AutoSize = true, MaximumSize = new(850, 0), Padding = new(12), Text = "配置保存在这台电脑。保存前会验证并预览，应用时重启本 App 拥有的节点。密钥不回显；空白密钥不变更，勾选重置才删除。Agent 登录、工具批准、设备配对仍在完整面板的原页面管理。" };
        grid.Columns.Add("group", "分类"); grid.Columns.Add("label", "参数"); grid.Columns.Add("value", "值"); grid.Columns.Add(new DataGridViewCheckBoxColumn { Name = "reset", HeaderText = "恢复默认" }); grid.Columns.Add("source", "来源");
        foreach (var key in new[] { "group", "label", "source" }) grid.Columns[key]!.ReadOnly = true;
        grid.Columns["value"]!.FillWeight = 180;
        foreach (var field in settings.GetProperty("settings").EnumerateArray()) {
            string type = field.GetProperty("type").GetString()!, key = field.GetProperty("key").GetString()!;
            var value = field.GetProperty("value");int index = grid.Rows.Add(field.GetProperty("group").GetString() ?? "", field.GetProperty("label").GetString() ?? "", value.ValueKind == JsonValueKind.Null ? "" : value.GetString() ?? "", false, field.GetProperty("configured").GetBoolean() ? "节点配置" : "默认值");
            grid.Rows[index].Tag = (key, type); grid.Rows[index].Cells["label"].ToolTipText = key;
        }
        grid.CellFormatting += (_, e) => { if (e.ColumnIndex == 2 && e.RowIndex >= 0 && ((ValueTuple<string, string>)grid.Rows[e.RowIndex].Tag!).Item2 == "secret" && !string.IsNullOrEmpty(Convert.ToString(e.Value))) { e.Value = "••••••••"; e.FormattingApplied = true; } };
        grid.EditingControlShowing += (_, e) => { if (e.Control is TextBox box) box.UseSystemPasswordChar = grid.CurrentCell?.ColumnIndex == 2 && ((ValueTuple<string, string>)grid.CurrentRow!.Tag!).Item2 == "secret"; };
        grid.CellValueChanged += (_, e) => { if (e.RowIndex < 0 || e.ColumnIndex is not (2 or 3)) return; var row = grid.Rows[e.RowIndex]; var (key, type) = ((string, string))row.Tag!; var value = Convert.ToString(row.Cells["value"].Value) ?? ""; if (Equals(row.Cells["reset"].Value, true)) updates[key] = null; else if (type != "secret" || value.Length > 0) updates[key] = value; else updates.Remove(key); };
        var save = new Button { Dock = DockStyle.Bottom, Height = 44, Text = "验证并预览变更" };
        save.Click += async (_, _) => { grid.EndEdit(); if (saving || updates.Count == 0) return; saving = true; save.Enabled = false; try {
            grid.EndEdit();string input = JsonSerializer.Serialize(new { expectedRevision = revision, updates });
            using var preview = JsonDocument.Parse(await host.Tool("settings-preview", input));
            var lines = preview.RootElement.GetProperty("changes").EnumerateArray().Select(change => $"{change.GetProperty("label").GetString()}: {change.GetProperty("before")} → {change.GetProperty("after")}");
            if (MessageBox.Show(this, string.Join("\n", lines) + "\n\n应用并重启当前节点？", "核对参数变更", MessageBoxButtons.OKCancel) != DialogResult.OK) return;
            await apply(input); saving = false; DialogResult = DialogResult.OK;
        } catch (Exception error) { MessageBox.Show(this, error.Message, "设置未完成"); } finally { saving = false; save.Enabled = true; } };
        FormClosing += (_, e) => { if (saving) e.Cancel = true; };
        Controls.Add(grid); Controls.Add(note); Controls.Add(save);
    }
    protected override void Dispose(bool disposing) { if (disposing) { updates.Clear(); grid.Rows.Clear(); } base.Dispose(disposing); }
}
