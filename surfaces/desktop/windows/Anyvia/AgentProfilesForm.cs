using System.Text.Json.Nodes;

namespace Anyvia;

internal sealed class AgentProfilesForm : Form
{
    private readonly GatewayHost host;
    private readonly Func<string, Task> apply;
    private readonly ComboBox kinds = new() { DropDownStyle = ComboBoxStyle.DropDownList, Dock = DockStyle.Top };
    private readonly TreeView tree = new() { Dock = DockStyle.Fill, HideSelection = false };
    private readonly TextBox value = new() { Dock = DockStyle.Top };
    private readonly Label detail = SettingsLayout.Note("选择字段以查看完整路径。");
    private JsonNode? document;
    private JsonObject? kind;
    private readonly List<JsonObject> definitions = [];
    private string revision = "";
    private bool busy;
    private sealed record Slot(JsonNode Parent, string Key);
    public AgentProfilesForm(GatewayHost host, Func<string, Task> apply)
    {
        this.host = host; this.apply = apply;
        SettingsLayout.Initialize(this, "Agent 配置", new(900, 780), new(680, 560));
        var header = SettingsLayout.Header("Agent 配置", "选择类型并逐字段编辑。路径和摘要需在本机核验。写入字段仅更新当前表单；验证保存后才重启本 App 拥有的节点。配置不会自动登录或授权。OpenClaw 密钥留空保留。");
        SettingsLayout.Field(header, "配置类型", kinds);
        var actions = SettingsLayout.Actions();
        var structureMenu = new ContextMenuStrip { AccessibleName = "Agent 结构操作" };
        Disposed += (_, _) => structureMenu.Dispose();
        void Button(string label, Action action) {
            void Invoke() { try { action(); } catch (Exception e) { MessageBox.Show(this, e.Message, "Agent 配置"); } }
            if (label == "写入字段") { var button = new BrandButton(label); button.Click += (_, _) => Invoke(); actions.Controls.Add(button); }
            else { var item = new ToolStripMenuItem(label); item.Click += (_, _) => Invoke(); structureMenu.Items.Add(item); }
        }
        Button("写入字段", () => { var slot = tree.SelectedNode?.Tag as Slot ?? throw new Exception("请选择一个字段"); var node = Get(slot); if (node is JsonObject or JsonArray) throw new Exception("请选择具体值"); JsonNode replacement = node is JsonValue scalar && scalar.TryGetValue<int>(out _) ? JsonValue.Create(int.Parse(value.Text))! : node is JsonValue flag && flag.TryGetValue<bool>(out _) ? JsonValue.Create(bool.Parse(value.Text))! : JsonValue.Create(value.Text)!; Set(slot, replacement); Render(); });
        Button("添加数组条目", () => { var selected = tree.SelectedNode?.Tag as Slot; var array = selected is null ? document as JsonArray : Get(selected) as JsonArray; if (array is null) throw new Exception("请选择数组"); JsonNode? template = array.FirstOrDefault()?.DeepClone(); if (ReferenceEquals(array, document)) template ??= kind?["template"]?[0]?.DeepClone(); if (template is null && selected?.Key == "files") template = new JsonObject { ["path"] = "C:\\replace-me", ["sha256"] = "" }; array.Add(template ?? JsonValue.Create("")); Render(); });
        Button("删除数组条目", () => { if (tree.SelectedNode?.Tag is Slot slot && slot.Parent is JsonArray array) { array.RemoveAt(int.Parse(slot.Key)); Render(); } else throw new Exception("请选择数组内的条目"); });
        Button("添加可选配置", () => { JsonObject? target = document as JsonObject; if (document is JsonArray array) { var current = tree.SelectedNode; while (current?.Parent?.Parent is not null) current = current.Parent; if (current?.Tag is Slot slot && slot.Parent == array) target = Get(slot) as JsonObject; } if (target is null || kind?["optional"] is not JsonObject optional) throw new Exception("该类型没有可选配置，或未选择 profile"); foreach (var pair in optional) if (!target.ContainsKey(pair.Key)) target[pair.Key] = pair.Value?.DeepClone(); Render(); });
        Button("移除可选配置", () => { if (tree.SelectedNode?.Tag is not Slot slot || slot.Parent is not JsonObject obj || kind?["optional"] is not JsonObject optional || !optional.ContainsKey(slot.Key)) throw new Exception("请选择可选配置对象（model 或 grok）"); obj.Remove(slot.Key); Render(); });
        Button("按类型模板重建表单", () => { document = kind?["template"]?.DeepClone() ?? throw new Exception("请选择类型"); Render(); });
        Button("添加/移除 Grok 代理", () => { var current = tree.SelectedNode; while (current is not null && (current.Tag is not Slot candidate || candidate.Key != "grok")) current = current.Parent; if (current?.Tag is not Slot slot || Get(slot) is not JsonObject grok || kind?["nestedOptional"]?["grok"]?["proxy"] is not JsonNode template) throw new Exception("请选择 Grok 配置对象或其字段"); if (grok.ContainsKey("proxy")) grok.Remove("proxy"); else grok["proxy"] = template.DeepClone(); Render(); });
        DesktopMenu.Style(structureMenu);
        var structure = new BrandButton("结构操作…"); structure.Click += (_, _) => structureMenu.Show(structure, new Point(0, structure.Height)); actions.Controls.Add(structure);
        var save = new BrandButton("验证、保存并重启", true);
        save.Click += async (_, _) => await Act(async () => { if (MessageBox.Show(this, "保存当前字段并重启此 App 拥有的节点？", "核对 Agent 配置", MessageBoxButtons.OKCancel) != DialogResult.OK) return; var input = new JsonObject { ["action"] = "stage", ["key"] = kind!["key"]!.DeepClone(), ["expectedRevision"] = revision, ["document"] = document!.DeepClone() }; var staged = await host.Tool("agent-profile", input.ToJsonString()); await apply(staged); busy = false; DialogResult = DialogResult.OK; });
        tree.AfterSelect += (_, _) => { var slot = tree.SelectedNode?.Tag as Slot; var node = slot is null ? document : Get(slot); value.UseSystemPasswordChar = slot?.Key is "token" or "bindingKey"; value.Text = node is JsonValue ? node.ToString() : ""; detail.Text = tree.SelectedNode?.FullPath; };
        kinds.SelectedIndexChanged += async (_, _) => await Act(async () => { kind = definitions[kinds.SelectedIndex]; var result = JsonNode.Parse(await host.Tool("agent-profile", new JsonObject { ["action"] = "read", ["key"] = kind["key"]!.DeepClone() }.ToJsonString()))!; revision = result["revision"]!.GetValue<string>(); document = result["document"]!.DeepClone(); Render(); });
        var viewport = SettingsLayout.ScrollBody(out var body);
        var treeViewport = SettingsLayout.Tree(tree); treeViewport.Dock = DockStyle.Top; treeViewport.Height = 220;
        body.Controls.Add(treeViewport);
        var editor = SettingsLayout.Stack(new(0, 16, 0, 0)); editor.Controls.Add(detail); SettingsLayout.Field(editor, "所选字段的值", value); editor.Controls.Add(actions); SettingsLayout.WrapLabels(editor);
        body.Controls.Add(editor);
        void FitTree() { treeViewport.Height = Math.Max((int)(180 * DeviceDpi / 96f), viewport.ClientSize.Height - body.Padding.Vertical - editor.PreferredSize.Height); }
        viewport.ClientSizeChanged += (_, _) => FitTree(); editor.SizeChanged += (_, _) => FitTree();
        SettingsLayout.Mount(this, viewport, header, save, SettingsLayout.Cancel(this));
        Shown += async (_, _) => { await Act(async () => { var data = JsonNode.Parse(await host.Tool("agent-profile", "{\"action\":\"list\"}"))!; foreach (var item in data["kinds"]!.AsArray()) if (item!["available"]!.GetValue<bool>()) { definitions.Add(item.AsObject()); kinds.Items.Add(item["label"]!.GetValue<string>()); } }); if (kinds.Items.Count > 0) kinds.SelectedIndex = 0; };
        FormClosing += (_, e) => { if (busy) e.Cancel = true; };
    }
    private async Task Act(Func<Task> action) { if (busy) return; busy = true; Enabled = false; try { await action(); } catch (Exception e) { MessageBox.Show(this, e.Message, "Agent 配置未完成"); } finally { busy = false; Enabled = true; } }
    private static JsonNode? Get(Slot slot) => slot.Parent is JsonArray array ? array[int.Parse(slot.Key)] : slot.Parent[slot.Key];
    private static void Set(Slot slot, JsonNode node) { if (slot.Parent is JsonArray array) array[int.Parse(slot.Key)] = node; else slot.Parent[slot.Key] = node; }
    private void Render() { tree.Nodes.Clear(); var root = tree.Nodes.Add("Profiles"); void Visit(TreeNode parent, JsonNode? node) { if (node is JsonObject obj) foreach (var pair in obj) { var child = parent.Nodes.Add(pair.Key + (pair.Value is JsonValue ? " = " + (pair.Key is "token" or "bindingKey" ? "•••• / 留空保留" : pair.Value.ToString()) : "")); child.Tag = new Slot(obj, pair.Key); Visit(child, pair.Value); } else if (node is JsonArray array) for (int i = 0; i < array.Count; i++) { var child = parent.Nodes.Add($"[{i}]"); child.Tag = new Slot(array, i.ToString()); Visit(child, array[i]); } } Visit(root, document); tree.ExpandAll(); }
}
