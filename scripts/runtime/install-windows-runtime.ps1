param([Parameter(Mandatory=$true)][string]$Destination)
$ErrorActionPreference = 'Stop'
if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT -or -not [Environment]::Is64BitProcess) { throw 'Windows x64 runtime required' }
$policyBytes = [IO.File]::ReadAllBytes((Join-Path $PSScriptRoot 'windows-x64-node22-ipc2.json'))
$policy = [Text.Encoding]::UTF8.GetString($policyBytes) | ConvertFrom-Json
$sources = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'runtime-sources.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if ($policy.schema -ne 1 -or $policy.version -ne $sources.node.version -or $policy.source_sha256 -ne $sources.node.source_sha256 -or $policy.patch_sha256 -ne $sources.node.patch_sha256 -or $policy.child_process_sha256 -ne $sources.node.patched_child_process_sha256) { throw 'Project runtime source policy mismatch' }
if ((Get-FileHash -LiteralPath (Join-Path $PSScriptRoot $sources.node.patch) -Algorithm SHA256).Hash.ToLowerInvariant() -ne $policy.patch_sha256) { throw 'Project runtime patch mismatch' }
$policyHasher = [Security.Cryptography.SHA256]::Create()
try { $policyDigest = [BitConverter]::ToString($policyHasher.ComputeHash($policyBytes)).Replace('-', '').ToLowerInvariant() } finally { $policyHasher.Dispose() }
if ($policyDigest -ne $sources.node.delivery.policy_sha256 -or $policy.archive -ne $sources.node.delivery.archive -or $policy.archive_sha256 -ne $sources.node.delivery.archive_sha256 -or $policy.node_sha256 -ne $sources.node.delivery.node_sha256 -or $policy.archive -notmatch '^[A-Za-z0-9._-]+\.zip$') { throw 'Project runtime delivery policy mismatch' }
$Destination = [IO.Path]::GetFullPath($Destination)
if ($Destination -match '[\r\n"]' -or $Destination -eq [IO.Path]::GetPathRoot($Destination)) { throw 'Unsafe runtime destination' }
function Assert-OrdinaryPath([string]$Path) {
    $cursor = [IO.Path]::GetFullPath($Path)
    while ($cursor) {
        if (Test-Path -LiteralPath $cursor) {
            if ((Get-Item -LiteralPath $cursor -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Runtime path contains a reparse point' }
        }
        $parent = [IO.Path]::GetDirectoryName($cursor)
        if ($parent -eq $cursor) { break }
        $cursor = $parent
    }
}
Assert-OrdinaryPath $Destination
$expected = @{}
foreach ($file in $policy.files) {
    $name = [string]$file.path
    if ($name -match '(^/|\\|:|(^|/)\.\.?(/|$)|[\r\n])' -or $name.EndsWith('/') -or $expected.ContainsKey($name) -or $file.sha256 -notmatch '^[0-9a-f]{64}$') { throw 'Invalid or duplicate runtime member' }
    $expected.Add($name, $file)
}
if (-not $expected.ContainsKey('node.exe') -or -not $expected.ContainsKey('LICENSE') -or -not $expected.ContainsKey('node_modules/npm/bin/npm-cli.js')) { throw 'Incomplete project runtime policy' }
function Assert-Runtime([string]$Directory) {
    Assert-OrdinaryPath $Directory
    $seen = @{}
    foreach ($item in Get-ChildItem -LiteralPath $Directory -Recurse -Force) {
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Runtime member is a reparse point' }
        if ($item.PSIsContainer) { continue }
        $name = $item.FullName.Substring($Directory.TrimEnd('\').Length + 1).Replace('\', '/')
        if (-not $expected.ContainsKey($name) -or $seen.ContainsKey($name)) { throw 'Unexpected runtime file' }
        $entry = $expected[$name]
        if ($item.Length -ne $entry.bytes -or (Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash.ToLowerInvariant() -ne $entry.sha256) { throw 'Runtime file digest mismatch' }
        $seen.Add($name, $true)
    }
    if ($seen.Count -ne $expected.Count) { throw 'Runtime files missing' }
    # 先验证精确二进制摘要，再执行版本和 ABI 检查；不执行任意 PATH Node。
    $exe = Join-Path $Directory 'node.exe'
    $version = & $exe --version
    if ($LASTEXITCODE -ne 0 -or $version -ne $policy.version) { throw 'Project runtime version mismatch' }
    $probe = & $exe -p 'JSON.stringify({arch:process.arch,platform:process.platform,abi:process.versions.modules})'
    if ($LASTEXITCODE -ne 0) { throw 'Project runtime identity probe failed' }
    $identity = $probe | ConvertFrom-Json
    if ($identity.arch -ne $policy.arch -or $identity.platform -ne $policy.platform -or $identity.abi -ne $policy.abi) { throw 'Project runtime ABI mismatch' }
}
if (Test-Path -LiteralPath $Destination) {
    if (-not (Get-Item -LiteralPath $Destination).PSIsContainer) { throw 'Runtime destination is not a directory' }
    Assert-Runtime $Destination
} else {
    $archivePath = Join-Path $PSScriptRoot $policy.archive
    Assert-OrdinaryPath $archivePath
    $archiveStream = [IO.File]::Open($archivePath, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read)
    $temporary = $Destination + '.partial-' + [Guid]::NewGuid().ToString('N')
    $created = $false
    try {
        $hasher = [Security.Cryptography.SHA256]::Create()
        try { $digest = [BitConverter]::ToString($hasher.ComputeHash($archiveStream)).Replace('-', '').ToLowerInvariant() } finally { $hasher.Dispose() }
        if ($digest -ne $policy.archive_sha256 -or $archiveStream.Length -ne $policy.archive_bytes) { throw 'Project runtime archive digest mismatch' }
        $archiveStream.Position = 0
        Add-Type -AssemblyName System.IO.Compression
        $zip = New-Object IO.Compression.ZipArchive($archiveStream, [IO.Compression.ZipArchiveMode]::Read, $true)
        try {
            $seen = @{}
            foreach ($entry in $zip.Entries) {
                $name = $entry.FullName
                if (-not $expected.ContainsKey($name) -or $seen.ContainsKey($name) -or $entry.Length -ne $expected[$name].bytes -or (($entry.ExternalAttributes -shr 16) -band 61440) -ne 32768) { throw 'Invalid runtime archive member' }
                $seen.Add($name, $true)
            }
            if ($seen.Count -ne $expected.Count) { throw 'Incomplete runtime archive' }
            [IO.Directory]::CreateDirectory($temporary) | Out-Null
            $created = $true
            foreach ($entry in $zip.Entries) {
                $target = [IO.Path]::GetFullPath((Join-Path $temporary $entry.FullName))
                if (-not $target.StartsWith($temporary + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Runtime archive path escaped' }
                [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target)) | Out-Null
                $inputStream = $entry.Open()
                try {
                    $outputStream = [IO.File]::Open($target, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
                    try { $inputStream.CopyTo($outputStream) } finally { $outputStream.Dispose() }
                } finally { $inputStream.Dispose() }
            }
        } finally { $zip.Dispose() }
        Assert-Runtime $temporary
        # 不替换已有目录；同一卷的目录 rename 在最终目标已出现时直接失败。
        [IO.Directory]::Move($temporary, $Destination)
        $created = $false
    } finally {
        $archiveStream.Dispose()
        if ($created -and (Test-Path -LiteralPath $temporary)) {
            $resolvedTemporary = [IO.Path]::GetFullPath($temporary)
            if (-not $resolvedTemporary.StartsWith($Destination + '.partial-', [StringComparison]::OrdinalIgnoreCase)) { throw 'Refusing temporary runtime cleanup' }
            Assert-OrdinaryPath $resolvedTemporary
            Remove-Item -LiteralPath $resolvedTemporary -Recurse -Force
        }
    }
}
@{ directory=$Destination; node=(Join-Path $Destination 'node.exe'); version=$policy.version; sha256=$policy.node_sha256; signature='Unsigned project runtime'; files=$expected.Count } | ConvertTo-Json -Compress
