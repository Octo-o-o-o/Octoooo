$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
$version = (Get-Content -LiteralPath package.json -Raw | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Windows installer requires a numeric release version' }
& "$PSScriptRoot/prepare-windows-tools.ps1"
$tools = (Resolve-Path artifacts/windows-tools).Path
$env:PATH = "$tools/node/node-v22.23.2-win-x64;" + $env:PATH
& pnpm build:packages
if($LASTEXITCODE -ne 0){throw 'Workspace package build failed'}
& "$PSScriptRoot/build-windows-native.ps1"
& "$PSScriptRoot/runtime/install-windows-runtime.ps1" -Destination (Join-Path (Get-Location) 'artifacts/windows-project-runtime') | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Project runtime verification failed' }
$stage = Join-Path (Get-Location) ('artifacts/windows-stage-' + [guid]::NewGuid().ToString('N'))
& "$tools/node/node-v22.23.2-win-x64/node.exe" node_modules/tsx/dist/cli.mjs scripts/build-windows.ts --stage $stage
if($LASTEXITCODE -ne 0){throw 'Windows gateway stage failed'}
& "$PSScriptRoot/build-windows-brand.ps1"
& "$tools/dotnet/dotnet.exe" publish surfaces/desktop/windows/Anyvia/Anyvia.csproj -c Release -o $stage --self-contained true -p:RestoreLockedMode=true "-p:Version=$version"
if($LASTEXITCODE -ne 0){throw '.NET publish failed'}
$stage = (Resolve-Path $stage).Path
Copy-Item -Recurse -LiteralPath "$tools/webview/Microsoft.WebView2.FixedVersionRuntime.154.0.4258.37.x64" -Destination "$stage/WebView2"
$eula = Join-Path $tools 'webview-eula.json'
if (!(Test-Path $eula)) { Invoke-WebRequest 'https://developer.microsoft.com/microsoft-edge/api/eula/webview2?locale=en-us&fixed=true' -OutFile $eula }
$fixedHtml = (Get-Content -Raw -Encoding UTF8 $eula | ConvertFrom-Json).fixedHtml
[System.IO.File]::WriteAllText("$stage/WEBVIEW2-FIXED-LICENSE.html", $fixedHtml, [System.Text.UTF8Encoding]::new($false))
if ((Get-FileHash "$stage/WEBVIEW2-FIXED-LICENSE.html").Hash.ToLowerInvariant() -ne '13abe52770be9206cd86a6f4564c2923813d4fbaef8913d6a8704e4ec5c51b03') { throw 'WebView2 license changed; review terms before updating the pinned license' }
$nugetRoot = if($env:NUGET_PACKAGES) { $env:NUGET_PACKAGES } else { Join-Path $env:USERPROFILE '.nuget/packages' }
Copy-Item "$nugetRoot/microsoft.web.webview2/1.0.4191.47/LICENSE.txt" "$stage/WEBVIEW2-SDK-LICENSE.txt"
Copy-Item "$tools/dotnet/LICENSE.txt" "$stage/DOTNET-LICENSE.txt"
Copy-Item "$tools/dotnet/ThirdPartyNotices.txt" "$stage/DOTNET-THIRD-PARTY-NOTICES.txt"
Copy-Item surfaces/desktop/windows/dependencies.json "$stage/windows-dependencies.json"
Copy-Item surfaces/desktop/windows/README.md "$stage/WINDOWS-README.md"
$shellIcon = 'anyvia-shell-' + (Get-FileHash -LiteralPath surfaces/desktop/windows/Anyvia/Assets/anyvia.ico -Algorithm SHA256).Hash.ToLowerInvariant() + '.ico'
New-Item -ItemType Directory -Path (Join-Path $stage 'icons') -Force | Out-Null
Copy-Item -LiteralPath surfaces/desktop/windows/Anyvia/Assets/anyvia.ico -Destination (Join-Path $stage "icons/$shellIcon")
Copy-Item -LiteralPath surfaces/desktop/windows/Anyvia/Assets/windows-brand.json -Destination (Join-Path $stage 'WINDOWS-BRAND.json')
& "$tools/node/node-v22.23.2-win-x64/node.exe" scripts/windows-stage-manifest.mjs $stage
if($LASTEXITCODE -ne 0){throw 'Final Windows stage manifest failed'}
& "$tools/node/node-v22.23.2-win-x64/node.exe" scripts/windows-stage-manifest.mjs $stage --check
if($LASTEXITCODE -ne 0){throw 'Final Windows stage changed'}
# An unsigned candidate is intentional without publisher credentials. Do not
# replace official Microsoft/Node signatures or manufacture a signing identity.
& "$tools/Inno Setup/ISCC.exe" "/DStage=$stage" "/DAppVersion=$version" "/DShellIconFile=$shellIcon" surfaces/desktop/windows/installer.iss
if($LASTEXITCODE -ne 0){throw 'Inno Setup compilation failed'}
Get-FileHash -LiteralPath "artifacts/windows-installer/Anyvia-$version-windows-x64-setup.exe"
