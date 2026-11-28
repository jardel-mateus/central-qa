@echo off
setlocal
cd /d %~dp0
if not exist venv (
  py -m venv venv
)
call venv\Scripts\activate
python -m pip install --upgrade pip
pip install -r requirements.txt
if "%CENTRAL_QA_SECRET%"=="" (
  echo AVISO: defina CENTRAL_QA_SECRET no ambiente para producao real.
)
python run_producao.py
pause
