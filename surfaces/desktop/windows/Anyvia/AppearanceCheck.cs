using System.Reflection;
using System.Text.Json;

namespace Anyvia;

// Explicit synthetic rendering check, separate from the normal user flow.
internal static class AppearanceCheck
{
    public static void Run(string output)
    {
        Directory.CreateDirectory(output);
        var checks = new List<object>();
        try {
            foreach (string name in new[] { "anyvia.ico", "anyvia-tray-light.ico", "anyvia-tray-dark.ico" }) {
                using var source = Assembly.GetExecutingAssembly().GetManifestResourceStream("Anyvia.Assets." + name)!;
                using var reader = new BinaryReader(source);
                if (reader.ReadUInt16() != 0 || reader.ReadUInt16() != 1 || reader.ReadUInt16() != 15) throw new InvalidDataException("Missing icon sizes");
                var entries = new List<(int size, int bytes, int offset)>();
                int[] sizes = [16,20,24,30,32,36,40,48,60,64,72,80,96,128,256];
                for (int i = 0; i < sizes.Length; i++) {
                    int width = reader.ReadByte(), height = reader.ReadByte(); reader.ReadBytes(2);
                    if (height != width || reader.ReadUInt16() != 1 || reader.ReadUInt16() != 32) throw new InvalidDataException("ICO frame must be square 32-bit RGBA");
                    if ((width == 0 ? 256 : width) != sizes[i]) throw new InvalidDataException("Wrong native frame size");
                    entries.Add((width == 0 ? 256 : width, reader.ReadInt32(), reader.ReadInt32()));
                }
                foreach (var entry in entries) {
                    source.Position = entry.offset;
                    using var png = new MemoryStream(reader.ReadBytes(entry.bytes));
                    using var bitmap = new Bitmap(png);
                    int pixels = 0, left = bitmap.Width, right = -1, top = bitmap.Height, bottom = -1, primary = 0, copper = 0;
                    var primaryColor = ColorTranslator.FromHtml(name.Contains("dark") ? "#F7F5F0" : "#202320");
                    var copperColor = ColorTranslator.FromHtml(name.Contains("dark") ? "#D99270" : "#B76546");
                    for (int y = 0; y < bitmap.Height; y++) for (int x = 0; x < bitmap.Width; x++) {
                        var pixel = bitmap.GetPixel(x, y);
                        if (pixel.A < 128) continue;
                        pixels++; left = Math.Min(left, x); right = Math.Max(right, x); top = Math.Min(top, y); bottom = Math.Max(bottom, y);
                        if (Math.Abs(pixel.R-primaryColor.R) <= 8 && Math.Abs(pixel.G-primaryColor.G) <= 8 && Math.Abs(pixel.B-primaryColor.B) <= 8) primary++;
                        if (Math.Abs(pixel.R-copperColor.R) <= 8 && Math.Abs(pixel.G-copperColor.G) <= 8 && Math.Abs(pixel.B-copperColor.B) <= 8) copper++;
                    }
                    double fraction = name == "anyvia.ico" ? 0.80 : 0.92;
                    if (bitmap.Width != entry.size || bitmap.GetPixel(0, 0).A != 0 || bitmap.GetPixel(entry.size - 1, entry.size - 1).A != 0 ||
                        pixels >= entry.size * entry.size * 0.45 || Math.Abs((right-left+1.0)-entry.size*fraction)>2 ||
                        Math.Abs((left+right)/2.0-(entry.size-1)/2.0)>1.5 || Math.Abs((top+bottom)/2.0-(entry.size-1)/2.0)>1.5 || primary == 0 || copper == 0)
                        throw new InvalidDataException("Icon is tiled, undersized or invalid: " + name + "/" + entry.size);
                    if (entry.size == 256) bitmap.Save(Path.Combine(output, name + ".png"));
                    checks.Add(new { name = "transparent-icon", resource = name, size = entry.size, markWidth = right - left + 1, passed = true });
                }
            }
            using var tray = DesktopStyle.CreateTrayIcon();
            if (tray.Width != DesktopShell.TrayIconSize) throw new InvalidDataException("Tray icon uses the wrong taskbar metric");
            checks.Add(new { name = "tray-system-metric", size = tray.Width, passed = true });
            DesktopShell.CheckShortcutRoundTrip(output);
            checks.Add(new { name = "shortcut-preserves-target-arguments-working-directory-and-ignores-other-apps", passed = true });
            using var host = new GatewayHost(Path.Combine(output, "synthetic-home"));
            foreach (float scale in new[] { 1f, 1.25f, 1.5f, 2f }) {
                using var form = new GatewaySetupForm(host.Home);
                form.Show(); form.RefreshState(host, false);
                float actualScale = form.DeviceDpi / 96f;
                if (Math.Abs(form.ClientSize.Width - 780 * actualScale) > 2 || Math.Abs(form.ClientSize.Height - 820 * actualScale) > 2)
                    throw new InvalidDataException("Initial window size does not follow monitor DPI: " + form.ClientSize + "/" + form.DeviceDpi);
                if (scale == 1f) checks.Add(new { name = "initial-window-dpi-size", dpi = form.DeviceDpi, width = form.ClientSize.Width, height = form.ClientSize.Height, passed = true });
                if (scale != 1f) form.Scale(new SizeF(scale, scale));
                form.ClientSize = new((int)(660 * scale), (int)(650 * scale));
                form.PerformLayout(); Application.DoEvents();
                foreach (var button in new[] { form.StartGateway, form.StopGateway, form.OpenPanel, form.RestoreBackup }) {
                    var text = TextRenderer.MeasureText(button.Text, button.Font);
                    if (button.Height < 44 * scale - 1 || text.Width > button.Width - 8 || text.Height > button.Height - 4 ||
                        button.Left < 0 || button.Right > button.Parent!.ClientSize.Width + 1)
                        throw new InvalidDataException("Native action is clipped at layout scale " + scale + ": " + button.Text);
                }
                using var bitmap = new Bitmap(form.Width, form.Height);
                form.DrawToBitmap(bitmap, new(0, 0, bitmap.Width, bitmap.Height));
                bitmap.Save(Path.Combine(output, "native-layout-" + (int)(scale * 100) + ".png"));
                checks.Add(new { name = "native-scaled-layout", scale, passed = true });
                form.Hide();
            }
            using var panel = new OwnerPanel(host);
            if (panel.Controls.Count != 1) throw new InvalidDataException("Full panel retains a test toolbar");
            checks.Add(new { name = "full-panel-has-no-test-toolbar", passed = true });
        } catch (Exception error) { checks.Add(new { name = "appearance-check-failed", passed = false, error = error.ToString() }); Environment.ExitCode = 1; }
        File.WriteAllText(Path.Combine(output, "appearance-results.json"), JsonSerializer.Serialize(new { mode = "synthetic native rendering; scaled layouts are not physical monitor DPI changes", checks }, new JsonSerializerOptions { WriteIndented = true }));
    }
}
