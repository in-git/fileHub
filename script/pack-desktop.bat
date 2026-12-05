@echo off
chcp 65001 >nul
setlocal EnableExtensions EnableDelayedExpansion
title FileHub - Desktop Packager

set "SCRIPT_DIR=%~dp0"
set "PACK_PS1=%SCRIPT_DIR%pack.ps1"
set "EXITCODE=0"

echo ============================================
echo   FileHub Desktop Packager
echo ============================================
echo.

if /i "%~1"=="help" goto :show_help

if not exist "%PACK_PS1%" (
    echo [ERROR] pack.ps1 not found: %PACK_PS1%
    set "EXITCODE=1"
    goto :end
)

if /i "%~1"=="quick" (
    echo Mode: QUICK - skip frontend build, pack desktop only.
    set "ARGS=-SkipBackend -SkipFrontend -SkipExtension"
) else (
    echo Mode: FULL - build frontend, then pack desktop (Rust backend built in).
    set "ARGS=-SkipBackend -SkipExtension"
)
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%PACK_PS1%" !ARGS!
set "EXITCODE=%ERRORLEVEL%"

echo.
if "!EXITCODE!"=="0" (
    echo [OK] Desktop packaging finished.
    echo Output: %SCRIPT_DIR%..\release\desktop
) else (
    echo [FAILED] Desktop packaging failed. Exit code: !EXITCODE!
)
goto :end

:show_help
echo Usage:
echo   pack-desktop.bat          Build frontend + desktop packaging (Rust backend built in)
echo   pack-desktop.bat quick    Skip frontend build, pack desktop only
echo   pack-desktop.bat help     Show this help
echo.
set "EXITCODE=0"

:end
echo.
pause
endlocal & exit /b %EXITCODE%
