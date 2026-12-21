@echo off
chcp 65001 >nul
cd /d "%~dp0"

set "PYW=C:\Users\proye\AppData\Local\Python\pythoncore-3.15-64\pythonw.exe"
if not exist "%PYW%" set "PYW=pythonw"

:: Inicia UNICAMENTE el escuchador de atajo (0% CPU, NO abre Chrome ni el puente al iniciar)
start "" "%PYW%" "%~dp0atajo_teclado_maruz.py"

echo ======================================================================
echo   ATAJO ACTIVADO: Ctrl + Shift (izquierdo) + Alt + S
echo   - Asistente Maruz y Chrome NO arrancan solos con Windows.
echo   - Solo cuando presiones Ctrl + Shift (izq) + Alt + S se abrira
echo     el puente y su perfil dedicado de Chrome (App + WhatsApp QR).
echo ======================================================================
timeout /t 4 >nul
