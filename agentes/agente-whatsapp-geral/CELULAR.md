# Painel no celular, pelo Tailscale

O painel continua escutando só no computador do agente. O Tailscale Serve leva o painel até o seu celular por HTTPS,
dentro da sua rede privada. Nenhuma porta é aberta no roteador e nada fica público na internet.

**O computador do agente precisa estar ligado e com internet.** Com ele desligado, não há painel nem monitoramento.

## Configurar (uma vez)

1. Instale o Tailscale no computador do agente e no celular, com **a mesma conta**. Ative a verificação em duas etapas
   dessa conta e o bloqueio de tela do celular.
2. No computador do agente, abra o Prompt de Comando e rode:
   ```
   tailscale serve --bg 3789
   ```
   Se ele pedir para ativar o HTTPS, abra o link mostrado e aceite. O nome do computador passa a constar nos
   registros públicos de certificados; use um nome neutro, sem o nome da empresa.
3. O comando mostra um endereço como `https://agente.sua-rede.ts.net`. No `config.env`, preencha:
   ```
   PAINEL_REMOTO_HOST=agente.sua-rede.ts.net
   PAINEL_REMOTO_USUARIO=o login da sua conta do Tailscale
   ```
   **Outro agente já usa esse endereço neste computador?** Publique este em outra porta com
   `tailscale serve --bg --https=8443 3789` e preencha `PAINEL_REMOTO_HOST=agente.sua-rede.ts.net:8443`.
4. Feche e abra o agente.
5. No celular, com o Tailscale ligado, abra o endereço e salve na tela de início.

**Nunca use `tailscale funnel`.** Ele publica o endereço na internet. Mesmo assim o painel recusaria o acesso, porque
o Funnel não informa o login.

## Conferir a segurança

- Com o Tailscale **desligado** no celular, o endereço não pode abrir.
- `tailscale serve status` deve mostrar "tailnet only".
- "Acesso negado" no painel: confira as duas linhas do `config.env`.

## Perdeu o celular?

Entre em https://login.tailscale.com/admin/machines por outro aparelho e remova o celular da lista. Depois, encerre
as sessões da conta que você usa para entrar no Tailscale.
