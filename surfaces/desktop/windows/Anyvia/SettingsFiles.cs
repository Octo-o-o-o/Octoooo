using System.Text.Json;
namespace Anyvia;

internal static class SettingsFiles
{
    private sealed class Selection : Form
    {
        private readonly CheckedListBox fields = new() { Dock = DockStyle.Fill, CheckOnClick = true };
        private readonly TextBox phrase = new() { UseSystemPasswordChar = true, Width = 450, MaxLength = 1024 };
        private readonly TextBox confirmation = new() { UseSystemPasswordChar = true, Width = 450, MaxLength = 1024 };
        private readonly CheckBox replace = new() { Text = "replace：覆盖选中且包内存在的参数（否则 merge 保留目标已有值）", AutoSize = true };
        private readonly List<(string Key, bool Secret)> entries = new();
        public string Phrase => phrase.Text;
        public string Confirmation => confirmation.Text;
        public string Mode => replace.Checked ? "replace" : "merge";
        public string[] Keys => fields.CheckedIndices.Cast<int>().Select(i => entries[i].Key).ToArray();
        public string[] Credentials => fields.CheckedIndices.Cast<int>().Where(i => entries[i].Secret).Select(i => entries[i].Key).ToArray();
        public Selection(JsonElement[] values, bool export)
        {
            Text = export ? "选择备份参数" : "选择恢复参数"; ClientSize = new(760, 550); StartPosition = FormStartPosition.CenterParent;
            var top = new FlowLayoutPanel { Dock = DockStyle.Top, AutoSize = true, FlowDirection = FlowDirection.TopDown, Padding = new(12) };
            top.Controls.Add(new Label { AutoSize = true, MaximumSize = new(710,0), Text = export ? "配置包与资料快照分别保存。默认不选密钥；勾选密钥会把它包含在加密文件内。机器路径与执行命令仅供目标机参考。" : "默认不恢复密钥。主动勾选密钥表示重新绑定给包内同一 API 地址/应用身份；有效性仍需连接测试。登录、设备配对、终端批准不恢复。机器专属项请在节点参数中重新配置。" });
            top.Controls.Add(new Label { Text = "配置包口令（至少12字符）", AutoSize = true }); top.Controls.Add(phrase);
            if(export) { top.Controls.Add(new Label {Text = "再次输入口令", AutoSize = true}); top.Controls.Add(confirmation); } else top.Controls.Add(replace);
            foreach(var value in values) {
                bool secret = export ? value.GetProperty("type").GetString() == "secret" : value.GetProperty("secret").GetBoolean();
                bool portable = value.GetProperty("portable").GetBoolean();
                if(export && !value.GetProperty("configured").GetBoolean())continue;
                if(!export && !portable && !secret)continue;
                string key=value.GetProperty("key").GetString()!;
                entries.Add((key,secret));fields.Items.Add(value.GetProperty("label").GetString() + (secret ? " [密钥：单独选择]" : portable ? "" : " [仅参考，不自动应用]"),portable&&!secret);
            }
            var ok=new Button{Text=export?"加密并保存":"预览所选恢复",Dock=DockStyle.Bottom,Height=40};
            ok.Click+=(_,_)=>{if(Keys.Length==0||phrase.Text.Length<12||export&&phrase.Text!=confirmation.Text){MessageBox.Show(this,"请选择参数，并核对口令。");return;}DialogResult=DialogResult.OK;};
            Controls.Add(fields);Controls.Add(top);Controls.Add(ok);AcceptButton=ok;
        }
        protected override void Dispose(bool disposing){if(disposing){phrase.Clear();confirmation.Clear();}base.Dispose(disposing);}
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
        using var unlock=new Form{Text="解锁配置包",ClientSize=new(480,120),StartPosition=FormStartPosition.CenterParent};
        using var phrase=new TextBox{UseSystemPasswordChar=true,MaxLength=1024,Dock=DockStyle.Top};using var ok=new Button{Text="查看包内参数",Dock=DockStyle.Bottom,DialogResult=DialogResult.OK};unlock.Controls.Add(phrase);unlock.Controls.Add(ok);unlock.AcceptButton=ok;if(unlock.ShowDialog(owner)!=DialogResult.OK)return null;
        using var initial=JsonDocument.Parse(await host.Tool("settings-transfer",JsonSerializer.Serialize(new{action="preview",path=path.FileName,phrase=phrase.Text})));
        using var selection=new Selection(initial.RootElement.GetProperty("fields").EnumerateArray().ToArray(),false);if(selection.ShowDialog(owner)!=DialogResult.OK)return null;
        using var preview=JsonDocument.Parse(await host.Tool("settings-transfer",JsonSerializer.Serialize(new{action="preview",path=path.FileName,phrase=selection.Phrase,keys=selection.Keys,mode=selection.Mode,confirmedCredentials=selection.Credentials})));
        var result=preview.RootElement;
        if(result.GetProperty("changes").GetArrayLength()==0){MessageBox.Show(owner,"没有可应用的变更。merge 保留已有值，机器专属项需在本机重新配置。");return null;}
        string changes=string.Join("\n",result.GetProperty("changes").EnumerateArray().Select(c=>$"{c.GetProperty("label")}: {c.GetProperty("before")} → {c.GetProperty("after")}"));
        if(MessageBox.Show(owner,changes+"\n\n确认应用并重启本 App 拥有的节点？","确认配置恢复",MessageBoxButtons.OKCancel)!=DialogResult.OK)return null;
        return JsonSerializer.Serialize(new{action="apply",path=path.FileName,phrase=selection.Phrase,keys=selection.Keys,mode=selection.Mode,confirmedCredentials=selection.Credentials,expectedRevision=result.GetProperty("revision").GetString(),archiveSha256=result.GetProperty("archiveSha256").GetString()});
    }
}
