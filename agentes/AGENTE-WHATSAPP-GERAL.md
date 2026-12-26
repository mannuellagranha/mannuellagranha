# AGENTE WHATSAPP GERAL — plano de unificação

## Decisão do usuário (26/12/2026), que substitui a de 14/12

- O **AGENTE WHATSAPP GERAL** junta três funções:
  1. **observador do WhatsApp**;
  2. **respostas de imóveis**;
  3. **respostas da MML Engenharia**.
- **O Agente de documentos permanece desvinculado até segunda ordem.**

> Histórico: o plano de 14/12 citava "Agente WhatsApp Imóvel", "Agente MML Solar 1.9.19" e "AgenteMML 1.7.0".
> O levantamento de 18/12 mostrou que os dois últimos são versões publicadas do próprio Agente de documentos,
> então eles saíram do plano.

## O que o levantamento encontrou

Fontes: as cópias que o PC sincroniza no Google Drive, lidas sem alterar nada em 18/12 e conferidas de novo em 26/12.
As sessões na nuvem não alcançam os PCs, então nada foi lido nem alterado direto neles.

- **As três funções já rodam juntas num programa só**, em `E:\IA\Claude\agente-whatsapp-imovel\agente-whatsapp`.
  O pacote é o `agente-whatsapp-imovel`, versão 1.0.0. Cada função fica num ponto do código:
  - **respostas de imóveis e da MML:** `src/agent.js` faz a triagem de cada conversa em imóvel, MML Engenharia, MML Solar ou outro.
    Cada negócio tem o seu CRM no Trello. Imóvel tem um quadro próprio. A MML tem um quadro com as etiquetas Engenharia e Solar.
  - **observador:** fica em `src/observador.js` e só lê as conversas. Só fala com o dono, e é ligado pela chave `OBSERVADOR=sim`.
- **Estrutura do agente:**
  - uma conexão só, com o whatsapp-web.js fixado no commit `38eb45b`;
  - sessão em `dados/sessao`;
  - um `INICIAR.bat`;
  - painel local em `localhost:3789`.
- **Testes:** são 61 e todos passaram quando os rodei, em 18/12.
- **Funcionamento:** em 26/12 ele estava rodando. A última conexão no log é de 26/12. As falhas de chave da API do Claude, de 17/12 a 24/12, pararam depois da troca do `config.env` em 24/12.
- **O Agente de documentos** (`agente-documentos-mml`) usa o mesmo número do WhatsApp, conectado como outro aparelho. Ele continua fora deste agente.

## Decisões

1. **Caminho da migração: A (decidido em 26/12/2026).** O agente atual foi trazido para o repositório quase como estava,
   na pasta `agentes/agente-whatsapp-geral/` (versão 1.1.0). O esqueleto de módulos (caminho B) foi retirado;
   ele continua no histórico do git, no commit `4388c61`. As mudanças em relação ao agente antigo:
   - os IDs do Trello e o valor do imóvel saíram do código e ficam só no `config.env`. Sem eles, o agente não inicia e diz qual chave falta;
   - os testes não leem o `config.env` de verdade, e os dados que pareciam reais (um lead e os valores do imóvel) viraram valores fictícios;
   - o `ATUALIZAR.bat` usa `git pull`, roda os testes e, se algum falhar, volta para a versão anterior. Se tudo passar, o agente reinicia sozinho;
   - o `TRAZER-DA-PASTA-ANTIGA.bat` copia da pasta antiga o `config.env`, os `dados` (com a sessão do WhatsApp) e as orientações, sem alterar a pasta antiga;
   - na versão 1.1.0 o projeto tinha 69 testes: os 61 do agente antigo e 8 do script de troca de pasta. A versão 1.2.0 tem 72.
2. **Painel (versão 1.2.0, pedido de 26/12/2026).** A tela inicial lista só as conversas cuja classificação o usuário
   ainda não confirmou. Cada conversa mostra a foto e o nome do WhatsApp e, em tags, os palpites do agente: negócio,
   etapa e qualidade. Pela decisão do usuário, a conversa sai da tela inicial quando ele confirma clicando numa tag
   de negócio. Salvar em Reclassificar e assumir o lead também confirmam. As aprovações continuam na tela inicial.
3. **Repositório público.** O código que foi para o repositório não tem IDs, chaves, números nem dados de clientes.
   Ele ainda traz o primeiro nome do dono e a descrição dos negócios nos textos que o agente usa para responder.
   Tornar o repositório privado continua sendo uma decisão do usuário.

## Troca no PC (ainda não feita; depende do usuário)

1. **Clonar o repositório:**
   - **Se ainda não houver o clone:** `git clone -b claude/blissful-edison-btxdoq https://github.com/mannuellagranha/mannuellagranha.git E:\IA\Claude\mannuellagranha`
   - **Se o clone já existir:** rode `git pull` nele.
2. Faça um backup da pasta antiga e feche a janela do agente antigo.
3. Em `E:\IA\Claude\mannuellagranha\agentes\agente-whatsapp-geral`, rode o `TRAZER-DA-PASTA-ANTIGA.bat`.
4. Rode o `INICIAR.bat` e confira a linha `Conectado como ...`.
5. Depois de validar, renomeie a pasta antiga com o sufixo `-ANTIGO-AAAA-MM-DD`. Não apague.

## Regras

- O Agente de documentos fica separado e intocado até segunda ordem.
- A conexão com o WhatsApp é uma só, porque as três funções usam o mesmo número. Nunca deixe o agente antigo e o novo abertos ao mesmo tempo.
- Antes de trocar no PC, faça um backup da pasta do agente antigo com `config.env`, `dados/` e a sessão do WhatsApp.
- Os testes do agente precisam passar antes de qualquer troca.
- A pasta antiga não é apagada.
- Não desligar o agente atual nem conectar o novo ao WhatsApp real sem perguntar ao usuário.
- Nunca fazer commit de `config.env`, `dados/`, `logs/`, sessões do WhatsApp, chaves, tokens, IDs do Trello ou dados de clientes.

## Pedido para a sessão no PC

O pedido de 18/12 foi retirado, porque mandava migrar o "MML Solar" e o "AgenteMML", que são o Agente de documentos.
A troca no PC segue os passos da seção "Troca no PC".
