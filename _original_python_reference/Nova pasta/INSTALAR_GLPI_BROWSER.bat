@echo off
chcp 65001 >nul
echo Instalando dependencias do GLPI automatico...
python -m pip install beautifulsoup4 playwright
python -m playwright install chromium
echo.
echo Finalizado. Agora a aba Dashboard GLPI pode usar login automatico para baixar CSV.
pause
