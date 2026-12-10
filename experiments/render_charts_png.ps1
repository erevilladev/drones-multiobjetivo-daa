# Renderizador PNG de graficas experimentales.

Add-Type -AssemblyName System.Drawing

$rootDir = Split-Path -Parent $PSScriptRoot
$resDir = Join-Path $rootDir "results"
$dataDir = Join-Path $rootDir "datasets"

Get-ChildItem $resDir -Filter "*.svg.html" -ErrorAction SilentlyContinue | Remove-Item -Force

$summary = Get-Content -Raw -Encoding UTF8 (Join-Path $resDir "summary.json") | ConvertFrom-Json
$city25 = Get-Content -Raw -Encoding UTF8 (Join-Path $dataDir "city_n25.json") | ConvertFrom-Json

$algs = @(
    @{ key="exact_bb";      label="Branch & Bound (exact_bb)";             color=[System.Drawing.Color]::FromArgb(31,78,121);  dash="Solid";   marker="circle" },
    @{ key="geo_heuristic"; label="Heurística Geométrica (geo_heuristic)"; color=[System.Drawing.Color]::FromArgb(46,125,50);  dash="Dash";    marker="square" },
    @{ key="metaheuristic"; label="Metaheurística MOSA (metaheuristic)";   color=[System.Drawing.Color]::FromArgb(183,28,28);  dash="Dot";     marker="triangle" }
)

function New-Canvas([int]$w, [int]$h) {
    $bmp = New-Object System.Drawing.Bitmap($w, $h)
    $bmp.SetResolution(192, 192)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    $g.Clear([System.Drawing.Color]::White)
    return @{ bmp=$bmp; g=$g }
}

function Draw-Marker($g, [string]$type, [float]$cx, [float]$cy, [float]$r, $color) {
    $brush = New-Object System.Drawing.SolidBrush($color)
    $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::Black, 1.5)
    if ($type -eq "circle") {
        $g.FillEllipse($brush, $cx - $r, $cy - $r, 2*$r, 2*$r)
        $g.DrawEllipse($pen, $cx - $r, $cy - $r, 2*$r, 2*$r)
    } elseif ($type -eq "square") {
        $g.FillRectangle($brush, $cx - $r, $cy - $r, 2*$r, 2*$r)
        $g.DrawRectangle($pen, $cx - $r, $cy - $r, 2*$r, 2*$r)
    } else {
        $pts = @(
            [System.Drawing.PointF]::new($cx, $cy - $r - 1.5),
            [System.Drawing.PointF]::new($cx - $r - 1.5, $cy + $r),
            [System.Drawing.PointF]::new($cx + $r + 1.5, $cy + $r)
        )
        $g.FillPolygon($brush, $pts)
        $g.DrawPolygon($pen, $pts)
    }
    $brush.Dispose(); $pen.Dispose()
}

function Draw-CenteredText($g, [string]$text, $font, $brush, [float]$x, [float]$y) {
    $sf = New-Object System.Drawing.StringFormat
    $sf.Alignment = [System.Drawing.StringAlignment]::Center
    $sf.LineAlignment = [System.Drawing.StringAlignment]::Center
    $g.DrawString($text, $font, $brush, $x, $y, $sf)
    $sf.Dispose()
}

function Draw-RightText($g, [string]$text, $font, $brush, [float]$x, [float]$y) {
    $sf = New-Object System.Drawing.StringFormat
    $sf.Alignment = [System.Drawing.StringAlignment]::Far
    $sf.LineAlignment = [System.Drawing.StringAlignment]::Center
    $g.DrawString($text, $font, $brush, $x, $y, $sf)
    $sf.Dispose()
}

function Draw-RotatedYLabel($g, [string]$text, $font, $brush, [float]$x, [float]$y) {
    $state = $g.Save()
    $g.TranslateTransform($x, $y)
    $g.RotateTransform(-90)
    Draw-CenteredText $g $text $font $brush 0 0
    $g.Restore($state)
}

$blackBrush = [System.Drawing.Brushes]::Black
$axisPen = New-Object System.Drawing.Pen([System.Drawing.Color]::Black, 2.2)
$gridPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(215,215,215), 1.2)
$subGridPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(238,238,238), 1.0)

$fontTitle = New-Object System.Drawing.Font("Calibri", 15, [System.Drawing.FontStyle]::Bold)
$fontSub   = New-Object System.Drawing.Font("Calibri", 12, [System.Drawing.FontStyle]::Bold)
$fontAxis  = New-Object System.Drawing.Font("Calibri", 12, [System.Drawing.FontStyle]::Bold)
$fontTick  = New-Object System.Drawing.Font("Calibri", 10.5, [System.Drawing.FontStyle]::Regular)
$fontVal   = New-Object System.Drawing.Font("Calibri", 10, [System.Drawing.FontStyle]::Bold)
$fontLeg   = New-Object System.Drawing.Font("Calibri", 9.5, [System.Drawing.FontStyle]::Regular)
$fontSmall = New-Object System.Drawing.Font("Calibri", 9, [System.Drawing.FontStyle]::Regular)

$W = 1480; $H = 800
$c = New-Canvas $W $H; $g = $c.g
$padL = 155; $padR = 70; $padT = 105; $padB = 165
$plotW = $W - $padL - $padR; $plotH = $H - $padT - $padB

Draw-CenteredText $g "Tiempo medio de ejecución vs. N (escala logarítmica, 5 réplicas)" $fontTitle $blackBrush ($W/2) 48

$logMin = [Math]::Log10(1.0)
$logMax = [Math]::Log10(10000.0)
$yLog = { param($v) $padT + $plotH - (([Math]::Log10([Math]::Max(1.0, [double]$v)) - $logMin) / ($logMax - $logMin)) * $plotH }
$xIdx = { param($i, $cnt) $padL + ($i / ($cnt - 1)) * $plotW }

$ticks = @(1, 10, 100, 1000, 10000)
foreach ($t in $ticks) {
    $y = & $yLog $t
    $g.DrawLine($gridPen, $padL, $y, $W - $padR, $y)
    Draw-RightText $g ($t.ToString("N0")) $fontTick $blackBrush ($padL - 16) $y
    if ($t -lt 10000) {
        for ($m = 2; $m -le 9; $m++) {
            $sy = & $yLog ($t * $m)
            $g.DrawLine($subGridPen, $padL, $sy, $W - $padR, $sy)
        }
    }
}

$insts = $summary.instances
for ($i = 0; $i -lt $insts.Count; $i++) {
    $x = & $xIdx $i $insts.Count
    $g.DrawLine($gridPen, $x, $padT, $x, $padT + $plotH)
    Draw-CenteredText $g ("N = " + $insts[$i].N) $fontTick $blackBrush $x ($padT + $plotH + 34)
}

$g.DrawLine($axisPen, $padL, $padT, $padL, $padT + $plotH)
$g.DrawLine($axisPen, $padL, $padT + $plotH, $W - $padR, $padT + $plotH)

Draw-CenteredText $g "Número de destinos (N)" $fontAxis $blackBrush ($padL + $plotW/2) ($padT + $plotH + 80)
Draw-RotatedYLabel $g "Tiempo medio (ms, escala log10)" $fontAxis $blackBrush 46 ($padT + $plotH/2)

foreach ($alg in $algs) {
    $pen = New-Object System.Drawing.Pen($alg.color, 4.0)
    if ($alg.dash -eq "Dash") { $pen.DashPattern = @(6.0, 3.0) }
    elseif ($alg.dash -eq "Dot") { $pen.DashPattern = @(2.5, 2.5) }

    $errPen = New-Object System.Drawing.Pen($alg.color, 2.0)
    $pts = @()
    for ($i = 0; $i -lt $insts.Count; $i++) {
        $st = $insts[$i].algorithms.($alg.key)
        $px = [float](& $xIdx $i $insts.Count)
        $py = [float](& $yLog $st.meanTimeMs)
        $pts += [System.Drawing.PointF]::new($px, $py)
    }
    $g.DrawLines($pen, $pts)

    for ($i = 0; $i -lt $insts.Count; $i++) {
        $st = $insts[$i].algorithms.($alg.key)
        $px = $pts[$i].X; $py = $pts[$i].Y
        $yT = [float](& $yLog ($st.meanTimeMs + $st.stdTimeMs))
        $yB = [float](& $yLog ([Math]::Max(1.0, $st.meanTimeMs - $st.stdTimeMs)))
        $g.DrawLine($errPen, $px, $yT, $px, $yB)
        $g.DrawLine($errPen, $px - 7, $yT, $px + 7, $yT)
        $g.DrawLine($errPen, $px - 7, $yB, $px + 7, $yB)
        Draw-Marker $g $alg.marker $px $py 8.5 $alg.color

        $lbl = if ($st.meanTimeMs -ge 100) { [Math]::Round($st.meanTimeMs).ToString() + " ms" } else { $st.meanTimeMs.ToString("0.0") + " ms" }
        $xOff = if ($alg.key -eq "exact_bb" -and $i -eq 0) { 52 } else { 0 }
        $yOff = if ($alg.key -eq "geo_heuristic") { 30 } elseif ($alg.key -eq "exact_bb" -and $i -eq 0) { 4 } else { -26 }
        Draw-CenteredText $g $lbl $fontVal $blackBrush ($px + $xOff) ($py + $yOff)
    }
    $pen.Dispose(); $errPen.Dispose()
}

$legXs = @(55, 495, 1000)
$ly = $H - 36
for ($ai = 0; $ai -lt $algs.Count; $ai++) {
    $alg = $algs[$ai]
    $lx = $legXs[$ai]
    $pen = New-Object System.Drawing.Pen($alg.color, 4.0)
    if ($alg.dash -eq "Dash") { $pen.DashPattern = @(6.0, 3.0) }
    elseif ($alg.dash -eq "Dot") { $pen.DashPattern = @(2.5, 2.5) }
    $g.DrawLine($pen, $lx, $ly, $lx + 42, $ly)
    Draw-Marker $g $alg.marker ($lx + 21) $ly 7.0 $alg.color
    $g.DrawString($alg.label, $fontLeg, $blackBrush, $lx + 50, $ly - 15)
    $pen.Dispose()
}

$out1 = Join-Path $resDir "fig1_tiempo_vs_n.png"
$c.bmp.Save($out1, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $c.bmp.Dispose()
Write-Output "OK: fig1_tiempo_vs_n.png"

function Draw-GroupedBars([string]$fileName, [string]$title, [string]$yTitle, [string]$valKey, [string]$stdKey, [double]$yMax) {
    $W = 1480; $H = 760
    $c = New-Canvas $W $H; $g = $c.g
    $padL = 145; $padR = 55; $padT = 100; $padB = 165
    $plotW = $W - $padL - $padR; $plotH = $H - $padT - $padB

    Draw-CenteredText $g $title $fontTitle $blackBrush ($W/2) 45

    $yPos = { param($v) $padT + $plotH - ([double]$v / $yMax) * $plotH }

    for ($s = 0; $s -le 5; $s++) {
        $v = ($yMax * $s) / 5.0
        $y = & $yPos $v
        $g.DrawLine($gridPen, $padL, $y, $W - $padR, $y)
        Draw-RightText $g ($v.ToString("0.00")) $fontTick $blackBrush ($padL - 16) $y
    }

    $g.DrawLine($axisPen, $padL, $padT, $padL, $padT + $plotH)
    $g.DrawLine($axisPen, $padL, $padT + $plotH, $W - $padR, $padT + $plotH)

    $groupW = $plotW / $insts.Count
    $barW = 76
    $gap = 14
    $borderPen = New-Object System.Drawing.Pen([System.Drawing.Color]::Black, 1.5)
    $errPen = New-Object System.Drawing.Pen([System.Drawing.Color]::Black, 2.2)

    for ($gi = 0; $gi -lt $insts.Count; $gi++) {
        $gx = $padL + $gi * $groupW
        $totW = $barW * $algs.Count + $gap * ($algs.Count - 1)
        $sx = $gx + ($groupW - $totW) / 2.0

        for ($ai = 0; $ai -lt $algs.Count; $ai++) {
            $alg = $algs[$ai]
            $st = $insts[$gi].algorithms.($alg.key)
            $val = [double]$st.$valKey
            $err = [double]$st.$stdKey
            $bx = [float]($sx + $ai * ($barW + $gap))
            $by = [float](& $yPos $val)
            $bh = [float]($padT + $plotH - $by)

            $br = New-Object System.Drawing.SolidBrush($alg.color)
            $g.FillRectangle($br, $bx, $by, $barW, [Math]::Max(1, $bh))
            $g.DrawRectangle($borderPen, $bx, $by, $barW, [Math]::Max(1, $bh))
            $br.Dispose()

            if ($err -gt 0.001) {
                $cx = $bx + $barW / 2.0
                $yT = [float](& $yPos ([Math]::Min($yMax, $val + $err)))
                $yB = [float](& $yPos ([Math]::Max(0.0, $val - $err)))
                $g.DrawLine($errPen, $cx, $yT, $cx, $yB)
                $g.DrawLine($errPen, $cx - 8, $yT, $cx + 8, $yT)
                $g.DrawLine($errPen, $cx - 8, $yB, $cx + 8, $yB)
            }

            $ty = [Math]::Max($padT + 18, (& $yPos ([Math]::Min($yMax, $val + $err))) - 20)
            Draw-CenteredText $g ($val.ToString("0.00")) $fontVal $blackBrush ($bx + $barW/2.0) $ty
        }

        Draw-CenteredText $g ("N = " + $insts[$gi].N + " (" + $insts[$gi].noFlyPolygons + " no-fly)") $fontTick $blackBrush ($gx + $groupW/2.0) ($padT + $plotH + 34)
    }

    Draw-CenteredText $g "Instancia urbana" $fontAxis $blackBrush ($padL + $plotW/2.0) ($padT + $plotH + 80)
    Draw-RotatedYLabel $g $yTitle $fontAxis $blackBrush 44 ($padT + $plotH/2.0)

    $legXs = @(55, 495, 1000)
    $ly = $H - 36
    for ($ai = 0; $ai -lt $algs.Count; $ai++) {
        $alg = $algs[$ai]
        $lx = $legXs[$ai]
        $br = New-Object System.Drawing.SolidBrush($alg.color)
        $g.FillRectangle($br, $lx, $ly - 12, 24, 20)
        $g.DrawRectangle($borderPen, $lx, $ly - 12, 24, 20)
        $g.DrawString($alg.label, $fontLeg, $blackBrush, $lx + 32, $ly - 15)
        $br.Dispose()
    }

    $borderPen.Dispose(); $errPen.Dispose()
    $outP = Join-Path $resDir $fileName
    $c.bmp.Save($outP, [System.Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose(); $c.bmp.Dispose()
    Write-Output "OK: $fileName"
}

Draw-GroupedBars "fig2_hipervolumen.png" "Hipervolumen 3D dominado por técnica e instancia (media ± desviación estándar)" "Hipervolumen 3D normalizado" "meanHV3D" "stdHV3D" 1.5
Draw-GroupedBars "fig3_diversidad.png" "Diversidad de la frontera de Pareto (distancia media entre soluciones)" "Distancia euclidiana media" "meanDiversity" "stdDiversity" 1.25

$visNodes = @()
$visNodes += @{ x=[double]$city25.hub.x; y=[double]$city25.hub.y }
foreach ($d in $city25.destinations) { $visNodes += @{ x=[double]$d.x; y=[double]$d.y } }
foreach ($ch in $city25.charging_stations) { $visNodes += @{ x=[double]$ch.x; y=[double]$ch.y } }
$margin = [double]$city25.safety_margin
foreach ($nfz in $city25.no_fly_zones) {
    $cx = 0.0; $cy = 0.0
    foreach ($v in $nfz.vertices) { $cx += $v.x; $cy += $v.y }
    $cx /= $nfz.vertices.Count; $cy /= $nfz.vertices.Count
    foreach ($v in $nfz.vertices) {
        $dx = $v.x - $cx; $dy = $v.y - $cy
        $len = [Math]::Sqrt($dx*$dx + $dy*$dy)
        if ($len -eq 0) { $len = 1 }
        $visNodes += @{ x = $v.x + ($dx/$len)*$margin; y = $v.y + ($dy/$len)*$margin }
    }
}

$W = 1720; $H = 860
$c = New-Canvas $W $H; $g = $c.g
Draw-CenteredText $g "Instancia city_n25 (N = 25, 6 polígonos no-fly): Rutas sin colisión y Frontera de Pareto" $fontTitle $blackBrush ($W/2) 42

$mLeft = 80; $mTop = 105; $mSize = 640
$scale = $mSize / [double]$city25.map_size
$mx = { param($x) [float]($mLeft + $x * $scale) }
$my = { param($y) [float]($mTop + $mSize - $y * $scale) }

Draw-CenteredText $g "(a) Mapa urbano y rutas extremas obtenidas por MOSA" $fontSub $blackBrush ($mLeft + $mSize/2) 82
$bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(250,250,250))
$g.FillRectangle($bgBrush, $mLeft, $mTop, $mSize, $mSize)
$bgBrush.Dispose()

$rzBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(38, 245, 124, 0))
$rzPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(110, 230, 81, 0), 1.5)
$rzPen.DashPattern = @(4.0, 3.0)
foreach ($rz in $city25.risk_zones) {
    $rad = [float]($rz.radius * $scale * 0.75)
    $rx = (& $mx $rz.x) - $rad; $ry = (& $my $rz.y) - $rad
    $g.FillEllipse($rzBrush, $rx, $ry, 2*$rad, 2*$rad)
    $g.DrawEllipse($rzPen, $rx, $ry, 2*$rad, 2*$rad)
}
$rzBrush.Dispose(); $rzPen.Dispose()

$nfzBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(125, 97, 97, 97))
$nfzPen = New-Object System.Drawing.Pen([System.Drawing.Color]::Black, 2.0)
foreach ($nfz in $city25.no_fly_zones) {
    $pArr = @()
    foreach ($v in $nfz.vertices) { $pArr += [System.Drawing.PointF]::new((& $mx $v.x), (& $my $v.y)) }
    $g.FillPolygon($nfzBrush, $pArr)
    $g.DrawPolygon($nfzPen, $pArr)
}
$nfzBrush.Dispose(); $nfzPen.Dispose()

$inst25 = $insts[$insts.Count - 1]
$mFront = $inst25.algorithms.metaheuristic.sampleFront
$solMinD = $mFront[0]
$solMinR = $mFront[$mFront.Count - 1]

$penRisk = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(183,28,28), 3.4)
$penRisk.DashPattern = @(6.0, 3.5)
$rPts = @()
foreach ($idx in $solMinR.waypoints) { $rPts += [System.Drawing.PointF]::new((& $mx $visNodes[$idx].x), (& $my $visNodes[$idx].y)) }
$g.DrawLines($penRisk, $rPts)

$penDist = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(31,78,121), 3.4)
$dPts = @()
foreach ($idx in $solMinD.waypoints) { $dPts += [System.Drawing.PointF]::new((& $mx $visNodes[$idx].x), (& $my $visNodes[$idx].y)) }
$g.DrawLines($penDist, $dPts)
$penRisk.Dispose(); $penDist.Dispose()

$chBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(46,125,50))
$chPen = New-Object System.Drawing.Pen([System.Drawing.Color]::Black, 1.8)
foreach ($ch in $city25.charging_stations) {
    $cx = & $mx $ch.x; $cy = & $my $ch.y
    $g.FillRectangle($chBrush, $cx - 8, $cy - 8, 16, 16)
    $g.DrawRectangle($chPen, $cx - 8, $cy - 8, 16, 16)
}
$chBrush.Dispose(); $chPen.Dispose()

$dPen = New-Object System.Drawing.Pen([System.Drawing.Color]::Black, 2.2)
foreach ($d in $city25.destinations) {
    $dx = & $mx $d.x; $dy = & $my $d.y
    $g.FillEllipse([System.Drawing.Brushes]::White, $dx - 6, $dy - 6, 12, 12)
    $g.DrawEllipse($dPen, $dx - 6, $dy - 6, 12, 12)
}
$dPen.Dispose()

$hx = & $mx $city25.hub.x; $hy = & $my $city25.hub.y
$hubPts = @(
    [System.Drawing.PointF]::new($hx, $hy - 12),
    [System.Drawing.PointF]::new($hx + 12, $hy),
    [System.Drawing.PointF]::new($hx, $hy + 12),
    [System.Drawing.PointF]::new($hx - 12, $hy)
)
$g.FillPolygon($blackBrush, $hubPts)
$g.DrawRectangle($axisPen, $mLeft, $mTop, $mSize, $mSize)

$ly1 = $mTop + $mSize + 28
$p1 = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(31,78,121), 3.6)
$p2 = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(183,28,28), 3.6); $p2.DashPattern = @(6.0, 3.5)
$g.DrawLine($p1, $mLeft, $ly1, $mLeft + 36, $ly1)
$g.DrawString(("Ruta mín. dist. (" + [Math]::Round($solMinD.distance) + " m)"), $fontSmall, $blackBrush, $mLeft + 44, $ly1 - 12)
$g.DrawLine($p2, $mLeft + 315, $ly1, $mLeft + 351, $ly1)
$g.DrawString(("Ruta mín. riesgo (" + [Math]::Round($solMinR.risk) + ")"), $fontSmall, $blackBrush, $mLeft + 359, $ly1 - 12)
$p1.Dispose(); $p2.Dispose()

$ly2 = $ly1 + 36
$b1 = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(125,97,97,97))
$b2 = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(46,125,50))
$bPen = New-Object System.Drawing.Pen([System.Drawing.Color]::Black, 1.5)
$g.FillRectangle($b1, $mLeft, $ly2 - 8, 22, 16); $g.DrawRectangle($bPen, $mLeft, $ly2 - 8, 22, 16)
$g.DrawString("Zona no-fly", $fontSmall, $blackBrush, $mLeft + 30, $ly2 - 12)
$g.FillRectangle($b2, $mLeft + 175, $ly2 - 8, 16, 16); $g.DrawRectangle($bPen, $mLeft + 175, $ly2 - 8, 16, 16)
$g.DrawString("Estación recarga", $fontSmall, $blackBrush, $mLeft + 200, $ly2 - 12)
$hubLeg = @(
    [System.Drawing.PointF]::new($mLeft + 405, $ly2 - 9),
    [System.Drawing.PointF]::new($mLeft + 414, $ly2),
    [System.Drawing.PointF]::new($mLeft + 405, $ly2 + 9),
    [System.Drawing.PointF]::new($mLeft + 396, $ly2)
)
$g.FillPolygon($blackBrush, $hubLeg)
$g.DrawString("Hub Central", $fontSmall, $blackBrush, $mLeft + 422, $ly2 - 12)
$b1.Dispose(); $b2.Dispose(); $bPen.Dispose()

$pLeft = 870; $pTop = 105; $pW = 785; $pH = 640
Draw-CenteredText $g "(b) Frontera de Pareto aproximada (N = 25)" $fontSub $blackBrush ($pLeft + $pW/2) 82

$allPts = @()
foreach ($alg in $algs) { $allPts += $inst25.algorithms.($alg.key).sampleFront }
$dMin = ($allPts | Measure-Object -Property distance -Minimum).Minimum - 35
$dMax = ($allPts | Measure-Object -Property distance -Maximum).Maximum + 40
$rMin = ($allPts | Measure-Object -Property risk -Minimum).Minimum - 25
$rMax = ($allPts | Measure-Object -Property risk -Maximum).Maximum + 30

$px = { param($d) [float]($pLeft + (($d - $dMin) / ($dMax - $dMin)) * $pW) }
$py = { param($r) [float]($pTop + $pH - (($r - $rMin) / ($rMax - $rMin)) * $pH) }

for ($i = 0; $i -le 4; $i++) {
    $dv = $dMin + (($dMax - $dMin) * $i) / 4.0
    $x = & $px $dv
    $g.DrawLine($gridPen, $x, $pTop, $x, $pTop + $pH)
    Draw-CenteredText $g ([Math]::Round($dv).ToString()) $fontTick $blackBrush $x ($pTop + $pH + 26)

    $rv = $rMin + (($rMax - $rMin) * $i) / 4.0
    $y = & $py $rv
    $g.DrawLine($gridPen, $pLeft, $y, $pLeft + $pW, $y)
    Draw-RightText $g ([Math]::Round($rv).ToString()) $fontTick $blackBrush ($pLeft - 14) $y
}

$g.DrawRectangle($axisPen, $pLeft, $pTop, $pW, $pH)
Draw-CenteredText $g "Distancia total f1 (m)" $fontAxis $blackBrush ($pLeft + $pW/2) ($pTop + $pH + 68)
Draw-RotatedYLabel $g "Riesgo urbano acumulado f2" $fontAxis $blackBrush ($pLeft - 88) ($pTop + $pH/2)

$labeledCoords = @()
foreach ($alg in $algs) {
    $front = $inst25.algorithms.($alg.key).sampleFront | Sort-Object -Property distance
    $pen = New-Object System.Drawing.Pen($alg.color, 3.0)
    if ($alg.dash -eq "Dash") { $pen.DashPattern = @(6.0, 3.0) }
    elseif ($alg.dash -eq "Dot") { $pen.DashPattern = @(2.5, 2.5) }
    if ($front.Count -gt 1) {
        $lPts = @()
        foreach ($s in $front) { $lPts += [System.Drawing.PointF]::new((& $px $s.distance), (& $py $s.risk)) }
        $g.DrawLines($pen, $lPts)
    }
    foreach ($s in $front) {
        $cx = & $px $s.distance; $cy = & $py $s.risk
        Draw-Marker $g $alg.marker $cx $cy 8.0 $alg.color
        $tooClose = $false
        foreach ($lc in $labeledCoords) {
            if ([Math]::Sqrt(($cx - $lc.x)*($cx - $lc.x) + ($cy - $lc.y)*($cy - $lc.y)) -lt 42) {
                $tooClose = $true; break
            }
        }
        if (-not $tooClose) {
            $g.DrawString(("r=" + $s.recharges), $fontSmall, $blackBrush, $cx + 10, $cy - 18)
            $labeledCoords += @{ x=$cx; y=$cy }
        }
    }
    $pen.Dispose()
}

$boxX = $pLeft + 18; $boxY = $pTop + 16; $boxW = 468; $boxH = 148
$boxBr = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(245,255,255,255))
$boxPen = New-Object System.Drawing.Pen([System.Drawing.Color]::Black, 1.4)
$g.FillRectangle($boxBr, $boxX, $boxY, $boxW, $boxH)
$g.DrawRectangle($boxPen, $boxX, $boxY, $boxW, $boxH)
for ($i = 0; $i -lt $algs.Count; $i++) {
    $alg = $algs[$i]
    $yy = $boxY + 26 + $i * 34
    Draw-Marker $g $alg.marker ($boxX + 24) $yy 7.5 $alg.color
    $g.DrawString($alg.label, $fontSmall, $blackBrush, $boxX + 44, $yy - 13)
}
$g.DrawString("Etiqueta 'r=k': paradas de recarga (f3)", $fontSmall, $blackBrush, $boxX + 18, $boxY + 116)
$boxBr.Dispose(); $boxPen.Dispose()

$out4 = Join-Path $resDir "fig4_mapa_y_pareto.png"
$c.bmp.Save($out4, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $c.bmp.Dispose()
Write-Output "OK: fig4_mapa_y_pareto.png"

$axisPen.Dispose(); $gridPen.Dispose(); $subGridPen.Dispose()
$fontTitle.Dispose(); $fontSub.Dispose(); $fontAxis.Dispose(); $fontTick.Dispose(); $fontVal.Dispose(); $fontLeg.Dispose(); $fontSmall.Dispose()
