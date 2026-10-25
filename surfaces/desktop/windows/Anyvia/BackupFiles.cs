using System.Text.Json;

namespace Anyvia;

internal static class BackupFiles
{
    internal sealed class Secrets : Form
    {
        private readonly TextBox phrase = new() { UseSystemPasswordChar = true, MaxLength = 1024 };
        private readonly TextBox second = new() { UseSystemPasswordChar = true, MaxLength = 1024 };
        public string Phrase => phrase.Text;
        public string Second => second.Text;
        public Secrets(bool export, bool legacy = false)
        {
            string title = export ? "加密备份" : "验证恢复口令";
            SettingsLayout.Initialize(this, title, new(600, 480), new(500, 380));
            var header = SettingsLayout.Header(title, export ? "备份文件使用独立口令加密。请另外保管；遗失后无法解密。至少 12 个字符。" : "文件口令用于解密备份，资料库口令用于确认资料可解锁。验证成功前不会停止当前节点。");
            var viewport = SettingsLayout.ScrollBody(out var body);
            SettingsLayout.Field(body, legacy ? "资料库口令" : "备份文件口令", phrase);
            if (!legacy) SettingsLayout.Field(body, export ? "再次输入备份文件口令" : "资料库口令（空资料库可留空）", second);
            var submit = new BrandButton(export ? "创建加密备份" : "验证并继续", true);
            submit.Click += (_, _) => { if (phrase.Text.Length < 12 || export && phrase.Text != second.Text) { MessageBox.Show(this, "口令至少 12 个字符，导出时两次输入须一致。", "核对口令"); return; } DialogResult = DialogResult.OK; };
            AcceptButton = submit;
            SettingsLayout.Mount(this, viewport, header, submit, SettingsLayout.Cancel(this));
        }
        protected override void Dispose(bool disposing) { if (disposing) { phrase.Clear(); second.Clear(); } base.Dispose(disposing); }
    }
    public static async Task Export(GatewayHost host, IWin32Window owner)
    {
        using var picker = new SaveFileDialog { Title = "保存加密备份", Filter = "Anyvia 加密备份 (*.avb)|*.avb", FileName = $"Anyvia-{DateTime.Now:yyyyMMdd-HHmmss}.avb", AddExtension = true, DefaultExt = "avb" };
        if (picker.ShowDialog(owner) != DialogResult.OK) return;
        if (File.Exists(picker.FileName)) throw new InvalidOperationException("请使用新文件名；已有备份保持不变。");
        using var secrets = new Secrets(true); if (secrets.ShowDialog(owner) != DialogResult.OK) return;
        await host.Tool("backup-file", JsonSerializer.Serialize(new { action = "export", path = Path.GetFullPath(picker.FileName), phrase = secrets.Phrase, confirmation = secrets.Second }));
        MessageBox.Show(owner, "加密备份已保存，并已完成一次解密完整性校验。恢复仍需要原资料库口令。", "备份完成");
    }
    public static async Task<(string Directory, string DatabaseHash)?> Import(GatewayHost host, IWin32Window owner, bool legacy = false)
    {
        string path;
        if (legacy) { using var picker = new FolderBrowserDialog { Description = "选择包含 manifest.json 的原始备份目录", UseDescriptionForTitle = true, ShowNewFolderButton = false }; if (picker.ShowDialog(owner) != DialogResult.OK) return null; path = picker.SelectedPath; }
        else { using var picker = new OpenFileDialog { Title = "选择加密备份", Filter = "Anyvia 加密备份 (*.avb)|*.avb", CheckFileExists = true, Multiselect = false }; if (picker.ShowDialog(owner) != DialogResult.OK) return null; path = picker.FileName; }
        using var secrets = new Secrets(false, legacy); if (secrets.ShowDialog(owner) != DialogResult.OK) return null;
        await host.Initialize();
        var body = legacy ? JsonSerializer.Serialize(new { action = "inspect", path = Path.GetFullPath(path), vaultPhrase = secrets.Phrase }) : JsonSerializer.Serialize(new { action = "import", path = Path.GetFullPath(path), phrase = secrets.Phrase, vaultPhrase = secrets.Second });
        using var result = JsonDocument.Parse(await host.Tool("backup-file", body));
        if (MessageBox.Show(owner, "口令与文件已验证。接下来停止此 App 拥有的节点，在独立目录恢复；原资料保留，旧授权隔离。", "确认恢复", MessageBoxButtons.OKCancel, MessageBoxIcon.Warning) != DialogResult.OK) return null;
        return (result.RootElement.GetProperty("activationSourceDirectory").GetString()!, result.RootElement.GetProperty("databaseSha256").GetString()!);
    }
}
