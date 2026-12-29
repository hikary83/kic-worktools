@echo off
rem Run once. Lets the lookup page start the helper without a window (address kiclabel:).
rem Undo: reg delete HKCU\Software\Classes\kiclabel /f
title KIC label lookup setup
setlocal
set "PHP="
for /f "delims=" %%P in ('where php 2^>nul') do if not defined PHP set "PHP=%%P"
if not defined PHP echo PHP was not found. & goto fail
set "KEY=HKCU\Software\Classes\kiclabel"
reg add "%KEY%" /ve /d "URL:KIC label lookup" /f >nul || goto fail
reg add "%KEY%" /v "URL Protocol" /d "" /f >nul || goto fail
reg add "%KEY%\shell\open" /v FriendlyAppName /d "KIC label lookup" /f >nul || goto fail
reg add "%KEY%\shell\open\command" /ve /d "\"%SystemRoot%\System32\conhost.exe\" --headless \"%PHP%\" -d display_errors=0 -d display_startup_errors=0 -S 127.0.0.1:8791 \"%~dp0index.php\"" /f >nul || goto fail
echo Done. You can now press the lookup button on the page.
if "%~1"=="" pause
exit /b 0
:fail
echo Setup failed.
if "%~1"=="" pause
exit /b 1
