using System.Reflection;
using System.Text.Json;

namespace Anyvia;

// Explicit fixture command; never reads or edits an existing user's home.
internal static class SettingsAppearanceCheck
{
    public static void Run(string home, string output)
    {
        Directory.CreateDirectory(output);
        var results = new List<object>();
        using var host = new GatewayHost(home);
        string lastTool = "none";
        host.ToolDiagnostic += (command, _, _, _) => lastTool = command;
        using var fixture = new Form { Text = "Anyvia · 设置界面合成验收", ShowInTaskbar = false, ClientSize = new(500, 160) };
        static void Require(bool condition, string message) { if (!condition) throw new InvalidOperationException(message); }
        async Task Wait(Func<bool> ready) { for (int i = 0; i < 100; i++) { if (ready()) return; await Task.Delay(100); } throw new TimeoutException("Settings fixture did not finish loading"); }
        void Record(string name, object? details = null) { results.Add(new { name, passed = true, details }); File.WriteAllText(Path.Combine(output, "progress.json"), JsonSerializer.Serialize(results)); }
        void Validate(Form form, string name)
        {
            form.PerformLayout(); Application.DoEvents();
            float scale = form.DeviceDpi / 96f;
            Require(form.Font.FontFamily.Name == DesktopStyle.UiFont.FontFamily.Name && Math.Abs(form.Font.Size - DesktopStyle.BodySize) < .01, name + ": default font differs");
            Require(form.BackColor == DesktopStyle.Paper && !form.ShowInTaskbar && form.Icon is not null && form.CancelButton is not null, name + ": shared dialog shell missing");
            Require(DesktopShell.ConfigureCaption(form), name + ": DWM rejected caption colors");
            foreach (var control in SettingsLayout.Descendants(form).Where(control => control.Visible && control is Label or Button or CheckBox or TextBoxBase or ComboBox or TreeView or DataGridView)) {
                Require(new[] { DesktopStyle.CaptionSize, DesktopStyle.BodySize, DesktopStyle.TitleSize }.Any(size => Math.Abs(control.Font.Size - size) < .01), name + ": undocumented text size: " + control.GetType().Name + "/" + control.Font.Size);
                Require(control.Font.Style is FontStyle.Regular or FontStyle.Bold, name + ": undocumented font weight");
            }
            foreach (var button in SettingsLayout.Descendants(form).OfType<BrandButton>().Where(button => button.Visible)) {
                Require(button.Height >= 44 * scale - 2, name + ": button target too short: " + button.Text);
                Require(button.Right <= button.Parent!.ClientSize.Width - button.Parent.Padding.Right + 2, name + ": action clipped horizontally: " + button.Text);
                Require(TextRenderer.MeasureText(button.Text, button.Font).Width <= button.Width - 6, name + ": action text clipped: " + button.Text);
            }
            foreach (var label in SettingsLayout.Descendants(form).OfType<Label>().Where(label => label.Visible && label.AutoSize && label.Text.Length > 0)) {
                Require(label.Right <= label.Parent!.ClientSize.Width - label.Parent.Padding.Right + 2, name + ": description clipped: " + label.Text);
            }
            foreach (var grid in SettingsLayout.Descendants(form).OfType<DataGridView>().Where(grid => grid.Visible)) {
                int smallest = grid.Rows.Cast<DataGridViewRow>().Where(row => row.Visible).Select(row => row.Height).DefaultIfEmpty((int)(44 * scale)).Min();
                Require(grid.ColumnHeadersHeight >= 44 * scale - 2 && smallest >= 44 * scale - 2, name + ": table density lost DPI scaling: " + grid.ColumnHeadersHeight + "/" + smallest);
            }
            foreach (var tree in SettingsLayout.Descendants(form).OfType<TreeView>().Where(tree => tree.Visible)) Require(tree.ItemHeight >= 32 * scale - 2, name + ": outline density lost DPI scaling: " + tree.ItemHeight);
            foreach (var viewport in SettingsLayout.Descendants(form).OfType<QuietViewport>().Where(viewport => viewport.Visible)) {
                Require(viewport.Width > 20 && viewport.Height > 16, name + ": scrolling region collapsed");
                foreach (var bar in viewport.Surface.Controls.OfType<ScrollBar>().Where(bar => bar.Visible)) {
                    var bounds = viewport.RectangleToClient(bar.RectangleToScreen(bar.ClientRectangle));
                    Require(bar is VScrollBar ? bounds.Left >= viewport.ClientSize.Width - 1 : bounds.Top >= viewport.ClientSize.Height - 1, name + ": internal native rail is not clipped");
                }
                int nativeRail = viewport.Surface.Width - viewport.Surface.ClientSize.Width;
                if (nativeRail > 0) Require(viewport.Surface.ClientSize.Width >= viewport.ClientSize.Width, name + ": native rail reserves content width");
            }
            Record(name, new { dpi = form.DeviceDpi, width = form.ClientSize.Width, height = form.ClientSize.Height });
        }
        async Task Inspect(Form form, string name, Func<bool>? ready = null)
        {
            form.Show(fixture); await Task.Delay(150); if (ready is not null) await Wait(ready);
            Validate(form, name + "-default");
            var original = form.Size; form.Size = form.MinimumSize; await Task.Delay(100); Validate(form, name + "-minimum");
            form.Size = original;
        }
        fixture.Shown += async (_, _) => {
            int exit = 0;
            try {
                Require(!Directory.Exists(home), "Settings checks require a NEW synthetic home");
                await host.Initialize();
                using var settings = JsonDocument.Parse(await host.Tool("settings-read"));
                var values = settings.RootElement.GetProperty("settings").EnumerateArray().ToArray();
                Require(values.Length == 65, "Final settings registry is incomplete"); Record("integrated-runtime-has-65-settings");
                string unicodeModel = "公开合成·模型";
                using (var preview = JsonDocument.Parse(await host.Tool("settings-preview", "{\"expectedRevision\":\"" + settings.RootElement.GetProperty("revision").GetString() + "\",\"updates\":{\"OCTO_ASSISTANT_LLM_MODEL\":\"" + unicodeModel + "\"}}"))) {
                    Require(preview.RootElement.GetProperty("changes").EnumerateArray().Single().GetProperty("after").GetString() == unicodeModel, "Native JSON pipe does not preserve UTF-8 input and output");
                    Record("native-cli-json-keeps-unicode-settings-lossless");
                }
                using (var form = new NodeSettingsForm(host, settings.RootElement, _ => throw new InvalidOperationException("Fixture must not apply user settings"))) {
                    await Inspect(form, "node-settings");
                    var grid = SettingsLayout.Descendants(form).OfType<DataGridView>().Single();
                    using (var bitmap=new Bitmap(grid.Width,grid.Height)) {
                        grid.DrawToBitmap(bitmap,new(Point.Empty,bitmap.Size));
                        foreach(int row in new[]{0,2}) {
                            var cell=grid.GetCellDisplayRectangle(grid.Columns["reset"]!.Index,row,false);int glyph=(int)(20*grid.DeviceDpi/96f);
                            var edge=bitmap.GetPixel(cell.Left+cell.Width/2,cell.Top+(cell.Height-glyph)/2);
                            Require(Math.Abs(edge.R-DesktopStyle.Panel.R)+Math.Abs(edge.G-DesktopStyle.Panel.G)+Math.Abs(edge.B-DesktopStyle.Panel.B)>30,"Checkbox top edge is clipped in a compact table row");
                        }
                        bitmap.Save(Path.Combine(output,"node-settings-grid.png"));
                        Record("compact-and-wrapped-table-rows-paint-complete-checkbox-outlines");
                    }
                    var search = SettingsLayout.Descendants(form).OfType<TextBox>().Single(box => box.AccessibleName == "筛选参数");
                    grid.CurrentCell = grid.Rows[0].Cells[0]; search.Focus(); Application.DoEvents();
                    Require(grid.DefaultCellStyle.SelectionBackColor == DesktopStyle.Panel, "Inactive table leaves an isolated selection background");
                    Require(grid.ColumnHeadersDefaultCellStyle.SelectionBackColor == DesktopStyle.Soft, "Selected header leaks system highlight colors");
                    grid.Focus(); Application.DoEvents();
                    Require(grid.SelectionMode == DataGridViewSelectionMode.FullRowSelect && grid.SelectedRows.Count == 1 && grid.SelectedCells.Count == grid.Columns.Count && grid.DefaultCellStyle.SelectionBackColor == DesktopStyle.Selection, $"Focused table selection is not a coherent row: rows={grid.SelectedRows.Count}, cells={grid.SelectedCells.Count}, fill={grid.DefaultCellStyle.SelectionBackColor}");
                    grid.CurrentCell = grid.Rows[2].Cells["value"];
                    Require(grid.BeginEdit(false) && grid.EditingControl is TextBox, "Table row selection blocks editing a value");
                    grid.EditingControl!.Focus(); Application.DoEvents();
                    Require(grid.DefaultCellStyle.SelectionBackColor == DesktopStyle.Selection, "Editing a value drops the focused row palette"); grid.EndEdit();
                    search.Focus(); Application.DoEvents();
                    Require(grid.DefaultCellStyle.SelectionBackColor == DesktopStyle.Panel, "Table selection does not clear its fill after focus leaves");
                    Record("table-background-follows-row-selection-and-focus");
                    grid.FirstDisplayedScrollingRowIndex = grid.Rows.Count - 1;
                    Require(grid.FirstDisplayedScrollingRowIndex > 0, "Grid cannot reach final parameter");
                    search.Text = "Tailscale";
                    Require(grid.Rows.Cast<DataGridViewRow>().Count(row => row.Visible) == 2, "Parameter filtering omits Tailscale fields");
                    search.Clear(); Record("parameter-grid-retains-scroll-and-filtering"); form.Close();
                }
                using (var form = new AgentProfilesForm(host, _ => throw new InvalidOperationException("Fixture must not save Agent settings"))) {
                    var kinds = SettingsLayout.Descendants(form).OfType<ComboBox>().Single();
                    await Inspect(form, "agent-profiles", () => form.Enabled && kinds.Items.Count > 0);
                    var tree = SettingsLayout.Descendants(form).OfType<TreeView>().Single();
                    for (int i = 0; i < kinds.Items.Count; i++) { kinds.SelectedIndex = i; await Wait(() => form.Enabled); Require(tree.Nodes.Count == 1, "Profile type did not render"); }
                    Record("all-agent-profile-kinds-render", new { kinds = kinds.Items.Count }); form.Close();
                }
                using (var form = new BackupScheduleForm(host)) { await Inspect(form, "backup-schedule", () => form.Enabled && !SettingsLayout.Descendants(form).OfType<Label>().Any(label => label.Text == "正在读取备份策略…")); form.Close(); }
                using (var form = new TailscaleSettingsForm(host)) { await Inspect(form, "tailscale", () => !SettingsLayout.Descendants(form).OfType<Label>().Any(label => label.Text == "正在读取本机 Tailscale 状态…")); form.Close(); }
                foreach (var item in new[] { (true, false, "backup-export"), (false, false, "backup-restore"), (false, true, "legacy-restore") }) {
                    using var form = new BackupFiles.Secrets(item.Item1, item.Item2); await Inspect(form, item.Item3);
                    Require(SettingsLayout.Descendants(form).OfType<TextBox>().All(box => box.UseSystemPasswordChar), "Backup secret input is visible"); form.Close();
                }
                using (var form = new SettingsFiles.Unlock()) {
                    await Inspect(form, "settings-unlock"); var box = SettingsLayout.Descendants(form).OfType<TextBox>().Single();
                    box.Text = "PUBLIC synthetic configuration password";
                    Require(box.UseSystemPasswordChar && ((Button)form.AcceptButton!).Enabled, "Unlock does not mask/accept a valid phrase"); form.Close();
                }
                // Public fixture values make the long selection list measurable.
                using var fields = JsonDocument.Parse(JsonSerializer.Serialize(values.Select(value => new { key = value.GetProperty("key").GetString(), label = value.GetProperty("label").GetString(), type = value.GetProperty("type").GetString(), portable = value.GetProperty("portable").GetBoolean(), configured = true, secret = value.GetProperty("type").GetString() == "secret" })));
                foreach (bool export in new[] { true, false }) {
                    using var form = new SettingsFiles.Selection(fields.RootElement.EnumerateArray().ToArray(), export, export ? null : "PUBLIC synthetic configuration password");
                    await Inspect(form, export ? "selected-settings-export" : "selected-settings-restore");
                    Require(form.Credentials.Length == 0, "Credentials are selected by default");
                    if (!export) Require(!SettingsLayout.Descendants(form).OfType<TextBox>().Any(box => box.UseSystemPasswordChar && box.Visible), "Import asks for the archive password again");
                    var viewport = SettingsLayout.Descendants(form).OfType<QuietScrollPanel>().Single();
                    viewport.Content.AutoScrollPosition = new(0, int.MaxValue); Require(viewport.Content.AutoScrollPosition.Y < 0, "Selection list cannot scroll"); form.Close();
                }
                Record("secret-defaults-and-single-unlock-preserved");
            } catch (Exception error) { exit = 1; results.Add(new { name = "settings-check-failed", passed = false, lastTool, error = error.ToString() }); }
            finally {
                File.WriteAllText(Path.Combine(output, "settings-results.json"), JsonSerializer.Serialize(new { exitCode = exit, mode = "explicit synthetic private home; real native controls and packaged CLI; no Tailscale changes or user settings applied", results }, new JsonSerializerOptions { WriteIndented = true }));
                Environment.ExitCode = exit; fixture.Close();
            }
        };
        Application.Run(fixture);
    }
}
