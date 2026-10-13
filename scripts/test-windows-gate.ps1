$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
Set-Location $root
$vs = & 'C:/Program Files (x86)/Microsoft Visual Studio/Installer/vswhere.exe' -latest -property installationPath
if (!$vs) { throw 'Visual Studio C++ toolchain required' }
$clang = Join-Path $vs 'VC/Tools/Llvm/x64/bin/clang.exe'
if (!(Test-Path $clang)) { throw 'Visual Studio C++ Clang tools required' }
$runtime = Get-ChildItem (Join-Path $vs 'VC/Tools/Llvm/x64/lib/clang') -Directory | Sort-Object { [int]$_.Name.Split('.')[0] } -Descending | Select-Object -First 1
$batch = Join-Path $root 'artifacts/windows-gate.cmd'
@"
@echo off
call "$vs/VC/Auxiliary/Build/vcvars64.bat"
if errorlevel 1 exit /b 1
set "CC=$clang"
set "PATH=$($runtime.FullName)/lib/windows;%PATH%"
python "$root/scripts/r6-isolated.py" pnpm gate
"@ | Set-Content -LiteralPath $batch -Encoding ascii
& $batch
if ($LASTEXITCODE -ne 0) { throw 'Windows root gate failed' }
