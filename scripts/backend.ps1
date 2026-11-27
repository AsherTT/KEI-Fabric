param([ValidateSet('sync','api','worker','check','export-openapi')][string]$Action='check',[ValidateRange(1024,65535)][int]$Port=8187)
. (Join-Path $PSScriptRoot 'project-env.ps1')
Push-Location -LiteralPath (Join-Path $ProjectRoot 'backend')
try {
    $python=Join-Path (Get-Location) '.venv/Scripts/python.exe'
    switch ($Action) {
        'sync' { Invoke-Checked 'uv' @('sync','--locked','--python','3.12') }
        'api' { Invoke-Checked $python @('-m','uvicorn','kei_hub.api.app:app','--host','127.0.0.1','--port',"$Port") }
        'worker' { Invoke-Checked $python @('-m','kei_hub.modules.run_worker','--poll') }
        'export-openapi' { Invoke-Checked $python @((Join-Path $PSScriptRoot 'export-openapi.py')) }
        'check' {
            Invoke-Checked (Join-Path (Get-Location) '.venv/Scripts/ruff.exe') @('check','src','tests')
            Invoke-Checked $python @('-m','pytest')
            Invoke-Checked $python @((Join-Path $PSScriptRoot 'collaboration/test_runtime.py'))
            Invoke-Checked $python @((Join-Path $PSScriptRoot 'skill-updates/test_handoff_preflight.py'))
        }
    }
} finally { Pop-Location }
