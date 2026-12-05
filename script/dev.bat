@echo off
chcp 65001 >nul
setlocal EnableExtensions EnableDelayedExpansion
title FileHub - Debug Launcher

set "SCRIPT_DIR=%~dp0"
set "DEV_PS1=%SCRIPT_DIR%dev.ps1"
set "EXITCODE=0"

echo ============================================
echo   FileHub Debug Launcher
echo ============================================
echo.

if /i "%~1"=="help" goto :show_help

if not exist "%DEV_PS1%" (
    echo [ERROR] dev.ps1 not found: %DEV_PS1%
    set "EXITCODE=1"
    goto :end
)

if /i "%~1"=="web" (
    echo Mode: WEB - backend + frontend in browser.
    set "ARGS=-WebOnly"
) else if /i "%~1"=="skip-backend" (
    echo Mode: WEB - frontend only, backend skipped.
    set "ARGS=-WebOnly -SkipBackend"
) else (
    echo Mode: DESKTOP - backend + Tauri desktop window.
    set "ARGS="
)
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%DEV_PS1%" !ARGS!
set "EXITCODE=%ERRORLEVEL%"

echo.
if "!EXITCODE!"=="0" (
    echo [OK] Debug launched.
    echo   Backend: http://localhost:51837
    echo   Desktop: Tauri window
) else (
    echo [FAILED] Debug launch failed. Exit code: !EXITCODE!
)
goto :end

:show_help
echo Usage:
echo   dev.bat                  Backend + Tauri desktop debug (default)
echo   dev.bat web              Backend + frontend in browser
echo   dev.bat skip-backend     Frontend only
echo   dev.bat help             Show this help
echo.
set "EXITCODE=0"

:end
echo.
pause
endlocal & exit /b %EXITCODE%
