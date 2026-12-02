param([int] $Page = 122)

$ErrorActionPreference = 'Stop'
$app = New-Object -ComObject PowerPoint.Application
for ($i = 0; $i -lt 30; $i++) {
    try {
        $window = $app.ActiveWindow
        if ($window.Presentation.Name -match '4.\.ppt$' -and $window.View.Slide.SlideIndex -eq $Page) {
            Write-Output "PowerPoint slide $Page"
            return
        }
    } catch {}
    Start-Sleep -Milliseconds 250
}
throw 'PowerPoint did not open the expected page'
