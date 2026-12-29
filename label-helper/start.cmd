@echo off
rem KIC label lookup helper. Keep this window open while using it. Close it to stop.
title KIC label lookup (close to stop)
cd /d "%~dp0"
php -d display_errors=0 -d display_startup_errors=0 -S 127.0.0.1:8791 index.php
pause
