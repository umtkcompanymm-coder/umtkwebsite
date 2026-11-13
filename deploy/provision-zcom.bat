@echo off
chcp 65001 >nul
title UMTK Real Estate - z.com Provision (empty server)
cd /d "%~dp0.."
rem ---- the python driver must sit next to this .bat ----
if not exist "deploy\provision-zcom.py" (
  echo  [FAIL] deploy\provision-zcom.py not found - keep this .bat in the project deploy folder
  pause
  exit /b 1
)
echo ============================================================
echo    UMTK Real Estate - z.com Provision
echo    (empty server -^> fully working app)
echo    type ONLY the root password - everything else is automatic
echo ============================================================
echo.

where python >nul 2>&1
if errorlevel 1 goto no_python

set "SERVER="
set /p "SERVER=Server IP [Enter = 118.27.151.191]: "
if "%SERVER%"=="" set "SERVER=118.27.151.191"

rem ---- root password (hidden prompt; falls back when PowerShell is missing) ----
if defined RE_ROOT_PASSWORD goto have_password
where powershell >nul 2>&1
if errorlevel 1 goto password_plain
for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "$p = Read-Host 'Root password (Enter = SSH key)' -AsSecureString; [System.Runtime.InteropServices.Marshal]::PtrToStringAuto([System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($p))"`) do set "RE_ROOT_PASSWORD=%%p"
goto have_password

:password_plain
echo.
echo    PowerShell not found - the password cannot be hidden.
echo    Type it below - it will be VISIBLE on screen.
set /p "RE_ROOT_PASSWORD=Root password: "

:have_password
rem ---- empty password = the SSH key already on this PC (no password needed) ----
set "KEYAUTH="
if not "%RE_ROOT_PASSWORD%"=="" goto has_password
set "KEYAUTH=--key-auth"
:has_password

echo.
echo    Provisioning... (10-25 min - do not close this window)
echo    PostgreSQL password / JWT secret / keys are generated automatically.
echo.
python deploy\provision-zcom.py --server "%SERVER%" %KEYAUTH% %*
if errorlevel 1 goto stopped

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

:stopped
echo.
echo  [STOP] Provision did not finish - see the message printed above
echo         (it changes code/setup only - a rerun is safe: .env and data are kept)
echo         include the temp work folder path and send it to the developer
pause
exit /b 1
