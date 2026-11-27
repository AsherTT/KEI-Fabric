param([ValidateSet('context','capacity')][string]$Mode='context')
$root=Split-Path $PSScriptRoot -Parent
$env:PYTHONDONTWRITEBYTECODE='1'
$env:PYTHONUTF8='1'
$python=Join-Path $root 'backend/.venv/Scripts/python.exe'
if (!(Test-Path -LiteralPath $python)){ exit 0 }
if ($Mode -eq 'context') {
    & $python -B (Join-Path $PSScriptRoot 'collaboration/runtime.py') hook
} else {
    $runtime=Join-Path $root '.agents/skills/context-handoff/scripts/runtime.py'
    if (!(Test-Path -LiteralPath $runtime)){exit 0}
    & $python -B $runtime --project $root hook
}
exit $LASTEXITCODE
