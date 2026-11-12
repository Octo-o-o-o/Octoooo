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
                    var copperColor = ColorTranslator.FromHtml("#B76546");
                    for (int y = 0; y < bitmap.Height; y++) for (int x = 0; x < bitmap.Width; x++) {
                        var pixel = bitmap.GetPixel(x, y);
                        if (pixel.A < 128) continue;
                        pixels++; left = Math.Min(left, x); right = Math.Max(right, x); top = Math.Min(top, y); bottom = Math.Max(bottom, y);
                        if (Math.Abs(pixel.R-primaryColor.R) <= 8 && Math.Abs(pixel.G-primaryColor.G) <= 8 && Math.Abs(pixel.B-primaryColor.B) <= 8) primary++;
                        if (Math.Abs(pixel.R-copperColor.R) <= 8 && Math.Abs(pixel.G-copperColor.G) <= 8 && Math.Abs(pixel.B-copperColor.B) <= 8) copper++;
                    }
                    double fraction = name == "anyvia.ico" && entry.size > 96 ? 0.68 : 0.85;
                    if (bitmap.Width != entry.size || bitmap.GetPixel(0, 0).A != 0 || bitmap.GetPixel(entry.size - 1, entry.size - 1).A != 0 ||
                        pixels >= entry.size * entry.size * 0.45 || Math.Abs((right-left+1.0)-entry.size*fraction)>2 ||
                        Math.Abs((left+right)/2.0-(entry.size-1)/2.0)>1.5 || Math.Abs((top+bottom)/2.0-(entry.size-1)/2.0)>1.5 || primary == 0 || copper == 0)
                        throw new InvalidDataException("Icon is tiled, undersized or invalid: " + name + "/" + entry.size);
                    if (entry.size == 256) bitmap.Save(Path.Combine(output, name + ".png"));
                    checks.Add(new { name = "transparent-icon", resource = name, size = entry.size, markWidth = right - left + 1, passed = true });
                }
            }
            foreach (string name in new[] { "anyvia-app.ico", "anyvia-app-dark.ico" }) {
                using var source = Assembly.GetExecutingAssembly().GetManifestResourceStream("Anyvia.Assets." + name)!;
                using var reader = new BinaryReader(source);
                if (reader.ReadUInt16() != 0 || reader.ReadUInt16() != 1 || reader.ReadUInt16() != 15) throw new InvalidDataException("Missing plated icon sizes");
                var entries = new List<(int size, int bytes, int offset)>();
                int[] sizes = [16,20,24,30,32,36,40,48,60,64,72,80,96,128,256];
                for (int i = 0; i < sizes.Length; i++) {
                    int width = reader.ReadByte(), height = reader.ReadByte(); reader.ReadBytes(2);
                    if (height != width || reader.ReadUInt16() != 1 || reader.ReadUInt16() != 32) throw new InvalidDataException("Plated ICO frame must be square 32-bit RGBA");
                    if ((width == 0 ? 256 : width) != sizes[i]) throw new InvalidDataException("Wrong plated frame size");
                    entries.Add((width == 0 ? 256 : width, reader.ReadInt32(), reader.ReadInt32()));
                }
                foreach (var entry in entries) {
                    source.Position = entry.offset;
                    using var png = new MemoryStream(reader.ReadBytes(entry.bytes));
                    using var bitmap = new Bitmap(png);
                    int pixels = 0, plate = 0, copper = 0;
                    var plateColor = ColorTranslator.FromHtml(name.Contains("dark") ? "#202320" : "#F7F5F0");
                    var copperColor = ColorTranslator.FromHtml("#B76546");
                    for (int y = 0; y < bitmap.Height; y++) for (int x = 0; x < bitmap.Width; x++) {
                        var pixel = bitmap.GetPixel(x, y);
                        if (pixel.A < 128) continue;
                        pixels++;
                        if (Math.Abs(pixel.R-plateColor.R) <= 8 && Math.Abs(pixel.G-plateColor.G) <= 8 && Math.Abs(pixel.B-plateColor.B) <= 8) plate++;
                        if (Math.Abs(pixel.R-copperColor.R) <= 8 && Math.Abs(pixel.G-copperColor.G) <= 8 && Math.Abs(pixel.B-copperColor.B) <= 8) copper++;
                    }
                    bool clearCorner = entry.size >= 20 && bitmap.GetPixel(0, 0).A == 0 && bitmap.GetPixel(entry.size - 1, entry.size - 1).A == 0;
                    bool softCorner = entry.size < 20 && bitmap.GetPixel(0, 0).A < 255 && bitmap.GetPixel(entry.size - 1, entry.size - 1).A < 255;
                    if (bitmap.Width != entry.size || !(clearCorner || softCorner) ||
                        pixels < entry.size * entry.size * 0.75 || plate == 0 || copper == 0)
                        throw new InvalidDataException("Plated icon is missing its plate or mark: " + name + "/" + entry.size);
                    if (entry.size == 256) bitmap.Save(Path.Combine(output, name + ".png"));
                    checks.Add(new { name = "plated-icon", resource = name, size = entry.size, passed = true });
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
                if (scale == 1f) {
                    object Measure() => Descendants(form).OfType<BrandCard>().Select(card => new { width = card.Width, height = card.Height, padding = card.Padding.Vertical,
                        contentHeight = card.Controls[0].Height, lastBottom = card.Controls[0].Controls.Cast<Control>().Where(c => c.Visible).Select(c => c.Bottom + c.Margin.Bottom).DefaultIfEmpty().Max(),
                        rows = ((TableLayoutPanel)card.Controls[0]).GetRowHeights() }).ToArray();
                    var initial = Measure(); form.ShowFull(); while (!form.WhenTransitionSettled.IsCompleted) { Application.DoEvents(); Thread.Sleep(5); }
                    form.ShowCompact(); while (!form.WhenTransitionSettled.IsCompleted) { Application.DoEvents(); Thread.Sleep(5); }
                    File.WriteAllText(Path.Combine(output, "roundtrip-layout.json"), JsonSerializer.Serialize(new { initial, after = Measure() }, new JsonSerializerOptions { WriteIndented = true }));
                }
                float actualScale = form.DeviceDpi / 96f;
                if (Math.Abs(form.ClientSize.Width - 680 * actualScale) > 2 || Math.Abs(form.ClientSize.Height - 760 * actualScale) > 2)
                    throw new InvalidDataException("Initial window size does not follow monitor DPI: " + form.ClientSize + "/" + form.DeviceDpi);
                if (scale == 1f) checks.Add(new { name = "initial-window-dpi-size", dpi = form.DeviceDpi, width = form.ClientSize.Width, height = form.ClientSize.Height, passed = true });
                if (scale != 1f) form.Scale(new SizeF(scale, scale));
                form.ClientSize = new((int)(660 * scale), (int)(650 * scale));
                form.PerformLayout(); Application.DoEvents();
                foreach (var card in Descendants(form).OfType<BrandCard>()) {
                    var content = card.Controls[0];
                    int bottom = content.Controls.Cast<Control>().Where(child => child.Visible).Max(child => child.Bottom + child.Margin.Bottom);
                    if (Math.Abs(card.Height - card.Padding.Vertical - content.Height) > 2 || Math.Abs(content.Height - bottom) > 2)
                        throw new InvalidDataException("Card reserves blank space after its last visible control at layout scale " + scale + ": " + JsonSerializer.Serialize(new {card=card.Height,padding=card.Padding.Vertical,content=content.Height,bottom,rows=(content as TableLayoutPanel)?.GetRowHeights(),children=content.Controls.Cast<Control>().Select(child=>new{child.Text,child.Visible,child.Bounds,child.Margin,child.MinimumSize,preferred=child.GetPreferredSize(new(Math.Max(1,content.ClientSize.Width-child.Margin.Horizontal),0))})}));
                }
                foreach (var option in new[] { form.LoginStartup, form.AutoStartGateway }) {
                    if (option.Height < 44 * scale - 1 || Math.Abs(option.Font.Size - form.Font.Size) > .01 || option.Right > option.Parent!.ClientSize.Width + 1)
                        throw new InvalidDataException("Startup checkbox loses its shared text size, target height or available width");
                }
                if (form.LoginStartup.Parent != form.AutoStartGateway.Parent) throw new InvalidDataException("Startup options do not share a wrapping row");
                var directoryLabel = Descendants(form).Single(control => control.Name == "DataDirectoryLabel");
                var directoryPath = Descendants(form).Single(control => control.Name == "DataDirectoryPath");
                if (directoryLabel.Left != directoryPath.Left || directoryPath.Left != form.LoginStartup.Left || Math.Abs(directoryPath.Font.Size - form.Font.Size) > .01)
                    throw new InvalidDataException("Metadata path and checkbox lose their shared alignment or body font");
                checks.Add(new { name = "content-sized-cards-and-aligned-metadata-checkbox", scale, passed = true });
                if (scale == 1f) File.WriteAllText(Path.Combine(output, "card-layout.json"), JsonSerializer.Serialize(Descendants(form).OfType<BrandCard>().Select(card => new {
                    card = card.Bounds.ToString(), preferred = card.PreferredSize.ToString(), padding = card.Padding.ToString(),
                    children = card.Controls.Cast<Control>().Select(child => new { type = child.GetType().Name, bounds = child.Bounds.ToString(), preferred = child.PreferredSize.ToString(), rows = (child as TableLayoutPanel)?.GetRowHeights(),
                        children = child.Controls.Cast<Control>().Select(nested => new { type = nested.GetType().Name, text = nested.Text, visible = nested.Visible, bounds = nested.Bounds.ToString(), margin = nested.Margin.ToString(), preferred = nested.PreferredSize.ToString() }) })
                }), new JsonSerializerOptions { WriteIndented = true }));
                foreach (var button in new[] { form.StartGateway, form.StopGateway, form.AddDevice, form.RestoreBackup }) {
                    var text = TextRenderer.MeasureText(button.Text, button.Font);
                    if (button.Height < 44 * scale - 1 || text.Width > button.Width - 8 || text.Height > button.Height - 4 ||
                        button.Left < 0 || button.Right > button.Parent!.ClientSize.Width + 1)
                        throw new InvalidDataException("Native action is clipped at layout scale " + scale + ": " + button.Text);
                }
                foreach (var option in new[] { form.ModeSwitch.Compact, form.ModeSwitch.Full }) {
                    var text = TextRenderer.MeasureText(option.Text, option.Font);
                    if (text.Width > option.Width - 8 || text.Height > option.Height - 4 || option.Height < 44 * scale - 1)
                        throw new InvalidDataException("Mode option is clipped at layout scale " + scale + ": " + option.Text);
                }
                if (!form.ModeSwitch.Compact.Checked || form.ModeSwitch.Full.Checked || form.ModeSwitch.Full.Enabled || !form.ModeSwitch.Compact.TabStop || form.ModeSwitch.Full.TabStop)
                    throw new InvalidDataException("Unavailable mode switch lost its selection, availability or tab stop");
                var brandName = Descendants(form).OfType<Label>().Single(label => label.Name == "AppBrandName");
                var optionCenter = form.ModeSwitch.PointToScreen(new(0, form.ModeSwitch.Height / 2));
                var brandCenter = brandName.PointToScreen(new(0, brandName.Height / 2));
                if (Math.Abs(optionCenter.Y - brandCenter.Y) > 1) throw new InvalidDataException("Brand and mode switch are not centered together: " + optionCenter.Y + "/" + brandCenter.Y);
                if (Descendants(form).OfType<Label>().Any(label => label.Text.StartsWith("本机网关 · "))) throw new InvalidDataException("Header duplicates gateway status");
                if (brandName.PointToScreen(Point.Empty).X >= form.ModeSwitch.PointToScreen(Point.Empty).X) throw new InvalidDataException("Brand and mode switch have incorrect order");
                foreach (var label in Descendants(form).OfType<Label>().Where(label => label.Visible && !label.AutoEllipsis)) {
                    if (label.Right > label.Parent!.ClientSize.Width - label.Parent.Padding.Right + 1)
                        throw new InvalidDataException("Native label is clipped at layout scale " + scale + ": " + label.Text);
                }
                foreach (var label in form.Port.Parent!.Controls.OfType<Label>()) {
                    if (Math.Abs(label.Top + label.Height / 2f - form.Port.Top - form.Port.Height / 2f) > 1)
                        throw new InvalidDataException("Native port row is not centered at layout scale " + scale);
                }
                if (scale == 1f && OperatingSystem.IsWindowsVersionAtLeast(10, 0, 22000) && !SystemInformation.HighContrast) {
                    if (!DesktopShell.ConfigureCaption(form, true) || !DesktopShell.ConfigureCaption(form, false)) throw new InvalidDataException("DWM rejected the shared caption palette");
                    checks.Add(new { name = "system-accepts-caption-palette-in-both-activation-states", passed = true });
                }
                var viewport = Descendants(form).OfType<QuietScrollPanel>().Single();
                var surface = viewport.Content;
                if (!surface.VerticalScroll.Visible || surface.ClientSize.Width != viewport.ClientSize.Width || surface.ClientSize.Height != viewport.ClientSize.Height)
                    throw new InvalidDataException("Hidden native rail reserves space or changes the viewport at scale " + scale);
                typeof(Control).GetMethod("OnMouseWheel", BindingFlags.Instance | BindingFlags.NonPublic)!.Invoke(surface, [new HandledMouseEventArgs(MouseButtons.None, 0, 10, 10, -120)]);
                if (surface.AutoScrollPosition.Y >= 0) throw new InvalidDataException("Hidden native rail prevents wheel scrolling");
                form.RestoreBackup.Focus(); surface.ScrollControlIntoView(form.RestoreBackup);
                var action = surface.RectangleToClient(form.RestoreBackup.RectangleToScreen(form.RestoreBackup.ClientRectangle));
                if (action.Top < 0 || action.Bottom > surface.ClientSize.Height) throw new InvalidDataException("Focused bottom action cannot enter the viewport");
                object[] homeKey = [Message.Create(surface.Handle, 0x100, IntPtr.Zero, IntPtr.Zero), Keys.Home];
                if (!Equals(surface.GetType().GetMethod("ProcessCmdKey", BindingFlags.Instance | BindingFlags.NonPublic)!.Invoke(surface, homeKey), true) || surface.AutoScrollPosition.Y != 0)
                    throw new InvalidDataException("Native keyboard cannot return to the top");
                object[] pageKey = [Message.Create(surface.Handle, 0x100, IntPtr.Zero, IntPtr.Zero), Keys.PageDown];
                if (!Equals(surface.GetType().GetMethod("ProcessCmdKey", BindingFlags.Instance | BindingFlags.NonPublic)!.Invoke(surface, pageKey), true) || surface.AutoScrollPosition.Y >= 0)
                    throw new InvalidDataException("Native PageDown cannot scroll without a rail");
                surface.AutoScrollPosition = Point.Empty;
                checks.Add(new { name = "hidden-native-rail-preserves-wheel-keyboard-focus-and-full-width", scale, passed = true });
                using var bitmap = new Bitmap(form.Width, form.Height);
                form.DrawToBitmap(bitmap, new(0, 0, bitmap.Width, bitmap.Height));
                bitmap.Save(Path.Combine(output, "native-layout-" + (int)(scale * 100) + ".png"));
                checks.Add(new { name = "native-scaled-layout", scale, passed = true });
                form.Hide();
            }
            using (var form = new GatewaySetupForm(host.Home, () => false)) {
                form.Show(); form.ModeSwitch.SetAvailability(true, false);
                var mode = form.ModeSwitch;
                Point Anchor() { var position = form.PointToClient(mode.PointToScreen(Point.Empty)); return new(form.ClientSize.Width - position.X - mode.Width, position.Y); }
                var location = Anchor();
                var size = mode.Size; var handle = mode.Handle; bool open = false; int requests = 0;
                form.FullPanelRequested += () => { requests++; if (open) { form.ShowFull(); mode.FocusSelected(); } };
                mode.Full.PerformClick();
                if (requests != 1 || form.PanelExpanded || mode.Full.Checked) throw new InvalidDataException("Selection changed before a full panel actually opened");
                open = true; mode.Full.PerformClick(); Application.DoEvents();
                if (!form.PanelExpanded || !mode.Full.Checked || mode.Compact.Checked || !mode.Full.TabStop || mode.Compact.TabStop || mode.Handle != handle || mode.Size != size || Anchor() != location)
                    throw new InvalidDataException("Shared switch moved, changed instance or lost its selected state after expansion");
                if (mode.AccessibilityObject.Role != AccessibleRole.Grouping || mode.Full.AccessibilityObject.Role != AccessibleRole.RadioButton || !mode.Full.AccessibilityObject.State.HasFlag(AccessibleStates.Checked))
                    throw new InvalidDataException("Mode switch has no mutually exclusive native accessibility state");
                void Key(RadioButton option, Keys key) {
                    object[] arguments = [Message.Create(option.Handle, 0x100, IntPtr.Zero, IntPtr.Zero), key];
                    if (!Equals(option.GetType().GetMethod("ProcessCmdKey", BindingFlags.Instance | BindingFlags.NonPublic)!.Invoke(option, arguments), true)) throw new InvalidDataException("Mode switch did not handle a navigation key");
                }
                Key(mode.Full, Keys.Left); Application.DoEvents();
                if (form.PanelExpanded || !mode.Compact.Checked || !mode.Compact.Focused || mode.Size != size || Anchor() != location)
                    throw new InvalidDataException("Keyboard return moved the shared switch or lost compact focus");
                Key(mode.Compact, Keys.End); Key(mode.Full, Keys.Home);
                if (form.PanelExpanded || !mode.Compact.Checked) throw new InvalidDataException("Mode switch Home/End navigation failed");
                int before = requests; mode.SetAvailability(false, false); mode.Full.PerformClick();
                if (requests != before || mode.Full.Checked) throw new InvalidDataException("Unavailable full mode accepted a request");
                mode.SetAvailability(true, true);
                if (mode.Compact.Enabled || mode.Full.Enabled) throw new InvalidDataException("Busy mode switch accepts competing requests");
                checks.Add(new { name = "shared-mode-switch-fixed-position-state-keyboard-focus-and-accessibility", passed = true });
                form.Hide();
            }
            void PumpUntil(Func<bool> ready, int timeout = 2000) {
                var clock = System.Diagnostics.Stopwatch.StartNew();
                while (!ready()) { Application.DoEvents(); Thread.Sleep(5); if (clock.ElapsedMilliseconds > timeout) throw new TimeoutException("Panel transition did not settle"); }
                Application.DoEvents();
            }
            using (var form = new GatewaySetupForm(host.Home, () => true)) {
                form.Show(); Application.DoEvents();
                var compact = form.Bounds; var handle = form.Handle;
                var compactView = Descendants(form).Single(control => control.Name == "CompactPanelViewport");
                var fullView = Descendants(form).Single(control => control.Name == "FullPanelViewport");
                var compactViewport = compactView.Size; var frames = new List<Rectangle>();
                form.SizeChanged += (_, _) => { if (form.IsTransitioning) frames.Add(form.Bounds); };
                form.ShowFull();
                if (!form.IsTransitioning || form.Bounds != compact || !form.PanelExpanded) throw new InvalidDataException("Expansion jumps before its first frame");
                PumpUntil(() => form.WhenTransitionSettled.IsCompleted);
                var full = form.Bounds; var fullViewport = fullView.Size;
                var layer = Descendants(form).OfType<PanelContentTransition>().Single();
                if (layer.Visible || layer.PaintedBlendFrames < 1) throw new InvalidDataException("Content handoff skips its blended frames or retains the cover");
                checks.Add(new { name = "content-crossfade-draws-intermediate-frames-and-releases-cover", frames = layer.PaintedBlendFrames, duration = PanelContentTransition.DurationMilliseconds, passed = true });
                if (frames.Select(frame => frame.Width).Distinct().Count() < 4 || frames.Any(frame => frame.Width < compact.Width || frame.Width > full.Width) || compactView.Size != compactViewport || form.Handle != handle)
                    throw new InvalidDataException($"Expansion geometry: frames={frames.Count}, widths={string.Join(",", frames.Select(frame => frame.Width))}, compact={compact}, full={full}, viewport={compactViewport}/{compactView.Size}, hwnd={handle}/{form.Handle}");
                checks.Add(new { name = "panel-expansion-has-bounded-intermediate-frames-and-pinned-content", frames = frames.Count, duration = WindowBoundsTransition.DurationMilliseconds, passed = true });
                bool reflowed = false;
                form.SizeChanged += (_, _) => { if (form.IsTransitioning && !form.PanelExpanded && fullView.Size != fullViewport) reflowed = true; };
                form.ShowCompact(); PumpUntil(() => form.WhenTransitionSettled.IsCompleted);
                if (form.Bounds != compact || reflowed || !form.ModeSwitch.Compact.Focused) throw new InvalidDataException("Collapse reflows WebView bounds, loses saved geometry or drops focus");
                checks.Add(new { name = "panel-collapse-keeps-web-viewport-and-restores-focus-and-geometry", passed = true });
                form.ShowFull(); PumpUntil(() => form.Width > compact.Width + 20);
                var intermediate = form.Bounds;
                form.ShowCompact();
                if (form.Bounds != intermediate) throw new InvalidDataException("Reversing a transition jumps to stale bounds");
                PumpUntil(() => form.WhenTransitionSettled.IsCompleted);
                if (form.Bounds != compact || form.PanelExpanded) throw new InvalidDataException("Rapid reversal did not settle in the requested mode");
                if (layer.Visible) throw new InvalidDataException("Reversed mode retains the content cover");
                form.ShowFull(); PumpUntil(() => form.WhenTransitionSettled.IsCompleted);
                if (form.Bounds != full) throw new InvalidDataException("Reversal overwrote saved full bounds with an intermediate frame");
                checks.Add(new { name = "rapid-mode-reversal-continues-from-current-bounds-without-corrupting-saved-sizes", passed = true });
                // Observe the actual painted frame. DoEvents may drain the entire
                // 100ms fade before a polling predicate gets control back.
                bool reversedDuringBlend = false; Exception? reversalError = null;
                PaintEventHandler? reverseOnPaint = null;
                reverseOnPaint = (_, _) => {
                    if (!layer.Visible || layer.PaintedBlendFrames == 0) return;
                    layer.Paint -= reverseOnPaint;
                    layer.BeginInvoke(new Action(() => {
                        try {
                            if (!layer.Visible || !form.IsTransitioning) throw new InvalidDataException("Reversal missed the active content blend");
                            reversedDuringBlend = true; form.ShowFull();
                        } catch (Exception error) { reversalError = error; }
                    }));
                };
                layer.Paint += reverseOnPaint;
                form.ShowCompact(); PumpUntil(() => reversalError is not null || reversedDuringBlend && form.WhenTransitionSettled.IsCompleted);
                layer.Paint -= reverseOnPaint;
                if (reversalError is not null) throw reversalError;
                if (layer.Visible || form.Bounds != full) throw new InvalidDataException("Reversal during content blending retains a frame or changes the saved full size");
                checks.Add(new { name = "rapid-reversal-during-content-blend-releases-superseded-frames", passed = true });
                form.ShowCompact(); form.Hide();
                if (form.IsTransitioning || !form.WhenTransitionSettled.IsCompleted || form.Visible || form.Bounds != compact) throw new InvalidDataException("Hidden window retains an animation, intermediate geometry or reopens itself");
                checks.Add(new { name = "hiding-window-settles-target-geometry-stops-timer-and-resolves-waiters", passed = true });
                form.Show(); form.ShowFull(); PumpUntil(() => form.Width > compact.Width + 20);
                object[] command = [Message.Create(form.Handle, 0x0112, new IntPtr(0xf020), IntPtr.Zero)];
                form.GetType().GetMethod("WndProc", BindingFlags.Instance | BindingFlags.NonPublic)!.Invoke(form, command);
                if (form.IsTransitioning || form.WindowState != FormWindowState.Minimized) throw new InvalidDataException("System minimize retains the custom transition");
                form.RestoreWindow();
                if (form.Bounds != full || !form.PanelExpanded) throw new InvalidDataException("Taskbar restore uses an intermediate animation rectangle");
                checks.Add(new { name = "system-minimize-interruption-restores-the-final-mode-size", passed = true });
            }
            using (var form = new GatewaySetupForm(host.Home, () => false)) {
                form.Show(); var compact = form.Bounds; form.ShowFull();
                if (form.IsTransitioning || !form.WhenTransitionSettled.IsCompleted || form.Bounds == compact) throw new InvalidDataException("Reduced motion still animates the window");
                form.ShowCompact(); if (form.Bounds != compact || form.IsTransitioning) throw new InvalidDataException("Reduced-motion collapse lost original bounds");
                checks.Add(new { name = "reduced-motion-switches-immediately-without-changing-system-preferences", systemAnimationsEnabled = WindowBoundsTransition.SystemMotionAllowed(), passed = true });
            }
            using (var form = new GatewaySetupForm(host.Home, () => false)) {
                form.Show(); form.ShowFull(); float scale = form.DeviceDpi / 96f;
                var header = Descendants(form).Single(control => control.Name == "AppToolbar");
                var status = Descendants(form).OfType<Label>().Single(control => control.Name == "HeaderConnectionStatus");
                var view = Descendants(form).Single(control => control.Name == "FullPanelViewport");
                using var noticePanel = new OwnerPanel(host);
                void Notice(string text) {
                    typeof(OwnerPanel).GetProperty("HeaderConnectionStatus", BindingFlags.Instance | BindingFlags.NonPublic)!.SetValue(noticePanel, text);
                    typeof(GatewaySetupForm).GetMethod("UpdateHeader", BindingFlags.Instance | BindingFlags.NonPublic)!.Invoke(form, [noticePanel]);
                    form.PerformLayout(); Application.DoEvents();
                }
                Notice("连接已断开，正在重试");
                foreach (int width in new[] { 1200, 960, 760 }) {
                    form.ClientSize = new((int)(width * scale), (int)(720 * scale)); form.PerformLayout(); Application.DoEvents();
                    var mode = form.ModeSwitch.RectangleToScreen(form.ModeSwitch.ClientRectangle);
                    foreach (var control in new Control[] {status, form.HeaderSearch}) {
                        var box = control.RectangleToScreen(control.ClientRectangle);
                        if (Math.Abs(box.Top + box.Height / 2f - mode.Top - mode.Height / 2f) > 1 || box.Right > mode.Left - 8 * scale || box.Left < header.PointToScreen(Point.Empty).X)
                            throw new InvalidDataException("Native status, search and mode switch do not share one aligned header at width " + width);
                    }
                    if (header.RectangleToScreen(header.ClientRectangle).Bottom != view.PointToScreen(Point.Empty).Y)
                        throw new InvalidDataException("A spare row separates the toolbar from the content viewport");
                    if (form.HeaderSearch.ShortcutHint is not null) throw new InvalidDataException("Search command retains a visible shortcut badge");
                }
                checks.Add(new { name = "single-header-exception-search-mode-centers-without-shortcut-badge", widths = new[] {1200,960,760}, passed = true });
                Notice("已连接");
                var tools = Descendants(form).Single(control => control.Name == "FullPanelTools");
                if (status.Visible || tools.Width > form.HeaderSearch.Width + 2) throw new InvalidDataException("Healthy connection reserves a status label or empty slot");
                Notice("");
                if (status.Visible) throw new InvalidDataException("Empty connection status remains visible");
                checks.Add(new { name = "header-only-shows-connection-exceptions-without-reserved-space", passed = true });
                form.ShowCompact();
                if (form.HeaderSearch.Visible || status.Visible) throw new InvalidDataException("Compact header retains full-panel-only commands");
                checks.Add(new { name = "compact-mode-hides-full-panel-tools-without-extra-row", passed = true });
            }
            using (var form = new GatewaySetupForm(@"C:\Users\PUBLIC\AppData\Local\Anyvia", () => false)) {
                form.Show(); form.RefreshState(host, false); float scale = form.DeviceDpi / 96f;
                var path = Descendants(form).Single(control => control.Name == "DataDirectoryPath");
                foreach (int width in new[] { 560, 1200, 680, 560, 680 }) {
                    form.ClientSize = new((int)(width * scale), (int)(650 * scale));
                    foreach (string text in new[] { @"C:\PUBLIC\" + new string('x', 180), @"C:\Users\PUBLIC\AppData\Local\Anyvia" }) {
                        path.Text = text; form.PerformLayout(); Application.DoEvents();
                        var viewport = Descendants(form).OfType<QuietScrollPanel>().Single(); viewport.Content.ScrollControlIntoView(form.LoginStartup);
                        var row = form.LoginStartup.Parent!; var content = row.Parent!; var card = (BrandCard)content.Parent!;
                        if (Math.Abs(card.Height - content.Top - row.Bottom - card.Padding.Bottom) > 2)
                            throw new InvalidDataException($"Metadata card keeps a stale height after path wrapping, scroll or width changes: width={width}, text={text.Length}, card={card.Bounds}, content={content.Bounds}, startupRow={row.Bounds}, padding={card.Padding}, rows={string.Join(',', ((TableLayoutPanel)content).GetRowHeights())}");
                    }
                }
                checks.Add(new { name = "metadata-card-remeasures-long-short-paths-and-scrolled-window-resizes", passed = true });
            }
            bool motionEnabled = true;
            using (var form = new GatewaySetupForm(host.Home, () => motionEnabled)) {
                form.Show(); var layer = Descendants(form).OfType<PanelContentTransition>().Single();
                bool changedDuringBlend = false;
                PaintEventHandler? disableMotionOnPaint = null;
                disableMotionOnPaint = (_, _) => {
                    if (!layer.Visible || layer.PaintedBlendFrames == 0) return;
                    layer.Paint -= disableMotionOnPaint;
                    changedDuringBlend = true; motionEnabled = false;
                };
                layer.Paint += disableMotionOnPaint;
                form.ShowFull(); PumpUntil(() => changedDuringBlend && form.WhenTransitionSettled.IsCompleted);
                layer.Paint -= disableMotionOnPaint;
                if (layer.Visible || form.IsTransitioning) throw new InvalidDataException("Changing the animation preference retains the content fade");
                checks.Add(new { name = "animation-preference-change-during-content-blend-settles-immediately", passed = true });
            }
            using var panel = new OwnerPanel(host);
            if (panel.Controls.OfType<Microsoft.Web.WebView2.WinForms.WebView2>().Count() != 1 || panel.Controls.OfType<FlowLayoutPanel>().Any()) throw new InvalidDataException("Full panel retains a test toolbar");
            checks.Add(new { name = "full-panel-has-no-test-toolbar", passed = true });
            using var focusedPanel = new OwnerPanel(host, true);
            if (focusedPanel.Controls.OfType<Microsoft.Web.WebView2.WinForms.WebView2>().Count() != 1 || focusedPanel.Controls.OfType<FlowLayoutPanel>().Any()) throw new InvalidDataException("Focused panel retains a second native toolbar");
            checks.Add(new { name = "focused-panel-has-one-header-surface", passed = true });
            using var menu = new DesktopMenu();
            menu.RefreshState(host, false, false, false);
            if (menu.Full.Enabled || menu.Current.Enabled || menu.StopGateway.Enabled || !menu.StartGateway.Enabled || !menu.Compact.Checked) throw new InvalidDataException("Stopped menu exposes unavailable actions");
            menu.RefreshState(host, true, false, false);
            if (menu.StartGateway.Enabled || !menu.Quit.Enabled || menu.HotKey.Enabled) throw new InvalidDataException("Busy menu must permit a queued exit without exposing conflicting actions");
            menu.RefreshState(host, true, false, false, true);
            if (menu.Quit.Enabled || menu.OpenWindow.Enabled || menu.Compact.Enabled) throw new InvalidDataException("A pending exit exposes window or repeated exit actions");
            checks.Add(new { name = "tray-menu-stopped-and-busy-states", passed = true });
            using var menuWindow = new GatewaySetupForm(host.Home);
            menuWindow.Show(); menu.RefreshState(host, false, false, false);
            menu.Show(menuWindow, new Point(24, 24)); Application.DoEvents();
            using (var bitmap = new Bitmap(menu.Width, menu.Height)) { menu.DrawToBitmap(bitmap, new(0, 0, bitmap.Width, bitmap.Height)); bitmap.Save(Path.Combine(output, "tray-menu.png")); }
            foreach (ToolStripItem item in menu.Items) if (item is ToolStripMenuItem && (item.Bounds.Right > menu.ClientSize.Width + 2 || item.Bounds.Bottom > menu.ClientSize.Height + 2)) throw new InvalidDataException("Tray menu item is clipped: " + item.Text + "; item=" + item.Bounds + "; menu=" + menu.ClientRectangle);
            menu.Close(); menuWindow.Hide();
            checks.Add(new { name = "tray-menu-native-layout", passed = true });
        } catch (Exception error) { checks.Add(new { name = "appearance-check-failed", passed = false, error = error.ToString() }); Environment.ExitCode = 1; }
        File.WriteAllText(Path.Combine(output, "appearance-results.json"), JsonSerializer.Serialize(new { mode = "synthetic native rendering; scaled layouts are not physical monitor DPI changes", checks }, new JsonSerializerOptions { WriteIndented = true }));
    }

    private static IEnumerable<Control> Descendants(Control root)
    {
        foreach (Control child in root.Controls) {
            yield return child;
            foreach (var descendant in Descendants(child)) yield return descendant;
        }
    }
}
