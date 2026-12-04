@echo off
if "%~1"=="hidden" goto :main
wscript //nologo "%~dp0..\scripts\run_hidden.vbs" cmd.exe /c "%~dp0start_backend_tray.bat" hidden
exit /b

:main
cd /d "%~dp0.."
python -c "import pystray, PIL" 2>nul || pip install pystray Pillow -q 2>nul
start "" pythonw "%~dp0..\scripts\tray_launcher.py" "%~dp0start_backend.bat" "%~dp0..\icon.ico" "VocabCurve Backend"
exit
