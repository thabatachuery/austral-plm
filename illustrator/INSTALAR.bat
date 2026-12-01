@echo off
rem Instala o SubirParaPLM no Illustrator desta maquina.
rem Basta dar dois cliques: pede a permissao de Administrador sozinho
rem (a pasta de Scripts do Illustrator fica em Program Files).
net session >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Instalar-PLM.ps1"
echo.
echo Feche e abra o Illustrator para usar a versao nova.
pause
