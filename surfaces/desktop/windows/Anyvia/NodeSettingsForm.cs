using System.Text.Json;

namespace Anyvia;

internal sealed class NodeSettingsForm : Form
{
    private readonly DataGridView grid = new() { AllowUserToAddRows = false, AllowUserToDeleteRows = false, AutoSizeColumnsMode = DataGridViewAutoSizeColumnsMode.Fill, MultiSelect = false };
    private readonly Dictionary<string, string?> updates = new();
    private readonly string revision;
    private bool saving;
    public NodeSettingsForm(GatewayHost host, JsonElement settings, Func<string, Task> apply)
    {
        SettingsLayout.Initialize(this, "节点参数", new(1000, 720), new(720, 500));
        revision = settings.GetProperty("revision").GetString()!;
        var header = SettingsLayout.Header("节点参数", "配置保存在当前节点。验证并预览后才会应用及重启本 App 拥有的节点。密钥不回显；空白密钥保持不变，勾选恢复默认才移除。");
        var search = new TextBox { PlaceholderText = "搜索参数名称、配置键或分类" };
        SettingsLayout.Field(header, "筛选参数", search);
        var pending = SettingsLayout.Note("尚无待应用的变更。"); header.Controls.Add(pending);
        var viewport = SettingsLayout.Grid(grid); grid.AccessibleName = "节点参数列表";
        grid.Columns.Add("group", "分类"); grid.Columns.Add("label", "参数"); grid.Columns.Add("value", "值");
        grid.Columns.Add(new DataGridViewCheckBoxColumn { Name = "reset", HeaderText = "恢复默认" }); grid.Columns.Add("source", "来源");
        foreach (var key in new[] { "group", "label", "source" }) grid.Columns[key]!.ReadOnly = true;
        grid.Columns["group"]!.FillWeight = 70; grid.Columns["label"]!.FillWeight = 210;
        grid.Columns["value"]!.FillWeight = 180; grid.Columns["reset"]!.FillWeight = 80; grid.Columns["source"]!.FillWeight = 70;
        var groups = new Dictionary<string, string> { ["network"] = "网络", ["devices"] = "设备", ["agents"] = "Agent", ["usage"] = "用量", ["speech"] = "语音", ["api"] = "模型 API", ["backup"] = "备份", ["authorization"] = "认证", ["mcp"] = "MCP", ["connections"] = "连接", ["notifications"] = "通知" };
        foreach (var field in settings.GetProperty("settings").EnumerateArray()) {
            string type = field.GetProperty("type").GetString()!, key = field.GetProperty("key").GetString()!;
            string group = field.GetProperty("group").GetString() ?? ""; var value = field.GetProperty("value");
            int index = grid.Rows.Add(groups.GetValueOrDefault(group, group), field.GetProperty("label").GetString() ?? "", value.ValueKind == JsonValueKind.Null ? "" : value.GetString() ?? "", false, field.GetProperty("configured").GetBoolean() ? "节点配置" : "默认值");
            grid.Rows[index].Tag = (key, type); grid.Rows[index].Cells["label"].ToolTipText = key;
            grid.Rows[index].Cells["value"].ToolTipText = type == "secret" ? "密钥不回显。留空保持原值；勾选恢复默认才移除。" : key;
        }
        grid.CellFormatting += (_, e) => { if (e.ColumnIndex == 2 && e.RowIndex >= 0 && ((ValueTuple<string, string>)grid.Rows[e.RowIndex].Tag!).Item2 == "secret" && !string.IsNullOrEmpty(Convert.ToString(e.Value))) { e.Value = "••••••••"; e.FormattingApplied = true; } };
        grid.EditingControlShowing += (_, e) => { if (e.Control is TextBox box) box.UseSystemPasswordChar = grid.CurrentCell?.ColumnIndex == 2 && ((ValueTuple<string, string>)grid.CurrentRow!.Tag!).Item2 == "secret"; };
        var save = new BrandButton("验证并预览变更", true) { Enabled = false };
        grid.CurrentCellDirtyStateChanged += (_, _) => { if (grid.IsCurrentCellDirty) grid.CommitEdit(DataGridViewDataErrorContexts.Commit); };
        grid.CellValueChanged += (_, e) => {
            if (e.RowIndex < 0 || e.ColumnIndex is not (2 or 3)) return;
            var row = grid.Rows[e.RowIndex]; var (key, type) = ((string, string))row.Tag!; string value = Convert.ToString(row.Cells["value"].Value) ?? "";
            if (Equals(row.Cells["reset"].Value, true)) updates[key] = null;
            else if (type != "secret" || value.Length > 0) updates[key] = value;
            else updates.Remove(key);
            save.Enabled = !saving && updates.Count > 0;
            pending.Text = updates.Count == 0 ? "尚无待应用的变更。" : $"{updates.Count} 项待验证；尚未应用到节点。";
        };
        search.TextChanged += (_, _) => {
            grid.CurrentCell = null;
            foreach (DataGridViewRow row in grid.Rows) { var (key, _) = ((string, string))row.Tag!; row.Visible = (key + " " + row.Cells["label"].Value + " " + row.Cells["group"].Value).Contains(search.Text.Trim(), StringComparison.OrdinalIgnoreCase); }
        };
        save.Click += async (_, _) => {
            grid.EndEdit(); if (saving || updates.Count == 0) return; saving = true; save.Enabled = false;
            try {
                string input = JsonSerializer.Serialize(new { expectedRevision = revision, updates });
                using var preview = JsonDocument.Parse(await host.Tool("settings-preview", input));
                var lines = preview.RootElement.GetProperty("changes").EnumerateArray().Select(change => $"{change.GetProperty("label").GetString()}: {change.GetProperty("before")} → {change.GetProperty("after")}");
                if (MessageBox.Show(this, string.Join("\n", lines) + "\n\n应用并重启当前节点？", "核对参数变更", MessageBoxButtons.OKCancel) != DialogResult.OK) return;
                await apply(input); saving = false; DialogResult = DialogResult.OK;
            } catch (Exception error) { MessageBox.Show(this, error.Message, "设置未完成"); }
            finally { saving = false; save.Enabled = updates.Count > 0; }
        };
        FormClosing += (_, e) => { if (saving) e.Cancel = true; };
        SettingsLayout.Mount(this, viewport, header, save, SettingsLayout.Cancel(this));
    }
    protected override void Dispose(bool disposing) { if (disposing) { updates.Clear(); grid.Rows.Clear(); } base.Dispose(disposing); }
}
