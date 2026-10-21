$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
# Use the Windows .NET Framework renderer without a browser dependency.
if ($PSVersionTable.PSEdition -ne 'Desktop') {
    & "$env:SystemRoot/System32/WindowsPowerShell/v1.0/powershell.exe" -NoProfile -File $PSCommandPath
    if ($LASTEXITCODE -ne 0) { throw 'Windows brand generation failed' }
    return
}
Add-Type -Path (Join-Path $PSScriptRoot 'render-windows-brand.cs') -ReferencedAssemblies System.Drawing,System.Xml,System.Xml.Linq
[WindowsBrandRenderer]::Build((Join-Path $root 'docs/brand/anyvia-mark.svg'), (Join-Path $root 'surfaces/desktop/windows/Anyvia/Assets'))
