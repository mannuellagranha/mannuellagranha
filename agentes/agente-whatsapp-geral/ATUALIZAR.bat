@echo off
chcp 65001 >nul
title AGENTE WHATSAPP GERAL - atualizar
cd /d "%~dp0"

where git >nul 2>nul
if errorlevel 1 goto sem_git
for /f %%i in ('git rev-parse HEAD') do set ANTES=%%i

echo Baixando a versao nova...
git pull --ff-only
if errorlevel 1 goto erro_pull
call npm install --omit=dev
if errorlevel 1 goto erro_testes
echo Rodando os testes...
call npm test
if errorlevel 1 goto erro_testes

echo.> reiniciar.flag
echo [OK] Atualizado e testado. Se o agente estiver rodando pelo INICIAR.bat, ele reinicia sozinho em cerca de 1 minuto.
pause
exit /b 0

:erro_testes
echo [ERRO] A versao nova falhou. Voltando para a versao anterior %ANTES%...
git reset --keep %ANTES%
call npm install --omit=dev
echo O agente em execucao NAO foi reiniciado. Mande a saida acima para o Claude.
pause
exit /b 1

:erro_pull
echo [ERRO] git pull falhou. Nada foi alterado. Veja a mensagem acima.
pause
exit /b 1

:sem_git
echo [ERRO] Git nao encontrado. Instale em https://git-scm.com e abra de novo.
pause
exit /b 1
