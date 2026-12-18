# Contrato de um módulo

Cada agente antigo vira uma pasta `src/modulos/<nome>/` com um `index.js`:

```js
module.exports = {
  nome: 'solar',              // igual ao nome da pasta
  comandos: ['ajuda', 'status'], // sem o marcador "*"; usados pelo roteador

  async iniciar(ctx) {},      // opcional: carrega estado, agenda tarefas
  async conectado(info, ctx) {}, // opcional: a conexão do módulo ficou pronta
  async tratar(msg, ctx) {},  // mensagem roteada para este módulo
  async observar(msg, ctx) {},// opcional: recebe TODA mensagem da conexão (ex.: observador), sem ser roteada
  async parar(ctx) {},        // opcional: salva estado antes de encerrar
};
```

## `ctx`

| Campo | Conteúdo |
|---|---|
| `ctx.nome` | Nome do módulo |
| `ctx.conexao` | Id da conexão do módulo (`<MODULO>_CONEXAO`, padrão `principal`) |
| `ctx.pastaDados` | `dados/<modulo>/`: estado deste módulo, separado dos outros |
| `ctx.config.obter(chave, padrao)` | Lê `<MODULO>_<CHAVE>` e, na falta, `<CHAVE>` |
| `ctx.config.ligado(chave)` / `ctx.config.lista(chave)` | Idem, como sim/não ou lista separada por vírgula |
| `ctx.log.info/aviso/erro` | Log com a origem `[<modulo>]` |
| `ctx.enviar(chatId, texto)` | Envia pela conexão do módulo |
| `ctx.responder(msg, texto)` | Responde na conversa de `msg` |

## `msg` em `tratar`

Os campos do adaptador (ver `src/conexao/LEIA-ME.md`) e mais estes:
- `msg.texto`: texto já sem o prefixo do módulo. `*solar ajuda` chega como `*ajuda`, então o parser antigo de comandos funciona sem mudança.
- `msg.textoOriginal`: o texto como chegou.
- `msg.rota`: por que a mensagem veio para este módulo (`prefixo`, `comando`, `grupo`, `contato`, `padrao`...).

## Roteamento (config.env)

- `<MODULO>_GRUPOS`: ids dos grupos deste módulo, separados por vírgula.
- `<MODULO>_CONTATOS`: números dos contatos deste módulo. Aceita `5551999999999`, `+55 51 99999-9999` ou `5551999999999@c.us`.
- `MODULO_PADRAO`: módulo que recebe as mensagens sem dono. Vazio quer dizer que essas mensagens são ignoradas.
- Um grupo ou contato só pode ter um dono. Se o mesmo grupo ou contato aparecer em dois módulos, o agente não inicia e diz qual é.
- O roteador não faz controle de acesso. Quem pode usar cada comando continua sendo decidido dentro do módulo, como no agente antigo.

## Migrar um agente antigo

1. Copiar o código para `src/modulos/<nome>/`, sem `node_modules`, sem `config.env` e sem a sessão do WhatsApp.
2. Tirar do código antigo a criação do cliente WhatsApp. A conexão passa a ser do núcleo (`src/conexao/`).
3. Ligar o tratador de mensagens antigo em `tratar(msg, ctx)`. O objeto original da biblioteca está em `msg.bruto`.
4. Trocar caminhos de arquivos de estado por `ctx.pastaDados` e copiar o conteúdo de `dados/` do agente antigo para `dados/<nome>/`.
5. Passar as chaves do `config.env` antigo para o `config.env` geral. Chave que colide com a de outro módulo ganha o prefixo `<MODULO>_`.
6. Copiar os testes para `test/<nome>/` e rodar `npm test`.
7. Apagar `migrado: false`.
