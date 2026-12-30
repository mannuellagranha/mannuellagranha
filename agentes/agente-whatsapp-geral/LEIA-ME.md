# AGENTE WHATSAPP GERAL: observador + Imóvel + MML Engenharia/Solar (WhatsApp Web + Trello + Claude)

> **Versão 1.5.4 (30/12/2026):** cartão "Aguardando você" resolvido no painel ou com `*resolvido` não volta mais com a data
> antiga. O observador ignora o contato "Meta Business Agent" e os avisos de proposta da Hoomy.
>
> **Versão 1.5.3 (29/12/2026):** dados pessoais de um lead (CPF, nascimento, idade, renda, entrada, FGTS, parcela) não
> vão mais para os cartões de base nem servem de exemplo para outras conversas. Veja "Dados pessoais dos leads".
>
> **Versão 1.5.2 (29/12/2026):** nenhuma mensagem se perde. O texto enviado junto com fotos entra no histórico; o lead
> não recebe mais duas respostas ao escrever durante um envio; o que falha é tentado de novo; os arquivos de estado
> resistem a queda de luz; e as mensagens recebidas com o agente desligado são recuperadas. Veja "Se a internet, o Trello ou a luz caírem".
>
> **Versão 1.5.1 (29/12/2026):** no imóvel, o agente pergunta se o lead quer visitar antes de oferecer dias, conversa de
> forma mais simples e curta e responde em um momento sorteado, sempre em menos de 10 minutos.
>
> **Versão 1.5.0 (29/12/2026):** o agente ouve os áudios das conversas (rode o **BAIXAR-VOZ.bat** uma vez) e a tela
> inicial do painel ganhou o campo *Peça ao agente*. Veja as duas seções com esses nomes.
>
> **Versão 1.4.0 (26/12/2026):** o observador junta as pendências de cada pessoa num cartão com checklist e deixa de fora
> imóvel vindo de anúncio e assunto de marketplace. O endereço do painel no celular aceita porta (`:8443`).
>
> **Versão 1.3.0 (26/12/2026):** painel no celular pelo Tailscale, pausa geral, adiar retorno e aba Pendências.
>
> **Versão 1.2.0 (26/12/2026):** o painel ganhou a lista *Conversas para classificar*, com a foto e o nome do
> WhatsApp de cada contato e os palpites do agente em tags (veja "Painel de aprovação").
>
> **O que mudou na versão 1.1.0 (26/12/2026).** É o mesmo agente que rodava em
> `E:\IA\Claude\agente-whatsapp-imovel\agente-whatsapp`. Agora ele fica no repositório
> `mannuellagranha/mannuellagranha`, na pasta `agentes\agente-whatsapp-geral`. As três funções seguem no mesmo
> processo e com o mesmo número: o observador do WhatsApp, as respostas de imóveis e as respostas da MML.
> O Agente de documentos fica fora dele.
>
> - **Dados do negócio só no `config.env`:** os IDs do Trello (quadros, cartões e listas) e o `VALOR_IMOVEL` não
>   têm mais valor padrão no código. Se faltar algum, o agente não inicia e diz qual chave falta.
> - **Atualizar:** rode o **ATUALIZAR.bat**. Ele baixa a versão nova com `git pull`, instala os componentes e roda
>   os testes. Se algum teste falhar, ele volta para a versão anterior. Se tudo passar, o agente aberto pelo
>   INICIAR.bat reinicia sozinho em cerca de 1 minuto, já na versão nova.
> - **Trocar da pasta antiga para esta (uma vez).** O passo a passo completo, com validação e volta atrás, está em
>   [TROCA-NO-PC.md](TROCA-NO-PC.md). Resumo:
>   1. Feche a janela do agente antigo. Nunca deixe os dois abertos, porque eles usariam a mesma sessão do WhatsApp.
>   2. Rode o **TRAZER-DA-PASTA-ANTIGA.bat**. Ele copia o `config.env`, a pasta `dados` (com a sessão do
>      WhatsApp) e as orientações, e completa no `config.env` os IDs do Trello e o valor do imóvel.
>      Ele não apaga nem altera nada na pasta antiga.
>   3. Rode o **INICIAR.bat** desta pasta e confira, na janela, a linha `Conectado como ...`.
>   4. Para voltar atrás, feche esta janela e abra o INICIAR.bat da pasta antiga, que continua como estava.

## Agente de leads: Imóvel + MML Engenharia/Solar

Programa para rodar no seu computador Windows. Ele se conecta ao WhatsApp pelo QR code, como o WhatsApp Web,
lê as mensagens dos leads, registra tudo no Trello e manda para você uma sugestão de resposta. Você aprova
ou corrige, e ele aprende com as suas correções.

Para cada conversa nova, o agente faz uma triagem e decide o destino:
- **🏠 Imóvel**: interessado no imóvel à venda. Vai para o quadro **CRM – Venda do Imóvel**.
- **⚡ MML Engenharia** ou **MML Solar**: cliente procurando serviço. Vai para o quadro **CRM – MML Engenharia**,
  com a etiqueta *Engenharia* ou *Solar*.
- **Outro**: conversa pessoal, cliente antigo, fornecedor, propaganda. É ignorada e o agente avisa você.

> ⚠️ **Risco:** os Termos de Serviço do WhatsApp não permitem automação não oficial, e o número pode ser
> bloqueado. Para reduzir o risco, o programa espera de 8 a 25 s antes de responder, mostra "digitando…",
> limita a 30 envios por hora e só responde quem escreveu primeiro. Use de preferência **um chip só do imóvel**.

## Instalação (uma vez)
1. Instale o **Node.js LTS** (nodejs.org).
2. Dê dois cliques em **INICIAR.bat**. Na primeira vez, ele cria e abre o `config.env`.
3. Preencha o `config.env`:
   - `MODO`: use `exclusivo` (chip do imóvel) ou `pessoal` (seu número).
   - `OWNER_PHONE`: o seu número pessoal, se o modo for exclusivo. No modo pessoal, deixe vazio.
   - `ANTHROPIC_API_KEY`: gere em console.anthropic.com → API Keys.
   - `TRELLO_KEY` e `TRELLO_TOKEN`: gere em trello.com/power-ups/admin → crie um Power-Up → API key → link "Token".
   - IDs do Trello (`TRELLO_BOARD_ID`, `TRELLO_CARD_*`, `TRELLO_LIST_*`, `MML_*`, `OBS_*`) e `VALOR_IMOVEL`:
     vindo da pasta antiga, o TRAZER-DA-PASTA-ANTIGA.bat preenche todos eles. Numa instalação do zero, copie os
     IDs da URL de cada quadro e cartão do Trello.
4. Salve e rode o **INICIAR.bat** de novo. Ele instala os componentes; isso leva alguns minutos só na
   primeira vez.
5. Vai abrir uma janela do WhatsApp Web com o QR code. No celular do número que vai atender, vá em
   **Configurações → Aparelhos conectados → Conectar um aparelho** e escaneie.
6. Pronto. Você recebe "🤖 Agente do imóvel ligado" no WhatsApp.

Das próximas vezes, basta abrir o INICIAR.bat; ele não pede o QR de novo. Para iniciar junto com o Windows,
coloque um atalho do INICIAR.bat na pasta que abre com `Win+R` → `shell:startup`.

**Deixe o computador ligado e a janela aberta.** Se o PC desligar, as mensagens que chegarem nesse
período não são respondidas pelo agente.

## Painel de aprovação (no computador)
Ao ligar o agente, o navegador abre **http://localhost:3789**. Funciona neste computador, com o INICIAR.bat aberto, e no celular se você configurar.
- **Aguardando você:** as respostas que precisam da sua aprovação. Edite o texto se quiser e clique em
  *Aprovar e enviar*, ou em *Aprovar todas*. As dúvidas do agente também aparecem aqui, com um campo para responder.
- **Conversas para classificar:** a lista mostra só as conversas cuja classificação você ainda não confirmou. Cada uma
  traz a foto e o nome do WhatsApp do contato, o telefone e, em tags, os palpites do agente: o negócio (Imóvel, MML
  Engenharia ou MML Solar), a etapa do funil e a qualidade (A a D).
  - Clique na tag verde do negócio (a que tem ✓) para confirmar. A conversa sai da lista e passa a aparecer só na
    aba Funil. Depois disso o agente continua mudando a etapa e a qualidade sozinho, como antes.
  - Clique na tag de outro negócio para mudar a conversa para ele e confirmar. O painel pede confirmação antes,
    porque o cartão muda de quadro no Trello.
  - Salvar no botão ⋯ e assumir um lead também contam como classificar.
  - *Confirmar todas* confirma de uma vez todas as conversas da lista, com os palpites do agente.
  - As respostas que aguardam aprovação continuam em *Aguardando você*, mesmo de conversas já classificadas.
  - A foto e o nome são buscados no WhatsApp em segundo plano e renovados a cada 6 horas. Contatos que escondem
    a foto pela privacidade aparecem com a inicial do nome.
- **Modo de atendimento** (o seletor embaixo de cada conversa):
  - *Aprovada: agente segue sozinho*: você aprova a conversa uma vez e ele responde e faz as retomadas sem perguntar.
    Só volta para você em negociação/proposta ou quando não sabe a resposta.
  - *Sempre me perguntar*: toda mensagem dessa conversa passa pelo painel.
  - *Pausada: eu atendo*: o agente só registra no Trello.
  - *Padrão*: segue a regra do negócio, escolhida no topo do painel.
- **Atividade recente:** o que o agente enviou e aprendeu.
- **+ Assumir um lead:** informe o número com DDD (ou o nome da conversa) e o negócio; o agente cria o cartão no
  Trello, importa as últimas mensagens e passa a atender.
- **Aba Funil:** todas as conversas agrupadas pela etapa em que o cartão está no Trello (Novo lead, Em conversa,
  Qualificado, Visita, Proposta, Fechado, Perdido), por quadro. Embaixo ficam as conversas que o agente ignorou,
  com botões para assumir.
- **Botão ⋯ no canto de cada lead:** reclassifica o lead. Você muda a etapa, a qualidade (A a D), o negócio
  (Imóvel, MML Engenharia, MML Solar) e o modo de atendimento. Etapa e qualidade escolhidas por você ficam
  travadas (🔒) até você voltar para "Automática". Mover para Perdido ou Fechado encerra as retomadas. Trocar de
  negócio arquiva o cartão antigo e cria outro no quadro certo.
- Com o painel ligado, o WhatsApp não recebe mais cada sugestão: só um lembrete (no máximo a cada 30 min) quando
  há algo aguardando, além dos avisos importantes (visita combinada, erros). Os comandos com `*` continuam valendo.
- **⏸️ Pausar respostas:** nenhuma resposta sai sozinha até você retomar. O agente continua monitorando e preparando
  sugestões, e o que você aprovar é enviado normalmente.
- **⏰ Adiar retorno até…:** você informa a data e o horário. Até lá o agente não procura o lead, e a conversa fica só
  no Funil. Na hora marcada, ele avisa você e prepara um retorno, que segue a regra normal de aprovação. Se o lead
  escrever antes, o adiamento cai. Se o computador estava desligado na hora, o retorno sai quando ele ligar, dentro do
  horário de atendimento.
- **Aba Pendências:** o que o observador encontrou no WhatsApp, com um botão para marcar como resolvida.
- **No celular:** veja [CELULAR.md](CELULAR.md). **Num notebook ligado 24 h:** veja [NOTEBOOK-24H.md](NOTEBOOK-24H.md).
- Para desligar o painel: `PAINEL=nao` no `config.env`. Para não abrir o navegador sozinho: `PAINEL_ABRIR=nao`.

## Como você usa
Cada vez que um lead escreve, você recebe no WhatsApp algo assim:
```
🏠 João – 5551988887777 · etapa: conversa
💬 Oi, ainda está à venda?
✍️ Sugestão 12:
Oi, João! Aqui é o Mannuel, tudo bem? Sim, está à venda...
*ok 12  envia
*12 seu texto  envia a sua versão
*não 12  descarta
```

**Todo comando começa com `*`.** Mensagens sem `*` no início são ignoradas, então dá para usar o chat "Você" para anotações.

| Você manda | O que acontece |
|---|---|
| `*ok 15` (ou só `*ok`) | aprova e envia a sugestão 15 (sem número = a mais recente) |
| `*15 Oi, tudo bem? ...` | envia o texto que você escreveu depois do número, no lugar da sugestão; a correção vira aprendizado. `*15 ok` aprova a 15 |
| `*16 resposta` | responde à dúvida 16 do agente; vai para a ficha e a sugestão é refeita |
| `*não 15` | descarta a sugestão 15 |
| `*forçar 15` | envia mesmo passando do limite diário |
| `*assumir 15 imovel` (ou `mml` / `solar`) | assume o lead do aviso 15 e inclui no CRM indicado; serve também para mudar de CRM um lead que foi parar no lugar errado |
| `*assumir 51999998888 mml` ou `*assumir Nome mml` | assume qualquer conversa pelo número ou nome, mesmo de contato salvo; importa as últimas 20 mensagens |
| `*pausar 51999998888` / `*retomar 51999998888` | você atende (o agente só registra) / o agente volta a sugerir |
| `*info imovel: texto` / `*info mml: texto` | acrescenta informação à ficha do negócio |
| `*aprender imovel: texto` / `*aprender mml: texto` | orientação de atendimento para aquele negócio |
| `*fotos 15` | envia as fotos do Trello para o lead do aviso 15 |
| `*pendentes` | lista o que está aguardando você |
| `*status` | mostra quanto o agente aprendeu e se está respondendo sozinho |
| `*autonomia imovel gradual` (ou `nao` / `sim`; `mml` no lugar de `imovel`) | muda a autonomia de um negócio |
| `*ajuda` | mostra os comandos |

Se você responder o lead direto pelo celular, o agente também registra a mensagem e aprende com ela.

Todos os comandos vão no chat **"Você"** (mensagem para si mesmo). O cliente não vê nada.

## Como o agente escreve e aprende com as conversas
- **Respostas curtas:** 1 a 3 linhas, até 280 caracteres (`MAX_CHARS_RESPOSTA` no `config.env`). Se o texto sair
  maior, o agente reescreve mais curto antes de mostrar. A exceção são listas que o manual manda enviar inteiras,
  como a de documentos para simulação.
- **Direto e proativo:** responde primeiro o que foi perguntado e termina com um próximo passo (fotos, forma de
  pagamento, renda para estimar, dia e horário de visita). Não despeja a ficha inteira.
- **Aprende com as suas respostas reais:** antes de cada resposta, ele lê o que você respondeu aos leads nos
  cartões do quadro (os 8 cartões mais recentes) e usa como modelo de tom, tamanho e conteúdo. O que você já
  informou a um lead ele passa a responder aos outros, sem perguntar de novo.
- **Guarda fatos novos na ficha:** quando você responde um lead direto pelo celular, ou troca o texto de uma
  sugestão, ele extrai os fatos gerais novos (ex.: "fica atrás do Stok Center") e grava na ficha. Você recebe um
  aviso "📚 Aprendi…" a cada vez; se estiver errado, corrija no cartão da ficha. Para desligar: `APRENDER_FATOS=nao`.
- Avisos automáticos do WhatsApp (saudação automática, modelo de notificação) são ignorados.

## Fotos do imóvel
- As fotos são as **imagens anexadas ao cartão 🏠 Ficha do imóvel** no Trello (até 10, em ordem alfabética do nome).
  Para trocar as fotos, basta anexar ou remover no cartão.
- Para o agente **não enviar** uma imagem, coloque "nao enviar" no nome do anexo.
- Quando o lead pede fotos ou aceita a oferta, a sugestão vem com "📷 + fotos do apartamento". Ao aprovar
  (`*ok 15`), vai o texto e em seguida as fotos. Se você trocar o texto, as fotos não vão; use `*fotos 15`.
- `*fotos 15` envia as fotos a qualquer momento para o lead do aviso 15.
- Vídeo o agente não envia.

## Responder sozinho (padrão) e visitas
- Modo padrão `AUTONOMIA=conhecidas`: o agente **responde sozinho** sempre que a resposta está na Ficha, no manual
  ou no cartão **📘 Perguntas e respostas**. Você recebe um aviso e tem `VETO_MIN` minuto(s) (padrão 1) para
  cancelar com `*não 15`. Com `VETO_MIN=0` ele envia na hora.
- **No imóvel, o tempo é sorteado:** a resposta automática sai entre 1 e 8 minutos (`IMOVEL_ESPERA_MAX_MIN`; o mínimo é o
  `VETO_MIN`). O painel mostra o horário do envio. O que você aprova sai logo, sem esse sorteio.
  Se o agente reiniciar durante a espera, a resposta fica no painel para você aprovar.
- Ele só pede a sua aprovação quando não sabe a resposta, em negociação/proposta, ou se o lead perguntar se é robô.
- **Perguntas e respostas:** preencha os "(responder)" do cartão. Cada resposta preenchida é uma pergunta a menos
  para você.
- **Visitas:** os horários ficam na Ficha (hoje: seg. a sex. 9h às 17h e sábados 9h às 17h). O agente
  primeiro pergunta se o lead tem interesse em visitar. Só depois do sim ele propõe duas opções; quando o lead escolhe, ele confirma, envia o endereço e te manda "📅 Visita combinada".
- `*autonomia imovel nao` volta a pedir aprovação para tudo; `*autonomia imovel conhecidas` religa.
  O modo `gradual` abaixo continua disponível.

## Áudios das conversas

O agente transforma o áudio em texto **no próprio computador**, com o modelo Whisper. Não tem custo e o áudio não vai para
nenhum serviço. O texto transcrito segue o caminho das mensagens escritas: vai para o Claude e para o Trello.

**Para ligar:** depois do `ATUALIZAR.bat`, rode o `BAIXAR-VOZ.bat` uma vez. Ele baixa 639 MB, confere o arquivo, guarda
cerca de 375 MB na pasta `voz` e faz um teste de escuta. Sem ele, o agente avisa que chegou um áudio, como antes.

- O texto aparece com 🎤 no painel e no Trello. **A transcrição erra**, principalmente siglas, nomes e números. Por isso,
  resposta a áudio espera a sua aprovação, mesmo no modo automático. Exceção: conversas marcadas "agente segue sozinho".
  Para liberar em todas: `AUDIO_SOZINHO=sim`.
- **O que ele ouve:** áudios de leads, os seus áudios para leads e, com o observador ligado, conversas de trabalho e
  mensagens de grupo de cliente que mencionam ou respondem você.
- **O que ele não ouve:** conversas que ele ignora, contatos em `*privado`, conversas que o observador já classificou como
  pessoais, áudios com mais de 10 minutos (`AUDIO_MAX_MIN`) e arquivos de música ou MP3.
- **Computador fraco:** o modelo usa cerca de 1,5 GB de memória enquanto ouve e a devolve após 10 minutos parado. Se
  pesar, rode `BAIXAR-VOZ.bat base` e ponha `VOZ_MODELO=base` no `config.env`: é mais leve, mas erra mais.
- Para desligar: `OUVIR_AUDIO=nao` no `config.env`.

## Peça ao agente

No topo da tela inicial, escreva o que você quer, com as suas palavras. Exemplos:

- "Quem está esperando resposta há mais de um dia?"
- "Diga para a Marina que sábado às 10h está confirmado e me lembre na sexta às 17h."
- "Adie o retorno do Rafael para segunda às 9h."
- "Guarde na ficha do imóvel que o condomínio aceita animais."

Consultas são respondidas na hora. **Tudo que envia mensagem ou altera algo espera você confirmar:** o painel mostra para
quem vai e o texto, que você pode editar ou desmarcar. Para mudar o pedido, escreva outro.

- Ele envia mensagens, aprova ou descarta sugestões, assume conversas, muda o atendimento, adia retornos, reclassifica
  leads, atualiza a ficha, aprende orientações, resolve pendências, pausa as respostas, simula na CAIXA e cria lembretes.
- Ele **não** agenda envio de mensagem, não escreve em grupos e não mexe no computador nem no Agente de documentos.
- Os dados consultados vão para o Claude, sem o número de telefone completo na lista de contatos. Conversa que não é de
  lead só é lida se você autorizar, e a de contato em `*privado` nunca é.
- Cada pedido gasta créditos da API do Claude. Os lembretes chegam pelo WhatsApp e dependem do agente ligado.

## Simulação na CAIXA
- Quando o lead do imóvel informa a **renda bruta** e a **idade ou data de nascimento**, o agente abre a calculadora
  da CAIXA (simuladorhabitacao.caixa.gov.br, opção "Valor do imóvel + renda", que não pede CPF), preenche com o
  preço anunciado (`VALOR_IMOVEL` no `config.env`, obrigatório: não há valor padrão) e lê o resultado: entrada mínima, financiamento
  máximo, primeira parcela, taxa e prazo. Leva uns 20 a 40 segundos.
- O resultado fica no cartão do lead ("🏦 Simulação CAIXA") e o agente responde só com esses números, avisando que é
  uma estimativa sujeita a análise de crédito.
- Se o lead disser que não tem o valor da entrada, a conversa vai para você.
- Se o site falhar ou mudar, você recebe um aviso no WhatsApp e faz a simulação à mão.
- Para testar: `*simular 3000 01/01/1990` ou `*simular 3000 35` (renda e idade). O resultado vem só para você.
- A "Simulação Completa" da CAIXA pede CPF e um código por SMS no celular do comprador; o agente não faz essa.
- Para desligar: `SIMULACAO_CAIXA=nao`.

## Se a internet, o Trello ou a luz caírem

- **Trello ou Claude fora do ar:** a mensagem do lead fica guardada em `dados/estado.json` e o agente tenta de novo em 1, 2,
  5, 15 e depois a cada 30 minutos, por até 24 horas. Você recebe um aviso na primeira falha e outro se ele desistir.
- **Agente desligado ou sem internet:** ao voltar, ele lê as conversas que mudaram nesse período (até 7 dias) e coloca
  no funil o que não viu. Se você já respondeu pelo celular, ele só registra. A leitura começa cerca de 1 minuto depois
  de conectar. O observador de pendências não entra nessa recuperação.
- **Resposta atrasada não sai sozinha:** o que foi recuperado, ou demorou mais de 15 minutos, espera a sua aprovação.
- **Queda de luz:** o estado é gravado em um arquivo ao lado e só depois troca o antigo. Há uma cópia de reserva (`.bak`),
  renovada a cada 10 minutos no máximo. Se até a cópia se perder, o agente liga a pausa geral e avisa você.
- **Lead do anúncio:** quem clicou no anúncio, ou mandou o texto pronto dele ("vi seu anúncio de apartamento…"), entra
  direto no CRM do imóvel, a não ser que a triagem veja um pedido para a MML.

## Aprendizado e autonomia
O agente começa pedindo aprovação para tudo e mede como você reage a cada sugestão:
- `*ok`, ou um ajuste pequeno (vírgula, emoji): conta como **aprovada**.
- Sua própria versão, um descarte (`*não`) ou uma resposta direta pelo celular: conta como **não aprovada**.

Quando, nas últimas **20** avaliações de um negócio, houver pelo menos **15** e **85%** ou mais aprovadas sem
alteração, ele avisa você e passa a **responder sozinho** naquele negócio. Imóvel e MML aprendem separado.

Mesmo no automático:
- Cada envio chega antes para você com **3 minutos para vetar** (`*não 15`), trocar o texto (`*15 seu texto`)
  ou enviar na hora (`*ok 15`).
- Ele só envia sozinho quando tem **certeza**: tudo o que afirma está na ficha ou no manual, e a resposta segue o
  padrão das que você aprovou.
- Negociação, proposta, dúvidas sem resposta na ficha, assuntos novos e a pergunta "é um robô?" continuam
  passando por você.
- Se a taxa de aprovação cair (vetos ou versões suas), ele volta a pedir aprovação e avisa.

`*status` mostra o placar. `*autonomia imovel nao|gradual|sim` muda o modo de um negócio.

## Orientações para o agente
- **Curtas** (uma regra): mande no chat "Você" `*aprender imovel: ...` ou `*aprender mml: ...`.
- **Permanentes**: edite a descrição do cartão 🧠 Aprendizados.
- **Longas** (roteiro, objeções, perguntas frequentes, scripts): escreva no cartão **📘 Manual de atendimento** do
  quadro. Para ter mais espaço, crie outros cartões na mesma lista com o nome começando com 📘. Cada cartão
  comporta cerca de 16 mil caracteres.
- **Documentos grandes**: salve arquivos `.md` ou `.txt` em `orientacoes\imovel\` ou `orientacoes\mml\`, nesta pasta.
  Word não é lido; use *Salvar como > Texto sem formatação (.txt)*.
- Tudo é lido de novo a cada resposta, então não precisa reiniciar. Quanto maior o texto, maior o custo da API
  do Claude por mensagem.

## Qualidade do lead e follow-up
- A cada mensagem, o agente relê a conversa e atualiza o cartão: **qualidade A/B/C/D** (etiqueta + nota de 0 a 100
  e o motivo), **resumo**, **próximo passo**, dados de qualificação, e move o cartão para a etapa certa.
  - **A**: pronto para fechar ou visitar · **B**: interesse real, falta informação · **C**: curioso/vago ·
    **D**: fora do perfil ou desistiu.
- **Se o lead parar de responder**, o agente prepara uma mensagem de retomada **1 vez por dia, por no máximo 3 dias**
  (seg. a sáb., das 9h às 19h). Depois da 3ª sem resposta, ele encerra, comenta no cartão, move para *Perdido*
  (se ainda estava em Novo/Em conversa/Qualificado) e te avisa. Se o lead voltar a escrever, tudo recomeça.
- Se você não aprovar uma retomada, ela expira e no dia seguinte vem a próxima tentativa.
- **Limite:** no máximo **2 mensagens sem resposta por dia** para cada lead. Se passar disso, o agente segura e
  avisa; para enviar mesmo assim, mande `*forçar 12`. Mensagens que você manda direto pelo celular contam no limite.
- O agente escreve **em primeira pessoa, como você**, sem dizer que é assistente. Se o lead perguntar se está
  falando com um robô, ele não responde sozinho: te avisa para você responder.

## Retomada de conversas paradas
- A cada 10 minutos (e 1 minuto depois de ligar), o agente lê o histórico dos cartões de lead no Trello. Conversa
  parada há **1 dia ou mais** desde a última mensagem recebe uma retomada: pergunta se ainda tem interesse,
  oferece mais informações ou fotos, simulação de financiamento ou visita, conforme o que ainda não foi oferecido.
- Vale também para conversas antigas e para as que ficaram sem resposta sua. O agente toma a iniciativa; não
  espera o lead escrever.
- Limites: 1 retomada por dia, no máximo 3 dias por lead, seg. a sáb. das 9h às 19h, e no máximo 2 retomadas a cada
  10 minutos (`FOLLOWUP_POR_RODADA`). Cartões em Vendido/Fechado e Perdido ficam de fora.
- Para tirar um lead da retomada: `*pausar 51999998888` ou mova o cartão para Perdido.

## Onde fica a memória (Trello, workspace "CRM MML")
Cada quadro tem a sua base de conhecimento na primeira coluna:
- **🏠 Ficha do imóvel** e **🏢 Ficha da MML**: o agente só responde com o que está aqui. **Preencha as duas.**
- **🧠 Aprendizados**: aprovações, correções e orientações suas.
- **❓ Perguntas pendentes**: o que ele não soube responder.
- **Um cartão por lead**: qualificação na descrição, conversa completa nos comentários, e o cartão anda
  pelas colunas conforme a etapa.

## Dados pessoais dos leads
Renda, idade e nascimento ficam só no cartão do próprio lead, onde servem à simulação (LGPD, Lei 13.709/2018, art. 6º,
III e VII, e art. 46). Na 🏠 Ficha, nos 🧠 Aprendizados, nas ❓ Perguntas pendentes e nos exemplos usados em outras
conversas, o agente troca esses dados por `[dado removido]`, ao gravar e também ao ler registros antigos da Ficha e dos Aprendizados.
- Quando a dúvida traz dados de um lead, a sua resposta é guardada no cartão dele, e só os fatos gerais vão para a Ficha.
- O que você manda guardar (`*info`, `*aprender`, *Peça ao agente*) fica como você escreveu, menos CPF e data de nascimento.
- Primeiros nomes e a cidade ou o bairro não são trocados. O filtro reconhece padrões de texto e pode deixar passar
  um jeito incomum de escrever: não coloque documento de lead nos cartões de base.

## Arquivos
- `voz/`: modelo de voz baixado pelo `BAIXAR-VOZ.bat`. Pode apagar para liberar espaço: o agente deixa de ouvir áudios.
- `dados/agente.log`: registro de tudo o que o agente fez.
- `dados/sessao/`: login do WhatsApp. Apague essa pasta para conectar outro número.
- `dados/estado.json`: sugestões e dúvidas em aberto, e as conversas que você já classificou no painel.
- `dados/fotos/`: fotos do WhatsApp dos contatos, mostradas no painel. Pode apagar: o agente baixa de novo.

## Problemas comuns
- **QR não aparece ou a janela fecha:** apague `dados/sessao` e rode de novo.
- **"Preencha no arquivo config.env"**: falta alguma chave no `config.env`.
- **WhatsApp desconectou:** o agente fecha o navegador e o INICIAR.bat abre de novo em 15 s. Se a sessão
  foi encerrada (no celular ou pelo próprio WhatsApp), ele apaga `dados/sessao` e mostra um QR novo.
- **Leu o QR e caiu em menos de um minuto:** era o `whatsapp-web.js` 1.34.8 do npm, que não loga no WhatsApp
  Web de novembro/2026. Ele está fixado no commit `38eb45b` do GitHub (o mesmo do agente de documentos MML).
  Quando sair no npm uma versão maior que 1.34.8, troque no `package.json` e rode `npm install`.
- **Leu o QR, o WhatsApp abriu na janela, mas o agente não trabalha:** depois do QR o WhatsApp Web recarrega a
  página e a biblioteca às vezes perde o controle dela (no log: `auth timeout`). Um vigia percebe isso e reinicia
  o agente em até 3 minutos, sem pedir QR de novo (a sessão já está salva). O agente só está trabalhando
  quando o log mostra `Conectado como ...`.
- **Para desligar o agente**, feche a janela preta.

## Observador de pendências do WhatsApp (desligado por padrão)

Módulo **só leitura** (`src/observador.js`): nunca envia mensagem a ninguém; só fala com você no chat "Você".
Estado local em `dados/observador.json` (os textos ficam lá só até a próxima checagem).

- **Ligar:** no `config.env`, `OBSERVADOR=sim` e reinicie o agente. Só registra mensagens a partir daí (não lê o passado).
- **A cada 10 minutos** (mesmo laço do follow-up, mas sem limite de horário) analisa o que chegou e mexe na lista
  **PENDÊNCIAS WHATSAPP** do quadro "00. Pessoal". O título do cartão começa com a data em que a pendência surgiu.
- **Um cartão por pessoa**, com as pendências em checklist (a mesma pessoa no grupo e no privado usa o mesmo cartão).
  Pendência nova entra no cartão aberto. Se ele já foi concluído, movido ou arquivado, abre um cartão novo.
  Item marcado no Trello fecha a pendência; desmarcado, reabre. Cartões do formato antigo viram checklist sozinhos.
- **Fora do Trello:** interessado em imóvel que veio de anúncio do Facebook/Instagram (marca de anúncio na mensagem, texto
  que cita o anúncio ou conversa que o agente já atende como lead do imóvel) e assunto de Mercado Livre, Amazon, Shopee e
  semelhantes (inclusive Hoomy), e o contato automático "Meta Business Agent". Imóvel sem sinal de anúncio entra. O que foi ignorado aparece no `dados/agente.log`.
- **Fechar:** só quando a sua resposta tem relação com a pendência (o Claude decide). Perguntas e esclarecimentos viram
  comentário no cartão (pergunta e resposta). Com todos os itens marcados, o cartão vai para a lista do **mês corrente** (`TAREFAS DEZEMBRO/26`); se não
  existir, é criada logo abaixo de PENDÊNCIAS WHATSAPP. Cartão que você tirar da lista ou marcar como concluído deixa de ser acompanhado.
- **Pessoal/família:** só "Aguardando você há X horas", com quem e desde quando, sem o assunto. Depois que a conversa é
  classificada como pessoal, o texto dela não vai mais ao Claude; qualquer resposta sua nela fecha o cartão.
  Mensagens só de "ok", "obrigado", emoji ou figurinha não deixam ninguém aguardando.
- **Grupos:** só os do cartão fixo "CLIENTES – GRUPOS DE TRABALHO (fixo)" (uma linha por cliente; o nome do grupo precisa
  conter o nome do cliente). Neles, só vira pendência mensagem que te menciona, responde mensagem sua ou te chama pelo
  nome (`OBS_MEU_NOME`). Grupo parecido que não bate → pergunta no chat "Você" (`*observar N` / `*observar N nao`).
- **Atraso** (etiqueta "atrasado"): 4 horas úteis para clientes, 1 dia útil para os demais. Horário útil
  `OBS_HORA_INICIO`–`OBS_HORA_FIM`, dias `OBS_DIAS_UTEIS`; feriados não são descontados.
- Cartões com "(fixo)" no nome nunca são movidos nem fechados.
- Comandos: `*pendencias`, `*resolvido N`, `*privado 51999998888` (exclui o contato), `*observar` (situação),
  `*observar 51999998888` (volta a observar), `*observar N` / `*observar N nao` (grupo parecido).
