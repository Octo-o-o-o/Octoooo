using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Text.RegularExpressions;
using System.Xml.Linq;

// Rasterize approved SVG geometry without a tile or a new logo design.
// Only the path commands used by anyvia-mark.svg are accepted.
public static class WindowsBrandRenderer
{
    static float Number(string value) { return float.Parse(value, CultureInfo.InvariantCulture); }
    static GraphicsPath ReadPath(string value)
    {
        var tokens = Regex.Matches(value, @"[MLAZ]|-?\d+(?:\.\d+)?");
        if (Regex.Replace(value, @"[MLAZ\s,]|-?\d+(?:\.\d+)?", "").Length != 0)
            throw new InvalidDataException("Unsupported brand path command");
        var path = new GraphicsPath(); var point = PointF.Empty; int index = 0;
        try {
            while (index < tokens.Count) {
                string command = tokens[index++].Value;
                if (command == "M") {
                    point = new PointF(Number(tokens[index++].Value), Number(tokens[index++].Value)); path.StartFigure();
                } else if (command == "L") {
                    var next = new PointF(Number(tokens[index++].Value), Number(tokens[index++].Value));
                    path.AddLine(point, next); point = next;
                } else if (command == "A") {
                    double rx = Number(tokens[index++].Value), ry = Number(tokens[index++].Value), rotation = Number(tokens[index++].Value);
                    bool large = Number(tokens[index++].Value) == 1, sweep = Number(tokens[index++].Value) == 1;
                    var next = new PointF(Number(tokens[index++].Value), Number(tokens[index++].Value));
                    if (rotation != 0 || rx <= 0 || ry <= 0) throw new InvalidDataException("Unsupported brand arc");
                    // SVG endpoint-to-center conversion, including radius correction.
                    double x = (point.X - next.X) / 2.0, y = (point.Y - next.Y) / 2.0;
                    double correction = x*x/(rx*rx) + y*y/(ry*ry);
                    if (correction > 1) { rx *= Math.Sqrt(correction); ry *= Math.Sqrt(correction); }
                    double numerator = Math.Max(0, rx*rx*ry*ry - rx*rx*y*y - ry*ry*x*x), denominator = rx*rx*y*y + ry*ry*x*x;
                    if (denominator == 0) throw new InvalidDataException("Degenerate brand arc");
                    double factor = (large == sweep ? -1 : 1) * Math.Sqrt(numerator / denominator);
                    double cx = factor * rx*y/ry, cy = factor * -ry*x/rx;
                    double start = Math.Atan2((y-cy)/ry, (x-cx)/rx), end = Math.Atan2((-y-cy)/ry, (-x-cx)/rx), angle = end - start;
                    if (sweep && angle < 0) angle += Math.PI*2;
                    if (!sweep && angle > 0) angle -= Math.PI*2;
                    double centerX = cx + (point.X+next.X)/2.0, centerY = cy + (point.Y+next.Y)/2.0;
                    path.AddArc((float)(centerX-rx), (float)(centerY-ry), (float)(rx*2), (float)(ry*2), (float)(start*180/Math.PI), (float)(angle*180/Math.PI));
                    point = next;
                } else if (command == "Z") path.CloseFigure();
                else throw new InvalidDataException("Unexpected brand path token");
            }
            return path;
        } catch { path.Dispose(); throw; }
    }
    public static void Build(string source, string destination)
    {
        var paths = new List<GraphicsPath>(); var colors = new List<Color>();
        try {
            foreach (var element in XDocument.Load(source).Root.Elements()) {
                if (element.Name.LocalName != "path") throw new InvalidDataException("Brand must contain only paths");
                var color = ColorTranslator.FromHtml((string)element.Attribute("fill"));
                if (color.ToArgb() != ColorTranslator.FromHtml("#202320").ToArgb() && color.ToArgb() != ColorTranslator.FromHtml("#B76546").ToArgb()) throw new InvalidDataException("Unexpected brand color");
                paths.Add(ReadPath((string)element.Attribute("d"))); colors.Add(color);
            }
            if (paths.Count != 2) throw new InvalidDataException("Expected the two approved brand strokes");
            var bounds = paths[0].GetBounds();
            foreach (var path in paths) bounds = RectangleF.Union(bounds, path.GetBounds());
            Directory.CreateDirectory(destination);
            WriteIcon(Path.Combine(destination, "anyvia.ico"), paths, colors, bounds, false, 0.80f);
            WriteIcon(Path.Combine(destination, "anyvia-tray-light.ico"), paths, colors, bounds, false, 0.92f);
            WriteIcon(Path.Combine(destination, "anyvia-tray-dark.ico"), paths, colors, bounds, true, 0.92f);
            File.WriteAllText(Path.Combine(destination, "windows-brand.json"),
                "{\"schema\":2,\"source\":\"docs/brand/anyvia-mark.svg\",\"transparent\":true,\"proportionAxis\":\"longest mark bound (width for Anyvia A)\",\"shell\":{\"file\":\"anyvia.ico\",\"fraction\":0.8},\"trayLight\":{\"file\":\"anyvia-tray-light.ico\",\"fraction\":0.92},\"trayDark\":{\"file\":\"anyvia-tray-dark.ico\",\"fraction\":0.92},\"sizes\":[16,20,24,30,32,36,40,48,60,64,72,80,96,128,256]}\n");
        } finally { foreach (var path in paths) path.Dispose(); }
    }
    static void WriteIcon(string file, List<GraphicsPath> paths, List<Color> colors, RectangleF bounds, bool dark, float fraction)
    {
        int[] sizes = {16,20,24,30,32,36,40,48,60,64,72,80,96,128,256}; var frames = new List<byte[]>();
        foreach (int size in sizes) {
            const int samples = 4;
            using (var large = new Bitmap(size*samples, size*samples, PixelFormat.Format32bppArgb))
            using (var graphics = Graphics.FromImage(large))
            using (var small = new Bitmap(size, size, PixelFormat.Format32bppArgb))
            using (var output = Graphics.FromImage(small))
            using (var stream = new MemoryStream()) {
                graphics.Clear(Color.Transparent); graphics.SmoothingMode = SmoothingMode.AntiAlias;
                float fit = size * samples * fraction / Math.Max(bounds.Width, bounds.Height);
                graphics.TranslateTransform((large.Width-bounds.Width*fit)/2, (large.Height-bounds.Height*fit)/2);
                graphics.ScaleTransform(fit, fit); graphics.TranslateTransform(-bounds.X, -bounds.Y);
                for (int i=0; i<paths.Count; i++) {
                    Color color = dark ? ColorTranslator.FromHtml(i == 0 ? "#F7F5F0" : "#D99270") : colors[i];
                    using (var brush = new SolidBrush(color)) graphics.FillPath(brush, paths[i]);
                }
                output.CompositingMode = CompositingMode.SourceCopy; output.InterpolationMode = InterpolationMode.HighQualityBicubic; output.PixelOffsetMode = PixelOffsetMode.HighQuality;
                output.DrawImage(large, new Rectangle(0,0,size,size), 0,0,large.Width,large.Height,GraphicsUnit.Pixel);
                small.Save(stream, ImageFormat.Png); frames.Add(stream.ToArray());
            }
        }
        using (var writer = new BinaryWriter(File.Create(file))) {
            writer.Write((ushort)0); writer.Write((ushort)1); writer.Write((ushort)sizes.Length); int offset = 6 + 16*sizes.Length;
            for (int i=0; i<sizes.Length; i++) {
                writer.Write((byte)(sizes[i] == 256 ? 0 : sizes[i])); writer.Write((byte)(sizes[i] == 256 ? 0 : sizes[i])); writer.Write((byte)0); writer.Write((byte)0);
                writer.Write((ushort)1); writer.Write((ushort)32); writer.Write((uint)frames[i].Length); writer.Write((uint)offset); offset += frames[i].Length;
            }
            foreach (var frame in frames) writer.Write(frame);
        }
    }
}
