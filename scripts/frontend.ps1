param([ValidateSet('sync','dev','build','check','browser')][string]$Action='check')
. (Join-Path $PSScriptRoot 'project-env.ps1')
Push-Location -LiteralPath (Join-Path $ProjectRoot 'frontend')
try {
    switch ($Action) {
        'sync' { Invoke-Checked 'npm.cmd' @('ci','--no-audit','--no-fund') }
        'dev' { Invoke-Checked 'npm.cmd' @('run','dev') }
        'build' { Invoke-Checked 'npm.cmd' @('run','build') }
        'browser' { Invoke-Checked 'npm.cmd' @('run','test:browser') }
        'check' {
            Invoke-Checked 'npm.cmd' @('run','lint')
            Invoke-Checked 'npm.cmd' @('test')
            $expected=Join-Path $env:TEMP ("openapi-"+[guid]::NewGuid().ToString('N')+".ts")
            try {
                Invoke-Checked './node_modules/.bin/openapi-typescript.cmd' @('openapi.json','-o',$expected)
                if ((Get-FileHash -LiteralPath $expected).Hash -ne (Get-FileHash -LiteralPath 'src/api/generated.ts').Hash){ throw 'OpenAPI 类型与契约不一致，请先更新并核对。' }
            } finally { if(Test-Path -LiteralPath $expected){Remove-Item -LiteralPath $expected} }
            Invoke-Checked 'npm.cmd' @('run','build')
        }
    }
} finally { Pop-Location }
