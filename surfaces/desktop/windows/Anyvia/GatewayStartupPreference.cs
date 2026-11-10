using Microsoft.Win32;
using System.Security.Cryptography;
using System.Text;

namespace Anyvia;

// This preference is local to a Windows user and a particular gateway home.
// It is intentionally independent of Windows login startup and the last run state.
internal sealed class GatewayStartupPreference
{
    private readonly string keyPath;
    internal string KeyPath => keyPath;

    public GatewayStartupPreference(string home)
    {
        var identity = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(Path.GetFullPath(home).ToUpperInvariant())));
        keyPath = @"Software\Anyvia\GatewayStartup\" + identity;
    }

    public bool Read()
    {
        using var key = Registry.CurrentUser.OpenSubKey(keyPath);
        var value = key?.GetValue("AutoStartGateway");
        return value switch { null => true, int number when number == 0 => false, int number when number == 1 => true, _ => throw new InvalidDataException("启动设置无效，请检查当前用户的 Anyvia 设置。") };
    }

    public void Write(bool enabled)
    {
        using var key = Registry.CurrentUser.CreateSubKey(keyPath);
        key.SetValue("AutoStartGateway", enabled ? 1 : 0, RegistryValueKind.DWord);
    }
}
