@echo off
chcp 65001 >nul
title Asistente Maruz - Puente Local SQLite + Chrome WhatsApp Web
cd /d "%~dp0"

set "PY=C:\Users\proye\AppData\Local\Python\pythoncore-3.15-64\python.exe"
if not exist "%PY%" set "PY=python"

echo ================================================================
echo   ASISTENTE MARUZ · PUENTE LOCAL (SQLite + Chrome CDP 9335)
echo   - No interfiere con tu bot de Meta (puerto 9333)
echo   - Modo SOLO LECTURA en WhatsApp Web oficial
echo   - Sincroniza clientes y API Key entre todos los navegadores
echo ================================================================
echo.

"%PY%" -c "import playwright" >nul 2>&1
if errorlevel 1 (
    echo [Aviso] Instalando playwright para conectar el Chrome aislado...
    "%PY%" -m pip install -r requirements.txt
)

start "" cmd /c "timeout /t 2 /nobreak >nul && start http://127.0.0.1:8765"
"%PY%" puente_maruz.py
pause
