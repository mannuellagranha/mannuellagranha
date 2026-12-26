@echo off
title AGENTE WHATSAPP GERAL - manter ligado
echo Ajusta a energia deste notebook, so quando estiver NA TOMADA:
echo   - nao suspende e nao hiberna;
echo   - fechar a tampa nao desliga nada.
echo A tela continua podendo apagar.
pause
set FALHOU=
powercfg /change standby-timeout-ac 0 || set FALHOU=1
powercfg /change hibernate-timeout-ac 0 || set FALHOU=1
powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0 || set FALHOU=1
powercfg /setactive SCHEME_CURRENT || set FALHOU=1
if defined FALHOU (
  echo [ERRO] Algum ajuste falhou. Clique com o botao direito neste arquivo e use Executar como administrador.
) else (
  echo [OK] Energia ajustada.
)
pause
