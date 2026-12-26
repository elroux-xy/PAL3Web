@echo off
setlocal
pushd "%~dp0" || exit /b 1
"runtime\python.exe" -B -X utf8 portable.py configure
set "result=%errorlevel%"
if not "%result%"=="0" pause
popd
exit /b %result%
