using System.Runtime.InteropServices;

namespace Anyvia;

// Owns only the optional shortcut registration; never captures keyboard text.
internal sealed class IntentHotKey : NativeWindow, IDisposable
{
    private const int Id = 0x4156;
    private readonly Action invoked;
    public bool Registered { get; }
    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool RegisterHotKey(IntPtr window, int id, uint modifiers, uint key);
    [DllImport("user32.dll")]
    private static extern bool UnregisterHotKey(IntPtr window, int id);
    public IntentHotKey(Action invoked)
    {
        this.invoked = invoked;
        CreateHandle(new CreateParams { Caption = "Anyvia intent shortcut", Parent = new IntPtr(-3) });
        Registered = RegisterHotKey(Handle, Id, 0x4000 | 0x0002 | 0x0001, 0x20); // no-repeat, Ctrl+Alt+Space
    }
    protected override void WndProc(ref Message message)
    {
        if (message.Msg == 0x0312 && message.WParam.ToInt32() == Id && Registered) invoked();
        base.WndProc(ref message);
    }
    public void Dispose()
    {
        if (Handle == IntPtr.Zero) return;
        if (Registered) UnregisterHotKey(Handle, Id);
        DestroyHandle();
    }
}
