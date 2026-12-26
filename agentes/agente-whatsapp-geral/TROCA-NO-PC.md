# Troca no PC: do agente antigo para o AGENTE WHATSAPP GERAL

Este é o passo a passo para trocar o agente que roda hoje por este, no PC. Ninguém fez nada no PC ainda.

**Vai para outro computador?** Siga o [NOTEBOOK-24H.md](NOTEBOOK-24H.md) em vez deste.

- **Pasta antiga:** `E:\IA\Claude\agente-whatsapp-imovel\agente-whatsapp`
- **Pasta nova:** `E:\IA\Claude\mannuellagranha\agentes\agente-whatsapp-geral`
- **O Agente de documentos não entra na troca.** Não feche, não mude e não mexa nele.
- **Nunca deixe o agente antigo e o novo abertos ao mesmo tempo.** Os dois usariam a mesma sessão do WhatsApp.

Os comandos abaixo vão no **Prompt de Comando**: `Win+R`, digite `cmd` e Enter. Cole um comando por vez.

## Parte 1. Preparação (o agente antigo continua rodando)

1. **Confira se o Git e o Node.js estão instalados.**
   ```
   git --version
   ```
   ```
   node --version
   ```
   Cada um deve mostrar um número de versão. Se o Git não estiver instalado, instale-o em https://git-scm.com com as
   opções padrão, feche o Prompt de Comando e abra de novo. O Node.js já está instalado, porque o agente antigo usa.

2. **Baixe o repositório.**
   ```
   git clone -b claude/blissful-edison-btxdoq https://github.com/mannuellagranha/mannuellagranha.git E:\IA\Claude\mannuellagranha
   ```
   Se a pasta `E:\IA\Claude\mannuellagranha` já existir com o repositório, rode `git pull` dentro dela.

3. **Instale os componentes e rode os testes.**
   ```
   cd /d E:\IA\Claude\mannuellagranha\agentes\agente-whatsapp-geral
   ```
   ```
   npm install --omit=dev
   ```
   ```
   npm test
   ```
   No fim deve aparecer `tests 82`, `pass 82` e `fail 0`.
   - Os testes não leem o `config.env` e não abrem o WhatsApp, então o agente antigo não é afetado.
   - **Se aparecer alguma falha, pare aqui e mande a saída para o Claude.**
   - **Ainda não abra o INICIAR.bat da pasta nova.**

4. **Veja se o agente antigo inicia junto com o Windows.** Abra `Win+R` → `shell:startup` e veja se há um atalho
   para o `INICIAR.bat` da pasta antiga. Só anote por enquanto; ele é trocado na parte 2.

## Parte 2. Troca (o agente fica parado por alguns minutos)

Escolha uma hora calma, sem negociação em andamento. Enquanto o agente estiver parado, ninguém recebe resposta. É
como em qualquer reinício do agente.

1. **Feche o agente antigo.**
   - Clique na janela dele (título "Agente WhatsApp - Venda do Imovel") e aperte `Ctrl+C`.
   - Quando aparecer "Deseja finalizar o arquivo em lotes (S/N)?", digite `S` e Enter.
   - Feche a janela e espere uns 30 segundos.
   - Pelo `Ctrl+C`, o agente fecha o navegador do WhatsApp antes de sair. Se você só fechar a janela no X, ele pode não fechar.

2. **Faça um backup da pasta antiga** (sem os componentes, que são reinstaláveis):
   ```
   robocopy "E:\IA\Claude\agente-whatsapp-imovel\agente-whatsapp" "E:\IA\Claude\backup-agente-whatsapp-imovel" /E /XD node_modules
   ```
   No resumo do fim, a coluna de falhas (`FAILED` ou `FALHA`, conforme o idioma do Windows) deve mostrar 0.

3. **Traga os dados para a pasta nova:** dê dois cliques em
   `E:\IA\Claude\mannuellagranha\agentes\agente-whatsapp-geral\TRAZER-DA-PASTA-ANTIGA.bat` e confirme com uma tecla.
   O esperado:
   - `[OK] Copiado: config.env, dados` (e as orientações, se houver);
   - `Chaves completadas no config.env: ...`, com os IDs do Trello e o `VALOR_IMOVEL`;
   - `A pasta antiga não foi alterada`.

   Se aparecer `[ERRO]`:
   - **"A porta 3789 está em uso":** o agente antigo ainda está aberto. Feche-o e rode de novo.
   - **Outro erro:** pare, abra de novo o `INICIAR.bat` da pasta antiga (tudo volta como estava) e mande a mensagem para o Claude.

4. **Troque o atalho de iniciar com o Windows,** se ele existir (passo 4 da parte 1).
   - Apague o atalho da pasta antiga em `shell:startup`.
   - Crie um atalho para `E:\IA\Claude\mannuellagranha\agentes\agente-whatsapp-geral\INICIAR.bat`: clique com o
     botão direito no arquivo → Criar atalho (no Windows 11, antes clique em Mostrar mais opções). Depois mova o
     atalho para `shell:startup`.
   - Sem isso, depois de reiniciar o PC o agente antigo abriria sozinho.

5. **Ligue o agente novo:** dê dois cliques em `INICIAR.bat` na pasta nova.

## Parte 3. Validação

**Logo depois de ligar:**
- [ ] A janela se chama "AGENTE WHATSAPP GERAL" e mostra `Conectado como ...`, sem pedir QR code.
- [ ] O WhatsApp recebeu "🤖 Agente ligado (Imóvel + MML Engenharia/Solar)".
- [ ] O painel abriu em http://localhost:3789.
- [ ] A lista "Conversas para classificar" mostra as conversas, e as fotos do WhatsApp aparecem em até alguns minutos.
- [ ] A aba **Funil** mostra os cartões do Trello nos dois quadros. Isso confirma que os IDs do Trello vieram certos.
- [ ] Se o observador estava ligado (`OBSERVADOR=sim`), a janela mostra "Observador de pendências LIGADO".

**Nas primeiras horas:**
- [ ] A primeira mensagem de lead gerou uma sugestão no painel, ou uma resposta automática, como antes.
- [ ] O arquivo `dados\agente.log` da pasta nova não tem linhas com `ERRO` repetidas.

**Se aparecer um QR code em vez de `Conectado como`:** o WhatsApp não aceitou a sessão copiada. Você pode:
- **Escanear o QR**, como numa instalação nova (Configurações → Aparelhos conectados → Conectar um aparelho). Depois,
  apague da lista de aparelhos conectados a entrada antiga do agente, mas nunca a do Agente de documentos.
- **Voltar para o agente antigo**, como explicado abaixo.

## Voltar para o agente antigo

1. Na janela do agente novo, aperte `Ctrl+C`, digite `S` e feche a janela.
2. Volte o atalho de `shell:startup` para o `INICIAR.bat` da pasta antiga, se você tinha trocado.
3. Abra o `INICIAR.bat` da pasta antiga.

O que pode ser diferente na volta:
- A pasta antiga guarda a sessão do WhatsApp de antes da troca. Se o agente novo chegou a rodar, não dá para saber
  se o WhatsApp ainda aceita essa sessão. Ele pode pedir o QR code de novo.
- As aprovações feitas no agente novo não aparecem no estado do antigo. O histórico completo continua nos cartões do Trello.

## Depois de alguns dias funcionando

- Renomeie a pasta antiga para `agente-whatsapp-ANTIGO-AAAA-MM-DD`, com a data do dia. Não apague.
- O backup `E:\IA\Claude\backup-agente-whatsapp-imovel` também fica.
- Para atualizar o agente daqui em diante, rode o **ATUALIZAR.bat** da pasta nova.
