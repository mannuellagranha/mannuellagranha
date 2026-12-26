# Agente num notebook ligado 24 h

Use este guia, e não o TROCA-NO-PC.md, quando o agente vai para **outro computador**.

- **PC atual:** onde o agente antigo roda hoje.
- **Notebook:** onde o agente novo vai ficar.
- **Nunca deixe os dois agentes ligados ao mesmo tempo.** O lead receberia respostas em dobro.
- O Agente de documentos não entra aqui. Não mexa nele.

## Parte 1. Preparar o notebook (o agente antigo continua rodando)

1. Atualize o Windows e ponha senha no usuário. Se houver a opção, ative a criptografia do disco: o notebook vai
   guardar conversas de clientes e as chaves do agente.
2. Instale o Git (https://git-scm.com), o Node.js LTS (https://nodejs.org) e o Tailscale (https://tailscale.com/download).
3. Abra o Prompt de Comando (`Win+R`, `cmd`) e rode um comando por vez:
   ```
   git clone -b claude/blissful-edison-btxdoq https://github.com/mannuellagranha/mannuellagranha.git C:\Agente
   ```
   ```
   cd /d C:\Agente\agentes\agente-whatsapp-geral
   ```
   ```
   npm install --omit=dev
   ```
   ```
   npm test
   ```
   No fim deve aparecer `fail 0`. **Se houver falha, pare e mande a saída para o Claude.**
   Não ponha `C:\Agente` dentro do Google Drive ou do OneDrive: a sincronização pode travar arquivos em uso.
4. Rode o `MANTER-LIGADO.bat` e deixe o notebook na tomada, em lugar ventilado.
5. **Ainda não abra o INICIAR.bat.**

## Parte 2. Mudar o agente de lugar (escolha uma hora calma)

1. **No PC atual, feche o agente antigo:** na janela dele, `Ctrl+C`, digite `S`, Enter, e feche a janela.
2. **No PC atual, impeça que ele volte sozinho:** em `Win+R` → `shell:startup`, apague o atalho do agente antigo, se existir.
3. **No PC atual, copie os dados para um pendrive** (troque `F:` pela letra dele). A sessão do WhatsApp não vai junto:
   ```
   robocopy "E:\IA\Claude\agente-whatsapp-imovel\agente-whatsapp" "F:\agente-antigo" /E /XD node_modules sessao
   ```
   A pasta original fica intacta e serve de backup.
4. **No notebook, rode** (troque `F:` pela letra do pendrive):
   ```
   cd /d C:\Agente\agentes\agente-whatsapp-geral
   ```
   ```
   TRAZER-DA-PASTA-ANTIGA.bat "F:\agente-antigo"
   ```
   O esperado é `[OK] Copiado: config.env, dados`. O aviso para fechar o agente antigo já foi cumprido no passo 1.
5. **No notebook, abra o `INICIAR.bat`** e leia o QR code com o celular: WhatsApp → Aparelhos conectados → Conectar um
   aparelho. Espere aparecer `Conectado como ...`.
6. No celular, em Aparelhos conectados, remova a entrada do agente **antigo**. Na dúvida sobre qual é, não remova: a
   outra pode ser a do Agente de documentos.
7. Quando tudo funcionar, apague a pasta do pendrive. Ela contém as suas chaves.

## Parte 3. Celular e início automático

1. Siga o [CELULAR.md](CELULAR.md) no notebook.
2. Em `Win+R` → `shell:startup`, crie um atalho para `C:\Agente\agentes\agente-whatsapp-geral\INICIAR.bat`.
3. **Depois de reiniciar, alguém precisa entrar com a senha do Windows no notebook** para o agente abrir. Por isso,
   ajuste as "Horas ativas" do Windows Update e faça as atualizações quando estiver por perto.

## Conferir

- [ ] Com a tampa fechada por 30 minutos, o painel ainda abre no celular, usando os dados móveis.
- [ ] Com o Tailscale desligado no celular, o painel **não** abre.
- [ ] A aba Funil mostra os cartões dos dois quadros.
- [ ] Uma mensagem de lead gerou sugestão, uma vez só.
- [ ] Depois de reiniciar o notebook e entrar com a senha, o agente abriu sozinho.

## Voltar atrás

Feche o agente no notebook (`Ctrl+C`, `S`), tire o atalho dele de `shell:startup` e só então abra o `INICIAR.bat`
antigo no PC atual. Se você removeu o aparelho antigo no celular, ele vai pedir o QR code de novo.
