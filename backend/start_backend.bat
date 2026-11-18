@echo off
cd /d "%~dp0"
title VocabCurve Backend
echo ===========================================
echo   VocabCurve Backend - Standalone Launcher
echo ===========================================
echo.
echo [INFO] Backend folder: %CD%
echo.

:: Kill anything listening on port 8000
echo [STEP 1] Cleaning port 8000...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr /C:":8000 " ^| findstr "LISTENING"') do (
    if not "%%a"=="0" (
        echo [DEBUG] Killing PID %%a on port 8000
        taskkill /f /pid %%a 2>nul
    )
)
echo [OK] Port cleared.
echo.

:: Check/rebuild venv
if not exist ".venv\Scripts\activate.bat" goto :REBUILD_VENV
if not exist ".venv\install_dir.txt" goto :REBUILD_VENV
set /p SAVED_DIR=<".venv\install_dir.txt"
if not "%SAVED_DIR%"=="%CD%" (
    echo [INFO] Backend was moved! Old path: %SAVED_DIR%
    echo [INFO] Current path: %CD%
    echo [INFO] Rebuilding virtual environment...
    rmdir /s /q .venv 2>nul
    goto :REBUILD_VENV
)
goto :CHECK_DEPS

:REBUILD_VENV
echo [ACTION] Creating virtual environment...
python -m venv .venv
if not exist ".venv\Scripts\activate.bat" (
    echo [ERROR] Failed to create venv. Make sure Python 3.10+ is installed and in PATH.
    echo [ERROR] Download from: https://www.python.org/downloads/
    pause
    exit /b
)
echo %CD%>".venv\install_dir.txt"
echo [OK] Venv created.
echo.

:CHECK_DEPS
fc /b "requirements.txt" ".venv\.reqs_installed" >nul 2>&1
if errorlevel 1 (
    echo [ACTION] Installing dependencies...
    call .venv\Scripts\activate.bat
    python -m pip install -r requirements.txt
    if not errorlevel 1 copy /y "requirements.txt" ".venv\.reqs_installed" >nul
    echo [OK] Dependencies installed.
    echo.
)

:START_SERVER
echo [STEP 2] Starting VocabCurve Backend...
echo.
echo ============================================
echo   BACKEND IS STARTING ON: http://localhost:8000
echo   KEEP THIS WINDOW OPEN!
echo   Press Ctrl+C to stop.
echo ============================================
echo.
".venv\Scripts\python.exe" -m uvicorn main:app --host 0.0.0.0 --port 8000
pause
