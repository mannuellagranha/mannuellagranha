# AGENTE WHATSAPP GERAL — plano de unificação

Decisões do usuário (14/12/2026):
- Unificar num único agente, chamado **AGENTE WHATSAPP GERAL**, os agentes:
  1. **Agente WhatsApp Imóvel** — `E:\IA\Claude\agente-whatsapp-imovel\agente-whatsapp` (Node.js, com o módulo `observador.js`)
  2. **Agente MML Solar** — versão atual registrada: 1.9.19 (correção r18 pendente de aplicação)
  3. **AgenteMML** — versão 1.7.0 (pasta "AgenteMML" no PC "Administrator")
- **O Agente de documentos fica separado** e não entra nesta unificação.

> Nenhum passo nos PCs foi executado ainda. As sessões na nuvem não alcançam os PCs "2ML" e "Administrator":
> o Remote Control lista as pastas, mas elas aparecem como indisponíveis para sessões na nuvem.
> Os caminhos e versões vêm dos registros das sessões anteriores. Eles precisam ser conferidos no PC.

## Situação em 18/12/2026

- **Acesso aos PCs:** conferido de novo em 18/12. As 7 pastas dos PCs "2ML" e "Administrator" continuam indisponíveis para sessões na nuvem, então nenhum agente antigo foi lido nem alterado.
- **Esqueleto pronto no repositório:** `agentes/agente-whatsapp-geral/`, na branch `claude/blissful-edison-btxdoq`. Ele traz núcleo, roteador, configuração única, `INICIAR.bat`, `ATUALIZAR.bat` e 32 testes que passam. Detalhes no [README do agente](agente-whatsapp-geral/README.md).
- **Ainda não feito:** confirmar a biblioteca e o número do WhatsApp de cada agente, escrever o adaptador de conexão e migrar os 3 módulos. Os três estão marcados como `migrado: false`. Sem adaptador, o agente não conecta.

## Antes de começar (no PC do escritório)

1. Aplicar o que está pendente em cada agente, para unificar a partir da versão mais recente:
   - MML Solar: `APLICAR-E-PUBLICAR-1.9.19-r18.bat` (notebook), depois `ATUALIZAR.bat` (PC do escritório).
   - WhatsApp Imóvel: reiniciar pelo `INICIAR.bat` e confirmar no log a linha `Conectado como ...`.
2. Fazer backup completo das 3 pastas, incluindo `config.env`, `dados/` e a sessão do WhatsApp.
3. Conferir no código de cada agente:
   - se o MML Solar e o AgenteMML usam o WhatsApp e com qual biblioteca;
   - qual número ou conta do WhatsApp cada um usa.

   Ainda não confirmei isso. Essa conferência define se a fusão cabe num único processo.

## Estrutura proposta

> Mudança em 18/12: o `ATUALIZAR.bat` depende de `git pull`, então a pasta do agente fica dentro de um clone do repositório:
> `E:\IA\Claude\mannuellagranha\agentes\agente-whatsapp-geral\`. A estrutura abaixo continua valendo dentro dessa pasta.
> As sessões de cada número ficam em `dados\_conexoes\<id>\`.

```
E:\IA\Claude\mannuellagranha\agentes\agente-whatsapp-geral\
  INICIAR.bat          ← um só, inicia tudo
  ATUALIZAR.bat        ← um só (git pull + npm install + testes)
  config.env           ← chaves unificadas + liga/desliga por módulo
  src\
    index.js           ← conexão WhatsApp única, vigia de reinício, roteador
    modulos\
      imovel\          ← ex-Agente WhatsApp Imóvel (inclui observador)
      solar\           ← ex-Agente MML Solar
      mml\             ← ex-AgenteMML
  dados\<modulo>\      ← estado de cada módulo separado
  test\
```

`config.env`:
```
MODULO_IMOVEL=sim
MODULO_SOLAR=sim
MODULO_MML=sim
OBSERVADOR=nao
```

## Regras da migração

- Se os agentes usam **o mesmo número**, a conexão com o WhatsApp é aberta uma vez só. Cada módulo recebe as mensagens por um roteador, que decide pelo comando, pelo contato ou pelo grupo.
- Se usam **números diferentes**, cada número fica com uma sessão própria (`LocalAuth` com `clientId` distinto) dentro do mesmo processo. Isto vale se a biblioteca for `whatsapp-web.js`, o que ainda precisa ser confirmado.
- Os comandos (`*ajuda` etc.) ganham um prefixo quando houver conflito de nomes entre módulos.
- Os testes existentes (61 no agente Imóvel) e os dos outros agentes precisam passar dentro da estrutura nova antes de desligar os agentes antigos.
- As pastas antigas não são apagadas. Elas ficam renomeadas com o sufixo `-ANTIGO-AAAA-MM-DD` até a validação.
- O versionamento passa para o repositório `mannuellagranha/mannuellagranha` (pasta `agentes/agente-whatsapp-geral/`). Assim o `ATUALIZAR.bat` baixa a versão nova com `git pull`.

## Pedido pronto para a sessão no PC

Abra o Claude Code no PC do escritório na pasta `E:\IA\Claude` e cole:

> Clone o repositório mannuellagranha/mannuellagranha em `E:\IA\Claude\mannuellagranha` e mude para a branch `claude/blissful-edison-btxdoq`.
> Leia `agentes/AGENTE-WHATSAPP-GERAL.md` e `agentes/agente-whatsapp-geral/README.md`.
> Unifique os agentes WhatsApp Imóvel, MML Solar e AgenteMML no esqueleto que já está em `agentes/agente-whatsapp-geral/`, conforme esse plano.
> Antes de migrar, confirme no código de cada agente qual biblioteca e qual número de WhatsApp ele usa, e me mostre o resultado.
> Mantenha o Agente de documentos separado e intocado.
> Faça backup antes, não apague as pastas antigas e só desligue os agentes antigos depois que os testes passarem e eu confirmar.
