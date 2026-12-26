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

## Decisões em aberto

1. **Caminho da migração.** O plano previa juntar agentes separados. As três funções já estão juntas num processo, então:
   - **A.** Trazer o agente atual para o repositório quase como está, com os dados do negócio tirados do código e passados para o `config.env`. Também ganha o `ATUALIZAR.bat` por `git pull`, e os 61 testes continuam valendo.
   - **B.** Reescrever o agente atual nos três módulos do esqueleto (`observador`, `imovel`, `mml`), com núcleo e roteador novos.
2. **Repositório público.** O `mannuellagranha/mannuellagranha` é público. O código do agente atual traz, como valores padrão, IDs de quadros e listas do Trello e dados do negócio. Antes de qualquer commit com esse código, é preciso escolher uma de duas saídas:
   - tornar o repositório privado;
   - tirar esses dados do código.

## Estrutura proposta (caminho B)

O `ATUALIZAR.bat` depende de `git pull`, então a pasta do agente fica dentro de um clone do repositório:

```
E:\IA\Claude\mannuellagranha\agentes\agente-whatsapp-geral\
  INICIAR.bat          ← um só, inicia tudo
  ATUALIZAR.bat        ← um só (git pull + npm install + testes)
  config.env           ← chaves unificadas + liga/desliga por módulo
  src\
    index.js           ← conexão WhatsApp única, vigia de reinício, roteador
    modulos\
      observador\      ← src/observador.js do agente atual
      imovel\          ← negócio "imovel" de src/agent.js
      mml\             ← negócio "mml" de src/agent.js (frentes engenharia e solar)
  dados\<modulo>\      ← estado de cada módulo separado
  dados\_conexoes\<id>\← sessão do WhatsApp
  test\
```

`config.env`:
```
MODULO_OBSERVADOR=nao
MODULO_IMOVEL=sim
MODULO_MML=sim
```

O esqueleto já está no repositório, em `agentes/agente-whatsapp-geral/`. Ele tem 32 testes, que passam, e os três módulos ainda estão marcados como `migrado: false`.
Ainda não há adaptador de conexão real, então o esqueleto não conecta ao WhatsApp. Detalhes no [README do agente](agente-whatsapp-geral/README.md).

## Regras da migração

- O Agente de documentos fica separado e intocado até segunda ordem.
- A conexão com o WhatsApp é uma só, porque as três funções usam o mesmo número.
- Antes de mexer, faça um backup completo da pasta do agente atual no PC, com `config.env`, `dados/` e a sessão do WhatsApp. Confira que o backup tem o mesmo número de arquivos da origem.
- Os 61 testes do agente atual precisam passar na versão nova antes de desligar a antiga.
- A pasta antiga não é apagada. Ela fica renomeada com o sufixo `-ANTIGO-AAAA-MM-DD` até a validação.
- Não desligar o agente atual nem conectar o novo ao WhatsApp real sem perguntar ao usuário.
- Nunca fazer commit de `config.env`, `dados/`, `logs/`, sessões do WhatsApp, chaves ou tokens.

## Pedido para a sessão no PC

**Suspenso.** O pedido de 18/12 mandava migrar o "MML Solar" e o "AgenteMML", que são o Agente de documentos, e foi retirado.
Ele será reescrito depois das duas decisões acima.
