@echo off
chcp 65001 >nul
title AGENTE WHATSAPP GERAL
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto sem_node
if not exist config.env goto sem_config
if exist node_modules goto inicio
call npm install
if errorlevel 1 goto erro_npm

:inicio
echo [%date% %time%] Iniciando o AGENTE WHATSAPP GERAL...
node src\index.js
echo [%date% %time%] O agente encerrou com codigo %errorlevel%. Reinicia em 10 segundos. Para parar, feche esta janela.
timeout /t 10 /nobreak >nul
goto inicio

:sem_node
echo [ERRO] Node.js nao encontrado. Instale a versao LTS em https://nodejs.org e abra de novo.
pause
exit /b 1

:sem_config
echo [ERRO] Falta o config.env. Copie config.env.exemplo para config.env e preencha.
pause
exit /b 1

:erro_npm
echo [ERRO] npm install falhou. Veja a mensagem acima.
pause
exit /b 1
