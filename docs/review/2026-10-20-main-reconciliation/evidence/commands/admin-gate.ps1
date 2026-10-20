$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath 'C:\WorkSpace\Octoooo'
$pnpmRoot = 'C:\Users\satan\AppData\Local\Packages\OpenAI.Codex_2p2nqsd0c76g0\LocalCache\Local\pnpm\package-manager-store\v11\links\@pnpm\exe\11.20.0\1f44ce852f6aa8212d1bcf14da03d84decaae3ffd216b42408aa19a2d99121b5\node_modules\@pnpm\exe'
$env:ANYVIA_TEST_PNPM_CLI = Join-Path $pnpmRoot 'dist\pnpm.mjs'
$env:PATH = $pnpmRoot + ';C:\Users\satan\AppData\Roaming\fnm\node-versions\v22.23.2\installation;C:\Users\satan\AppData\Local\Programs\Git\cmd;C:\Users\satan\AppData\Local\Programs\Git\usr\bin;' + $env:PATH
& 'C:\Users\satan\AppData\Local\Python\pythoncore-3.14-64\python.exe' scripts/r6-isolated.py pnpm.exe gate
exit $LASTEXITCODE
