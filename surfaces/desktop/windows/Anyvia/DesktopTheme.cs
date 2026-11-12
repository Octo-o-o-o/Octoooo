using Microsoft.Web.WebView2.WinForms;
using System.Runtime.InteropServices;
using System.Runtime.CompilerServices;

namespace Anyvia;

// The trusted persisted appearance selects one palette for every native window.
internal static class DesktopTheme
{
    [DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr window,uint message,IntPtr parameter,IntPtr value);
    [DllImport("uxtheme.dll",CharSet=CharSet.Unicode)] private static extern int SetWindowTheme(IntPtr window,string? application,string? part);
    private static string skin = "light";
    private static bool eink;
    internal static bool Monochrome => eink;
    internal static bool Dark => !eink && (skin is "dark" or "console" or "phosphor");
    private static UiPalette Resolve()
    {
        var colors=Dark ? ApprovedUiPalette.Dark : ApprovedUiPalette.Light;
        if (SystemInformation.HighContrast) return colors with {Canvas=SystemColors.Window,Surface=SystemColors.Window,Inset=SystemColors.Window,Text=SystemColors.WindowText,Muted=SystemColors.WindowText,Border=SystemColors.WindowText,ControlBorder=SystemColors.WindowText,Action=SystemColors.Highlight,OnAction=SystemColors.HighlightText,ActionHover=SystemColors.Highlight,ActionPressed=SystemColors.Highlight,Link=SystemColors.HotTrack,Selection=SystemColors.Highlight,OnSelection=SystemColors.HighlightText,Focus=SystemColors.Highlight};
        if (eink) return colors with {Canvas=Color.White,Surface=Color.White,Inset=Color.White,Text=Color.Black,Muted=Color.Black,Border=Color.Black,ControlBorder=Color.Black,Action=Color.Black,OnAction=Color.White,ActionHover=Color.Black,ActionPressed=Color.Black,Link=Color.Black,Selection=Color.Black,OnSelection=Color.White,Focus=Color.Black};
        return colors;
    }
    internal static UiPalette Palette => Resolve();
    private static UiPalette applied = Resolve();
    private static readonly ConditionalWeakTable<object,Dictionary<string,string>> bindings = new();
    internal static event Action<UiPalette,UiPalette>? Changed;

    internal static void Select(IReadOnlyDictionary<string,string> preferences) => Select(preferences.GetValueOrDefault("octoooo.skin", "light"), preferences.GetValueOrDefault("octoooo.eink", "0") == "1");
    internal static void Select(string value, bool monochrome = false)
    {
        if (skin == value && eink == monochrome) return;
        skin = value; eink = monochrome; Refresh();
    }
    internal static void Refresh() { var previous=applied;applied=Resolve();Changed?.Invoke(previous,applied); }

    internal static void Register(Form form)
    {
        Icon? caption=null, captionLarge=null;
        void Caption() { if(!form.IsHandleCreated||form.IsDisposed)return;int small=Math.Max(16,(int)(16*form.DeviceDpi/96f));int large=Math.Max(32,(int)(32*form.DeviceDpi/96f));string name=DesktopStyle.AppIconName;var next=DesktopStyle.LoadIcon(name,new(small,small));var big=DesktopStyle.LoadIcon(name,new(large,large));SendMessage(form.Handle,0x80,IntPtr.Zero,next.Handle);SendMessage(form.Handle,0x80,new(1),big.Handle);if(!form.IsDisposed){var previous=form.Icon;form.Icon=DesktopStyle.AppIcon;previous?.Dispose();}caption?.Dispose();caption=next;captionLarge?.Dispose();captionLarge=big; }
        void Change(UiPalette previous, UiPalette next) { if (form.IsDisposed) return; if (form.InvokeRequired) form.BeginInvoke(()=>Change(previous,next)); else { Recolor(form,previous,next); Caption(); } }
        void Attach(Control control) {
            control.HandleCreated+=(_,_)=>Native(control);
            if(control.Parent is UpDownBase && control is not TextBoxBase) {
                control.Paint+=(_,e)=>PaintNumberButtons(control,e);
                control.MouseMove+=(_,_)=>control.Invalidate();control.MouseLeave+=(_,_)=>control.Invalidate();
            }
            control.ControlAdded+=(_,e)=>{if(e.Control is not null)Attach(e.Control);};foreach(Control child in control.Controls)Attach(child);
        }
        Attach(form);form.HandleCreated+=(_,_)=>Caption();form.DpiChanged+=(_,_)=>Caption();
        Changed += Change; form.Disposed += (_,_)=>{Changed -= Change;caption?.Dispose();captionLarge?.Dispose();};
        form.Shown += (_,_)=>Recolor(form,Palette,Palette);
    }

    private static Color Map(object owner, string slot, Color color, UiPalette before, UiPalette after)
    {
        var roles = bindings.GetOrCreateValue(owner);
        // Remember the role before high contrast/e-ink collapses several colors
        // to the same value, so switching back restores distinct surfaces.
        if (roles.TryGetValue(slot,out var name)) {
            var role=typeof(UiPalette).GetProperty(name)!;
            if (((Color)role.GetValue(before)!).ToArgb()==color.ToArgb()) return (Color)role.GetValue(after)!;
        }
        var preferred = slot == "SelectionForeColor" ? nameof(UiPalette.OnSelection) : slot == "SelectionBackColor" ? nameof(UiPalette.Selection) : "";
        var properties=typeof(UiPalette).GetProperties().Where(property=>property.PropertyType == typeof(Color)).OrderByDescending(property=>property.Name==preferred);
        foreach (var role in properties)
            if (((Color)role.GetValue(before)!).ToArgb()==color.ToArgb()) { roles[slot]=role.Name; return (Color)role.GetValue(after)!; }
        roles.Remove(slot);
        return color;
    }
    private static void Recolor(Control control, UiPalette before, UiPalette after)
    {
        control.BackColor=Map(control,"BackColor",control.BackColor,before,after); control.ForeColor=Map(control,"ForeColor",control.ForeColor,before,after);
        if (control is Form form) { form.BackColor=DesktopStyle.Paper; form.ForeColor=DesktopStyle.Ink; DesktopShell.ConfigureCaption(form); }
        if (control is WebView2 web) web.DefaultBackgroundColor=DesktopStyle.Paper;
        if (control is PictureBox picture && picture.Name=="AppBrandMark") { var old=picture.Image; picture.Image=DesktopStyle.CreateBrandImage(); old?.Dispose(); }
        if (control is DataGridView grid) {
            grid.BackgroundColor=DesktopStyle.Panel; grid.GridColor=DesktopStyle.Border;
            foreach (var style in new[]{grid.DefaultCellStyle,grid.ColumnHeadersDefaultCellStyle,grid.RowHeadersDefaultCellStyle}) {
                style.BackColor=Map(style,"BackColor",style.BackColor,before,after);style.ForeColor=Map(style,"ForeColor",style.ForeColor,before,after);
                style.SelectionBackColor=Map(style,"SelectionBackColor",style.SelectionBackColor,before,after);style.SelectionForeColor=Map(style,"SelectionForeColor",style.SelectionForeColor,before,after);
            }
        }
        foreach(Control child in control.Controls)Recolor(child,before,after);
        Native(control);
        control.Invalidate(true);
    }
    private static void Native(Control control) { if(control.IsHandleCreated&&control is TextBoxBase or ComboBox or TreeView or ListView or UpDownBase)SetWindowTheme(control.Handle,!SystemInformation.HighContrast&&Dark?"DarkMode_Explorer":null,null); }
    private static void PaintNumberButtons(Control control,PaintEventArgs e)
    {
        // Keep NumericUpDown's edit, repeat, keyboard and accessibility behavior;
        // repaint only the built-in arrow surface, which otherwise stays white.
        var palette=Palette;var bounds=control.ClientRectangle;int half=bounds.Height/2;
        e.Graphics.Clear(control.Enabled?palette.Surface:palette.Inset);
        var pointer=control.PointToClient(Control.MousePosition);
        if(control.Enabled&&bounds.Contains(pointer)) {using var hover=new SolidBrush(Control.MouseButtons.HasFlag(MouseButtons.Left)?palette.Selection:palette.Inset);e.Graphics.FillRectangle(hover,0,pointer.Y<half?0:half,bounds.Width,half);}
        e.Graphics.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
        float scale=control.DeviceDpi/96f,x=bounds.Width/2f,step=3*scale;
        using var pen=new Pen(control.Enabled?palette.Text:palette.Muted,Math.Max(1,1.25f*scale));
        float top=half/2f,bottom=half+(bounds.Height-half)/2f;
        e.Graphics.DrawLines(pen,[new PointF(x-step,top+step/2),new PointF(x,top-step/2),new PointF(x+step,top+step/2)]);
        e.Graphics.DrawLines(pen,[new PointF(x-step,bottom-step/2),new PointF(x,bottom+step/2),new PointF(x+step,bottom-step/2)]);
    }
}
