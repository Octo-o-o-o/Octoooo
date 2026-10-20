$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath 'C:\WorkSpace\Octoooo'
$taskRoot = 'C:\WorkSpace\Octoooo\artifacts\convergence-20261020'
$stage = 'C:\WorkSpace\Octoooo\artifacts\windows-stage-convergence-20261020-c7f7'
$env:CI = 'true'
foreach ($name in @([Environment]::GetEnvironmentVariables().Keys)) { if ([string]$name -match '^(OCTO_|DOTENV_|NODE_OPTIONS$|ANYVIA_HOME$)') { [Environment]::SetEnvironmentVariable([string]$name,$null,'Process') } }
$nodePath = (Get-Command node.exe).Source
if ((& $nodePath --version) -ne 'v22.23.2') { throw 'Official Node 22.23.2 build host required' }
& $nodePath node_modules/tsx/dist/cli.mjs scripts/build-windows.ts --stage $stage
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& (Join-Path $taskRoot 'dotnet-sdk\dotnet.exe') publish surfaces/desktop/windows/Anyvia/Anyvia.csproj -c Release -p:RestoreLockedMode=true -o $stage
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$lock = Get-Content -LiteralPath 'surfaces\desktop\windows\dependencies.json' -Raw | ConvertFrom-Json
$dep = $lock.downloads | Where-Object file -EQ 'webview.cab'
$cab = Join-Path $taskRoot 'webview.cab'
$extract = Join-Path $taskRoot 'webview'
if (!(Test-Path -LiteralPath $cab)) { Invoke-WebRequest -Uri $dep.url -OutFile $cab }
if ((Get-FileHash -LiteralPath $cab -Algorithm SHA256).Hash.ToLowerInvariant() -ne $dep.sha256) { throw 'WebView2 hash mismatch' }
New-Item -ItemType Directory -Path $extract -Force | Out-Null
if (!(Test-Path -LiteralPath (Join-Path $extract 'Microsoft.WebView2.FixedVersionRuntime.154.0.4258.37.x64/msedgewebview2.exe'))) { & expand.exe $cab '-F:*' $extract | Out-Null }
if ($LASTEXITCODE -ne 0) { throw 'WebView2 extraction failed' }
$runtime = Join-Path $extract 'Microsoft.WebView2.FixedVersionRuntime.154.0.4258.37.x64'
if ((Get-AuthenticodeSignature -LiteralPath (Join-Path $runtime 'msedgewebview2.exe')).Status -ne 'Valid') { throw 'WebView2 signature invalid' }
Copy-Item -LiteralPath $runtime -Destination (Join-Path $stage 'WebView2') -Recurse
& $nodePath scripts/windows-stage-manifest.mjs $stage
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& $nodePath scripts/windows-stage-manifest.mjs $stage --check
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$evidence = Join-Path $taskRoot 'windows-walkthrough-final'
New-Item -ItemType Directory -Path $evidence | Out-Null
$syntheticHome = Join-Path $taskRoot 'windows-synthetic-home-final'
$process = Start-Process -FilePath (Join-Path $stage 'Anyvia.exe') -ArgumentList @('--walkthrough',('"'+$syntheticHome+'"'),('"'+$evidence+'"')) -WindowStyle Hidden -PassThru
if (!$process.WaitForExit(240000)) { Stop-Process -Id $process.Id; throw 'Synthetic walkthrough timeout' }
exit $process.ExitCode



