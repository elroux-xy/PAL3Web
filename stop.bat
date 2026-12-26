@echo off
setlocal
pushd "%~dp0" || exit /b 1
if not exist "runtime\python.exe" exit /b 0
"runtime\python.exe" -B -X utf8 portable.py stop
set "result=%errorlevel%"
if not "%result%"=="0" pause
popd
exit /b %result%
