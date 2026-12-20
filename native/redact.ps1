# Kadraj Smart Redact helper: Windows OCR (text + word boxes) and face detection.
# Input: $env:SNAG_IN = path of a PNG/JPEG. Output: one JSON line on stdout.
# $env:SNAG_TEXTONLY = 1 skips face detection.
# Runs fully offline on built-in Windows 10/11 APIs (Windows.Media.Ocr, Windows.Media.FaceAnalysis).
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]
function Await($op, [Type]$t) {
  $task = $asTaskGeneric.MakeGenericMethod($t).Invoke($null, @($op))
  $task.Wait(-1) | Out-Null
  $task.Result
}
[void][Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
[void][Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
[void][Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
[void][Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
[void][Windows.Media.Ocr.OcrEngine, Windows.Media.Ocr, ContentType = WindowsRuntime]
[void][Windows.Media.FaceAnalysis.FaceDetector, Windows.Media.FaceAnalysis, ContentType = WindowsRuntime]

$out = @{ lines = @(); faces = @(); ocr = $true; faceOk = $true; errors = @() }
try {
  $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($env:SNAG_IN)) ([Windows.Storage.StorageFile])
  $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  $dec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $W = [int]$dec.PixelWidth; $H = [int]$dec.PixelHeight
  $out.width = $W; $out.height = $H

  function Get-Tile([int]$y, [int]$th, [double]$s, $fmt) {
    $tf = New-Object Windows.Graphics.Imaging.BitmapTransform
    $tf.InterpolationMode = [Windows.Graphics.Imaging.BitmapInterpolationMode]::Fant
    $tf.ScaledWidth = [uint32][Math]::Round($W * $s)
    $tf.ScaledHeight = [uint32][Math]::Round($H * $s)
    $b = New-Object Windows.Graphics.Imaging.BitmapBounds
    $b.X = 0; $b.Y = [uint32][Math]::Round($y * $s)
    $b.Width = $tf.ScaledWidth; $b.Height = [uint32][Math]::Min([Math]::Round($th * $s), $tf.ScaledHeight - $b.Y)
    $tf.Bounds = $b
    Await ($dec.GetSoftwareBitmapAsync($fmt, [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied, $tf,
      [Windows.Graphics.Imaging.ExifOrientationMode]::IgnoreExifOrientation,
      [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)) ([Windows.Graphics.Imaging.SoftwareBitmap])
  }

  # ---- OCR ----
  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  if ($engine -eq $null) {
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language 'en-US'))
  }
  if ($engine -eq $null) { $out.ocr = $false; $out.errors += 'no-ocr-language' }
  else {
    $out.lang = $engine.RecognizerLanguage.LanguageTag
    $max = [int][Windows.Media.Ocr.OcrEngine]::MaxImageDimension
    # small UI text is recognised far better at 2x
    $s = if ($W * 2 -le $max) { 2.0 } elseif ($W -le $max) { 1.0 } else { [double]$max / $W }
    # some short or large texts are only found at another scale, so text recognition adds a second pass
    $scales = if ($env:SNAG_TEXTONLY -and $s -eq 2.0) { 2.0, 1.5 } else { , $s }
    foreach ($s in $scales) {
      $tileH = [int][Math]::Floor($max / $s) - 8
      $overlap = 160
      $y = 0
      while ($y -lt $H) {
        $th = [Math]::Min($tileH, $H - $y)
        $bmp = Get-Tile $y $th $s ([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8)
        $res = Await ($engine.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
        foreach ($ln in $res.Lines) {
          $words = @()
          foreach ($wd in $ln.Words) {
            $r = $wd.BoundingRect
            $words += @{ t = $wd.Text; x = [Math]::Round($r.X / $s, 1); y = [Math]::Round($r.Y / $s + $y, 1); w = [Math]::Round($r.Width / $s, 1); h = [Math]::Round($r.Height / $s, 1) }
          }
          if ($words.Count) { $out.lines += , @{ words = $words } }
        }
        $bmp.Dispose()
        if ($y + $th -ge $H) { break }
        $y += $th - $overlap
      }
    }
  }

  # ---- faces ----
  try {
    if ($env:SNAG_TEXTONLY -or -not [Windows.Media.FaceAnalysis.FaceDetector]::IsSupported) { $out.faceOk = $false }
    else {
      $fd = Await ([Windows.Media.FaceAnalysis.FaceDetector]::CreateAsync()) ([Windows.Media.FaceAnalysis.FaceDetector])
      $fd.MinDetectableFaceSize = New-Object Windows.Graphics.Imaging.BitmapSize -Property @{ Width = 24; Height = 24 }
      $fs = [Math]::Min(1.0, 2560.0 / [double][Math]::Max([int]$W, [int]1))
      $ftile = [int][Math]::Min($H, [Math]::Max(1, [Math]::Round(2560.0 / $fs)))
      $y = 0
      while ($y -lt $H) {
        $th = [Math]::Min($ftile, $H - $y)
        $bmp = Get-Tile $y $th $fs ([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8)
        $gray = [Windows.Graphics.Imaging.SoftwareBitmap]::Convert($bmp, [Windows.Graphics.Imaging.BitmapPixelFormat]::Gray8)
        $faces = Await ($fd.DetectFacesAsync($gray)) ([System.Collections.Generic.IList[Windows.Media.FaceAnalysis.DetectedFace]])
        foreach ($f in $faces) {
          $b = $f.FaceBox
          $out.faces += , @{ x = [Math]::Round($b.X / $fs); y = [Math]::Round($b.Y / $fs + $y); w = [Math]::Round($b.Width / $fs); h = [Math]::Round($b.Height / $fs) }
        }
        $gray.Dispose(); $bmp.Dispose()
        if ($y + $th -ge $H) { break }
        $y += $th - 200
      }
    }
  } catch { $out.faceOk = $false; $out.errors += "face: $($_.Exception.Message)" }
  $stream.Dispose()
} catch {
  $out.errors += $_.Exception.Message
}
[Console]::Out.WriteLine(($out | ConvertTo-Json -Depth 6 -Compress))
