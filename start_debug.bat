@echo off
cd /d "%~dp0"
title VocabCurve Step-by-Step Debug

echo ==========================================================
echo           VocabCurve - STEP-BY-STEP DEBUG
echo ==========================================================
echo.

:: 0. Anki
echo [STEP 0] Ensuring Anki is running...
call "%~dp0scripts\launch_anki.bat"
echo.

:: 1. Clean
echo [STEP 1] Cleaning old processes...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr /C:":8000 " ^| findstr "LISTENING"') do (
    if not "%%a"=="0" (
        echo [DEBUG] Killing PID %%a on port 8000
        taskkill /f /pid %%a 2>nul
    )
)
for /f "tokens=5" %%a in ('netstat -aon ^| findstr /C:":5173 " ^| findstr "LISTENING"') do (
    if not "%%a"=="0" (
        echo [DEBUG] Killing PID %%a on port 5173
        taskkill /f /pid %%a 2>nul
    )
)
echo [OK] Done cleaning.
echo.
echo Press any key to start Step 2 (Backend)...
pause >nul

:: 2. Backend
echo.
echo [STEP 2] Starting Backend...

if not exist "backend\.venv\Scripts\activate.bat" goto :REBUILD_VENV
if not exist "backend\.venv\install_dir.txt" goto :REBUILD_VENV
set /p SAVED_DIR=<"backend\.venv\install_dir.txt"
if not "%SAVED_DIR%"=="%CD%" (
    echo [INFO] Project moved! Old path: %SAVED_DIR%
    echo [INFO] Rebuilding virtual environment to fix paths...
    rmdir /s /q backend\.venv 2>nul
    goto :REBUILD_VENV
)
goto :CHECK_DEPS

:REBUILD_VENV
echo [ACTION] Environment missing or path changed. Creating venv...
python -m venv backend\.venv
if not exist "backend\.venv\Scripts\activate.bat" (
    echo [ERROR] Failed to create venv. Make sure Python is installed and in PATH.
    pause
    exit /b
)
echo %CD%>"backend\.venv\install_dir.txt"
echo [OK] Venv created successfully.

:CHECK_DEPS
fc /b "backend\requirements.txt" "backend\.venv\.reqs_installed" >nul 2>&1
if errorlevel 1 (
    echo [ACTION] Installing/updating backend Python dependencies...
    call backend\.venv\Scripts\activate.bat
    python -m pip install -r backend\requirements.txt
    if not errorlevel 1 copy /y "backend\requirements.txt" "backend\.venv\.reqs_installed" >nul
)

:START_BACKEND
echo [OK] Starting Backend window...
start "VocabCurve Backend Log" cmd /k "cd /d "%~dp0backend" && "%~dp0backend\.venv\Scripts\python.exe" -m uvicorn main:app --port 8000"
goto :FRONTEND_STEP

:FRONTEND_STEP
echo.
echo [OK] Backend start command issued.
echo Press any key to start Step 3 (Frontend)...
pause >nul

:: 3. Frontend
echo.
echo [STEP 3] Starting Frontend (Vite)...

if not exist "node_modules\.bin\tsx.cmd" (
    echo [ACTION] Root dependencies not found. Running npm install...
    call npm install
)

if not exist "web\node_modules\.bin\vite.cmd" (
    echo [ACTION] Vite not found. Running npm install in web folder...
    cd web
    call npm install
    cd ..
)

echo.
echo [FINAL] Launching Frontend...
cd web
call npm run dev

echo.
echo ==========================================================
echo [EXIT] Script finished.
echo ==========================================================
pause
