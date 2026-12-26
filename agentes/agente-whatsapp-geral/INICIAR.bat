@echo off
chcp 65001 >nul
cd /d "%~dp0"
title AGENTE WHATSAPP GERAL

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo Node.js nao encontrado. Vou abrir o site: instale a versao LTS e rode este arquivo de novo.
  start https://nodejs.org
  pause
  exit /b
)

if not exist config.env (
  copy config.exemplo.env config.env >nul
  echo.
  echo Primeiro uso: preencha o arquivo config.env que vai abrir, salve e feche.
  echo Depois rode o INICIAR.bat de novo.
  notepad config.env
  pause
  exit /b
)

if not exist node_modules (
  echo Instalando componentes ^(so na primeira vez, pode levar alguns minutos^)...
  call npm install --omit=dev
  if errorlevel 1 (
    echo Falha na instalacao. Verifique a internet e tente de novo.
    pause
    exit /b
  )
)

:loop
node src\index.js
if %errorlevel%==2 (
  echo.
  echo Corrija o config.env e rode de novo.
  pause
  exit /b
)
echo.
echo O agente parou. Reiniciando em 15 segundos... ^(feche esta janela para encerrar^)
timeout /t 15 >nul
goto loop
