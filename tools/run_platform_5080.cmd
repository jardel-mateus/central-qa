@echo off
cd /d "%~dp0.."
set PORT=5080
set HOST=0.0.0.0
set ALLOW_PASSWORD_BYPASS=true
"C:\Program Files\nodejs\node.exe" server.js >> node-run.out.log 2>> node-run.err.log
