@echo off
chcp 65001 >nul
title Asistente Maruz - Puente Nativo Chrome Dedicado (CDP 9335)
cd /d "%~dp0"

set "PY=C:\Users\proye\AppData\Local\Python\pythoncore-3.15-64\python.exe"
if not exist "%PY%" set "PY=python"

echo ======================================================================
echo   ASISTENTE MARUZ · TODO EN UN SOLO CHROME DEDICADO (CDP 9335)
echo   - Nunca abre Edge ni toca tu Chrome personal ni tu bot Meta (9333)
echo   - Pestana 1: App Asistente Maruz (http://127.0.0.1:8765)
echo   - Pestana 2: WhatsApp Web QR (Solo lectura · Sin abrir no leidos)
echo   - Atajo global: Ctrl + Shift (izquierdo) + Alt + S
echo ======================================================================
echo.

"%PY%" -c "import playwright" >nul 2>&1
if errorlevel 1 (
    echo [Aviso] Instalando playwright para conectar el Chrome dedicado...
    "%PY%" -m pip install -r requirements.txt
)

set "MARUZ_PARENT_SUPERVISOR=1"

:RUN_BRIDGE
"%PY%" puente_maruz.py
if %errorlevel% equ 42 (
    echo.
    echo [Puente Maruz] Actualizacion aplicada en caliente. Reiniciando motor sin cerrar Chrome ni WhatsApp...
    timeout /t 1 /nobreak >nul
    goto RUN_BRIDGE
)
pause
