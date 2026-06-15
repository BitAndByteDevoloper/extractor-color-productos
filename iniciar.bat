@echo off
title Extractor de Color Dominante - Servidor
echo ==========================================
echo   Extractor de Color Dominante
echo   Servidor iniciando...
echo ==========================================
echo.
echo Abriendo navegador en http://localhost:5001
echo.
echo Presiona Ctrl+C para detener el servidor
echo.

start http://localhost:5001
python -m http.server 5001

pause
