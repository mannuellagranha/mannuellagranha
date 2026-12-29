// Mensagens que chegaram com o agente desligado ou sem internet: ao voltar, lê as conversas que mudaram nesse
// período e entrega ao agente. Só lê o WhatsApp; quem decide o que fazer é o agente, e nada disso é enviado sozinho.
const DIA = 86400e3;
const MARGEM = 2 * 60e3; // relê um pouco antes da última vez em que estava ligado; as repetidas são puladas pelo id
const MAX_CONVERSAS = 80;
const MAX_MENSAGENS = 50;

/**
 * @param desde     até quando (ms) o agente estava acompanhando
 * @param atende    (contato, chatId) => boolean  — mesmas regras das mensagens ao vivo
 * @param marca     prefixo invisível das mensagens do agente para você
 * @returns quantas conversas tinham mensagem perdida. Erro ao listar as conversas sobe, para tentar de novo.
 */
async function recuperar({ client, agent, desde, tipos, marca, atende, telefone, ouvir, ehAudio, veioDeAnuncio, log }) {
  const corte = Math.max(desde - MARGEM, Date.now() - 7 * DIA);
  const chats = (await client.getChats())
    .filter((c) => !c.isGroup && /@(c\.us|lid)$/.test(c.id._serialized) && (c.timestamp || 0) * 1000 >= corte)
    .sort((a, b) => b.timestamp - a.timestamp);
  if (chats.length > MAX_CONVERSAS) log.error(`Recuperação: ${chats.length} conversas mudaram; vejo só as ${MAX_CONVERSAS} mais recentes.`);
  let n = 0;
  for (const chat of chats.slice(0, MAX_CONVERSAS)) {
    const chatId = chat.id._serialized;
    try {
      const contato = await chat.getContact().catch(() => null);
      if (!atende(contato || {}, chatId)) continue;
      const lidas = (await chat.fetchMessages({ limit: MAX_MENSAGENS }))
        .filter((m) => m.timestamp * 1000 >= corte && tipos.has(m.type) && !(m.body || '').startsWith(marca)
          && !agent.jaVista(m.id._serialized))
        .sort((a, b) => a.timestamp - b.timestamp);
      if (!lidas.some((m) => !m.fromMe) && !agent.isRouted(chatId)) continue;
      const key = await telefone(chatId);
      const msgs = [];
      for (const m of lidas) {
        const falado = ehAudio(m.type) && agent.querOuvir(chatId, key, m.fromMe) ? await ouvir(m) : '';
        msgs.push({ id: m.id._serialized, fromMe: m.fromMe, kind: m.type, text: falado || m.body || '', transcrito: Boolean(falado),
          ts: m.timestamp * 1000, anuncio: !m.fromMe && veioDeAnuncio(m._data) });
      }
      if (msgs.length && await agent.recuperarConversa({ chatId, key, name: (contato && (contato.pushname || contato.name)) || '', msgs })) n += 1;
    } catch (e) { log.error('Recuperação: erro lendo uma conversa', e.message); }
  }
  if (n) log.info(`Recuperação: ${n} conversa(s) com mensagem de quando o agente estava desligado.`);
  return n;
}

module.exports = { recuperar };
