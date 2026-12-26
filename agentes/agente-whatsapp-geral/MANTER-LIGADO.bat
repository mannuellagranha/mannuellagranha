@echo off
title AGENTE WHATSAPP GERAL - manter ligado
echo PARTE 1 de 2 - Energia
echo Ajusta a energia deste notebook, so quando estiver NA TOMADA:
echo   - nao suspende e nao hiberna;
echo   - fechar a tampa nao desliga nada.
echo   - ao acordar, nao pede a senha.
echo A tela continua podendo apagar.
pause
set FALHOU=
powercfg /change standby-timeout-ac 0 || set FALHOU=1
powercfg /change hibernate-timeout-ac 0 || set FALHOU=1
powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0 || set FALHOU=1
powercfg /setactive SCHEME_CURRENT || set FALHOU=1
rem Este ajuste nao existe em todos os notebooks: se falhar, nao atrapalha, porque o notebook nao suspende.
powercfg /setacvalueindex SCHEME_CURRENT SUB_NONE CONSOLELOCK 0 >nul 2>nul
powercfg /setactive SCHEME_CURRENT >nul 2>nul
if defined FALHOU (
  echo [ERRO] Algum ajuste falhou. Clique com o botao direito neste arquivo e use Executar como administrador.
) else (
  echo [OK] Energia ajustada.
)
pause

echo.
echo PARTE 2 de 2 - Ligar sem pedir senha
echo.
echo Vou abrir a pagina do Autologon, programa gratuito da Microsoft.
echo   1. Baixe, extraia o arquivo e abra o Autologon64.exe.
echo   2. Confira o usuario e digite a senha do Windows (a senha, nao o PIN).
echo   3. Clique em Enable e reinicie o notebook para conferir.
echo A senha e digitada so no Autologon. Este arquivo nao le nem guarda a sua senha.
echo Para voltar a exigir senha: abra o Autologon e clique em Disable.
echo.
echo ATENCAO: quem ligar este notebook entra direto no Windows, com o WhatsApp e o painel abertos.
echo Para nao fazer esta parte, feche esta janela agora.
pause
start "" "https://learn.microsoft.com/sysinternals/downloads/autologon"
