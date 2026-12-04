$ErrorActionPreference = 'Stop'
$localData = $env:PROPHETERO_DATA
if (!$localData) { $localData = Join-Path $env:LOCALAPPDATA 'Prophetero-Alkototars' }
[IO.Directory]::CreateDirectory($localData) | Out-Null
$launchStamp = [Guid]::NewGuid().ToString('N')
$startupLog = Join-Path $localData ('startup-' + $launchStamp + '.log')
$startupError = Join-Path $localData ('startup-' + $launchStamp + '.error.log')
$node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$child = Start-Process -FilePath $node -WorkingDirectory $PSScriptRoot -ArgumentList @('server.mjs','--open','--background') -WindowStyle Hidden -RedirectStandardOutput $startupLog -RedirectStandardError $startupError -PassThru
for ($attempt = 0; $attempt -lt 24; $attempt++) {
 if ((Get-Item -LiteralPath $startupLog -ErrorAction SilentlyContinue).Length -gt 0) { exit 0 }
 if ($child.HasExited) { break }
 Start-Sleep -Milliseconds 125
}
if ($child.HasExited -or (Get-Item -LiteralPath $startupError -ErrorAction SilentlyContinue).Length -gt 0) {
 Get-Content -LiteralPath $startupError -ErrorAction SilentlyContinue
 Write-Error ('Shot Builder failed to start. Log: ' + $startupError)
}

