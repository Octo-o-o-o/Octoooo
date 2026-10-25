param([switch]$Firmware, [string]$ClangPath)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
Set-Location $root
$vs = & 'C:/Program Files (x86)/Microsoft Visual Studio/Installer/vswhere.exe' -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (!$vs) { throw 'Visual Studio C++ toolchain required' }
$clang = if ($ClangPath) { (Resolve-Path -LiteralPath $ClangPath).Path } else { Join-Path $vs 'VC/Tools/Llvm/x64/bin/clang.exe' }
if (!(Test-Path $clang)) { throw 'Install the Visual Studio C++ Clang tools' }
$clangRoot = Split-Path (Split-Path $clang)
$runtime = Get-ChildItem (Join-Path $clangRoot 'lib/clang') -Directory | Sort-Object { [int]$_.Name.Split('.')[0] } -Descending | Select-Object -First 1
if (!$runtime) { throw 'Clang runtime libraries required' }
$batch = Join-Path $root 'artifacts/windows-architecture.cmd'
$test = if($Firmware){'node_modules/vitest/vitest.mjs" run --project "native'}else{'node_modules/tsx/dist/cli.mjs" "scripts/test-architecture-package.ts'}
@"
@echo off
call "$vs/VC/Auxiliary/Build/vcvars64.bat"
if errorlevel 1 exit /b 1
set "CC=$clang"
set "PATH=$($runtime.FullName)/lib/windows;%PATH%"
python "$root/scripts/r6-isolated.py" node "$test"
"@ | Set-Content -LiteralPath $batch -Encoding ascii
& $batch
if ($LASTEXITCODE -ne 0) { throw 'Independent architecture package gate failed' }
