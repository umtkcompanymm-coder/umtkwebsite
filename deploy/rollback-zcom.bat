@echo off
chcp 65001 >nul
title UMTK Real Estate - One-Click Rollback
cd /d "%~dp0.."
rem ---- the python driver must sit next to this .bat ----
if not exist "deploy\rollback-zcom.py" (
  echo  [FAIL] deploy\rollback-zcom.py not found - keep this .bat in the project deploy folder
  pause
  exit /b 1
)

echo ============================================================
echo    UMTK Real Estate - One-Click Rollback
echo    (go back to the restore point taken before the last deploy)
echo    (emergency only - for a normal update use update-zcom.bat)
echo ============================================================
echo.
echo    STEP 1/3 - what should be rolled back?
echo.
echo    [1] code only                   data is NOT touched   - safest
echo    [2] code + database             rolls data back too   - newer rows lost
echo    [3] code + database + uploads   includes photos / files
echo.
echo    Close this window to cancel.
echo.

set "PICK="
set /p "PICK=Choose [Enter = 1]: "
if "%PICK%"=="" set "PICK=1"
if "%PICK%"=="1" goto mode_ok
if "%PICK%"=="2" goto mode_ok
if "%PICK%"=="3" goto mode_ok
echo.
echo  [FAIL] Please type 1, 2 or 3 - or press Enter for 1
pause
exit /b 1

:mode_ok
set "MODE=code"
set "MODE_TEXT=code only (database not touched)"
if "%PICK%"=="2" set "MODE=code+db"
if "%PICK%"=="2" set "MODE_TEXT=code + database (newer rows lost)"
if "%PICK%"=="3" set "MODE=code+db+uploads"
if "%PICK%"=="3" set "MODE_TEXT=code + database + uploads (photos / files)"
echo    chosen: %MODE_TEXT%

echo.
echo    STEP 2/3 - which server?
echo.
set "SERVER="
set /p "SERVER=Server IP [Enter = 118.27.151.191]: "
if "%SERVER%"=="" set "SERVER=118.27.151.191"

echo.
echo    STEP 3/3 - password
echo    (VPS root password - nothing shows while you type. That is normal.)
echo.
rem ---- root password (hidden prompt; falls back when PowerShell is missing) ----
if defined RE_ROOT_PASSWORD goto have_password
where powershell >nul 2>&1
if errorlevel 1 goto password_plain
for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "$p = Read-Host 'Root password' -AsSecureString; [System.Runtime.InteropServices.Marshal]::PtrToStringAuto([System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($p))"`) do set "RE_ROOT_PASSWORD=%%p"
goto have_password

:password_plain
echo.
echo    PowerShell not found - the password cannot be hidden.
echo    Type it below - it will be VISIBLE on screen.
set /p "RE_ROOT_PASSWORD=Root password: "

:have_password
if "%RE_ROOT_PASSWORD%"=="" (
  echo.
  echo  [FAIL] Root password is empty
  pause
  exit /b 1
)

where python >nul 2>&1
if errorlevel 1 (
  echo  [FAIL] Python not found - install from https://python.org
  echo         tick "Add python.exe to PATH" during install
  pause
  exit /b 1
)

echo.
echo    mode = %MODE%   server = %SERVER%
echo.
python deploy\rollback-zcom.py --server "%SERVER%" --mode "%MODE%" %*
if errorlevel 1 (
  echo.
  echo  [STOP] Rollback did not finish - see the message printed above
  echo         if you cancelled, nothing was changed on the server
  echo         server side:  bash /root/rollback.sh --list
)
pause
