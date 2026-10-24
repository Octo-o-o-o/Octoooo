using System.Reflection;
using System.Text.Json;

namespace Anyvia;

internal static class PaletteCheck
{
    internal static void Run(string output)
    {
        Directory.CreateDirectory(output); var checks=new List<object>();
        void Require(bool condition,string name) { if(!condition)throw new InvalidDataException(name);checks.Add(new{name,passed=true}); }
        double Contrast(Color a,Color b) { double L(Color c) { double Linear(byte value) { double x=value/255.0;return x<=.04045?x/12.92:Math.Pow((x+.055)/1.055,2.4); }return .2126*Linear(c.R)+.7152*Linear(c.G)+.0722*Linear(c.B); }return (Math.Max(L(a),L(b))+.05)/(Math.Min(L(a),L(b))+.05); }
        try {
            DesktopTheme.Select("light");
            using var form=new GatewaySetupForm(Path.Combine(output,"synthetic-home"),()=>false);
            using var host=new GatewayHost(Path.Combine(output,"synthetic-home"));
            form.Show();form.RefreshState(host,false);var handle=form.Handle;
            foreach(string theme in new[]{"light","dark","light","dark"}) {
                DesktopTheme.Select(theme);Application.DoEvents();var colors=DesktopTheme.Palette;
                Require(form.Handle==handle&&form.BackColor==colors.Canvas&&form.ForeColor==colors.Text,theme+"-live-window-keeps-handle-and-palette");
                Require(Contrast(colors.Text,colors.Canvas)>=4.5&&Contrast(colors.Muted,colors.Surface)>=4.5,theme+"-body-and-muted-contrast");
                Require(Contrast(colors.Action,colors.OnAction)>=4.5&&Contrast(colors.ActionHover,colors.OnAction)>=4.5&&Contrast(colors.ActionPressed,colors.OnAction)>=4.5,theme+"-all-action-state-contrast");
                Require(Contrast(colors.ControlBorder,colors.Surface)>=3&&Contrast(colors.Focus,colors.Surface)>=3,theme+"-input-and-focus-contrast");
                var spinner=form.Port.Controls.Cast<Control>().Single(control=>control is not TextBoxBase);bool portEnabled=form.Port.Enabled;
                foreach(bool enabled in new[]{true,false}) {form.Port.Enabled=enabled;using var bitmap=new Bitmap(spinner.Width,spinner.Height);spinner.DrawToBitmap(bitmap,new(Point.Empty,bitmap.Size));Require(bitmap.GetPixel(2,2).ToArgb()==(enabled?colors.Surface:colors.Inset).ToArgb(),theme+"-native-spinner-surface-"+enabled);}
                form.Port.Enabled=portEnabled;
                var picture=SettingsLayout.Descendants(form).OfType<PictureBox>().Single(image=>image.Name=="AppBrandMark");
                using(var bitmap=new Bitmap(picture.Image!)) { var primary=theme=="dark"?ColorTranslator.FromHtml("#F7F5F0"):ColorTranslator.FromHtml("#202320");int found=0;for(int y=0;y<bitmap.Height;y++)for(int x=0;x<bitmap.Width;x++){var pixel=bitmap.GetPixel(x,y);if(pixel.A>250&&pixel.R==primary.R&&pixel.G==primary.G&&pixel.B==primary.B)found++;}Require(found>20,theme+"-approved-logo-primary"); }
                var action=form.StartGateway;action.Enabled=true;
                foreach(var (state,method,expected) in new[]{("normal","OnMouseLeave",colors.Action),("hover","OnMouseEnter",colors.ActionHover),("pressed","OnMouseDown",colors.ActionPressed)}) {
                    typeof(BrandButton).GetMethod(method,BindingFlags.Instance|BindingFlags.NonPublic)!.Invoke(action,[method=="OnMouseDown"?new MouseEventArgs(MouseButtons.Left,1,10,10,0):EventArgs.Empty]);
                    using var bitmap=new Bitmap(action.Width,action.Height);action.DrawToBitmap(bitmap,new(Point.Empty,bitmap.Size));var pixel=bitmap.GetPixel(bitmap.Width/2,5);Require(Math.Abs(pixel.R-expected.R)<4&&Math.Abs(pixel.G-expected.G)<4&&Math.Abs(pixel.B-expected.B)<4,theme+"-painted-primary-"+state);
                }
                using var dialog=new Form();SettingsLayout.Initialize(dialog,"主题验证",new(520,400),new(400,300));var body=SettingsLayout.Stack();var input=new TextBox{Text="PUBLIC synthetic value"};SettingsLayout.Field(body,"节点名称",input);SettingsLayout.Mount(dialog,body,null,SettingsLayout.Cancel(dialog));dialog.Show(form);Application.DoEvents();Require(dialog.BackColor==colors.Canvas&&input.BackColor==colors.Surface&&input.ForeColor==colors.Text,theme+"-new-settings-dialog-inherits-palette");dialog.Close();
                using var screenshot=new Bitmap(form.Width,form.Height);form.DrawToBitmap(screenshot,new(Point.Empty,screenshot.Size));screenshot.Save(Path.Combine(output,"native-"+theme+".png"));
            }
            DesktopTheme.Select("light",true);Require(form.BackColor==Color.White&&form.ForeColor==Color.Black,"monochrome-native-palette");
            DesktopTheme.Select("dark");Application.DoEvents();
            Require(form.BackColor==ApprovedUiPalette.Dark.Canvas&&SettingsLayout.Descendants(form).OfType<BrandCard>().All(card=>card.BackColor==ApprovedUiPalette.Dark.Canvas&&card.Controls[0].BackColor==ApprovedUiPalette.Dark.Surface),"monochrome-roundtrip-restores-distinct-native-surfaces");
        } catch(Exception error) { checks.Add(new{name="palette-check-failed",passed=false,error=error.ToString()});Environment.ExitCode=1; }
        finally { DesktopTheme.Select("light"); }
        File.WriteAllText(Path.Combine(output,"palette-results.json"),JsonSerializer.Serialize(new{checks,mode="Synthetic native controls; no user settings or system theme changes"},new JsonSerializerOptions{WriteIndented=true}));
    }
}
