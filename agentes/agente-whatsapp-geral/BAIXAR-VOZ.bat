@echo off
chcp 65001 >nul
title AGENTE WHATSAPP GERAL - baixar voz
cd /d "%~dp0"

node scripts\baixar-voz.js %1
if errorlevel 1 echo Nada mudou no agente: ele continua avisando quando chega um audio. Mande a saida acima para o Claude.
pause
