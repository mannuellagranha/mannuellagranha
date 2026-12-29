// Programa principal: conecta ao WhatsApp Web (QR code), ouve as mensagens e aciona o agente.
const fs = require('fs');
const path = require('path');
const qrcode = require('qrcode-terminal');
const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');

const config = require('./config');
const { Agent } = require('./agent');
const { Brain } = require('./brain');
const { Store } = require('./store');
const { TrelloCRM, digits } = require('./trello');
const { Observador, veioDeAnuncio } = require('./observador');
const { Ouvido } = require('./audio');
const { recuperar } = require('./recuperar');

// ---------------------------------------------------------------- log em tela + arquivo
fs.mkdirSync(config.DATA_DIR, { recursive: true });
const logFile = path.join(config.DATA_DIR, 'agente.log');
const stamp = () => new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
const write = (lvl, args) => {
  const line = `[${stamp()}] ${lvl} ${args.map((a) => (a instanceof Error ? a.stack : typeof a === 'string' ? a : JSON.stringify(a))).join(' ')}`;
  (lvl === 'ERRO' ? console.error : console.log)(line);
  fs.appendFile(logFile, `${line}\n`, () => {});
};
const log = { info: (...a) => write('INFO', a), error: (...a) => write('ERRO', a) };

try { config.validate(); } catch (e) {
  log.error(e.message);
  process.exit(2);
}

// ---------------------------------------------------------------- WhatsApp
const MARK = '​'; // caractere invisível que marca as mensagens que o agente manda para você
const TIPOS_CONVERSA = new Set(['chat', 'image', 'video', 'audio', 'ptt', 'document', 'sticker', 'location', 'vcard', 'multi_vcard']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.random() * (b - a);

// O whatsapp-web.js apaga a pasta da sessão no LOGOUT com o Chrome ainda aberto: no Windows isso dá EBUSY
// e deixa a sessão pela metade, e o próximo QR lido cai em menos de um minuto. Quem apaga é o
// handler de 'disconnected', depois de fechar o navegador.
class SessaoLocal extends LocalAuth {
  async logout() {}
}

const client = new Client({
  authStrategy: new SessaoLocal({ dataPath: path.join(config.DATA_DIR, 'sessao') }),
  // Sempre a versão atual do WhatsApp Web (a cópia local de versão antiga travava o login) e o
  // user-agent do próprio Chrome (o padrão da biblioteca finge um Chrome 101 de Mac).
  webVersionCache: { type: 'none' },
  userAgent: false,
  // conta Business com muitos grupos: o WhatsApp Web pode levar mais que os 30 s padrão para abrir
  authTimeoutMs: 120000,
  puppeteer: {
    headless: false, // mostra a janela do WhatsApp Web (você vê o QR code e acompanha)
    ...(config.CHROME_PATH ? { executablePath: config.CHROME_PATH } : {}),
    // janela minimizada não pode pausar os timers da página, senão o login e as mensagens param
    args: [
      '--no-sandbox',
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
    ],
  },
});

let myIds = new Set();
let ownerChatId = null;
const pendingOut = new Map(); // chatId -> Set(textos que o agente está enviando)
const sentTimes = [];
let pronto = false; // o whatsapp-web.js assumiu a página (evento 'ready')
let saindo = false;

function markOut(chatId, text) {
  if (!pendingOut.has(chatId)) pendingOut.set(chatId, new Set());
  pendingOut.get(chatId).add(text.trim());
}
function isOurs(chatId, text) {
  const s = pendingOut.get(chatId);
  if (s && s.has((text || '').trim())) { s.delete((text || '').trim()); return true; }
  return false;
}

async function resolvePhone(id) {
  try {
    const [r] = await client.getContactLidAndPhone([id]);
    if (r && r.pn) return digits(r.pn.split('@')[0]);
  } catch { /* versões antigas do WhatsApp Web */ }
  return digits(id.split('@')[0]);
}

const wa = {
  async notifyOwner(text) {
    if (!ownerChatId) return;
    await client.sendMessage(ownerChatId, MARK + text);
  },

  /** podeEnviar é conferido no último instante: a pausa geral vale até para quem já está "digitando…". */
  async sendToLead(chatId, text, podeEnviar = () => true) {
    // limite por hora
    const hourAgo = Date.now() - 3600e3;
    while (sentTimes.length && sentTimes[0] < hourAgo) sentTimes.shift();
    if (sentTimes.length >= config.MAX_ENVIOS_POR_HORA) {
      throw new Error(`limite de ${config.MAX_ENVIOS_POR_HORA} envios/hora atingido; tente de novo mais tarde`);
    }
    // comportamento humano: espera, marca como lida, "digitando…", envia
    const chat = await client.getChatById(chatId);
    await sleep(rand(config.ATRASO_MIN_S, config.ATRASO_MAX_S) * 1000);
    await chat.sendSeen().catch(() => {});
    await chat.sendStateTyping().catch(() => {});
    await sleep(Math.min(2000 + text.length * 60, 12000));
    const telefone = await resolvePhone(chatId);
    if (!podeEnviar()) { await chat.clearState().catch(() => {}); throw new Error('envio cancelado antes de sair'); }
    markOut(telefone, text);
    await client.sendMessage(chatId, text);
    await chat.clearState().catch(() => {});
    sentTimes.push(Date.now());
    log.info(`→ ${chatId}: ${text.slice(0, 80)}`);
  },
};

// usados pelos comandos "assumir", "pausar" e "retomar"
wa.findChats = async (query) => {
  const d = digits(query);
  if (d.length >= 8) {
    const num = d.length <= 11 ? `55${d}` : d; // aceita com ou sem o 55
    const wid = await client.getNumberId(num).catch(() => null);
    if (!wid) return [];
    const chat = await client.getChatById(wid._serialized);
    return [{ chatId: chat.id._serialized, key: await resolvePhone(chat.id._serialized), name: chat.name || num }];
  }
  const q = query.toLowerCase();
  const chats = await client.getChats();
  const hits = chats.filter((c) => !c.isGroup && !/@(g\.us|newsletter|broadcast)$/.test(c.id._serialized) && !myIds.has(c.id._serialized)
    && c.id._serialized !== ownerChatId && (c.name || '').toLowerCase().includes(q)).slice(0, 8);
  return Promise.all(hits.map(async (c) => ({ chatId: c.id._serialized, key: await resolvePhone(c.id._serialized), name: c.name })));
};
// nome e foto do WhatsApp da conversa, para o painel (null enquanto o WhatsApp não conectou)
wa.perfil = async (chatId) => {
  if (!pronto) return null;
  const contato = await client.getContactById(chatId).catch(() => null);
  const foto = await client.getProfilePicUrl(chatId).catch(() => undefined);
  return { nome: (contato && (contato.pushname || contato.verifiedName)) || '', foto: foto || '' };
};
// ---------------------------------------------------------------- áudios (transcritos neste computador)
const ouvido = new Ouvido({ raiz: config.VOZ_DIR, modelo: config.VOZ_MODELO, maxSegundos: config.AUDIO_MAX_MIN * 60, log });
const ehAudio = (tipo) => tipo === 'ptt' || tipo === 'audio';
const transcritos = new Map(); // id da mensagem -> Promise<texto>: a mesma mensagem é ouvida uma vez só

/** Texto falado no áudio, ou '' se não for áudio, estiver desligado ou não der para entender. */
function ouvir(msg) {
  if (!config.OUVIR_AUDIO || !ehAudio(msg.type) || !ouvido.pronto()) return Promise.resolve('');
  const segundos = Number(msg.duration) || 0;
  if (segundos > config.AUDIO_MAX_MIN * 60) return Promise.resolve('');
  const id = msg.id._serialized;
  if (!transcritos.has(id)) {
    transcritos.set(id, (async () => {
      const m = await Promise.race([msg.downloadMedia(), sleep(60e3)]);
      if (!m || !m.data || !/ogg/i.test(m.mimetype || '')) return ''; // só o formato dos áudios gravados no WhatsApp
      const t = Date.now();
      const texto = await ouvido.transcrever(Buffer.from(m.data, 'base64'), segundos);
      log.info(`🎤 Áudio de ${segundos || '?'} s ${texto ? 'transcrito' : 'sem transcrição'} em ${Math.round((Date.now() - t) / 1000)} s`);
      return texto;
    })().catch((e) => { log.error('Não consegui ouvir o áudio:', e.message); return ''; }));
    if (transcritos.size > 200) transcritos.delete(transcritos.keys().next().value);
  }
  return transcritos.get(id);
}

/** ouvirAudios: transcreve os 5 áudios mais recentes do histórico, por no máximo 90 s. */
wa.fetchHistory = async (chatId, limit = 20, { ouvirAudios = false } = {}) => {
  const chat = await client.getChatById(chatId);
  const msgs = await chat.fetchMessages({ limit });
  const validas = msgs.filter((m) => !(m.body || '').startsWith(MARK) && TIPOS_CONVERSA.has(m.type));
  const textos = new Map();
  if (ouvirAudios) {
    const audios = validas.filter((m) => ehAudio(m.type)).slice(-5);
    await Promise.race([Promise.all(audios.map(async (m) => textos.set(m, await ouvir(m)))), sleep(90e3)]);
  }
  return validas.map((m) => ({ fromMe: m.fromMe, kind: textos.get(m) ? 'chat' : m.type,
    text: textos.get(m) ? `🎤 ${textos.get(m)}` : m.body || '', ts: m.timestamp * 1000 }));
};

wa.sendPhotos = async (chatId, arquivos) => {
  for (const arq of arquivos) {
    await client.sendMessage(chatId, MessageMedia.fromFilePath(arq));
    await sleep(rand(1200, 2500));
  }
  log.info(`→ ${chatId}: ${arquivos.length} fotos`);
};

wa.simularCaixa = (dados) => require('./caixa').simularCaixa(dados, { executablePath: config.CHROME_PATH || undefined });

const agent = new Agent({
  wa,
  crms: Object.fromEntries(Object.entries(config.NEGOCIOS).map(([k, n]) => [k, new TrelloCRM(n)])),
  brain: new Brain(),
  store: new Store(path.join(config.DATA_DIR, 'estado.json')),
  log,
});

// Observador de pendências (só leitura). Só consegue falar com você (chat "Você"/OWNER_PHONE); nunca com terceiros.
const observador = new Observador({
  trello: new TrelloCRM({ boardId: config.OBS_BOARD_ID }),
  ask: (system, user, max) => agent.brain._ask(system, user, max),
  avisar: (t) => wa.notifyOwner(t),
  arquivo: path.join(config.DATA_DIR, 'observador.json'),
  // conversa que o agente já atende como interessado no imóvel anunciado
  leadImovel: (chatId) => ((agent.store.data.route || {})[chatId] || {}).negocio === 'imovel',
  log,
});
agent.observador = observador; // o painel mostra as pendências
for (const [nome, x] of [['do agente', agent.store], ['do observador', observador]]) {
  if (x.situacao === 'copia') log.error(`O arquivo de estado ${nome} estava corrompido ou faltando; voltei da cópia de reserva.`);
  if (x.situacao === 'perdido') log.error(`O arquivo de estado ${nome} estava corrompido e não havia cópia; comecei do zero.`);
}
// comandos do dono: primeiro os do observador (*pendencias, *resolvido, *privado, *observar), depois os do agente
const comandoDono = async (text) => { if (!(await observador.comando(text))) await agent.onOwnerCommand(text); };

// entrega a mensagem ao observador (só registro local; nada é enviado)
async function observar(msg, chat) {
  if (!observador.ligado) return;
  try {
    const chatId = chat.id._serialized;
    if (/@(newsletter|broadcast)$/.test(chatId) || myIds.has(chatId) || chatId === ownerChatId) return;
    if (!TIPOS_CONVERSA.has(msg.type)) return;
    const ev = { chatId, isGroup: Boolean(chat.isGroup), fromMe: msg.fromMe, text: msg.body || '', type: msg.type,
      ts: (msg.timestamp || Date.now() / 1000) * 1000 };
    if (chat.isGroup) {
      ev.chatName = chat.name || '';
      if (!msg.fromMe) {
        const autor = await msg.getContact().catch(() => null);
        ev.authorName = autor ? (autor.name || autor.pushname || '') : '';
        ev.authorPhone = msg.author ? await resolvePhone(msg.author) : '';
        const mencoes = (msg.mentionedIds || []).map((x) => (typeof x === 'string' ? x : x && x._serialized));
        ev.mentionsMe = mencoes.some((x) => myIds.has(x));
        if (msg.hasQuotedMsg) ev.quotesMe = Boolean((await msg.getQuotedMessage().catch(() => null) || {}).fromMe);
      }
    } else {
      ev.phone = await resolvePhone(chatId);
      ev.anuncio = !msg.fromMe && veioDeAnuncio(msg._data); // clicou em anúncio do Facebook/Instagram
      const contato = await chat.getContact().catch(() => null);
      ev.chatName = (contato && (contato.name || contato.pushname)) || chat.name || ev.phone;
    }
    if (ehAudio(msg.type) && observador.querOuvir(ev)) ev.text = await ouvir(msg);
    observador.registrar(ev);
  } catch (e) { log.error('Observador: erro registrando mensagem', e.message); }
}

// painel local de aprovação
if (config.PAINEL) {
  require('./painel').iniciarPainel(agent, { porta: config.PAINEL_PORTA, log,
    remoto: { host: config.PAINEL_REMOTO_HOST, usuario: config.PAINEL_REMOTO_USUARIO } }).then((p) => {
    if (!p) return;
    agent.painel = p.url;
    if (config.PAINEL_REMOTO_HOST) agent.painelRemoto = `https://${config.PAINEL_REMOTO_HOST}`;
    log.info(`Painel de aprovação: ${p.url}`);
  });
}

client.on('qr', (qr) => {
  log.info('Escaneie o QR code (no terminal ou na janela do navegador) com o WhatsApp que vai atender os leads:');
  log.info('WhatsApp > Configurações > Aparelhos conectados > Conectar um aparelho');
  qrcode.generate(qr, { small: true });
});

client.on('authenticated', () => log.info('WhatsApp autenticado.'));
client.on('auth_failure', (m) => log.error('Falha de autenticação. Apague a pasta dados/sessao e reconecte.', m));

client.on('ready', async () => {
  pronto = true;
  const me = client.info.wid._serialized;
  myIds = new Set([me]);
  try {
    const [r] = await client.getContactLidAndPhone([me]);
    if (r && r.lid) myIds.add(r.lid);
  } catch { /* */ }
  ownerChatId = config.OWNER_PHONE ? `${config.OWNER_PHONE}@c.us` : me;
  if (config.OUVIR_AUDIO) {
    log.info(ouvido.pronto() ? `Áudios: transcritos neste computador (modelo ${config.VOZ_MODELO}).`
      : 'Áudios: ainda não consigo ouvir. Rode o BAIXAR-VOZ.bat uma vez (não precisa reiniciar o agente).');
  }
  if (observador.ligado) log.info('Observador de pendências LIGADO (só leitura).');
  log.info(`Conectado como ${client.info.pushname} (${me}). Modo: ${config.MODO}. Sugestões vão para: ${
    config.OWNER_PHONE ? config.OWNER_PHONE : 'chat "Você" (mensagem para si mesmo)'}`);
  await wa.notifyOwner('🤖 Agente ligado (Imóvel + MML Engenharia/Solar). Mande ```*ajuda``` para ver os comandos.'
    + (agent.painel ? ` Painel de aprovação: ${agent.painelRemoto || agent.painel}` : ''))
    .catch((e) => log.error(e));
  if (!global.__estadoAvisado) { // arquivo de estado corrompido (queda de luz, disco): você precisa saber
    global.__estadoAvisado = true;
    if (agent.store.situacao === 'copia') {
      await agent._avisar('⚠️ O arquivo de estado do agente estava corrompido ou faltando. Voltei da cópia de reserva: confira no painel o que foi feito nos últimos minutos antes da queda.');
    }
    if (agent.store.situacao === 'perdido') {
      await agent._avisar('🚨 O arquivo de estado do agente estava corrompido e não havia cópia. Comecei do zero e deixei a *pausa geral ligada*: '
        + 'refaça a lista de conversas pausadas e ignoradas e depois desligue a pausa no painel.');
    }
    if (['copia', 'perdido'].includes(observador.situacao)) {
      await agent._avisar(`⚠️ O arquivo do observador estava corrompido; ${observador.situacao === 'copia' ? 'voltei da cópia de reserva' : 'comecei do zero, inclusive a lista de contatos privados'}.`);
    }
  }
  if (agent.painel && config.PAINEL_ABRIR && !global.__painelAberto) { // abre o painel no navegador padrão
    global.__painelAberto = true;
    const cmd = process.platform === 'win32' ? `start "" "${agent.painel}"` : process.platform === 'darwin' ? `open "${agent.painel}"` : `xdg-open "${agent.painel}"`;
    require('child_process').exec(cmd, () => {});
  }
  // rotina de follow-up (quem parou de responder), a cada 10 minutos
  if (!global.__followupTimer) {
    global.__followupTimer = setInterval(() => {
      agent.tick().catch((e) => log.error('Erro no follow-up', e));
      observador.tick().catch((e) => log.error('Erro no observador', e)); // pendências do WhatsApp (se ligado)
    }, 10 * 60e3);
    setInterval(() => agent.reprocessar().catch((e) => log.error('Erro na fila de mensagens', e)), 60e3);
    setInterval(() => acompanhar().catch((e) => log.error('Erro na recuperação de mensagens', e)), 60e3);
    setInterval(() => agent.retornos().catch((e) => log.error('Erro nos retornos adiados', e)), 60e3);
    // primeira rodada 1 minuto depois de ligar: não espera o lead escrever para retomar conversas paradas
    setTimeout(() => agent.tick().catch((e) => log.error('Erro no follow-up', e)), 60e3);
  }
  // confere as chaves do Trello logo no início
  try {
    await agent.crms.imovel._req('GET', '/members/me', { fields: 'username' });
  } catch (e) {
    log.error('Trello recusou o acesso:', e.message);
    await wa.notifyOwner('⚠️ O Trello recusou a TRELLO_KEY/TRELLO_TOKEN do config.env. O token certo começa com '
      + '"ATTA" (link *Token* na página da API Key). Corrija e reinicie o agente.').catch(() => {});
  }
});

// Marca a cada minuto até quando o agente esteve acompanhando. Depois de ligar, ou de a internet voltar, lê o que
// chegou nesse intervalo. Na primeira vez não há marca, então não há o que recuperar.
let emDia = false;
let lendo = false;
let falhas = 0;
async function acompanhar() {
  if (!pronto || saindo || lendo) return;
  lendo = true;
  try {
    const estado = await Promise.race([client.getState(), sleep(15e3)]).catch(() => null);
    if (estado !== 'CONNECTED') { emDia = false; return; }
    const inicio = Date.now();
    const desde = agent.store.data.vistoAte;
    if (!emDia && desde) {
      try {
        await recuperar({ client, agent, desde, tipos: TIPOS_CONVERSA, marca: MARK, telefone: resolvePhone, ouvir, ehAudio, veioDeAnuncio, log,
          atende: (contato, chatId) => !myIds.has(chatId) && chatId !== ownerChatId
            && !(config.MODO === 'pessoal' && contato.isMyContact && !agent.isRouted(chatId)) });
      } catch (e) {
        falhas += 1;
        log.error('Não consegui ler as conversas para recuperar mensagens', e.message);
        if (falhas < 5) return; // tenta de novo no próximo minuto, sem avançar a marca
        await agent._avisar('⚠️ Não consegui conferir as mensagens que chegaram com o agente desligado. Olhe as conversas não lidas no celular.');
      }
    }
    falhas = 0;
    emDia = true;
    agent.store.data.vistoAte = inicio;
    agent.store.save();
  } finally { lendo = false; }
}

// Chamar initialize() de novo no mesmo cliente abre um segundo Chrome na mesma pasta ("browser is already
// running") e o evento chega várias vezes seguidas. Então fecha tudo e sai: o INICIAR.bat reinicia limpo.
async function reiniciar(motivo, { apagarSessao = false } = {}) {
  if (saindo) return;
  saindo = true;
  log.error(`${motivo} — o INICIAR.bat reinicia o agente em 15 s`);
  const pastaSessao = client.authStrategy.userDataDir;
  await Promise.race([client.destroy().catch(() => {}), sleep(20000)]);
  if (apagarSessao && pastaSessao) {
    // a sessão foi encerrada (no celular ou pelo WhatsApp): apaga para o próximo início mostrar um QR novo
    await fs.promises.rm(pastaSessao, { recursive: true, force: true, maxRetries: 10, retryDelay: 1000 })
      .then(() => log.info('Sessão antiga apagada; leia o QR de novo quando aparecer.'))
      .catch((e) => log.error('Não consegui apagar a sessão antiga; apague a pasta dados/sessao à mão.', e));
  }
  await sleep(1000); // termina de gravar o log
  process.exit(1);
}

client.on('disconnected', (reason) => reiniciar(`WhatsApp desconectado: ${reason}`,
  { apagarSessao: ['LOGOUT', 'UNPAIRED'].includes(String(reason)) }));

// Vigia do login. Depois do QR o WhatsApp Web recarrega a página e o whatsapp-web.js às vezes perde
// a página ("auth timeout") e fica parado para sempre, com o WhatsApp logado na janela e o agente
// surdo. Se isso dura 3 minutos, reinicia: a sessão já está salva, então volta sem pedir QR.
let travadoDesde = null;
const vigia = setInterval(async () => {
  if (pronto || saindo) { clearInterval(vigia); return; }
  if (!client.pupPage) return;
  const estado = await Promise.race([
    client.pupPage.evaluate(() => {
      try {
        const eu = window.require('WAWebUserPrefsMeUser');
        if (!(eu.getMaybeMePnUser() || eu.getMaybeMeLidUser())) return 'sem-login';
        // a biblioteca viva deixa estas funções na página enquanto espera a sincronização terminar
        const viva = typeof window.onAppStateHasSyncedEvent === 'function' && Array.isArray(window._wwjsListeners);
        return viva ? 'sincronizando' : 'logado-sem-agente';
      } catch { return 'carregando'; }
    }),
    sleep(15000).then(() => 'sem-resposta'),
  ]).catch(() => 'sem-resposta');
  if (pronto || saindo) return;
  if (estado === 'sem-login' || estado === 'carregando') { travadoDesde = null; return; } // esperando o QR
  travadoDesde ??= Date.now();
  // sincronizar uma conta grande pode demorar; biblioteca morta ou página muda, não
  if (Date.now() - travadoDesde < (estado === 'sincronizando' ? 15 : 3) * 60e3) return;
  clearInterval(vigia);
  await reiniciar({
    sincronizando: 'O WhatsApp está sincronizando há 15 minutos sem terminar',
    'logado-sem-agente': 'O WhatsApp está logado, mas o agente não conseguiu assumir a página',
  }[estado] || 'A página do WhatsApp parou de responder ao agente');
}, 30e3);

// Ouvir um áudio leva alguns segundos: as mensagens da mesma conversa esperam a vez, para não trocar de ordem.
const filas = new Map(); // conversa -> Promise da última mensagem
client.on('message_create', (msg) => {
  if (msg.isStatus || msg.from === 'status@broadcast') return;
  if ((msg.body || '').startsWith(MARK)) return; // mensagem do próprio agente para você
  const id = (msg.fromMe ? msg.to : msg.from) || '';
  // sem áudio na frente, trata na hora: um *não seu não pode esperar o envio de um *ok
  if (!filas.has(id) && !ehAudio(msg.type)) { tratarMensagem(msg); return; }
  const vez = (filas.get(id) || Promise.resolve()).then(() => tratarMensagem(msg));
  filas.set(id, vez);
  vez.finally(() => { if (filas.get(id) === vez) filas.delete(id); });
});

async function tratarMensagem(msg) {
  try {
    const chat = await msg.getChat();
    const chatId = chat.id._serialized;
    await observar(msg, chat); // observador de pendências: só registra, não responde
    // grupos, comunidades, canais e listas de transmissão nunca são atendidos
    if (chat.isGroup || /@(g\.us|newsletter|broadcast)$/.test(chatId) || /@g\.us$/.test(msg.from || '') || /@g\.us$/.test(msg.to || '')) return;

    // avisos automáticos do WhatsApp (modelo de notificação, saudação automática, protocolo…) não são conversa
    if (!TIPOS_CONVERSA.has(msg.type)) return;

    // ----- mensagens enviadas por este WhatsApp
    if (msg.fromMe) {
      if (myIds.has(chatId)) { // chat "Você": comandos do dono (quando OWNER_PHONE está vazio)
        if (!config.OWNER_PHONE) await comandoDono(msg.body);
        return;
      }
      if (chatId === ownerChatId) return;
      agent.store.alreadySeen(msg.id._serialized); // já tratada: não volta na recuperação
      if (isOurs(await resolvePhone(chatId), msg.body)) return; // enviada pelo agente
      const key = await resolvePhone(chatId);
      if (msg.type === 'chat') await agent.onManualReply({ chatId, key, text: msg.body });
      else if (ehAudio(msg.type) && agent.querOuvir(chatId, key, true)) {
        const falado = await ouvir(msg);
        if (falado) await agent.onManualReply({ chatId, key, text: `🎤 ${falado}` });
      }
      return;
    }

    // ----- mensagens recebidas
    const contact = await msg.getContact();
    const phone = await resolvePhone(msg.from);
    if (config.OWNER_PHONE && (phone === config.OWNER_PHONE || chatId === ownerChatId)) {
      await comandoDono(msg.body);
      return;
    }
    // contato salvo não é lead, a menos que você tenha mandado o agente assumir a conversa
    if (config.MODO === 'pessoal' && contact.isMyContact && !agent.isRouted(chatId)) return;

    log.info(`← ${contact.pushname || phone}: ${(msg.body || `[${msg.type}]`).slice(0, 80)}`);
    const falado = ehAudio(msg.type) && agent.querOuvir(chatId, phone) ? await ouvir(msg) : '';
    await agent.onLeadMessage({
      msgId: msg.id._serialized,
      chatId,
      key: phone,
      name: contact.pushname || contact.name || '',
      kind: msg.type,
      text: falado || msg.body || '',
      transcrito: Boolean(falado),
      anuncio: veioDeAnuncio(msg._data), // clicou em anúncio do Facebook/Instagram
    });
  } catch (e) {
    log.error('Erro tratando mensagem', e);
  }
}

process.on('SIGINT', async () => {
  log.info('Encerrando…');
  await client.destroy().catch(() => {});
  process.exit(0);
});
process.on('unhandledRejection', (e) => log.error('Erro não tratado', e));

// ATUALIZAR.bat: depois de baixar e testar a versão nova, ele cria reiniciar.flag. O agente fecha tudo e o
// INICIAR.bat abre de novo, já com a versão nova. Um aviso que sobrou de antes deste início é descartado.
const FLAG_REINICIO = path.join(__dirname, '..', 'reiniciar.flag');
fs.rmSync(FLAG_REINICIO, { force: true });
setInterval(() => {
  if (saindo || !fs.existsSync(FLAG_REINICIO)) return;
  fs.rmSync(FLAG_REINICIO, { force: true });
  reiniciar('Versão nova instalada pelo ATUALIZAR.bat');
}, 30e3);

log.info('Iniciando o WhatsApp Web… (a primeira vez demora um pouco)');
client.initialize();
