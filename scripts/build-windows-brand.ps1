$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = Split-Path $PSScriptRoot
$destination = Join-Path $root 'surfaces/desktop/windows/Anyvia/Assets'
New-Item -ItemType Directory -Force -Path $destination | Out-Null
# Derive every Windows size from the approved brand export, never redraw the mark.
$source = [System.Drawing.Image]::FromFile((Join-Path $root 'docs/brand/export/anyvia-favicon-512.png'))
$sizes = @(16, 20, 24, 32, 40, 48, 64, 96, 128, 256)
$frames = [System.Collections.Generic.List[byte[]]]::new()
try {
    foreach ($size in $sizes) {
        $bitmap = [System.Drawing.Bitmap]::new($size, $size)
        $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
        $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
        $stream = [System.IO.MemoryStream]::new()
        try {
            $graphics.SmoothingMode = 'AntiAlias'
            $graphics.InterpolationMode = 'HighQualityBicubic'
            $graphics.PixelOffsetMode = 'HighQuality'
            $diameter = [single]($size * 0.3)
            $edge = [single]($size - $diameter)
            $path.AddArc(0, 0, $diameter, $diameter, 180, 90)
            $path.AddArc($edge, 0, $diameter, $diameter, 270, 90)
            $path.AddArc($edge, $edge, $diameter, $diameter, 0, 90)
            $path.AddArc(0, $edge, $diameter, $diameter, 90, 90)
            $path.CloseFigure()
            $graphics.SetClip($path)
            $graphics.DrawImage($source, 0, 0, $size, $size)
            $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
            $frames.Add($stream.ToArray())
        } finally { $stream.Dispose(); $path.Dispose(); $graphics.Dispose(); $bitmap.Dispose() }
    }
    $file = [System.IO.File]::Create((Join-Path $destination 'anyvia.ico'))
    $writer = [System.IO.BinaryWriter]::new($file)
    try {
        $writer.Write([uint16]0); $writer.Write([uint16]1); $writer.Write([uint16]$sizes.Count)
        $offset = 6 + 16 * $sizes.Count
        for ($i = 0; $i -lt $sizes.Count; $i++) {
            $dimension = if ($sizes[$i] -eq 256) { 0 } else { $sizes[$i] }
            $writer.Write([byte]$dimension); $writer.Write([byte]$dimension)
            $writer.Write([byte]0); $writer.Write([byte]0)
            $writer.Write([uint16]1); $writer.Write([uint16]32)
            $writer.Write([uint32]$frames[$i].Length); $writer.Write([uint32]$offset)
            $offset += $frames[$i].Length
        }
        foreach ($frame in $frames) { $writer.Write($frame) }
    } finally { $writer.Dispose(); $file.Dispose() }
} finally { $source.Dispose() }
