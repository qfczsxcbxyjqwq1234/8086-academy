param([int] $Chapter = 1, [int] $Page = 25)

$ErrorActionPreference = 'Stop'
$app = New-Object -ComObject PowerPoint.Application
$suffix = "$Chapter" + [char]0x7ae0 + '.ppt'
for ($i = 0; $i -lt 30; $i++) {
    try {
        $window = $app.ActiveWindow
        if ($window.Presentation.Name.EndsWith($suffix) -and $window.View.Slide.SlideIndex -eq $Page) {
            Write-Output "PowerPoint chapter $Chapter slide $Page"
            return
        }
    } catch {}
    Start-Sleep -Milliseconds 250
}
throw 'PowerPoint did not open the expected chapter and page'
