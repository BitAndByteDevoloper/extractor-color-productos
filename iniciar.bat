@echo off
title Extractor de Color Dominante - Servidor con Proxy CORS
echo ==========================================
echo   Extractor de Color Dominante
echo   Servidor + Proxy CORS para ComfyUI
echo ==========================================
echo.
echo Abriendo navegador en http://localhost:5001
echo.
echo Si ComfyUI corre en otro puerto, edita server.py
echo Presiona Ctrl+C para detener el servidor
echo.

start http://localhost:5001
python server.py

pause
