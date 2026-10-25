$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
python scripts/r6-isolated.py pnpm gate
if ($LASTEXITCODE -ne 0) { throw 'Windows root gate failed' }
python scripts/r6-isolated.py pnpm test:tooling
if ($LASTEXITCODE -ne 0) { throw 'Windows tooling tests failed' }
python scripts/r6-isolated.py pnpm test:smoke
if ($LASTEXITCODE -ne 0) { throw 'Windows built-artifact smoke tests failed' }
