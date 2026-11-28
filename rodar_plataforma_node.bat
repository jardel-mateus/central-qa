@echo off
cd /d "%~dp0"
if not exist node_modules (
  echo Pasta node_modules nao encontrada. Rodando npm install primeiro...
  npm install
)
set PORT=5080
set HOST=0.0.0.0
node server.js
pause
