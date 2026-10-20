$ErrorActionPreference='Stop'
Set-Location -LiteralPath 'C:\WorkSpace\Octoooo'
& 'C:\Users\satan\AppData\Local\Python\pythoncore-3.14-64\python.exe' artifacts/convergence-20261020/copy-browser.py
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$env:PLAYWRIGHT_BROWSERS_PATH='C:\WorkSpace\Octoooo\artifacts\convergence-20261020\playwright'
& 'C:/WorkSpace/Octoooo/artifacts/convergence-20261020/run-browser.ps1'
exit $LASTEXITCODE
