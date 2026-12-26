param([ValidateSet('context','capacity')][string]$Mode='context')
$root=Split-Path $PSScriptRoot -Parent
$env:PYTHONDONTWRITEBYTECODE='1'
$env:PYTHONUTF8='1'
$python=Join-Path $root 'backend/.venv/Scripts/python.exe'
if (!(Test-Path -LiteralPath $python)){ exit 0 }
if ($Mode -eq 'context') {
    & $python -B (Join-Path $PSScriptRoot 'collaboration/runtime.py') hook
    $hookExit = $LASTEXITCODE
    $queue = Join-Path $root '.tmp/context-handoff/archive'
    if ($env:ORCA_AGENT_SESSION_ID -and (Test-Path -LiteralPath $queue) -and
        (Get-ChildItem -LiteralPath $queue -Filter '*.json' -File | Select-Object -First 1)) {
        Start-Process -FilePath $python -WorkingDirectory $root -WindowStyle Hidden -ArgumentList @(
            '-X', 'utf8', '-B', 'scripts/collaboration/handoff_archive.py', 'sweep'
        ) -ErrorAction Continue
    }
    exit $hookExit
} else {
    $runtime=Join-Path $root '.agents/skills/context-handoff/scripts/runtime.py'
    if (!(Test-Path -LiteralPath $runtime)){exit 0}
    & $python -B $runtime --project $root hook
}
exit $LASTEXITCODE
