param(
    [ValidateSet('context','check','render','schema','update','advance','rebaseline')][string]$Action='context',
    [Parameter(ValueFromRemainingArguments=$true)][string[]]$Remaining
)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
$env:PYTHONDONTWRITEBYTECODE='1'
$env:PYTHONUTF8='1'
$env:TEMP=Join-Path $root '.tmp/tmp'
$env:TMP=$env:TEMP
New-Item -ItemType Directory -Force -Path $env:TEMP | Out-Null
$python=Join-Path $root 'backend/.venv/Scripts/python.exe'
& $python -B (Join-Path $PSScriptRoot 'collaboration/runtime.py') $Action @Remaining
$stateExit=$LASTEXITCODE
if ($Action -eq 'context' -and $stateExit -eq 0) {
    $diagnostic=Join-Path $root '.agents/skills/context-handoff/scripts/check_hooks.py'
    if (Test-Path -LiteralPath $diagnostic) {
        & $python -B $diagnostic --project $root --summary
    } else {
        Write-Warning 'handoff 宿主预检尚未安装。按技能清单恢复后运行预检。'
    }
}
exit $stateExit
