@echo off
cd /d "%~dp0"
echo Instalando dependencias Node.js...
npm install
if %errorlevel% neq 0 (
  echo.
  echo Falha ao instalar. Verifique internet/proxy do npm ou permissao da maquina.
  pause
  exit /b %errorlevel%
)
echo.
echo Dependencias instaladas com sucesso.
pause
