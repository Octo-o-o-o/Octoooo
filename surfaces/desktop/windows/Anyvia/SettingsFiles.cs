using System.Text.Json;
namespace Anyvia;

internal static class SettingsFiles
{
    internal sealed class Selection : Form
    {
        private readonly TextBox phrase = new() { UseSystemPasswordChar = true, MaxLength = 1024 };
        private readonly TextBox confirmation = new() { UseSystemPasswordChar = true, MaxLength = 1024 };
        private readonly CheckBox replace = new BrandCheckBox() { Text = "覆盖目标节点中已存在的所选参数（未勾选时保留目标已有值）", AutoSize = true, MinimumSize = new(0, 44) };
        private readonly List<(string Key, bool Secret, CheckBox Check)> entries = new();
        private string? unlockedPhrase;
        public string Phrase => unlockedPhrase ?? phrase.Text;
        public string Confirmation => confirmation.Text;
        public string Mode => replace.Checked ? "replace" : "merge";
        public string[] Keys => entries.Where(entry => entry.Check.Checked).Select(entry => entry.Key).ToArray();
        public string[] Credentials => entries.Where(entry => entry.Secret && entry.Check.Checked).Select(entry => entry.Key).ToArray();
        public Selection(JsonElement[] values, bool export, string? archivePhrase = null)
        {
            unlockedPhrase = archivePhrase;
            string title = export ? "选择备份参数" : "选择恢复参数";
            SettingsLayout.Initialize(this, title, new(760, 720), new(560, 480));
            var header = SettingsLayout.Header(title, export ? "配置包与资料快照分别保存。默认不选密钥；主动勾选的密钥会包含在加密包中。机器路径与执行命令仅供目标机参考。" : "配置包已解锁。默认不恢复密钥；主动勾选表示重新绑定给包内的同一 API 地址及身份。登录、配对与终端批准需在目标机器重新建立。");
            var search = new TextBox { PlaceholderText = "搜索参数名称或配置键" }; SettingsLayout.Field(header, "筛选参数", search);
            var viewport = SettingsLayout.ScrollBody(out var body);
            if (export) { SettingsLayout.Field(body, "配置包口令（至少 12 字符）", phrase); SettingsLayout.Field(body, "再次输入口令", confirmation); }
            else { body.Controls.Add(replace); body.Controls.Add(SettingsLayout.Note("只恢复所选参数。机器专属项请在目标节点重新配置。")); }
            foreach (var value in values) {
                bool secret = export ? value.GetProperty("type").GetString() == "secret" : value.GetProperty("secret").GetBoolean();
                bool portable = value.GetProperty("portable").GetBoolean();
                if (export && !value.GetProperty("configured").GetBoolean()) continue;
                if (!export && !portable && !secret) continue;
                string key = value.GetProperty("key").GetString()!;
                var check = new BrandCheckBox { Text = value.GetProperty("label").GetString() + (secret ? " · 密钥，需单独选择" : portable ? "" : " · 仅供参考"), Checked = portable && !secret, AutoSize = true, MinimumSize = new(0, 44), Margin = new(0, 0, 0, 8), UseVisualStyleBackColor = true };
                check.AccessibleName = check.Text; entries.Add((key, secret, check)); body.Controls.Add(check);
            }
            if (entries.Count == 0) body.Controls.Add(SettingsLayout.Note("当前没有可选择的已配置参数。请先在节点参数中保存配置。"));
            void FitChecks() { int width = Math.Max(1, viewport.ClientSize.Width - body.Padding.Horizontal); replace.MaximumSize = new(width, 0); foreach (var entry in entries) entry.Check.MaximumSize = new(width, 0); }
            viewport.ClientSizeChanged += (_, _) => FitChecks();
            search.TextChanged += (_, _) => { foreach (var entry in entries) entry.Check.Visible = (entry.Key + " " + entry.Check.Text).Contains(search.Text.Trim(), StringComparison.OrdinalIgnoreCase); };
            var ok = new BrandButton(export ? "加密并保存" : "预览所选恢复", true);
            ok.Click += (_, _) => { if (Keys.Length == 0 || Phrase.Length < 12 || export && phrase.Text != confirmation.Text) { MessageBox.Show(this, "请选择参数，并核对口令。", "核对配置包"); return; } DialogResult = DialogResult.OK; };
            AcceptButton = ok; SettingsLayout.Mount(this, viewport, header, ok, SettingsLayout.Cancel(this));
        }
        protected override void Dispose(bool disposing) { if (disposing) { phrase.Clear(); confirmation.Clear(); unlockedPhrase = null; } base.Dispose(disposing); }
    }
    internal sealed class Unlock : Form
    {
        private readonly TextBox phrase = new() { UseSystemPasswordChar = true, MaxLength = 1024 };
        public string Phrase => phrase.Text;
        public Unlock()
        {
            SettingsLayout.Initialize(this, "解锁配置包", new(560, 340), new(460, 300));
            var header = SettingsLayout.Header("解锁配置包", "输入保存此加密配置包时使用的独立口令。此步骤只查看包内参数，不会应用配置。");
            var viewport = SettingsLayout.ScrollBody(out var body); SettingsLayout.Field(body, "配置包口令", phrase);
            var ok = new BrandButton("查看包内参数", true) { DialogResult = DialogResult.OK, Enabled = false };
            phrase.TextChanged += (_, _) => ok.Enabled = phrase.TextLength >= 12;
            AcceptButton = ok; SettingsLayout.Mount(this, viewport, header, ok, SettingsLayout.Cancel(this));
        }
        protected override void Dispose(bool disposing) { if (disposing) phrase.Clear(); base.Dispose(disposing); }
    }
    public static async Task Export(GatewayHost host,IWin32Window owner)
    {
        await host.Initialize();using var data=JsonDocument.Parse(await host.Tool("settings-read"));
        using var selection=new Selection(data.RootElement.GetProperty("settings").EnumerateArray().ToArray(),true);if(selection.ShowDialog(owner)!=DialogResult.OK)return;
        using var path=new SaveFileDialog{Filter="Anyvia 加密配置 (*.avs)|*.avs",DefaultExt="avs",FileName=$"Anyvia-settings-{DateTime.Now:yyyyMMdd-HHmmss}.avs"};if(path.ShowDialog(owner)!=DialogResult.OK)return;
        await host.Tool("settings-transfer",JsonSerializer.Serialize(new{action="export",path=path.FileName,phrase=selection.Phrase,confirmation=selection.Confirmation,keys=selection.Keys}));
        MessageBox.Show(owner,"已保存所选参数的加密配置包。","配置备份完成");
    }
    public static async Task<string?> Import(GatewayHost host,IWin32Window owner)
    {
        await host.Initialize();using var path=new OpenFileDialog{Filter="Anyvia 加密配置 (*.avs)|*.avs",CheckFileExists=true};if(path.ShowDialog(owner)!=DialogResult.OK)return null;
        // First unlock without selecting or applying anything.
        using var unlock = new Unlock(); if (unlock.ShowDialog(owner) != DialogResult.OK) return null;
        using var initial=JsonDocument.Parse(await host.Tool("settings-transfer",JsonSerializer.Serialize(new{action="preview",path=path.FileName,phrase=unlock.Phrase})));
        using var selection=new Selection(initial.RootElement.GetProperty("fields").EnumerateArray().ToArray(),false,unlock.Phrase);if(selection.ShowDialog(owner)!=DialogResult.OK)return null;
        using var preview=JsonDocument.Parse(await host.Tool("settings-transfer",JsonSerializer.Serialize(new{action="preview",path=path.FileName,phrase=selection.Phrase,keys=selection.Keys,mode=selection.Mode,confirmedCredentials=selection.Credentials})));
        var result=preview.RootElement;
        if(result.GetProperty("changes").GetArrayLength()==0){MessageBox.Show(owner,"没有可应用的变更。merge 保留已有值，机器专属项需在本机重新配置。");return null;}
        string changes=string.Join("\n",result.GetProperty("changes").EnumerateArray().Select(c=>$"{c.GetProperty("label")}: {c.GetProperty("before")} → {c.GetProperty("after")}"));
        if(MessageBox.Show(owner,changes+"\n\n确认应用并重启本 App 拥有的节点？","确认配置恢复",MessageBoxButtons.OKCancel)!=DialogResult.OK)return null;
        return JsonSerializer.Serialize(new{action="apply",path=path.FileName,phrase=selection.Phrase,keys=selection.Keys,mode=selection.Mode,confirmedCredentials=selection.Credentials,expectedRevision=result.GetProperty("revision").GetString(),archiveSha256=result.GetProperty("archiveSha256").GetString()});
    }
}
