param([Parameter(Mandatory=$true)][string]$Node,[Parameter(Mandatory=$true)][string]$Install,[Parameter(Mandatory=$true)][string]$Config)
$ErrorActionPreference = 'Stop'
# Run under the explicitly selected Host control account; task code requires another account/VM.
# Registration is a separate authorized OS action. This wrapper does not install a global service.
& $Node (Join-Path $Install 'dist/main.js') run $Config
exit $LASTEXITCODE
