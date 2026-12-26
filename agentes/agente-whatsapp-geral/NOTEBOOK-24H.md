# Agente num notebook ligado 24 h

Use este guia, e não o TROCA-NO-PC.md, quando o agente vai para **outro computador**.

- **PC atual:** onde o AGENTE WHATSAPP GERAL roda hoje, em `E:\IA\Claude\mannuellagranha\agentes\agente-whatsapp-geral`.
- **Notebook:** onde ele vai ficar, em `C:\Agente\agentes\agente-whatsapp-geral`.
- **Pasta de migração:** a cópia trazida do PC, em `C:\AGENTE WPP GERAL MIGRAR\agente-whatsapp-geral`. Serve só de origem
  dos dados. **Não abra o INICIAR.bat dela:** ela tem a sessão do WhatsApp do PC.
- **Nunca deixe os dois agentes ligados ao mesmo tempo.** O lead receberia respostas em dobro.
- O Agente de documentos não entra aqui. Não mexa nele.

## Parte 1. Preparar o notebook (o agente do PC continua rodando)

1. Atualize o Windows. Mantenha uma senha na conta, mesmo que o notebook não vá pedi-la ao ligar: o login automático
   usa essa senha. Se houver a opção, ative a criptografia do disco: o notebook vai guardar conversas de clientes e as
   chaves do agente.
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
4. Rode o `MANTER-LIGADO.bat` e deixe o notebook na tomada, em lugar ventilado. Ele faz duas coisas:
   - **Energia:** na tomada, o notebook não suspende, nem com a tampa fechada.
   - **Ligar sem pedir senha:** abre a página do [Autologon](https://learn.microsoft.com/sysinternals/downloads/autologon),
     da Microsoft. Baixe, abra o `Autologon64.exe`, digite a senha do Windows (não o PIN) e clique em **Enable**.
     Reinicie para conferir. Se a senha da conta mudar, repita este passo.

   **O risco:** quem ligar o notebook entra direto no Windows, com o WhatsApp e o painel abertos. A senha fica
   guardada de forma cifrada, mas um administrador do computador consegue recuperá-la. Deixe o notebook em lugar
   trancado e use nele uma senha que você não usa em mais nada. Para desfazer: Autologon → **Disable**.
5. **Ainda não abra o INICIAR.bat.**

## Parte 2. Mudar o agente de lugar (escolha uma hora calma)

1. **No PC atual, feche o agente:** na janela dele, `Ctrl+C`, digite `S`, Enter, e feche a janela.
2. **No PC atual, impeça que ele volte sozinho:** em `Win+R` → `shell:startup`, apague os atalhos do agente geral e do
   agente antigo, se existirem. Não mexa no atalho do Agente de documentos.
3. **Copie a pasta do PC para o notebook, depois de fechar o agente.** Se copiou antes de fechar, copie de novo: o que
   o agente gravou depois da cópia não veio. O destino é `C:\AGENTE WPP GERAL MIGRAR\agente-whatsapp-geral`.
4. **No notebook**, na pasta `C:\Agente\agentes\agente-whatsapp-geral`, dê dois cliques no `TRAZER-PARA-O-NOTEBOOK.bat`.
   O esperado é `[OK] Copiado: config.env, dados` e `[OK] O config.env está completo.` Confira também se a data da
   "última gravação" é de quando você fechou o agente no PC.
5. **No notebook, abra o `INICIAR.bat`** de `C:\Agente\agentes\agente-whatsapp-geral` e leia o QR code com o celular:
   WhatsApp → Aparelhos conectados → Conectar um aparelho. Espere aparecer `Conectado como ...`.
6. No celular, em Aparelhos conectados, remova a entrada do agente **do PC**. Na dúvida sobre qual é, não remova: a
   outra pode ser a do Agente de documentos.
7. Quando tudo estiver funcionando, apague `C:\AGENTE WPP GERAL MIGRAR` e a cópia do pendrive, se usou um. Elas têm as
   suas chaves e a sessão do WhatsApp do PC. A pasta do PC atual fica como backup.

## Parte 3. Celular e início automático

1. Siga o [CELULAR.md](CELULAR.md) no notebook.
2. Em `Win+R` → `shell:startup`, crie um atalho para `C:\Agente\agentes\agente-whatsapp-geral\INICIAR.bat`.
3. Reinicie o notebook sem tocar em nada: o Windows deve entrar sozinho e o agente deve abrir. Se aparecer a tela de
   senha, abra o Autologon de novo e confira o usuário e a senha.
4. Ajuste as "Horas ativas" do Windows Update, para as reinicializações caírem fora do horário de atendimento.

## Conferir

- [ ] Com a tampa fechada por 30 minutos, o painel ainda abre no celular, usando os dados móveis.
- [ ] Com o Tailscale desligado no celular, o painel **não** abre.
- [ ] A aba Funil mostra os cartões dos dois quadros.
- [ ] Uma mensagem de lead gerou sugestão, uma vez só.
- [ ] Depois de reiniciar o notebook, sem digitar senha, o agente abriu sozinho.

## Voltar atrás

Feche o agente no notebook (`Ctrl+C`, `S`), tire o atalho dele de `shell:startup` e só então abra o `INICIAR.bat`
do agente geral no PC atual. Se você removeu o aparelho do PC no celular, ele vai pedir o QR code de novo.
