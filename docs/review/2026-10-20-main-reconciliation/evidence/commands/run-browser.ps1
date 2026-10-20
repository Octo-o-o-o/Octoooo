$ErrorActionPreference='Stop'
Set-Location -LiteralPath 'C:\WorkSpace\Octoooo'
& 'C:\Users\satan\AppData\Local\Python\pythoncore-3.14-64\python.exe' scripts/r6-isolated.py pnpm exec vitest run --config vitest.browser.config.ts tests/personal-artifacts-ui.test.ts tests/personal-cloud-backup-ui.test.ts tests/personal-workspace-ui.test.ts tests/personal-focus-ui.test.ts
exit $LASTEXITCODE
