$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
# One SVG-based generator owns approved paths, role selection and dark variants.
& node (Join-Path $PSScriptRoot 'build-brand-assets.mjs') --windows
if ($LASTEXITCODE -ne 0) { throw 'Windows brand generation failed' }
