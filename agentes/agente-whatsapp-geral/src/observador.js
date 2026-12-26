// Observador de pendências do WhatsApp (só leitura).
//
// - NUNCA envia mensagem a ninguém: só lê o que chega/sai e fala com você no chat "Você" (avisar).
// - Estado local em dados/observador.json; textos ficam lá só até a próxima checagem.
// - A cada 10 minutos (laço do agente): analisa as mensagens novas, cria/fecha cartões na lista
//   PENDÊNCIAS WHATSAPP do quadro "00. Pessoal", comenta esclarecimentos e marca "atrasado".
// - Conversas pessoais/família: só "aguardando você há X horas", com quem e desde quando (sem assunto).
// - Grupos: só os de trabalho (cartão fixo "CLIENTES – GRUPOS DE TRABALHO (fixo)"), e só mensagem que
//   menciona você, responde a mensagem sua ou pede algo pelo seu nome.
// - Cartões fixos (com "(fixo)" no nome) nunca são movidos nem fechados.
const fs = require('fs');
const path = require('path');
const config = require('./config');

const MESES = ['JANEIRO', 'FEVEREIRO', 'MARÇO', 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO',
  'NOVEMBRO', 'DEZEMBRO'];
const WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const C = (x) => '```*' + x + '```';

const norm = (s) => (s || '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ').trim();
const digits = (s) => (s || '').replace(/\D/g, '');

const spParts = (ts) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short' })
  .formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
const dataBR = (ts) => { const p = spParts(ts); return `${p.day}/${p.month}/${p.year}`; };
const dataHoraBR = (ts) => { const p = spParts(ts); return `${p.day}/${p.month} ${Number(p.hour) % 24}h${p.minute}`; };

/** Nome da lista do mês (padrão do quadro): TAREFAS DEZEMBRO/26 */
function nomeListaMes(ts) {
  const p = spParts(ts);
  return `TAREFAS ${MESES[Number(p.month) - 1]}/${p.year.slice(2)}`;
}
/** Aceita também o padrão antigo "TAREFAS CONCLUÍDAS MÊS/AA". */
function ehListaDoMes(nome, ts) {
  const p = spParts(ts);
  const alvo = norm(`${MESES[Number(p.month) - 1]} ${p.year.slice(2)}`);
  return new RegExp(`^tarefas (concluidas )?${alvo}$`).test(norm(nome));
}

/** Horas úteis entre dois instantes (passo de 5 min), no fuso de São Paulo. Feriados não contam. */
function horasUteis(de, ate, { inicio = 8, fim = 18, dias = [1, 2, 3, 4, 5] } = {}) {
  if (!(ate > de)) return 0;
  const passo = 5 * 60e3;
  let ms = 0;
  for (let t = de; t < ate; t += passo) {
    const p = spParts(t);
    const h = Number(p.hour) % 24;
    if (dias.includes(WD[p.weekday]) && h >= inicio && h < fim) ms += Math.min(passo, ate - t);
  }
  return ms / 3600e3;
}

/** Mensagem curta de agradecimento/confirmação: não deixa ninguém "aguardando você". */
const SO_CONFIRMACAO = /^(ok+|okay|blz|beleza|show|top|certo|combinado|valeu|vlw|obg|obrigad[oa]s?|brigad[oa]|tmj|kk+|haha+|rs+|boa noite|bom dia|boa tarde|👍|🙏|❤️|😘|😂|🤣|😊|👏|✅)[\s!.]*$/iu;
// palavras comuns em nomes de grupo que, sozinhas, não indicam o mesmo cliente
const GENERICAS = new Set(['obra', 'obras', 'grupo', 'projeto', 'projetos', 'residencial', 'condominio', 'edificio',
  'predio', 'casa', 'loja', 'engenharia', 'eletrica', 'eletrico', 'solar', 'equipe', 'reforma', 'construtora',
  'construcao', 'empresa', 'familia', 'amigos', 'mml', 'clientes', 'cliente', 'geral', 'novo', 'nova']);
const SO_EMOJI = /^[\p{Extended_Pictographic}\p{Emoji_Component}\s]+$/u;

const PROMPT = `Você ajuda o Mannuel (engenheiro eletricista, dono da MML Engenharia) a não esquecer pendências \
no WhatsApp. Você só observa: nunca responde a ninguém.

Você recebe uma conversa (individual ou grupo de trabalho), as pendências que já estão abertas nela e as \
mensagens novas em ordem (as do Mannuel aparecem como "MANNUEL").

Decida:
1. "conversa": "trabalho" (cliente, obra, projeto, orçamento, fornecedor, negócio, lead) ou "pessoal" \
(família, amigos, assunto particular). Grupo de trabalho é sempre "trabalho". Na dúvida, "trabalho".
2. "novas": pendências NOVAS = mensagens recebidas que pedem algo ao Mannuel (resposta, documento, \
orçamento, decisão, retorno, providência). Título curto (até 70 caracteres), objetivo, começando por verbo \
quando possível ("Enviar orçamento do quadro", "Responder se a visita pode ser sexta"). Não crie pendência \
para agradecimento, confirmação, aviso sem pedido, ou se o pedido já foi atendido pelo próprio Mannuel nas \
mensagens seguintes. Em grupo, só conta mensagem marcada como [GATILHO]. "indice" = número da mensagem que \
originou a pendência.
3. "resolvidas": ids de pendências abertas que uma mensagem do MANNUEL de fato atendeu (a resposta tem relação \
direta com o pedido e o resolve). Resposta sem relação, ou só "vou ver"/"já te retorno", NÃO resolve.
4. "esclarecimentos": quando o Mannuel pergunta algo sobre uma pendência e a outra pessoa responde (ou o \
contrário), sem resolver: registre {"id", "pergunta", "resposta"} (resuma; se ainda não houve resposta, \
"resposta": "(aguardando)").
5. "complementos": informação nova que a outra pessoa acrescentou a uma pendência já aberta: {"id", "texto"}.

Responda APENAS com JSON:
{"conversa": "trabalho | pessoal", "novas": [{"titulo": "", "indice": 0}], "resolvidas": [{"id": 0, "como": "1 frase"}],
 "esclarecimentos": [{"id": 0, "pergunta": "", "resposta": ""}], "complementos": [{"id": 0, "texto": ""}]}`;

class Observador {
  /**
   * @param trello  instância de TrelloCRM apontada para o quadro "00. Pessoal" (usa _req e _label)
   * @param ask     (system, user, maxTokens) => Promise<objeto JSON>  (Brain._ask)
   * @param avisar  (texto) => Promise  — SÓ o chat "Você" do dono. O observador não tem como falar com terceiros.
   */
  constructor({ trello, ask, avisar, arquivo, log = console, clock = () => Date.now(), opcoes = {} }) {
    Object.assign(this, { trello, ask, avisar, arquivo, log, clock });
    this.o = {
      ligado: config.OBSERVADOR, quadro: config.OBS_BOARD_ID, listaPendencias: config.OBS_LIST_PENDENCIAS, meusNomes: config.OBS_MEU_NOME,
      inicio: config.OBS_HORA_INICIO, fim: config.OBS_HORA_FIM, dias: config.OBS_DIAS_UTEIS,
      atrasoClienteH: config.OBS_ATRASO_CLIENTE_H, atrasoDemaisDias: config.OBS_ATRASO_DEMAIS_DIAS,
      etiqueta: config.OBS_ETIQUETA_ATRASADO, ...opcoes,
    };
    this.d = { next: 1, fila: {}, chats: {}, pend: [], privados: [], grupos: {}, sugestoes: [] };
    if (arquivo && fs.existsSync(arquivo)) {
      try { this.d = { ...this.d, ...JSON.parse(fs.readFileSync(arquivo, 'utf8')) }; } catch { /* recomeça */ }
    }
    this.clientes = null;  // [{ nome, apelidos[] }] lidos do cartão fixo
    this.listasMes = {};   // nome -> id
    this.rodando = false;
  }

  get ligado() { return Boolean(this.o.ligado); }

  salvar() {
    if (!this.arquivo) return;
    fs.mkdirSync(path.dirname(this.arquivo), { recursive: true });
    fs.writeFileSync(this.arquivo, JSON.stringify(this.d, null, 1));
  }

  _privado(...numeros) {
    return numeros.map(digits).filter((n) => n.length >= 8).some((n) => this.d.privados.some((p) => n.endsWith(p) || p.endsWith(n)));
  }

  _abertas(chatId) { return this.d.pend.filter((p) => p.status === 'aberta' && (!chatId || p.chatId === chatId)); }

  // ============================================================ entrada (chamado a cada mensagem)
  /**
   * ev: { chatId, isGroup, chatName, fromMe, authorName, authorPhone, phone, text, type, ts, mentionsMe, quotesMe }
   * Só guarda localmente; a análise acontece na checagem de 10 em 10 minutos.
   */
  registrar(ev) {
    if (!this.ligado || !ev || !ev.chatId) return;
    if (this._privado(ev.phone, ev.authorPhone)) return;
    const ts = ev.ts || this.clock();
    let gatilho = false;
    if (ev.isGroup) {
      // registra que o grupo existe (sem texto) para poder sugerir grupos parecidos com clientes
      const g = this.d.grupos[ev.chatId] ||= { nome: ev.chatName || '', status: 'novo' };
      g.nome = ev.chatName || g.nome;
      if (g.status === 'recusado' || g.status === 'fora') { this.salvar(); return; }
      gatilho = !ev.fromMe && Boolean(ev.mentionsMe || ev.quotesMe || this._citaMeuNome(ev.text));
      // em grupo só guarda: gatilhos, e mensagens suas quando há pendência aberta/na fila desse grupo
      if (!gatilho && !(ev.fromMe && (this._abertas(ev.chatId).length || (this.d.fila[ev.chatId] || []).length))) {
        this.salvar(); return;
      }
    }
    const fila = this.d.fila[ev.chatId] ||= [];
    fila.push({ fromMe: Boolean(ev.fromMe), text: (ev.text || '').slice(0, 1500), type: ev.type || 'chat', ts,
      autor: ev.fromMe ? 'MANNUEL' : (ev.authorName || ev.chatName || ''), gatilho });
    if (fila.length > 60) fila.splice(0, fila.length - 60);
    const c = this.d.chats[ev.chatId] ||= {};
    c.nome = ev.chatName || c.nome || '';
    c.grupo = Boolean(ev.isGroup);
    if (ev.phone) c.phone = digits(ev.phone);
    this.salvar();
  }

  _citaMeuNome(text) {
    const t = ` ${norm(text)} `;
    return (this.o.meusNomes || []).some((n) => n && t.includes(` ${norm(n)} `));
  }

  // ============================================================ clientes (cartão fixo)
  async _carregarClientes() {
    const cards = await this.trello._req('GET', `/lists/${this.o.listaPendencias}/cards`, { fields: 'name,desc' });
    this.fixos = new Set(cards.filter((c) => /\(fixo\)/i.test(c.name)).map((c) => c.id));
    this.cartoesNaLista = new Set(cards.map((c) => c.id));
    const card = cards.find((c) => /clientes/i.test(c.name) && /grupos/i.test(c.name));
    if (!card) {
      if (!this.avisouSemClientes) {
        this.avisouSemClientes = true;
        await this._avisar('⚠️ Observador: não achei o cartão "CLIENTES – GRUPOS DE TRABALHO (fixo)" em PENDÊNCIAS '
          + 'WHATSAPP. Sem ele, nenhum grupo entra (as conversas individuais continuam).');
      }
      this.clientes = [];
      return;
    }
    let linhas = (card.desc || '').split('\n');
    try {
      const cls = await this.trello._req('GET', `/cards/${card.id}/checklists`, { fields: 'name', checkItem_fields: 'name' });
      for (const cl of cls || []) for (const it of cl.checkItems || []) linhas.push(it.name);
    } catch { /* sem checklist */ }
    linhas = linhas.map((l) => l.replace(/^\s*(?:[-*•>]|\d+[.)])\s*/, '').replace(/[*_`~]/g, '').trim())
      .filter((l) => l && !l.startsWith('#') && !/:\s*$/.test(l) && !/^(atualizad|rotina|n[aã]o mover)/i.test(l));
    this.clientes = linhas.map((l) => ({
      nome: l.split(/\s[–—-]\s|:/)[0].trim(),
      apelidos: [l, ...l.split(/[:;,|–—]|\s-\s/)].map(norm).filter((a) => a.length >= 4),
    })).filter((c) => c.apelidos.length);
  }

  /** Cliente de um grupo: confirmado por você, ou nome do grupo que contém um nome da lista. */
  _clienteDoGrupo(chatId, nome) {
    const g = this.d.grupos[chatId];
    if (g && g.status === 'confirmado') return g.cliente || g.nome;
    const n = norm(nome);
    const hit = (this.clientes || []).find((c) => c.apelidos.some((a) => n === a || ` ${n} `.includes(` ${a} `)));
    return hit ? hit.nome : null;
  }

  /** Grupo que divide com um cliente uma palavra própria (não genérica como "obra" ou "residencial"). */
  _parecido(nome) {
    const tn = new Set(norm(nome).split(' ').filter((w) => w.length >= 4 && !GENERICAS.has(w)));
    if (!tn.size) return null;
    for (const c of this.clientes || []) {
      if (c.apelidos.some((a) => a.split(' ').some((w) => tn.has(w)))) return c.nome;
    }
    return null;
  }

  _clienteDoContato(nome) {
    const n = norm(nome);
    if (n.length < 4) return null;
    const hit = (this.clientes || []).find((c) => c.apelidos.some((a) => n === a));
    return hit ? hit.nome : null;
  }

  // ============================================================ checagem (a cada 10 minutos)
  async tick() {
    if (!this.ligado || this.rodando) return;
    this.rodando = true;
    try {
      await this._carregarClientes();
      await this._conferirTrello();
      await this._sugerirGrupos();
      for (const chatId of Object.keys(this.d.fila)) {
        try { await this._processar(chatId); } catch (e) { this.log.error('Observador: erro na conversa', e.message); }
      }
      await this._atrasos();
    } catch (e) {
      this.log.error('Observador: erro na checagem', e.message);
    } finally { this.rodando = false; this.salvar(); }
  }

  /** Cartão que você moveu/arquivou no Trello deixa de ser acompanhado. */
  async _conferirTrello() {
    for (const p of this._abertas()) {
      if (p.cardId && !this.cartoesNaLista.has(p.cardId)) {
        p.status = 'fechada'; p.fechadaEm = this.clock(); p.como = 'tirada da lista no Trello';
      }
    }
  }

  async _sugerirGrupos() {
    for (const [chatId, g] of Object.entries(this.d.grupos)) {
      // grupo que ficou de fora pode ter entrado na lista de clientes (a rotina de segunda atualiza)
      if (g.status === 'fora' && this._clienteDoGrupo(chatId, g.nome)) { g.status = 'cliente'; continue; }
      if (g.status !== 'novo') continue;
      if (this._clienteDoGrupo(chatId, g.nome)) { g.status = 'cliente'; continue; }
      const parecido = this._parecido(g.nome);
      if (!parecido) { g.status = 'fora'; delete this.d.fila[chatId]; continue; }
      const code = this.d.next++;
      g.status = 'aguardando'; g.code = code; g.cliente = parecido;
      this.d.sugestoes.push({ code, chatId });
      await this._avisar(`🔎 O grupo "${g.nome}" parece ser do cliente "${parecido}", mas o nome não bate com a lista. `
        + `Observar? ${C(`observar ${code}`)} para sim · ${C(`observar ${code} nao`)} para não.`);
    }
  }

  async _processar(chatId) {
    const fila = this.d.fila[chatId] || [];
    if (!fila.length) { delete this.d.fila[chatId]; return; }
    const c = this.d.chats[chatId] ||= {};
    if (this._privado(c.phone)) { delete this.d.fila[chatId]; return; }

    let cliente = null;
    if (c.grupo) {
      const g = this.d.grupos[chatId] || {};
      if (g.status === 'aguardando') return; // espera sua confirmação; a fila fica guardada
      cliente = this._clienteDoGrupo(chatId, c.nome);
      if (!cliente) { delete this.d.fila[chatId]; return; } // grupo que não é de trabalho: descarta
      c.tipo = 'cliente';
    } else {
      cliente = this._clienteDoContato(c.nome);
      if (cliente) c.tipo = 'cliente';
    }

    if (c.tipo === 'pessoal') { await this._processarPessoal(chatId, c, fila); delete this.d.fila[chatId]; return; }

    // conversa de trabalho (ou ainda não classificada): o Claude analisa
    const abertas = this._abertas(chatId);
    const msgs = fila.map((m, i) => `${i}. [${dataHoraBR(m.ts)}] ${m.fromMe ? 'MANNUEL' : (m.autor || 'contato')}`
      + `${m.gatilho ? ' [GATILHO]' : ''}: ${m.type === 'chat' ? m.text : `[${m.type}] ${m.text}`}`).join('\n');
    const r = await this.ask(PROMPT,
      `Conversa: ${c.grupo ? `grupo de trabalho "${c.nome}" (cliente ${cliente})` : `individual com ${c.nome || c.phone || 'contato'}`}`
      + `${cliente ? ' — é CLIENTE' : ''}\n\nPendências abertas:\n${abertas.map((p) => `- id ${p.id}: ${p.titulo}`).join('\n') || '(nenhuma)'}`
      + `\n\nMensagens novas:\n${msgs}`, 1200);

    if (!c.grupo && !cliente && r.conversa === 'pessoal' && !abertas.some((p) => p.tipo !== 'pessoal')) {
      c.tipo = 'pessoal'; // a partir daqui, o texto desta conversa não vai mais para o Claude
      await this._processarPessoal(chatId, c, fila);
      delete this.d.fila[chatId];
      return;
    }
    if (!c.tipo) c.tipo = 'trabalho';

    for (const e of r.esclarecimentos || []) {
      const p = abertas.find((x) => x.id === Number(e.id));
      if (p && e.pergunta) await this._comentar(p, `💬 Esclarecimento (${dataHoraBR(this.clock())})\nPergunta: ${e.pergunta}\nResposta: ${e.resposta || '(aguardando)'}`);
    }
    for (const e of r.complementos || []) {
      const p = abertas.find((x) => x.id === Number(e.id));
      if (p && e.texto) await this._comentar(p, `➕ ${e.texto}`);
    }
    for (const e of r.resolvidas || []) {
      const p = abertas.find((x) => x.id === Number(e.id));
      if (p) await this._fechar(p, `✅ Resolvida pela sua resposta no WhatsApp${e.como ? `: ${e.como}` : ''}.`);
    }
    for (const n of r.novas || []) {
      const m = fila[Number(n.indice)] || fila.filter((x) => !x.fromMe).pop();
      if (!m || m.fromMe || !n.titulo) continue;
      if (c.grupo && !m.gatilho) continue; // em grupo, só mensagem que te menciona/responde/chama pelo nome
      await this._criar({ chatId, tipo: cliente ? 'cliente' : 'trabalho', cliente, nome: c.nome, autor: c.grupo ? m.autor : '',
        titulo: String(n.titulo).slice(0, 90), desde: m.ts, trecho: m.text.slice(0, 500) });
    }
    delete this.d.fila[chatId];
  }

  /** Conversa pessoal: só "aguardando você", sem assunto. Sua resposta na conversa fecha. */
  async _processarPessoal(chatId, c, fila) {
    for (const m of fila) {
      if (m.fromMe) { c.ultSaida = Math.max(c.ultSaida || 0, m.ts); continue; }
      const t = (m.text || '').trim();
      if (m.type === 'sticker' || (m.type === 'chat' && (SO_CONFIRMACAO.test(t) || SO_EMOJI.test(t)))) continue;
      if (!c.esperandoDesde || (c.ultSaida || 0) >= c.esperandoDesde) c.esperandoDesde = m.ts;
    }
    const aberta = this._abertas(chatId).find((p) => p.tipo === 'pessoal');
    if (aberta && (c.ultSaida || 0) > aberta.desde) {
      await this._fechar(aberta, '✅ Você respondeu.');
      if ((c.esperandoDesde || 0) <= c.ultSaida) c.esperandoDesde = null;
    }
    if (c.esperandoDesde && c.esperandoDesde > (c.ultSaida || 0) && !this._abertas(chatId).some((p) => p.tipo === 'pessoal')) {
      await this._criar({ chatId, tipo: 'pessoal', nome: c.nome || c.phone, desde: c.esperandoDesde });
    }
  }

  // ============================================================ Trello
  _descPessoal(p) {
    const h = Math.max(0, Math.floor((this.clock() - p.desde) / 3600e3));
    return `Aguardando você há ${h} ${h === 1 ? 'hora' : 'horas'}.\nCom: ${p.nome}\nDesde: ${dataHoraBR(p.desde)}\n\n`
      + '(conversa pessoal: o assunto não é registrado)';
  }

  async _criar(p) {
    const item = { id: this.d.next++, status: 'aberta', criadaEm: this.clock(), ...p };
    const quem = p.autor ? `${p.nome} (${p.autor})` : p.nome;
    const nome = p.tipo === 'pessoal' ? `${dataBR(p.desde)} – Aguardando você: ${p.nome}` : `${dataBR(p.desde)} – ${quem}: ${p.titulo}`;
    const prazo = p.tipo === 'cliente' ? `${this.o.atrasoClienteH} horas úteis (cliente)` : `${this.o.atrasoDemaisDias} dia(s) útil(eis)`;
    const desc = p.tipo === 'pessoal' ? this._descPessoal(item)
      : `**Conversa:** ${p.nome}${p.autor ? ` — de ${p.autor}` : ''}\n**Desde:** ${dataHoraBR(p.desde)}\n`
        + `**Tipo:** ${p.tipo === 'cliente' ? `cliente (${p.cliente})` : 'trabalho'}\n**Prazo:** ${prazo}\n\n> ${(p.trecho || '').replace(/\n/g, '\n> ')}\n\n`
        + `(observador nº ${item.id} — ${'`'}*resolvido ${item.id}${'`'} fecha à mão)`;
    const card = await this.trello._req('POST', '/cards', { idList: this.o.listaPendencias, name: nome.slice(0, 250), desc, pos: 'bottom' });
    item.cardId = card.id;
    if (p.tipo === 'pessoal') item.horasDesc = Math.floor((this.clock() - p.desde) / 3600e3);
    delete item.trecho; // o texto fica no Trello, não no arquivo local
    this.d.pend.push(item);
    this.salvar();
    this.log.info(`Observador: nova pendência ${item.id} (${p.tipo}) – ${p.tipo === 'pessoal' ? p.nome : p.titulo}`);
    return item;
  }

  async _comentar(p, texto) {
    if (!p.cardId || p.tipo === 'pessoal') return;
    await this.trello._req('POST', `/cards/${p.cardId}/actions/comments`, { text: texto.slice(0, 16000) });
  }

  /** Lista do mês corrente (nunca a de um mês à frente); cria se não existir. */
  async _listaDoMes() {
    const agora = this.clock();
    const nome = nomeListaMes(agora);
    if (this.listasMes[nome]) return this.listasMes[nome];
    const listas = await this.trello._req('GET', `/boards/${this.o.quadro}/lists`, { fields: 'name,pos', filter: 'open' });
    let l = listas.find((x) => ehListaDoMes(x.name, agora));
    if (!l) {
      // logo abaixo de PENDÊNCIAS WHATSAPP, acima do mês anterior
      const ord = listas.slice().sort((a, b) => a.pos - b.pos);
      const i = ord.findIndex((x) => x.id === this.o.listaPendencias);
      const pos = i >= 0 ? (ord[i + 1] ? (ord[i].pos + ord[i + 1].pos) / 2 : ord[i].pos + 1024) : 'top';
      l = await this.trello._req('POST', '/lists', { name: nome, idBoard: this.o.quadro, pos: String(pos) });
      this.log.info(`Observador: criei a lista ${nome}`);
    }
    this.listasMes[nome] = l.id;
    return l.id;
  }

  async _fechar(p, comentario) {
    if (this.fixos && this.fixos.has(p.cardId)) { p.status = 'fechada'; return; } // cartão fixo: nunca mexe
    if (p.cardId) {
      if (comentario && p.tipo !== 'pessoal') await this._comentar(p, comentario);
      const card = await this.trello._req('GET', `/cards/${p.cardId}`, { fields: 'name,closed' });
      if (/\(fixo\)/i.test(card.name || '')) { p.status = 'fechada'; return; }
      if (p.tipo === 'pessoal') await this.trello._req('PUT', `/cards/${p.cardId}`, { desc: `Respondido em ${dataHoraBR(this.clock())}.\nCom: ${p.nome}\nDesde: ${dataHoraBR(p.desde)}` });
      await this.trello._req('PUT', `/cards/${p.cardId}`, { idList: await this._listaDoMes(), pos: 'top' });
    }
    p.status = 'fechada';
    p.fechadaEm = this.clock();
    this.salvar();
    this.log.info(`Observador: pendência ${p.id} fechada`);
  }

  _limiteH(p) {
    const porDia = Math.max(1, this.o.fim - this.o.inicio);
    return p.tipo === 'cliente' ? this.o.atrasoClienteH : this.o.atrasoDemaisDias * porDia;
  }

  async _atrasos() {
    for (const p of this._abertas()) {
      try {
        if (p.tipo === 'pessoal') {
          const h = Math.floor((this.clock() - p.desde) / 3600e3);
          if (h !== p.horasDesc) { await this.trello._req('PUT', `/cards/${p.cardId}`, { desc: this._descPessoal(p) }); p.horasDesc = h; }
        }
        if (p.atrasado) continue;
        const uteis = horasUteis(p.desde, this.clock(), { inicio: this.o.inicio, fim: this.o.fim, dias: this.o.dias });
        if (uteis < this._limiteH(p)) continue;
        const label = await this.trello._label(this.o.etiqueta, 'red');
        await this.trello._req('POST', `/cards/${p.cardId}/idLabels`, { value: label }).catch((e) => {
          if (!/already/i.test(e.message)) throw e;
        });
        p.atrasado = true;
        this.salvar();
      } catch (e) { this.log.error('Observador: erro marcando atraso', e.message); }
    }
  }

  async _avisar(t) { try { await this.avisar(t); } catch (e) { this.log.error('Observador: aviso falhou', e.message); } }

  // ============================================================ comandos (chat "Você")
  /** Devolve true se o comando é do observador. */
  async comando(text) {
    const raw = (text || '').trim();
    if (!raw.startsWith('*')) return false;
    const t = raw.replace(/^\*+\s*/, '').replace(/\*+$/, '').trim();
    const low = norm(t);
    const m = low.match(/^(pendencias|resolvido|resolvida|privado|observar)\b\s*(.*)$/);
    if (!m) return false;
    if (!this.ligado) {
      await this._avisar('👀 O observador está desligado (OBSERVADOR=nao no config.env). Para ligar: OBSERVADOR=sim e reinicie o agente.');
      return true;
    }
    const [, cmd, resto] = m;
    if (cmd === 'pendencias') { await this._avisar(this._lista()); return true; }
    if (cmd.startsWith('resolvid')) {
      const n = Number((resto.match(/\d+/) || [])[0]);
      const p = this._abertas().find((x) => x.id === n);
      if (!p) { await this._avisar(`Não achei a pendência ${n || ''} aberta. Mande ${C('pendencias')}`); return true; }
      await this._fechar(p, '✅ Marcada como resolvida por você (comando *resolvido).');
      await this._avisar(`✅ Pendência ${n} fechada e movida para ${nomeListaMes(this.clock())}.`);
      return true;
    }
    if (cmd === 'privado') {
      const num = digits(resto);
      if (num.length < 8) { await this._avisar(`Use com o número: ${C('privado 51999998888')}`); return true; }
      const k = num.length <= 11 ? `55${num}` : num;
      if (!this.d.privados.includes(k)) this.d.privados.push(k);
      for (const [id, c] of Object.entries(this.d.chats)) {
        if (c.phone && this._privado(c.phone)) delete this.d.fila[id];
      }
      const abertas = this._abertas().filter((p) => this._privado((this.d.chats[p.chatId] || {}).phone));
      this.salvar();
      await this._avisar(`🔒 ${k} excluído do observador: não registro mais nada dessa conversa.`
        + (abertas.length ? ` Ainda há ${abertas.length} cartão(ões) aberto(s) dele (${abertas.map((p) => p.id).join(', ')}); feche com ${C('resolvido N')}.` : '')
        + ` Para voltar: ${C(`observar ${k}`)}`);
      return true;
    }
    // observar
    const num = digits(resto);
    if (num.length >= 8) {
      const antes = this.d.privados.length;
      this.d.privados = this.d.privados.filter((p) => !(p.endsWith(num) || num.endsWith(p)));
      this.salvar();
      await this._avisar(antes !== this.d.privados.length ? `👀 Voltei a observar ${num}.` : `${num} não estava excluído.`);
      return true;
    }
    const code = Number((resto.match(/^\d+/) || [])[0]);
    if (code) {
      const s = this.d.sugestoes.find((x) => x.code === code);
      const g = s && this.d.grupos[s.chatId];
      if (!g) { await this._avisar(`Não achei a sugestão de grupo ${code}.`); return true; }
      const nao = /\b(nao|n|recusar)\b/.test(resto);
      g.status = nao ? 'recusado' : 'confirmado';
      this.d.sugestoes = this.d.sugestoes.filter((x) => x.code !== code);
      if (nao) delete this.d.fila[s.chatId];
      this.salvar();
      await this._avisar(nao ? `🙈 Grupo "${g.nome}" fica de fora.` : `👀 Grupo "${g.nome}" incluído como cliente "${g.cliente}".`);
      return true;
    }
    const ab = this._abertas();
    await this._avisar(`👀 Observador ligado (só leitura). Pendências abertas: ${ab.length} (${ab.filter((p) => p.atrasado).length} atrasadas). `
      + `Clientes no cartão fixo: ${(this.clientes || []).length}. Contatos excluídos: ${this.d.privados.length}.\n`
      + `${C('pendencias')} lista · ${C('resolvido N')} fecha · ${C('privado 51999998888')} exclui contato · `
      + `${C('observar 51999998888')} volta a observar · ${C('observar N')} / ${C('observar N nao')} confirma grupo parecido`);
    return true;
  }

  _lista() {
    const ab = this._abertas().sort((a, b) => a.desde - b.desde);
    if (!ab.length) return '👀 Nenhuma pendência do WhatsApp aberta. 👌';
    const agora = this.clock();
    return ['*Pendências do WhatsApp:*', ...ab.map((p) => {
      const h = Math.floor((agora - p.desde) / 3600e3);
      const tempo = h < 48 ? `${h} h` : `${Math.floor(h / 24)} dias`;
      const flag = p.atrasado ? ' ⏰ atrasado' : '';
      if (p.tipo === 'pessoal') return `• ${p.id} · aguardando você há ${tempo} — ${p.nome} (desde ${dataHoraBR(p.desde)})${flag}`;
      return `• ${p.id} · ${p.tipo === 'cliente' ? '💼 ' : ''}${p.nome}${p.autor ? ` (${p.autor})` : ''}: ${p.titulo} — há ${tempo}${flag}`;
    }), `Fechar à mão: ${C('resolvido N')}`].join('\n');
  }
}

module.exports = { Observador, horasUteis, nomeListaMes, ehListaDoMes };
