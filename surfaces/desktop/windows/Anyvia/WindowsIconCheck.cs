using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text.Json;

namespace Anyvia;

// Checks Windows' actual icon loaders as well as the embedded bitmap frames.
// These renders are not screenshots of the Explorer taskbar.
internal static class WindowsIconCheck
{
    [DllImport("shell32.dll", CharSet=CharSet.Unicode)] static extern uint ExtractIconEx(string file, int index, out IntPtr large, out IntPtr small, uint count);
    [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr icon);
    [DllImport("user32.dll")] static extern bool DrawIconEx(IntPtr dc, int x, int y, IntPtr icon, int width, int height, uint step, IntPtr brush, uint flags);
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct ShellFileInfo
    {
        public IntPtr Icon; public int Index; public uint Attributes;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=260)] public string DisplayName;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=80)] public string TypeName;
    }
    [DllImport("shell32.dll", CharSet=CharSet.Unicode)] static extern IntPtr SHGetFileInfo(string file, uint attributes, out ShellFileInfo info, uint size, uint flags);
    static bool Near(Color first, Color second) => Math.Abs(first.R-second.R)<=8 && Math.Abs(first.G-second.G)<=8 && Math.Abs(first.B-second.B)<=8;
    static object Render(IntPtr handle, int size, string name, string output, bool compact=false, bool dark=false, bool shortcutOverlay=false)
    {
        using var bitmap = new Bitmap(size,size,PixelFormat.Format32bppArgb);
        var background=ColorTranslator.FromHtml(dark?"#202020":"#FFFFFF");
        var primary=ColorTranslator.FromHtml(dark?"#F7F5F0":"#202320"); var copper=ColorTranslator.FromHtml("#B76546");
        using(var graphics=Graphics.FromImage(bitmap)) {
            graphics.Clear(background); var dc=graphics.GetHdc();
            try { if(!DrawIconEx(dc,0,0,handle,size,size,0,IntPtr.Zero,3))throw new InvalidDataException("DrawIconEx failed: "+name); }
            finally {graphics.ReleaseHdc(dc);}
        }
        int left=size,right=-1,top=size,bottom=-1,primaryPixels=0,accentPixels=0;
        for(int y=0;y<size;y++)for(int x=0;x<size;x++) {
            var pixel=bitmap.GetPixel(x,y); bool p=Near(pixel,primary),a=Near(pixel,copper);
            if(p)primaryPixels++;if(a)accentPixels++;
            if(Math.Max(Math.Abs(pixel.R-background.R),Math.Max(Math.Abs(pixel.G-background.G),Math.Abs(pixel.B-background.B)))>24)
                {left=Math.Min(left,x);right=Math.Max(right,x);top=Math.Min(top,y);bottom=Math.Max(bottom,y);}
        }
        bitmap.Save(Path.Combine(output,name+".png"));
        // Shell adds its own arrow at the lower left of .lnk icons. Its bounds
        // are not the logo bounds; role geometry is checked on the EXE/ICO
        // loaders above. Resolved links must still draw both brand colors and
        // retain the three corners outside that standard Windows overlay.
        if(primaryPixels==0||accentPixels==0||!Near(bitmap.GetPixel(0,0),background)||!Near(bitmap.GetPixel(size-1,0),background)||!Near(bitmap.GetPixel(size-1,size-1),background)||
            (!shortcutOverlay&&(Math.Abs((right-left+1)-size*(!compact&&size>96?0.68:0.85))>2.5||
            Math.Abs((left+right)/2.0-(size-1)/2.0)>2||Math.Abs((top+bottom)/2.0-(size-1)/2.0)>2)))
            throw new InvalidDataException("Native icon role/palette/background mismatch: "+name+" ("+size+", width="+(right-left+1)+")");
        return new{name,size,primaryPixels,accentPixels,renderedWidth=right-left+1,geometryValidated=!shortcutOverlay,windowsShortcutOverlay=shortcutOverlay,passed=true};
    }
    public static object CheckShortcut(string shortcut, string output, int index)
    {
        if(SHGetFileInfo(shortcut,0,out var info,(uint)Marshal.SizeOf<ShellFileInfo>(),0x101)==IntPtr.Zero||info.Icon==IntPtr.Zero)
            throw new InvalidDataException("Shell could not resolve shortcut icon");
        try {using var icon=Icon.FromHandle(info.Icon);return Render(info.Icon,icon.Width,"shortcut-shell-"+index,output,shortcutOverlay:true);}
        finally {DestroyIcon(info.Icon);}
    }
    public static void Run(string executable,string output)
    {
        Directory.CreateDirectory(output);var results=new List<object>();bool passed=true;
        try {
            if(ExtractIconEx(executable,0,out var large,out var small,1)==0)throw new InvalidDataException("EXE/installer has no shell icon");
            try {
                using(var icon=Icon.FromHandle(large))results.Add(Render(large,icon.Width,"exe-shell-large",output));
                using(var icon=Icon.FromHandle(small))results.Add(Render(small,icon.Width,"exe-shell-small",output));
            }finally {if(large!=IntPtr.Zero)DestroyIcon(large);if(small!=IntPtr.Zero)DestroyIcon(small);}
            results.Add(Render(DesktopStyle.AppIcon.Handle,DesktopStyle.AppIcon.Width,"runtime-app-loader",output));
            foreach(int size in new[]{16,20,24,30,32,36,40,48,60,64,72,80,96,128,256})
                using(var icon=DesktopStyle.LoadIcon("anyvia.ico",new(size,size)))results.Add(Render(icon.Handle,icon.Width,"window-"+size,output));
            foreach(string name in new[]{"anyvia-app.ico","anyvia-app-dark.ico"})
                foreach(int size in new[]{16,32,48,256})
                    using(var icon=DesktopStyle.LoadIcon(name,new(size,size)))results.Add(Render(icon.Handle,icon.Width,name.Replace(".ico","")+"-"+size,output));
            foreach(bool dark in new[]{false,true}) using(var icon=DesktopStyle.LoadIcon(dark?"anyvia-tray-dark.ico":"anyvia-tray-light.ico",new(DesktopShell.TrayIconSize,DesktopShell.TrayIconSize)))
                results.Add(Render(icon.Handle,icon.Width,dark?"tray-dark":"tray-light",output,true,dark));
        }catch(Exception error){passed=false;results.Add(new{passed=false,error=error.ToString()});Environment.ExitCode=1;}
        File.WriteAllText(Path.Combine(output,"windows-icons-result.json"),JsonSerializer.Serialize(new{passed,mode="native Windows resource/loading/drawing checks; not physical taskbar screenshots",results},new JsonSerializerOptions{WriteIndented=true}));
    }
}
