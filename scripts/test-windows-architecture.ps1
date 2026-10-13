param([switch]$Firmware)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
Set-Location $root
$vs = & 'C:/Program Files (x86)/Microsoft Visual Studio/Installer/vswhere.exe' -latest -property installationPath
if (!$vs) { throw 'Visual Studio C++ toolchain required' }
$clang = Join-Path $vs 'VC/Tools/Llvm/x64/bin/clang.exe'
if (!(Test-Path $clang)) { throw 'Install the Visual Studio C++ Clang tools' }
$runtime = Get-ChildItem (Join-Path $vs 'VC/Tools/Llvm/x64/lib/clang') -Directory | Sort-Object { [int]$_.Name.Split('.')[0] } -Descending | Select-Object -First 1
$batch = Join-Path $root 'artifacts/windows-architecture.cmd'
$test = if($Firmware){'node_modules/vitest/vitest.mjs" run "tests/firmware-assistant-client.test.ts'}else{'node_modules/tsx/dist/cli.mjs" "scripts/test-architecture-package.ts'}
@"
@echo off
call "$vs/VC/Auxiliary/Build/vcvars64.bat"
if errorlevel 1 exit /b 1
set "CC=$clang"
set "PATH=$($runtime.FullName)/lib/windows;%PATH%"
"$root/artifacts/windows-tools/node/node-v22.23.2-win-x64/node.exe" "$test"
"@ | Set-Content -LiteralPath $batch -Encoding ascii
& $batch
if ($LASTEXITCODE -ne 0) { throw 'Independent architecture package gate failed' }
