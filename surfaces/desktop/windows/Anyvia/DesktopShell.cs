using System.Reflection;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Security.Cryptography;
using System.Text;

namespace Anyvia;

internal static class DesktopShell
{
    public const string AppId = "Anyvia.Desktop";
    public static string Executable => Path.Combine(AppContext.BaseDirectory, "Anyvia.exe");
    internal static string Uninstaller => Path.Combine(AppContext.BaseDirectory, "unins000.exe");
    public static byte[] IconBytes { get; } = ReadIcon();
    public static string IconFileName => "anyvia-shell-" + Convert.ToHexStringLower(SHA256.HashData(IconBytes)) + ".ico";
    public static string IconPath => Path.Combine(AppContext.BaseDirectory, "icons", IconFileName);
    static bool Installed => File.Exists(Path.Combine(AppContext.BaseDirectory, "unins000.exe"));

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SetCurrentProcessExplicitAppUserModelID(string id);
    [DllImport("shell32.dll")] static extern int GetCurrentProcessExplicitAppUserModelID(out IntPtr id);
    [DllImport("shell32.dll")] static extern int SHGetPropertyStoreForWindow(IntPtr window, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IPropertyStore store);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern void SHChangeNotify(uint change, uint flags, string path, IntPtr second);
    [DllImport("ole32.dll")] static extern int PropVariantClear(ref PropVariant value);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string className, string? name);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr window);
    [DllImport("user32.dll")] static extern int GetSystemMetricsForDpi(int metric, uint dpi);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] internal static extern uint RegisterWindowMessage(string message);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);
    internal static void RequestActivation(uint message) => PostMessage(new IntPtr(0xffff), message, IntPtr.Zero, IntPtr.Zero);

    [StructLayout(LayoutKind.Sequential, Pack = 4)] struct PropertyKey
    {
        public Guid Format; public uint Id;
        public PropertyKey(uint id) { Format = new("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"); Id = id; }
    }
    [StructLayout(LayoutKind.Explicit, Size = 24)] struct PropVariant
    {
        [FieldOffset(0)] public ushort Type;
        [FieldOffset(8)] public IntPtr Pointer;
    }
    [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IPropertyStore
    {
        [PreserveSig] int GetCount(out uint count);
        [PreserveSig] int GetAt(uint index, out PropertyKey key);
        [PreserveSig] int GetValue(ref PropertyKey key, out PropVariant value);
        [PreserveSig] int SetValue(ref PropertyKey key, ref PropVariant value);
        [PreserveSig] int Commit();
    }
    [ComImport, Guid("000214F9-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IShellLink
    {
        [PreserveSig] int GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder value, int count, IntPtr data, uint flags);
        [PreserveSig] int GetIDList(out IntPtr list);
        [PreserveSig] int SetIDList(IntPtr list);
        [PreserveSig] int GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder value, int count);
        [PreserveSig] int SetDescription([MarshalAs(UnmanagedType.LPWStr)] string value);
        [PreserveSig] int GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder value, int count);
        [PreserveSig] int SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string value);
        [PreserveSig] int GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder value, int count);
        [PreserveSig] int SetArguments([MarshalAs(UnmanagedType.LPWStr)] string value);
        [PreserveSig] int GetHotkey(out short hotkey);
        [PreserveSig] int SetHotkey(short hotkey);
        [PreserveSig] int GetShowCmd(out int command);
        [PreserveSig] int SetShowCmd(int command);
        [PreserveSig] int GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder value, int count, out int index);
        [PreserveSig] int SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string path, int index);
        [PreserveSig] int SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string path, uint reserved);
        [PreserveSig] int Resolve(IntPtr window, uint flags);
        [PreserveSig] int SetPath([MarshalAs(UnmanagedType.LPWStr)] string path);
    }

    static byte[] ReadIcon()
    {
        using var source = Assembly.GetExecutingAssembly().GetManifestResourceStream("Anyvia.Assets.anyvia-app.ico")!;
        using var result = new MemoryStream(); source.CopyTo(result); return result.ToArray();
    }
    public static void InitializeProcess() => Marshal.ThrowExceptionForHR(SetCurrentProcessExplicitAppUserModelID(AppId));
    public static string ProcessAppId
    {
        get { Marshal.ThrowExceptionForHR(GetCurrentProcessExplicitAppUserModelID(out var value)); try { return Marshal.PtrToStringUni(value) ?? ""; } finally { Marshal.FreeCoTaskMem(value); } }
    }
    public static int TrayIconSize
    {
        get {
            var taskbar = FindWindow("Shell_TrayWnd", null);
            uint dpi = taskbar == IntPtr.Zero ? 0 : GetDpiForWindow(taskbar);
            return Math.Clamp(dpi == 0 ? SystemInformation.SmallIconSize.Width : GetSystemMetricsForDpi(49, dpi), 16, 64);
        }
    }
    public static string EnsureIcon()
    {
        var directory = Path.GetDirectoryName(IconPath)!; Directory.CreateDirectory(directory);
        if ((File.GetAttributes(directory) & FileAttributes.ReparsePoint) != 0) throw new IOException("图标目录不能是重解析点");
        if (!File.Exists(IconPath)) {
            using var file = new FileStream(IconPath, FileMode.CreateNew, FileAccess.Write, FileShare.Read);
            file.Write(IconBytes);
        }
        if ((File.GetAttributes(IconPath) & FileAttributes.ReparsePoint) != 0 || !SHA256.HashData(File.ReadAllBytes(IconPath)).AsSpan().SequenceEqual(SHA256.HashData(IconBytes)))
            throw new IOException("安装的 Shell 图标摘要不匹配");
        return IconPath;
    }
    static void Set(IPropertyStore store, uint property, string value)
    {
        var key = new PropertyKey(property);
        var data = new PropVariant { Type = 31, Pointer = Marshal.StringToCoTaskMemUni(value) };
        try { Marshal.ThrowExceptionForHR(store.SetValue(ref key, ref data)); } finally { Marshal.FreeCoTaskMem(data.Pointer); }
    }
    static string Read(IPropertyStore store, uint property)
    {
        var key = new PropertyKey(property); Marshal.ThrowExceptionForHR(store.GetValue(ref key, out var value));
        try { return value.Type == 31 ? Marshal.PtrToStringUni(value.Pointer) ?? "" : ""; } finally { PropVariantClear(ref value); }
    }
    public static void ConfigureWindow(IntPtr window)
    {
        if (!Installed) return;
        string icon = EnsureIcon(); var iid = typeof(IPropertyStore).GUID;
        Marshal.ThrowExceptionForHR(SHGetPropertyStoreForWindow(window, ref iid, out var store));
        try {
            Set(store, 5, AppId); Set(store, 2, Environment.CommandLine); Set(store, 3, icon + ",0"); Set(store, 4, "Anyvia");
            Marshal.ThrowExceptionForHR(store.Commit());
        } finally { Marshal.FinalReleaseComObject(store); }
    }
    internal sealed record Shortcut(string Path, string Target, string Arguments, string WorkingDirectory, string Icon, int IconIndex, string AppUserModelId);
    public static bool ConfigureCaption(Form form, bool? active = null)
    {
        if (!form.TopLevel || !form.IsHandleCreated || !OperatingSystem.IsWindowsVersionAtLeast(10, 0, 22000)) return false;
        // Keep Windows caption buttons, resizing, Snap and activation behavior.
        // High contrast delegates the caption palette to Windows.
        int dark= !SystemInformation.HighContrast && form.BackColor.GetBrightness()<.5f ? 1 : 0;
        DwmSetWindowAttribute(form.Handle,20 /* DWMWA_USE_IMMERSIVE_DARK_MODE */,ref dark,sizeof(int));
        int background = SystemInformation.HighContrast ? -1 : ColorTranslator.ToWin32(form.BackColor);
        int foreground = SystemInformation.HighContrast ? -1 : ColorTranslator.ToWin32((active ?? Form.ActiveForm == form) ? DesktopStyle.Ink : DesktopStyle.Muted);
        int captionResult = DwmSetWindowAttribute(form.Handle, 35 /* DWMWA_CAPTION_COLOR */, ref background, sizeof(int));
        int textResult = DwmSetWindowAttribute(form.Handle, 36 /* DWMWA_TEXT_COLOR */, ref foreground, sizeof(int));
        return captionResult == 0 && textResult == 0;
    }
    static object OpenLink(string path, int mode)
    {
        var link = Activator.CreateInstance(Type.GetTypeFromCLSID(new("00021401-0000-0000-C000-000000000046"))!)!;
        try { ((IPersistFile)link).Load(path, mode); return link; } catch { Marshal.FinalReleaseComObject(link); throw; }
    }
    public static Shortcut InspectShortcut(string path)
    {
        var link = OpenLink(path, 0);
        try {
            var shell = (IShellLink)link;
            var target = new StringBuilder(32768); var arguments = new StringBuilder(32768); var directory = new StringBuilder(32768); var icon = new StringBuilder(32768);
            Marshal.ThrowExceptionForHR(shell.GetPath(target, target.Capacity, IntPtr.Zero, 4));
            Marshal.ThrowExceptionForHR(shell.GetArguments(arguments, arguments.Capacity));
            Marshal.ThrowExceptionForHR(shell.GetWorkingDirectory(directory, directory.Capacity));
            Marshal.ThrowExceptionForHR(shell.GetIconLocation(icon, icon.Capacity, out int index));
            return new(path, target.ToString(), arguments.ToString(), directory.ToString(), icon.ToString(), index, Read((IPropertyStore)link, 5));
        } finally { Marshal.FinalReleaseComObject(link); }
    }
    internal static bool SamePath(string first, string second)
    {
        if (string.IsNullOrWhiteSpace(first) || string.IsNullOrWhiteSpace(second)) return false;
        try { return string.Equals(Path.GetFullPath(Environment.ExpandEnvironmentVariables(first)), Path.GetFullPath(second), StringComparison.OrdinalIgnoreCase); }
        catch (Exception error) when (error is ArgumentException or NotSupportedException or PathTooLongException) { return false; }
    }
    internal static Shortcut RefreshShortcut(string path, string executable, string icon, bool productIdentity = true)
    {
        var before = InspectShortcut(path);
        if (!SamePath(before.Target, executable)) return before;
        var link = OpenLink(path, 2);
        try {
            Marshal.ThrowExceptionForHR(((IShellLink)link).SetIconLocation(icon, 0));
            if (productIdentity) Set((IPropertyStore)link, 5, AppId);
            Marshal.ThrowExceptionForHR(((IPropertyStore)link).Commit());
            ((IPersistFile)link).Save(path, true);
        } finally { Marshal.FinalReleaseComObject(link); }
        var after = InspectShortcut(path);
        if (before.Target != after.Target || before.Arguments != after.Arguments || before.WorkingDirectory != after.WorkingDirectory)
            throw new IOException("快捷方式启动信息发生变化");
        SHChangeNotify(0x00002000, 0x1005, path, IntPtr.Zero);
        return after;
    }
    public static IEnumerable<string> ShortcutPaths()
    {
        var roots = new[] { Environment.GetFolderPath(Environment.SpecialFolder.Programs), Environment.GetFolderPath(Environment.SpecialFolder.CommonPrograms), Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
            Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory), Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Microsoft/Internet Explorer/Quick Launch/User Pinned/TaskBar") };
        foreach (var root in roots.Distinct(StringComparer.OrdinalIgnoreCase)) {
            if (!Directory.Exists(root)) continue;
            var options = new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true, AttributesToSkip = FileAttributes.ReparsePoint };
            foreach (var path in Directory.EnumerateFiles(root, "*.lnk", options)) yield return path;
        }
    }
    public static object RefreshInstalledShortcuts()
    {
        var icon = EnsureIcon(); var links = new List<Shortcut>(); var errors = new List<object>();
        foreach (var path in ShortcutPaths()) {
            bool owned = false;
            try { var link = InspectShortcut(path); bool product = SamePath(link.Target, Executable); owned = product || SamePath(link.Target, Uninstaller); if (owned) links.Add(RefreshShortcut(path, product ? Executable : Uninstaller, icon, product)); }
            catch (Exception error) { if (owned || Path.GetFileName(path).Contains("Anyvia", StringComparison.OrdinalIgnoreCase)) errors.Add(new { path, error = error.Message }); }
        }
        SHChangeNotify(0x00002000, 0x1005, Executable, IntPtr.Zero);
        return new { passed = errors.Count == 0, links, errors };
    }
    public static object InspectInstalled()
    {
        var links = new List<Shortcut>(); var uninstallLinks = new List<Shortcut>();
        foreach (var path in ShortcutPaths()) { try { var item = InspectShortcut(path); if (SamePath(item.Target, Executable)) links.Add(item); else if (SamePath(item.Target, Uninstaller)) uninstallLinks.Add(item); } catch { } }
        var windows = new List<object>(); bool windowsPassed = true;
        foreach (var process in System.Diagnostics.Process.GetProcessesByName("Anyvia")) using (process) {
            if (process.Id == Environment.ProcessId || process.MainWindowHandle == IntPtr.Zero || !SamePath(process.MainModule!.FileName, Executable)) continue;
            var iid = typeof(IPropertyStore).GUID; Marshal.ThrowExceptionForHR(SHGetPropertyStoreForWindow(process.MainWindowHandle, ref iid, out var store));
            try { var id = Read(store, 5); var icon = Read(store, 3); windowsPassed &= id == AppId && icon == IconPath + ",0"; windows.Add(new { processId = process.Id, appUserModelId = id, relaunchIcon = icon }); }
            finally { Marshal.FinalReleaseComObject(store); }
        }
        bool iconMatches = File.Exists(IconPath) && SHA256.HashData(File.ReadAllBytes(IconPath)).AsSpan().SequenceEqual(SHA256.HashData(IconBytes));
        bool linksPassed = links.Count > 0 && links.All(link => link.AppUserModelId == AppId && SamePath(link.Icon, IconPath) && link.IconIndex == 0) && uninstallLinks.All(link => SamePath(link.Icon, IconPath) && link.IconIndex == 0);
        return new { passed = iconMatches && linksPassed && ProcessAppId == AppId && windowsPassed && windows.Count > 0, processAppUserModelId = ProcessAppId,
            iconPath = IconPath, iconMatches, linksPassed, windowsPassed, links, uninstallLinks, windows, visualTaskbarPixelsAccepted = false };
    }

    internal static void CheckShortcutRoundTrip(string output)
    {
        if (SamePath("", Executable) || SamePath("\0", Executable)) throw new InvalidDataException("Empty or invalid shortcut targets must be ignored");
        var own = Path.Combine(output, "Anyvia fixture.lnk");
        var other = Path.Combine(output, "Other application fixture.lnk");
        var uninstall = Path.Combine(output, "Uninstall fixture.lnk");
        void Create(string path, string target) {
            var link = Activator.CreateInstance(Type.GetTypeFromCLSID(new("00021401-0000-0000-C000-000000000046"))!)!;
            try {
                var shell = (IShellLink)link;
                Marshal.ThrowExceptionForHR(shell.SetPath(target));
                Marshal.ThrowExceptionForHR(shell.SetArguments("--home \"C:\\Fixture Data\\示例\""));
                Marshal.ThrowExceptionForHR(shell.SetWorkingDirectory(output));
                Marshal.ThrowExceptionForHR(shell.SetIconLocation(target, 0));
                ((IPersistFile)link).Save(path, true);
            } finally { Marshal.FinalReleaseComObject(link); }
        }
        Create(own, Executable); Create(other, Path.Combine(Environment.SystemDirectory, "notepad.exe")); Create(uninstall, Uninstaller);
        string icon = Path.Combine(output, "fixture-shell.ico"); File.WriteAllBytes(icon, IconBytes);
        var before = InspectShortcut(own); var after = RefreshShortcut(own, Executable, icon);
        if (after.Target != before.Target || after.Arguments != before.Arguments || after.WorkingDirectory != before.WorkingDirectory || after.Icon != icon || after.AppUserModelId != AppId)
            throw new InvalidDataException("Shortcut field preservation failed");
        var fingerprint = SHA256.HashData(File.ReadAllBytes(other));
        RefreshShortcut(other, Executable, icon);
        if (!SHA256.HashData(File.ReadAllBytes(other)).AsSpan().SequenceEqual(fingerprint)) throw new InvalidDataException("Unrelated shortcut was modified");
        var uninstallBefore = InspectShortcut(uninstall); var uninstallAfter = RefreshShortcut(uninstall, Uninstaller, icon, false);
        if (uninstallBefore.Target != uninstallAfter.Target || uninstallBefore.Arguments != uninstallAfter.Arguments || uninstallBefore.WorkingDirectory != uninstallAfter.WorkingDirectory || uninstallBefore.AppUserModelId != uninstallAfter.AppUserModelId || uninstallAfter.Icon != icon)
            throw new InvalidDataException("Uninstaller shortcut launch/identity fields changed");
    }
}
