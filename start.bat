@echo off
setlocal DisableDelayedExpansion
pushd "%~dp0" || exit /b 1
set "action=start"
if /i "%~1"=="configure" set "action=configure"
if exist "runtime\python.exe" goto launch
echo Preparing the local runtime. This may take several minutes...
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command ^
  "$ErrorActionPreference='Stop';" ^
  "$root=(Get-Location).Path; $cache=Join-Path $root 'dependencies'; [IO.Directory]::CreateDirectory($cache) | Out-Null;" ^
  "$pin=(Get-Content -LiteralPath 'windows.lock.json' -Raw | ConvertFrom-Json).python;" ^
  "$zip=Join-Path $cache 'python.zip'; $temp=Join-Path $cache ([guid]::NewGuid().ToString('N'));" ^
  "[IO.Directory]::CreateDirectory($temp) | Out-Null; try {" ^
  "if (!(Test-Path -LiteralPath $zip)) {" ^
  "[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12;" ^
  "$file=Join-Path $temp 'python.zip'; (New-Object Net.WebClient).DownloadFile($pin.url,$file);" ^
  "if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $pin.sha256) {throw 'Python download checksum mismatch'};" ^
  "[IO.File]::Move($file,$zip) };" ^
  "if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $pin.sha256) {throw 'Invalid dependencies/python.zip'};" ^
  "Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory($zip,$temp);" ^
  "& (Join-Path $temp 'python.exe') -I -B -X utf8 pack.py --install-runtime; if ($LASTEXITCODE -ne 0) {throw 'Runtime setup failed'}" ^
  "} finally {Remove-Item -LiteralPath $temp -Recurse -Force}"
if errorlevel 1 goto failed
:launch
"runtime\python.exe" -B -X utf8 portable.py %action%
if errorlevel 1 goto failed
popd
exit /b 0
:failed
echo Check DEPLOY.md for network, checksum and offline setup instructions.
pause
popd
exit /b 1
