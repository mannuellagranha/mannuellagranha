@echo off
chcp 65001 >nul
title AGENTE WHATSAPP GERAL - trazer da pasta antiga
cd /d "%~dp0"

set "ANTIGA=%~1"
if "%ANTIGA%"=="" set "ANTIGA=E:\IA\Claude\agente-whatsapp-imovel\agente-whatsapp"

echo Este passo COPIA da pasta antiga para esta: config.env, dados (com a sessao do WhatsApp)
echo e as orientacoes. Nada na pasta antiga e apagado ou alterado.
echo.
echo Pasta antiga: %ANTIGA%
echo.
echo ANTES: feche a janela do agente antigo ("Agente WhatsApp - Venda do Imovel").
pause

where node >nul 2>nul
if errorlevel 1 (
  echo [ERRO] Node.js nao encontrado. Instale em https://nodejs.org e rode de novo.
  pause
  exit /b 1
)
node scripts\trazer-da-pasta-antiga.js "%ANTIGA%"
pause
