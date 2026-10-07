@echo off
chcp 65001 >nul
title UMTK Real Estate - z.com One-Click Deploy
cd /d "%~dp0.."
echo ============================================================
echo    UMTK Real Estate - z.com One-Click Deploy
echo    (works without a local git repo - fetches history from server)
echo ============================================================
echo.

where python >nul 2>&1
if errorlevel 1 goto no_python

set "SERVER="
set /p "SERVER=Server IP [Enter = 118.27.151.191]: "
if "%SERVER%"=="" set "SERVER=118.27.151.191"

if not defined RE_ROOT_PASSWORD (
  for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "$p = Read-Host 'Root password: ' -AsSecureString; [System.Runtime.InteropServices.Marshal]::PtrToStringAuto([System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($p))"`) do set "RE_ROOT_PASSWORD=%%p"
)
if "%RE_ROOT_PASSWORD%"=="" goto no_password

echo.
echo    Deploying... (5-15 min - do not close this window)
echo.
python deploy\deploy-zcom.py --server "%SERVER%"
if errorlevel 1 goto failed

pause
exit /b 0

:no_python
echo  [FAIL] Python not found - install from https://python.org
echo         tick "Add python.exe to PATH" during install
pause
exit /b 1

:no_password
echo  [FAIL] Root password is empty
pause
exit /b 1

:failed
echo.
echo  [STOP] Deploy did not finish - see the message printed above
echo         (a deploy never touches your data - code only)
echo         include the temp work folder path and send it to the developer
pause
exit /b 1
