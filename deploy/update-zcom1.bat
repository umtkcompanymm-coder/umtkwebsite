@echo off
chcp 65001 >nul
title UMTK Real Estate - z.com Live Update
cd /d "%~dp0.."
echo ============================================================
echo    UMTK Real Estate
echo    z.com Live Update
echo ============================================================
echo.
if not defined RE_ROOT_PASSWORD (
  for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "$p = Read-Host 'Root password: ' -AsSecureString; [System.Runtime.InteropServices.Marshal]::PtrToStringAuto([System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($p))"`) do set "RE_ROOT_PASSWORD=%%p"
)
echo.
echo    [auto-commit: ON] Uncommitted changes will be committed automatically
echo.
python deploy\update-zcom.py --commit %*
if errorlevel 1 (
  echo.
  echo  [FAIL] Update failed - screenshot the output above
)
pause
