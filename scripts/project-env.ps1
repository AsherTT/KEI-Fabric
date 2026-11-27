$ErrorActionPreference='Stop'
$ProjectRoot=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
if (![IO.Path]::GetPathRoot($ProjectRoot).Equals('E:\',[StringComparison]::OrdinalIgnoreCase)) {
    throw "请在 E 盘项目工作区运行。"
}
$env:TEMP=Join-Path $ProjectRoot '.tmp/tmp'
$env:TMP=$env:TEMP
$env:TMPDIR=$env:TEMP
$env:NPM_CONFIG_CACHE=Join-Path $ProjectRoot '.cache/npm'
$env:NPM_CONFIG_UPDATE_NOTIFIER='false'
$env:UV_CACHE_DIR=Join-Path $ProjectRoot '.cache/uv'
$env:UV_PYTHON_DOWNLOADS='never'
$env:PYTHONUTF8='1'
$env:PYTHONDONTWRITEBYTECODE='1'
$env:PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD='1'
$env:PLAYWRIGHT_BROWSERS_PATH=Join-Path $ProjectRoot '.cache/playwright'
New-Item -ItemType Directory -Force -Path $env:TEMP | Out-Null

function Invoke-Checked([string]$Executable,[string[]]$Arguments) {
    & $Executable @Arguments
    if($LASTEXITCODE -ne 0){ throw "$Executable 退出码 $LASTEXITCODE" }
}
