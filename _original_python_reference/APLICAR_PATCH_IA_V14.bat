@echo off
chcp 65001 >nul
echo Validando Central QA V14 IA...
python VALIDAR_PRODUCAO_V14.py
if errorlevel 1 (
  echo.
  echo Falha na validacao. Verifique a mensagem acima.
  pause
  exit /b 1
)
echo.
echo Patch V14 validado com sucesso.
echo Reinicie o sistema para aplicar completamente.
pause
