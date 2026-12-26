# AGENTE WHATSAPP GERAL

Um único processo que junta três funções como módulos que ligam e desligam no `config.env`:

| Módulo | Função | Origem no código atual | Situação |
|---|---|---|---|
| `observador` | Observador de pendências do WhatsApp (só leitura) | `src/observador.js` | **não migrado** |
| `imovel` | Respostas de imóveis | negócio `imovel` de `src/agent.js` | **não migrado** |
| `mml` | Respostas da MML Engenharia (frentes engenharia e solar) | negócio `mml` de `src/agent.js` | **não migrado** |

As três vêm do mesmo agente: `E:\IA\Claude\agente-whatsapp-imovel\agente-whatsapp`, que já as roda num processo só, com uma única conexão do WhatsApp.

O Agente de documentos (`agente-documentos-mml`) fica de fora até segunda ordem.

O plano completo está em [`../AGENTE-WHATSAPP-GERAL.md`](../AGENTE-WHATSAPP-GERAL.md).

## O que já está pronto

Este é o esqueleto. Ele foi escrito numa sessão na nuvem, **sem acesso ao código dos agentes antigos**.

- **Núcleo** (`src/nucleo.js`): liga módulos e conexões. Um módulo que dá erro ou não inicia não derruba os outros. Cada módulo tem a sua pasta `dados/<modulo>/`.
- **Roteador** (`src/roteador.js`): escolhe o módulo pelo comando, pelo grupo ou pelo contato. Quando dois módulos têm o mesmo comando, o comando exige prefixo (`*solar ajuda`), a não ser na conversa de um deles.
- **Configuração** (`src/config.js`): um só `config.env`. Cada módulo lê `<MODULO>_<CHAVE>` e, na falta dessa, `<CHAVE>`. As chaves também são copiadas para `process.env`, para o código antigo rodar sem mudança.
- **Uma ou várias conexões** (`CONEXOES`): o mesmo código atende os dois casos do plano, um número para todos ou um número por módulo.
- **INICIAR.bat**: confere o Node e o `config.env`, inicia e reinicia o agente 10 s depois de ele encerrar.
- **ATUALIZAR.bat**: roda `git pull`, `npm install` e `npm test`. Se os testes falharem, volta à versão anterior com `git reset --keep`. Se passarem, cria `reiniciar.flag`, e o agente reinicia sozinho em até 40 s.
- **Testes** (`npm test`): 32 testes do núcleo, do roteador, da configuração e do carregador de módulos. Usam uma conexão simulada.

## O que falta (precisa ser feito no PC)

1. **Confirmar a biblioteca de WhatsApp** de cada agente (whatsapp-web.js, Baileys ou outra) e qual número cada um usa. Até lá `WHATSAPP_BIBLIOTECA` fica vazia e o agente não conecta.
2. **Escrever o adaptador** `src/conexao/<biblioteca>.js` a partir do código de conexão que já funciona no Agente Imóvel. O contrato está em [`src/conexao/LEIA-ME.md`](src/conexao/LEIA-ME.md).
3. **Migrar cada agente** para `src/modulos/<nome>/` seguindo [`src/modulos/LEIA-ME.md`](src/modulos/LEIA-ME.md), com os testes de cada um em `test/<nome>/`.
4. Rodar `npm test` com tudo junto (os 61 testes do Imóvel + os dos outros + estes 32).
5. Só depois disso, e com a sua confirmação, desligar os agentes antigos e renomear as pastas para `-ANTIGO-AAAA-MM-DD`.

## Onde fica no PC

O `ATUALIZAR.bat` usa `git pull`, então o agente roda de dentro de um clone deste repositório:

```
E:\IA\Claude\mannuellagranha\                         ← clone do repositório
E:\IA\Claude\mannuellagranha\agentes\agente-whatsapp-geral\  ← INICIAR.bat, ATUALIZAR.bat, config.env
```

`config.env`, `dados/`, `logs/` e as pastas de sessão do WhatsApp estão no `.gitignore` e nunca vão para o GitHub.

## Comandos

```bash
npm test
```

```bash
npm start
```
