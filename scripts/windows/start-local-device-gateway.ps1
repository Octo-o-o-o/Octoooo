param(
    [string]$RepoRoot = 'C:\WorkSpace\Octoooo',
    [string]$EnvFile = 'C:\WorkSpace\Octoooo\data\passport-pair-20261016\gateway-tls.env'
)
$ErrorActionPreference = 'Stop'
$node = Join-Path $RepoRoot 'artifacts\windows-project-runtime\node.exe'
$entry = Join-Path $RepoRoot 'scripts\windows\local-device-gateway.ts'
$logs = Join-Path $RepoRoot 'artifacts\gm800-reconnect-20261019'
foreach ($file in @($node,$entry,$EnvFile)) {
    if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw "Gateway runtime file unavailable: $file" }
}
# Do not replace another listener or start a second writer against the same database.
$occupied = Get-NetTCPConnection -State Listen -LocalPort 8787,9443 -ErrorAction SilentlyContinue
if ($occupied) { throw 'Gateway ports are already occupied; refusing a duplicate instance' }
New-Item -ItemType Directory -Path $logs -Force | Out-Null
Set-Location -LiteralPath $RepoRoot
$env:DOTENV_CONFIG_PATH = $EnvFile
while ($true) {
    & $node --import tsx $entry 1>> (Join-Path $logs 'scheduled-gateway.log') 2>> (Join-Path $logs 'scheduled-gateway-error.log')
    $code = $LASTEXITCODE
    ('{0:o} Gateway exited ({1}); restarting in 5 seconds.' -f (Get-Date),$code) | Add-Content (Join-Path $logs 'supervisor.log')
    Start-Sleep -Seconds 5
    # A listener may have been restored by another operator; never start a duplicate.
    while (Get-NetTCPConnection -State Listen -LocalPort 8787,9443 -ErrorAction SilentlyContinue) {
        Start-Sleep -Seconds 5
    }
}
