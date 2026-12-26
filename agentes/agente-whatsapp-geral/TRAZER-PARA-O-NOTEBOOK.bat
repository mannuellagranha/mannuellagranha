@echo off
chcp 65001 >nul
title AGENTE WHATSAPP GERAL - trazer para o notebook
cd /d "%~dp0"

set "ORIGEM=%~1"
if "%ORIGEM%"=="" set "ORIGEM=C:\AGENTE WPP GERAL MIGRAR\agente-whatsapp-geral"

echo Este passo COPIA para esta pasta: config.env, dados e orientacoes.
echo A sessao do WhatsApp nao vem: este notebook le um QR code proprio.
echo Nada na pasta de origem e apagado ou alterado.
echo.
echo Origem:  %ORIGEM%
echo Destino: %~dp0
echo.
echo ANTES: o agente do outro computador precisa estar FECHADO, e a copia ter sido feita DEPOIS de fechar.
pause

where node >nul 2>nul
if errorlevel 1 (
  echo [ERRO] Node.js nao encontrado. Instale em https://nodejs.org e rode de novo.
  pause
  exit /b 1
)
if not exist node_modules (
  echo [ERRO] Falta instalar os componentes. Rode nesta pasta: npm install --omit=dev
  pause
  exit /b 1
)
node scripts\trazer-da-pasta-antiga.js "%ORIGEM%" --outro-computador
pause
