$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
Set-Location $root
$tools = Join-Path $root 'artifacts/windows-tools'
$out = Join-Path $root 'artifacts/windows-native'
New-Item -ItemType Directory -Force $out | Out-Null
$vs = & 'C:/Program Files (x86)/Microsoft Visual Studio/Installer/vswhere.exe' -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (!$vs) { throw 'Visual Studio C++ build tools required' }
$vc = Join-Path $vs 'VC/Auxiliary/Build/vcvars64.bat'
$source = Join-Path $root 'surfaces/desktop/windows/native/private_fs.cc'
$headers = Join-Path $tools 'node-v22.23.4/include/node'
$lib = Join-Path $tools 'node-v22.23.4-win-x64.lib'
$binary = Join-Path $out 'anyvia-private-fs.node'
$obj = Join-Path $out 'private_fs.obj'
# Paths are build-controlled, never user document input.
$batch = Join-Path $out "compile.cmd"
@"
@echo off
call "$vc"
cl /nologo /LD /MT /EHsc /std:c++17 /I"$headers" "$source" /Fo"$obj" /link "$lib" advapi32.lib crypt32.lib /OUT:"$binary"
if errorlevel 1 exit /b 1
cl /nologo /MT /EHsc /std:c++17 "$root/surfaces/desktop/windows/native/decoder.cc" /Fo"$out/decoder.obj" /link advapi32.lib userenv.lib ole32.lib onecore.lib psapi.lib /OUT:"$out/anyvia-decoder.exe"
if errorlevel 1 exit /b 1
cl /nologo /LD /MT /EHsc /std:c++17 /I"$headers" "$root/surfaces/desktop/windows/native/fs_fixture.cc" /Fo"$out/fs_fixture.obj" /link "$lib" advapi32.lib crypt32.lib /OUT:"$out/anyvia-fs-fixture.node"
if errorlevel 1 exit /b 1
cl /nologo /MT /EHsc /std:c++17 "$root/surfaces/desktop/windows/native/cli_fixture.cc" /Fo"$out/cli_fixture.obj" /link /OUT:"$out/anyvia-cli-fixture.exe"
"@ | Set-Content -Encoding ascii -LiteralPath $batch
& $batch
if ($LASTEXITCODE -ne 0) { throw 'Native private filesystem build failed' }
