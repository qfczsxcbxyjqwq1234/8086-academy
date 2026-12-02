param(
    [Parameter(Mandatory)] [string] $Executable,
    [Parameter(Mandatory)] [string] $PlaywrightDir,
    [Parameter(Mandatory)] [string] $EvidenceDir,
    [int] $Port = 8428,
    [string] $ValidationScript = 'workbench-check.mjs',
    [string] $ProfileDirectory
)

$ErrorActionPreference = 'Stop'
$exe = (Resolve-Path -LiteralPath $Executable).Path
$playwright = (Resolve-Path -LiteralPath $PlaywrightDir).Path
$output = (New-Item -ItemType Directory -Path $EvidenceDir -Force).FullName
$profile = if ($ProfileDirectory) { (New-Item -ItemType Directory -Force -Path $ProfileDirectory).FullName } else {
    Join-Path $output ('webview-test-' + [Guid]::NewGuid().ToString('N'))
}
$env:WEBVIEW2_USER_DATA_FOLDER = $profile
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=$Port --proxy-server=http://127.0.0.1:9 --proxy-bypass-list=localhost;127.0.0.1;tauri.localhost"
$url = "http://127.0.0.1:$Port"
$process = Start-Process -FilePath $exe -PassThru
$closedNormally = $false

try {
    $deadline = (Get-Date).AddSeconds(30)
    $ready = $false
    while ((Get-Date) -lt $deadline -and -not $process.HasExited) {
        try {
            $info = Invoke-RestMethod -Uri "$url/json/version" -TimeoutSec 2 -NoProxy
            if ($info.webSocketDebuggerUrl) { $ready = $true; break }
        } catch {
            Start-Sleep -Milliseconds 250
        }
    }
    if (-not $ready) { throw 'WebView2 debugging endpoint did not become ready' }
    $process.Refresh()
    if (-not $process.MainWindowHandle) { throw 'The app has no main window' }
    & node (Join-Path $PSScriptRoot $ValidationScript) $playwright "cdp:$url" $output
    if ($LASTEXITCODE) { throw "WebView2 interaction validation failed ($LASTEXITCODE)" }
} finally {
    $process.Refresh()
    if (-not $process.HasExited) {
        $requested = $process.CloseMainWindow()
        $closedNormally = $requested -and $process.WaitForExit(8000)
    }
    if (-not $process.HasExited) {
        Stop-Process -Id $process.Id
        $process.WaitForExit(5000) | Out-Null
    }
    [ordered]@{
        executable = Split-Path $exe -Leaf
        runtime = $info.Browser
        onLoopbackOnly = $true
        opened = $ready
        closedViaWindow = $closedNormally
        exitCode = if ($process.HasExited) { $process.ExitCode } else { $null }
    } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $output 'native.json') -Encoding UTF8
}
if (-not $closedNormally -or $process.ExitCode -ne 0) { throw 'The app did not close normally' }
Get-Content -LiteralPath (Join-Path $output 'native.json')
