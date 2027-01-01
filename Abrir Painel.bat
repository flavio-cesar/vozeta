@echo off
cd /d "%~dp0"
for %%f in (programa\*.exe) do (
  start "Painel de roteiros" /min "%%f"
  exit /b
)
start "Painel de roteiros" /min cmd /c "npm start"
