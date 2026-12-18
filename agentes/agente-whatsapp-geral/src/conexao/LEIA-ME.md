# Contrato do adaptador de conexão

Cada biblioteca de WhatsApp entra por um arquivo `src/conexao/<biblioteca>.js`, registrado em `FABRICAS` no `src/conexao/index.js`.

O arquivo exporta `criar({ id, config, pastaSessao })` e devolve um objeto com:

| Função | O que faz |
|---|---|
| `aoReceber(fn)` | Chama `fn(msg)` para cada mensagem recebida. O formato de `msg` está abaixo. |
| `aoConectar(fn)` | Chama `fn({ conta })` quando a sessão fica pronta. `conta` é o número ou nome da conta e sai no log como `Conectado como ...`. |
| `aoCair(fn)` | Chama `fn(motivo)` quando a conexão cai sem conseguir voltar. O `index.js` encerra o processo e o `INICIAR.bat` reinicia. |
| `iniciar()` | Abre a conexão. |
| `enviar(chatId, texto, opcoes)` | Envia e devolve `{ id }` da mensagem enviada. O núcleo usa esse `id` para não reprocessar as próprias mensagens. |
| `parar()` | Fecha a conexão. |

Mensagem normalizada (`msg`):

| Campo | Conteúdo |
|---|---|
| `id` | Id da mensagem na biblioteca |
| `chatId` | Conversa (contato ou grupo), no formato da biblioteca |
| `de` | Quem enviou (em grupo, o participante) |
| `grupo` | `true` se veio de grupo |
| `texto` | Corpo da mensagem |
| `deMim` | `true` se foi enviada pela própria conta |
| `bruto` | Objeto original da biblioteca, para mídia, citação etc. |

Regras:
- A sessão fica em `pastaSessao` (`dados/_conexoes/<id>/`). Essa pasta está no `.gitignore` e nunca vai para o GitHub.
- Com números diferentes, cada `id` de `CONEXOES` abre uma sessão própria em `pastaSessao`. No whatsapp-web.js isso corresponde a um `LocalAuth` com `clientId` distinto. Isso vale **se** a biblioteca for confirmada como whatsapp-web.js.
- O adaptador **não** decide nada de negócio: filtrar contato, responder ou ignorar fica com os módulos.
