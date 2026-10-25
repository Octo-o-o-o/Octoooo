using System.Drawing.Drawing2D;

namespace Anyvia;

// Retain native CheckBox semantics, keyboard, check state and accessibility.
internal sealed class BrandCheckBox : CheckBox
{
    internal BrandCheckBox()
    {
        SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer,true);
        AutoSize=true;MinimumSize=new(0,44);Font=DesktopStyle.UiFont;UseVisualStyleBackColor=false;
    }
    public override Size GetPreferredSize(Size proposedSize)
    {
        float scale=DeviceDpi/96f;bool constrained=proposedSize.Width>0;var text=TextRenderer.MeasureText(Text,Font,constrained?new Size(Math.Max(1,proposedSize.Width-(int)(28*scale)),0):Size.Empty,constrained?TextFormatFlags.WordBreak:TextFormatFlags.SingleLine);
        return new(Math.Max(MinimumSize.Width,text.Width+(int)(28*scale)),Math.Max(MinimumSize.Height,Math.Max((int)(44*scale),text.Height+(int)(16*scale))));
    }
    internal static void PaintGlyph(Graphics graphics,Rectangle bounds,CheckState state,bool enabled)
    {
        graphics.SmoothingMode=SmoothingMode.AntiAlias;using var path=DesktopStyle.Rounded(bounds,3);
        using var fill=new SolidBrush(state==CheckState.Unchecked?DesktopStyle.Panel:enabled?DesktopStyle.Accent:DesktopStyle.Muted);
        using var edge=new Pen(state==CheckState.Unchecked?DesktopStyle.ControlBorder:enabled?DesktopStyle.Accent:DesktopStyle.Muted);
        graphics.FillPath(fill,path);graphics.DrawPath(edge,path);
        if(state==CheckState.Unchecked)return;
        using var tick=new Pen(DesktopStyle.OnAccent,Math.Max(1.5f,bounds.Width/10f)){StartCap=LineCap.Round,EndCap=LineCap.Round};
        float x=bounds.X,y=bounds.Y,w=bounds.Width,h=bounds.Height;
        if(state==CheckState.Indeterminate)graphics.DrawLine(tick,x+w*.25f,y+h*.5f,x+w*.75f,y+h*.5f);
        else graphics.DrawLines(tick,[new PointF(x+w*.22f,y+h*.52f),new PointF(x+w*.43f,y+h*.72f),new PointF(x+w*.79f,y+h*.27f)]);
    }
    protected override void OnPaint(PaintEventArgs e)
    {
        e.Graphics.Clear(Parent?.BackColor??DesktopStyle.Paper);float scale=DeviceDpi/96f;int size=(int)(20*scale);
        var box=new Rectangle((int)(2*scale),(Height-size)/2,size,size);PaintGlyph(e.Graphics,box,CheckState,Enabled);
        var text=new Rectangle((int)(28*scale),0,Math.Max(1,Width-(int)(28*scale)),Height);
        TextRenderer.DrawText(e.Graphics,Text,Font,text,Enabled?DesktopStyle.Ink:DesktopStyle.Muted,TextFormatFlags.VerticalCenter|TextFormatFlags.WordBreak|(ShowKeyboardCues?0:TextFormatFlags.HidePrefix));
        if(Focused&&ShowFocusCues){var focus=box;focus.Inflate((int)(3*scale),(int)(3*scale));using var pen=new Pen(DesktopStyle.Focus,2);e.Graphics.DrawRectangle(pen,focus);}
    }
}
