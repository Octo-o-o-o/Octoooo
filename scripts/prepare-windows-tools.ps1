$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
$tools = Join-Path (Get-Location) 'artifacts/windows-tools'
New-Item -ItemType Directory -Force $tools | Out-Null
$lock = Get-Content -Raw surfaces/desktop/windows/dependencies.json | ConvertFrom-Json
foreach ($download in $lock.downloads) {
    $file = Join-Path $tools $download.file
    if (!(Test-Path -LiteralPath $file)) { Invoke-WebRequest -Uri $download.url -OutFile $file }
    $algorithm = if ($download.sha512) { 'SHA512' } else { 'SHA256' }
    $expected = if ($download.sha512) { $download.sha512 } else { $download.sha256 }
    if ((Get-FileHash -Algorithm $algorithm -LiteralPath $file).Hash.ToLowerInvariant() -ne $expected) { throw "Dependency hash mismatch: $($download.file)" }
}
if (!(Test-Path "$tools/node/node-v22.23.4-win-x64/node.exe")) { Expand-Archive "$tools/node-v22.23.4-win-x64.zip" "$tools/node" }
if (!(Test-Path "$tools/dotnet/dotnet.exe")) { Expand-Archive "$tools/dotnet.zip" "$tools/dotnet" }
if (!(Test-Path "$tools/node-v22.23.4/include/node/node_api.h")) { tar -xzf "$tools/node-v22.23.4-headers.tar.gz" -C $tools; if($LASTEXITCODE -ne 0){throw 'Node header extraction failed'} }
if (!(Test-Path "$tools/webview/Microsoft.WebView2.FixedVersionRuntime.154.0.4258.37.x64/msedgewebview2.exe")) {
    New-Item -ItemType Directory -Force "$tools/webview" | Out-Null
    & expand.exe "$tools/webview.cab" '-F:*' "$tools/webview" | Out-Null
    if($LASTEXITCODE -ne 0){throw 'WebView2 extraction failed'}
}
foreach($signed in @("$tools/node/node-v22.23.4-win-x64/node.exe", "$tools/webview/Microsoft.WebView2.FixedVersionRuntime.154.0.4258.37.x64/msedgewebview2.exe", "$tools/innosetup-6.7.3.exe")) {
    if((Get-AuthenticodeSignature -LiteralPath $signed).Status -ne 'Valid'){throw "Invalid vendor signature: $signed"}
}
if (!(Test-Path "$tools/Inno Setup/ISCC.exe")) {
    $target=Join-Path $tools 'Inno Setup'
    $process=Start-Process -FilePath "$tools/innosetup-6.7.3.exe" -ArgumentList @('/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART','/CURRENTUSER',('/DIR="'+$target+'"'),'/NOICONS') -WindowStyle Hidden -Wait -PassThru
    if($process.ExitCode -ne 0){throw 'Inno Setup build-tool installation failed'}
}
