<#
.SYNOPSIS
  KEI Fabric 测试产物与 PostgreSQL 瘦身工具（D5 防撑爆硬盘守卫）。
  默认以只读预览模式（DryRun）运行；传入 -Apply 才会真正清理白名单内的可再生临时产物。
  严禁删除源码、最终报告（report.md / review.md / decision.md）、冻结清单及运行中数据库，自动跳过符号链接/目录联接。
#>
param(
    [switch]$Apply,
    [switch]$IncludeHistoricalBuilds,
    [switch]$IncludeHistoricalPg,
    [switch]$CheckSpaceOnly,
    [string]$ExcludePattern = '',
    [int]$WarnFreeGiB = 15,
    [int]$RetentionDays = 7
)

$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path $PSScriptRoot -Parent
$EvidenceTests = 'E:\通用Agent工作区\evidence\评测集中台\Tests'
$PgRoot = 'E:\AgentRuntime\PostgreSQL\KEIFabric'
$SharedPgName = 'shared-test'

function Get-DriveFreeGiB([string]$DriveLetter = 'E') {
    $d = Get-PSDrive -Name $DriveLetter -ErrorAction Stop
    return [math]::Round($d.Free / 1GB, 2)
}

function Test-ReparsePoint([string]$Path) {
    try {
        $item = Get-Item -LiteralPath $Path -Force -ErrorAction Stop
        return [bool]($item.Attributes -band [IO.FileAttributes]::ReparsePoint)
    } catch {
        return $true
    }
}

function Get-DirBytesFast([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path)) { return 0 }
    if (Test-ReparsePoint $Path) { return 0 }
    $out = & robocopy $Path 'C:\__kei_null_measure__' /L /S /XJ /BYTES /NFL /NDL /NJH /NC /NS /NP /MT:8 2>$null
    foreach ($line in $out) {
        if ($line -match 'Bytes\s*:\s*(\d+)') {
            return [int64]$Matches[1]
        }
    }
    return 0
}

$freeBefore = Get-DriveFreeGiB 'E'
Write-Output ("E: drive free space: {0:N2} GiB (warn threshold: {1} GiB)" -f $freeBefore, $WarnFreeGiB)
if ($freeBefore -lt $WarnFreeGiB) {
    Write-Warning ("E: 盘可用空间低于 {0} GiB，建议运行 ./scripts/cleanup-artifacts.ps1 -Apply -IncludeHistoricalBuilds 瘦身！" -f $WarnFreeGiB)
}
if ($CheckSpaceOnly) {
    exit 0
}

$candidates = New-Object System.Collections.Generic.List[object]

# 1. 工作区常规可再生临时目录（安全默认范围）
$workspaceTempDirs = @(
    (Join-Path $ProjectRoot '.tmp\browser-results'),
    (Join-Path $ProjectRoot 'frontend\test-results'),
    (Join-Path $ProjectRoot 'frontend\playwright-report')
)
foreach ($p in $workspaceTempDirs) {
    if ((Test-Path -LiteralPath $p) -and (-not (Test-ReparsePoint $p))) {
        $bytes = Get-DirBytesFast $p
        if ($bytes -gt 0) {
            $candidates.Add([pscustomobject]@{ Category = 'workspace-temp'; Path = $p; Bytes = $bytes })
        }
    }
}

# 2. 证据目录内的巨型临时构建/依赖副本（通过目录名 + 结构特征精准识别，保留所有 report.md / review.md / decision.md / coordinator / technical / candidate-sha256.txt）
if ($IncludeHistoricalBuilds -and (Test-Path -LiteralPath $EvidenceTests)) {
    $tempDirPattern = '^(node_modules|\.venv|__pycache__|\.pytest_cache|build-[ab]|sealed\d*-[ab]|browsertest-[ab]|verified\d*-[ab]|p01fix-[ab]|workspace-types-.*|edge-profile.*|user-data.*|dist)$'
    $stageDirs = Get-ChildItem -LiteralPath $EvidenceTests -Directory -ErrorAction SilentlyContinue
    $keptRoots = New-Object System.Collections.Generic.List[string]
    foreach ($sd in $stageDirs) {
        if (Test-ReparsePoint $sd.FullName) { continue }
        $rawTargets = New-Object System.Collections.Generic.List[string]

        # 2a. 按名称命中明显临时目录（depth <= 4）
        $namedHits = Get-ChildItem -LiteralPath $sd.FullName -Directory -Recurse -Depth 4 -ErrorAction SilentlyContinue |
            Where-Object {
                $_.Name -match $tempDirPattern -and
                (-not (Test-ReparsePoint $_.FullName)) -and
                (-not ($ExcludePattern -and ($_.FullName -match $ExcludePattern))) -and
                ($_.FullName -notmatch '\\candidate\\' -or $_.Name -in @('node_modules', '.venv'))
            }
        foreach ($h in $namedHits) { $rawTargets.Add($h.FullName) }

        # 2b. 按结构特征命中 dev/ 下的任意试构建/试跑整树拷贝（含 frontend/ 或 package.json 或 node_modules 或 pgdata 或 browser-profile）
        $devDirs = Get-ChildItem -LiteralPath $sd.FullName -Directory -Recurse -Depth 2 -Filter 'dev' -ErrorAction SilentlyContinue |
            Where-Object { (-not (Test-ReparsePoint $_.FullName)) -and (-not ($ExcludePattern -and ($_.FullName -match $ExcludePattern))) }
        foreach ($dd in $devDirs) {
            $children = Get-ChildItem -LiteralPath $dd.FullName -Directory -ErrorAction SilentlyContinue
            foreach ($ch in $children) {
                if (Test-ReparsePoint $ch.FullName) { continue }
                $isStagingCopy = (
                    (Test-Path -LiteralPath (Join-Path $ch.FullName 'frontend')) -or
                    (Test-Path -LiteralPath (Join-Path $ch.FullName 'node_modules')) -or
                    (Test-Path -LiteralPath (Join-Path $ch.FullName 'package.json')) -or
                    (Test-Path -LiteralPath (Join-Path $ch.FullName 'PG_VERSION')) -or
                    (Test-Path -LiteralPath (Join-Path $ch.FullName 'dist')) -or
                    (Test-Path -LiteralPath (Join-Path $ch.FullName 'backend\src')) -or
                    (Test-Path -LiteralPath (Join-Path $ch.FullName 'Default\Cache'))
                )
                if ($isStagingCopy) {
                    $rawTargets.Add($ch.FullName)
                }
            }
        }

        # 去重：已被父路径覆盖的子路径不重复计入
        foreach ($pathStr in ($rawTargets | Sort-Object -Unique | Sort-Object { $_.Length })) {
            $covered = $false
            foreach ($k in $keptRoots) {
                if ($pathStr.StartsWith($k + '\', [System.StringComparison]::OrdinalIgnoreCase)) {
                    $covered = $true; break
                }
            }
            if (-not $covered) {
                $keptRoots.Add($pathStr)
                $bytes = Get-DirBytesFast $pathStr
                if ($bytes -gt 0) {
                    $candidates.Add([pscustomobject]@{ Category = 'evidence-temp-build'; Path = $pathStr; Bytes = $bytes })
                }
            }
        }
    }
}

# 3. 历史旧 PostgreSQL 独立集群（仅当无运行中 postgres 进程，且保留 shared-test 与最近活跃的 review02）
if ($IncludeHistoricalPg -and (Test-Path -LiteralPath $PgRoot)) {
    $runningPg = Get-Process -Name 'postgres' -ErrorAction SilentlyContinue
    if ($runningPg) {
        Write-Warning "检测到运行中的 postgres 进程，跳过 PostgreSQL 历史集群清理。"
    } else {
        $pgKeep = @($SharedPgName, 'review02')
        $stagePgDirs = Get-ChildItem -LiteralPath $PgRoot -Directory -ErrorAction SilentlyContinue
        foreach ($sp in $stagePgDirs) {
            if ($sp.Name -eq $SharedPgName -or (Test-ReparsePoint $sp.FullName)) { continue }
            $clusters = Get-ChildItem -LiteralPath $sp.FullName -Directory -ErrorAction SilentlyContinue
            foreach ($cl in $clusters) {
                if ($pgKeep -contains $cl.Name -or (Test-ReparsePoint $cl.FullName)) { continue }
                $bytes = Get-DirBytesFast $cl.FullName
                if ($bytes -gt 0) {
                    $candidates.Add([pscustomobject]@{ Category = 'historical-pg-cluster'; Path = $cl.FullName; Bytes = $bytes })
                }
            }
        }
    }
}

$totalBytes = ($candidates | Measure-Object -Property Bytes -Sum).Sum
if (-not $totalBytes) { $totalBytes = 0 }

Write-Output ("Found {0} reclaimable target(s), total: {1:N2} GiB ({2:N1} MiB)" -f $candidates.Count, ($totalBytes / 1GB), ($totalBytes / 1MB))
$candidates | Sort-Object Bytes -Descending | Select-Object -First 25 | ForEach-Object {
    Write-Output ("  [{0}] {1,8:N1} MiB | {2}" -f $_.Category, ($_.Bytes / 1MB), $_.Path)
}
if ($candidates.Count -gt 25) {
    Write-Output ("  ... and {0} more items." -f ($candidates.Count - 25))
}

if (-not $Apply) {
    Write-Output "DryRun complete. Re-run with -Apply (and optional -IncludeHistoricalBuilds / -IncludeHistoricalPg) to reclaim."
    exit 0
}

$emptyDir = Join-Path $env:TEMP ('kei-empty-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $emptyDir | Out-Null
$removed = 0
try {
    foreach ($item in $candidates) {
        if ((Test-Path -LiteralPath $item.Path) -and (-not (Test-ReparsePoint $item.Path))) {
            & robocopy $emptyDir $item.Path /MIR /XJ /MT:16 /R:1 /W:1 /NFL /NDL /NJH /NJS /NC /NS /NP 2>$null | Out-Null
            Remove-Item -LiteralPath $item.Path -Recurse -Force -ErrorAction SilentlyContinue
            if (-not (Test-Path -LiteralPath $item.Path)) {
                $removed++
            }
        }
    }
} finally {
    Remove-Item -LiteralPath $emptyDir -Recurse -Force -ErrorAction SilentlyContinue
}

$freeAfter = Get-DriveFreeGiB 'E'
$reclaimedGiB = [math]::Round($freeAfter - $freeBefore, 2)
Write-Output ("Removed {0}/{1} target(s). E: free space: {2:N2} GiB -> {3:N2} GiB (delta +{4:N2} GiB)" -f $removed, $candidates.Count, $freeBefore, $freeAfter, $reclaimedGiB)
