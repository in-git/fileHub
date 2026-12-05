@echo off
chcp 65001 >nul
setlocal EnableExtensions EnableDelayedExpansion
title FileHub - Desktop Dev

set "ROOT=%~dp0.."

echo ============================================
echo   FileHub Launcher
echo ============================================
echo.

if /i "%~1"=="help" goto :show_help
if /i "%~1"=="web" goto :web_mode
if /i "%~1"=="backend" goto :backend_mode
if /i "%~1"=="frontend" goto :frontend_mode

:desktop_mode
echo Mode: DESKTOP ^(Tauri dev + Rust built-in backend^)
echo Working dir: %ROOT%\desktop
echo.
echo Keeping this window open is normal - it runs the dev server.
echo Close this window to stop the app.
echo.
cd /d "%ROOT%\desktop"
if errorlevel 1 goto :path_error
call npm run dev
set "EXITCODE=%ERRORLEVEL%"
goto :finished

:web_mode
echo Mode: WEB - starting backend and frontend in separate windows.
echo.
start "FileHub Backend" /D "%ROOT%\backend" cmd /k "npm run dev"
start "FileHub Frontend" /D "%ROOT%\frontend" cmd /k "npm run dev"
echo Both servers are starting. Open http://localhost:42719 when ready.
set "EXITCODE=0"
goto :finished

:backend_mode
cd /d "%ROOT%\backend"
call npm run dev
set "EXITCODE=%ERRORLEVEL%"
goto :finished

:frontend_mode
cd /d "%ROOT%\frontend"
call npm run dev
set "EXITCODE=%ERRORLEVEL%"
goto :finished

:path_error
echo [ERROR] Project directory not found: %ROOT%
set "EXITCODE=1"
goto :finished

:show_help
echo Usage:
echo   dev.bat                  Desktop debug (Tauri + Rust built-in backend)
echo   dev.bat web              Web debug (Node backend + browser frontend)
echo   dev.bat backend          Backend only
echo   dev.bat frontend         Frontend only
echo   dev.bat help             Show this help
echo.
set "EXITCODE=0"
goto :finished

:finished
echo.
if "%EXITCODE%"=="0" (
    echo [OK] Process exited normally.
) else (
    echo [FAILED] Process exited with code %EXITCODE%.
)
echo.
pause
endlocal & exit /b %EXITCODE%
