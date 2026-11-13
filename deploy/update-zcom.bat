@echo off
chcp 65001 >nul
title UMTK Real Estate - z.com Live Update
cd /d "%~dp0.."
rem ---- the python driver must sit next to this .bat ----
if not exist "deploy\update-zcom.py" (
  echo  [FAIL] deploy\update-zcom.py not found - keep this .bat in the project deploy folder
  pause
  exit /b 1
)
echo ============================================================
echo    UMTK Real Estate
echo    z.com Live Update  (normal update - code only, data is never touched)
echo ============================================================
echo.
rem ---- python must be callable (otherwise cmd prints a raw error) ----
where python >nul 2>&1
if errorlevel 1 goto no_python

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
echo    [auto-commit: ON] Uncommitted changes will be committed automatically
echo.
python deploy\update-zcom.py --commit %KEYAUTH% %*
if errorlevel 1 goto failed

pause
exit /b 0

:failed
echo.
echo  [STOP] Update did not finish - see the message printed above
echo         (an update never touches your data; nothing was removed)
pause
exit /b 1

:no_python
echo  [FAIL] Python not found - install from https://python.org
echo         tick "Add python.exe to PATH" during install
pause
exit /b 1
