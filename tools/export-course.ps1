param(
    [Parameter(Mandatory)] [string] $CourseDirectory,
    [Parameter(Mandatory)] [string] $WorkDirectory
)
$ErrorActionPreference = 'Stop'
$out = (New-Item -ItemType Directory -Path $WorkDirectory -Force).FullName
$pics = (New-Item -ItemType Directory -Path (Join-Path $out 'pictures') -Force).FullName

function Read-Shape($shape, [string]$prefix) {
    $type = [int]$shape.Type
    if ($type -eq 6) {
        for ($i = 1; $i -le $shape.GroupItems.Count; $i++) {
            Read-Shape $shape.GroupItems.Item($i) "$prefix-$i"
        }
    }
    $name = [string]$shape.Name
    if ($shape.HasTable -eq -1) {
        $table = $shape.Table
        for ($row = 1; $row -le $table.Rows.Count; $row++) {
            for ($col = 1; $col -le $table.Columns.Count; $col++) {
                $cell = $table.Cell($row, $col).Shape.TextFrame.TextRange
                if ($cell.Length -gt 0) {
                    [ordered]@{ kind='table'; shape=$name; row=$row; column=$col; text=[string]$cell.Text }
                }
            }
        }
    } elseif ($shape.HasTextFrame -eq -1 -and $shape.TextFrame.HasText -eq -1) {
        [ordered]@{ kind='text'; shape=$name; text=[string]$shape.TextFrame.TextRange.Text }
    }
    # Linked/embedded pictures, OLE objects and non-text vector objects can contain code.
    if ($type -in @(7, 10, 11, 12, 13, 16, 19, 21, 24, 28, 29) -and $shape.HasTable -ne -1) {
        $file = "$prefix.png"
        $target = Join-Path $pics $file
        try {
            $shape.Export($target, 2)
            if (-not (Test-Path -LiteralPath $target)) { throw 'export generated no file' }
            [ordered]@{ kind='image'; shape=$name; image=$file; type=$type }
        } catch {
            [ordered]@{ kind='image'; shape=$name; error=$_.Exception.Message; type=$type }
        }
    }
}

$app = New-Object -ComObject PowerPoint.Application
try {
    foreach ($file in (Get-ChildItem -LiteralPath $CourseDirectory -File -Filter '*.ppt')) {
        $key = if ($file.Name -match '第(\d+)章') { 'ch' + $Matches[1] } else { 'supplement' }
        $deck = $app.Presentations.Open($file.FullName, -1, 0, 0)
        try {
            $slides = @(foreach ($slide in $deck.Slides) {
                $page = $slide.SlideIndex
                $shapes = @(for ($i = 1; $i -le $slide.Shapes.Count; $i++) {
                    Read-Shape $slide.Shapes.Item($i) "$key-$page-$i"
                })
                if ($shapes.Where({ $_.kind -eq 'image' -and $_.error }).Count) {
                    $fileName = "$key-$page-slide.png"
                    try {
                        $slide.Export((Join-Path $pics $fileName), 'PNG', 1600)
                        $shapes += [ordered]@{ kind='image'; shape='幻灯片备用 OCR'; image=$fileName }
                    } catch {
                        $shapes += [ordered]@{ kind='image'; shape='幻灯片备用 OCR'; error=$_.Exception.Message }
                    }
                }
                [ordered]@{
                    page=$page
                    title=if ($slide.Shapes.HasTitle -eq -1) { $slide.Shapes.Title.TextFrame.TextRange.Text } else { '' }
                    shapes=$shapes
                }
            })
            [ordered]@{ file=$file.Name; slides=$slides } | ConvertTo-Json -Depth 7 |
                Set-Content -LiteralPath (Join-Path $out "$key.json") -Encoding utf8
            Write-Output "$key $($slides.Count)"
        } finally { $deck.Close() }
    }
} finally { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app) }
