$ErrorActionPreference='Stop'
$workspace=[IO.Path]::GetFullPath('C:\WorkSpace\Octoooo')
Set-Location -LiteralPath $workspace
$evidence=Join-Path $workspace 'docs\review\2026-10-20-main-reconciliation\evidence'
& scp -q (Join-Path $evidence 'commands\cleanup-remote.sh') mbp-lan:WorkSpace/Anyvia-reconcile-native-20261020-c7f2/cleanup-remote.sh
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& ssh -o BatchMode=yes -o ConnectTimeout=8 mbp-lan 'cd "$HOME/WorkSpace/Anyvia-reconcile-native-20261020-c7f2" && bash cleanup-remote.sh'
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$targets=@(
 (Join-Path $workspace 'artifacts\convergence-20261020'),
 (Join-Path $workspace 'artifacts\review-native-docs-c94bff67'),
 (Join-Path $workspace 'artifacts\review-core-docs-c94bff67'),
 (Join-Path $workspace 'surfaces\desktop\windows\Anyvia\bin'),
 (Join-Path $workspace 'surfaces\desktop\windows\Anyvia\obj')
)
$targets+=@(Get-ChildItem -LiteralPath (Join-Path $workspace 'artifacts') -Directory -Filter 'windows-stage-convergence-20261020-*' | ForEach-Object FullName)
$verified=@()
foreach ($target in $targets) {
 if (!(Test-Path -LiteralPath $target)) { continue }
 $resolved=(Resolve-Path -LiteralPath $target).ProviderPath
 if (!$resolved.StartsWith($workspace+'\',[StringComparison]::OrdinalIgnoreCase) -or $resolved -eq $workspace) { throw ('Unsafe cleanup path '+$resolved) }
 if ((Get-Item -LiteralPath $resolved -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw ('Refuse cleanup reparse root '+$resolved) }
 $verified+=$resolved
}
$processes=@(Get-CimInstance Win32_Process | Where-Object { $exe=$_.ExecutablePath; $exe -and @($verified | Where-Object { $exe.StartsWith($_+'\',[StringComparison]::OrdinalIgnoreCase) }).Count -gt 0 })
if ($processes.Count -gt 0) { throw ('Task tools still running: '+(($processes | Select-Object -ExpandProperty ProcessId)-join ',')) }
$results=@()
foreach ($target in $verified) {
 Remove-Item -LiteralPath $target -Recurse -Force
 if (Test-Path -LiteralPath $target) { throw ('Cleanup incomplete '+$target) }
 $results+=@{path=$target;removed=$true}
}
# Known orphan directories contain no checkout, commit or user source.
$empty='C:\WorkSpace\Octoooo-ai-native-delivery'
if (Test-Path -LiteralPath $empty) {
 $resolved=(Resolve-Path -LiteralPath $empty).ProviderPath
 if ($resolved -ne $empty -or ((Get-Item -LiteralPath $empty -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) -or @(Get-ChildItem -LiteralPath $empty -Force).Count -ne 0) { throw 'Former delivery directory is no longer empty ordinary directory' }
 Remove-Item -LiteralPath $empty
 $results+=@{path=$empty;removed=$true}
}
$orphan='C:\Users\satan\.codex\worktrees\anyvia-ai-native'
if (Test-Path -LiteralPath $orphan) {
 $resolved=(Resolve-Path -LiteralPath $orphan).ProviderPath
 $items=@(Get-ChildItem -LiteralPath $orphan -Force)
 if ($resolved -ne $orphan -or ((Get-Item -LiteralPath $orphan -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) -or $items.Count -ne 1 -or $items[0].Name -ne '.codex-worktree-name' -or $items[0].PSIsContainer -or ($items[0].Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Former worktree contains unexpected files' }
 Remove-Item -LiteralPath (Join-Path $orphan '.codex-worktree-name')
 Remove-Item -LiteralPath $orphan
 $results+=@{path=$orphan;removed=$true}
}
@{completedAt=[DateTime]::UtcNow.ToString('o');removed=$results;preserved=@('daily databases and services','ignored Harmony personal signing config','other tasks and products','normal workspace dependencies and runtime')} | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $evidence 'cleanup-result.json') -Encoding utf8
Write-Output ('Removed '+$results.Count+' verified local task paths')
