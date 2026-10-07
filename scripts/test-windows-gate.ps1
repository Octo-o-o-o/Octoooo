$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
python scripts/r6-isolated.py pnpm gate
if ($LASTEXITCODE -ne 0) { throw 'Windows root gate failed' }
