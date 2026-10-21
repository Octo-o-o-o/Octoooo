param([string]$Installer = '', [string]$Evidence = '')
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
if (!$Installer) { $version = (Get-Content -LiteralPath package.json -Raw | ConvertFrom-Json).version; $Installer = (Resolve-Path "artifacts/windows-installer/Anyvia-$version-windows-x64-setup.exe").Path }
if (!$Evidence) { $Evidence = Join-Path (Get-Location) ('artifacts/windows-installed-' + [guid]::NewGuid().ToString('N')) }
New-Item -ItemType Directory -Force $Evidence | Out-Null
$testRoot = Join-Path $Evidence '安装 验收'
$installRoot = Join-Path $testRoot 'App'
$dataRoot = Join-Path $testRoot 'Private Data'
$results = [System.Collections.Generic.List[object]]::new()
$uninstallKey = 'HKCU:/Software/Microsoft/Windows/CurrentVersion/Uninstall/{C1DB6A1C-7B55-4B80-9DBD-4FE2321B3817}_is1'
if (Test-Path $uninstallKey) { throw 'An Anyvia install is registered; preserve it and use a separate test user' }
function Run-Installer([string]$label) {
    $process = Start-Process -FilePath $Installer -ArgumentList @('/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART','/CURRENTUSER','/TASKS=',('/DIR="'+$installRoot+'"'),('/LOG="'+(Join-Path $Evidence ($label+'.log'))+'"')) -WindowStyle Hidden -PassThru -Wait
    $results.Add(@{name=$label;exitCode=$process.ExitCode;passed=$process.ExitCode -eq 0})
    if($process.ExitCode -ne 0){throw "$label failed"}
}
$savedPath = $env:PATH
$started = [System.Collections.Generic.List[int]]::new()
try {
    Run-Installer 'install'
    $app = Join-Path $installRoot 'Anyvia.exe'
    if(!(Test-Path $app)){throw 'Installed app missing'}
    $env:PATH = "$env:SystemRoot/System32;$env:SystemRoot"
    $process = Start-Process -FilePath $app -ArgumentList @('--walkthrough',('"'+$dataRoot+'"'),('"'+$Evidence+'"')) -PassThru
    $started.Add($process.Id)
    if(!$process.WaitForExit(150000)){Stop-Process -Id $process.Id;throw 'Installed walkthrough timeout'}
    $results.Add(@{name='installed-programmatic-walkthrough-without-developer-PATH';exitCode=$process.ExitCode;passed=$process.ExitCode -eq 0})
    if($process.ExitCode -ne 0){throw 'Installed walkthrough failed'}
    $files = @('gateway.env','windows-desktop.json','data/gateway.sqlite')
    $before=@{};foreach($file in $files){$before[$file]=(Get-FileHash -LiteralPath (Join-Path $dataRoot $file)).Hash}
    Run-Installer 'reinstall'
    foreach($file in $files){if((Get-FileHash -LiteralPath (Join-Path $dataRoot $file)).Hash -ne $before[$file]){throw "Reinstall changed $file"}}
    $results.Add(@{name='reinstall-preserves-database-keys-preferences';passed=$true})
    $probeHome=Join-Path $testRoot 'Parent Crash Data';$probeFile=Join-Path $Evidence 'parent-probe.json'
    $parent=Start-Process -FilePath $app -ArgumentList @('--job-probe',('"'+$probeHome+'"'),('"'+$probeFile+'"')) -PassThru
    $started.Add($parent.Id)
    # 冷启动准备与退出后的五秒清理上限分别计时；必须拿到真实 owned child 再终止父进程。
    for($i=0;$i -lt 450 -and !(Test-Path $probeFile) -and !$parent.HasExited;$i++){Start-Sleep -Milliseconds 200}
    if(!(Test-Path $probeFile)){throw 'Parent probe unavailable'}
    $probe=Get-Content -Raw $probeFile | ConvertFrom-Json
    if($probe.error -or $probe.parent -ne $parent.Id -or !$probe.child){throw 'Parent probe did not start owned child'}
    Stop-Process -Id $parent.Id
    for($i=0;$i -lt 50 -and (Get-Process -Id $probe.child -ErrorAction SilentlyContinue);$i++){Start-Sleep -Milliseconds 100}
    if(Get-Process -Id $probe.child -ErrorAction SilentlyContinue){throw 'Owned child survived parent crash'}
    $results.Add(@{name='job-object-kills-owned-child-on-parent-termination';passed=$true})
    $first=Start-Process -FilePath $app -ArgumentList @('--home',('"'+$probeHome+'"')) -PassThru
    $started.Add($first.Id);Start-Sleep -Seconds 3
    $second=Start-Process -FilePath $app -ArgumentList @('--home',('"'+$probeHome+'"')) -PassThru
    if(!$second.WaitForExit(5000)){Stop-Process -Id $second.Id;throw 'Second instance remained running'}
    if($first.HasExited){throw 'First instance exited unexpectedly'}
    $results.Add(@{name='native-instance-mutex';passed=$true;secondExitCode=$second.ExitCode})
    Stop-Process -Id $first.Id;Start-Sleep -Seconds 1
    $uninstaller=Join-Path $installRoot 'unins000.exe'
    $uninstall=Start-Process -FilePath $uninstaller -ArgumentList @('/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART',('/LOG="'+(Join-Path $Evidence 'uninstall.log')+'"')) -WindowStyle Hidden -Wait -PassThru
    if($uninstall.ExitCode -ne 0){throw 'Uninstall failed'}
    foreach($file in $files){if((Get-FileHash -LiteralPath (Join-Path $dataRoot $file)).Hash -ne $before[$file]){throw "Uninstall changed $file"}}
    if(Test-Path $app){throw 'Uninstall left application executable'}
    $results.Add(@{name='uninstall-preserves-data-and-removes-app';passed=$true;exitCode=$uninstall.ExitCode})
} catch { $results.Add(@{name='test-failure';passed=$false;error=$_.Exception.Message}); throw }
finally {
    $env:PATH=$savedPath
    foreach($id in $started){$p=Get-Process -Id $id -ErrorAction SilentlyContinue;if($p -and $p.Path -eq (Join-Path $installRoot 'Anyvia.exe')){Stop-Process -Id $id}}
    @{installer=$Installer;installerSHA256=(Get-FileHash -LiteralPath $Installer).Hash.ToLowerInvariant();environment='Programmatic Windows host walkthrough; runtime PATH excludes developer tools. NOT a clean-machine or physical-click acceptance.';osVersion=[System.Environment]::OSVersion.VersionString;githubActions=($env:GITHUB_ACTIONS -eq 'true');results=$results;passed=(@($results|Where-Object {!$_.passed}).Count -eq 0)} | ConvertTo-Json -Depth 8 | Set-Content (Join-Path $Evidence 'installation-results.json')
    Write-Output $Evidence
}
