$ErrorActionPreference = 'Stop'
& 'C:\ProgramData\CodexAdminBridge\Invoke-Admin.ps1' -ScriptPath 'C:\WorkSpace\Octoooo\artifacts\convergence-20261020\admin-gate.ps1' -WorkingDirectory 'C:\WorkSpace\Octoooo' -TimeoutSeconds 2100
exit $LASTEXITCODE
