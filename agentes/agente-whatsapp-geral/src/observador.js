// Observador de pendências do WhatsApp (só leitura).
//
// - NUNCA envia mensagem a ninguém: só lê o que chega/sai e fala com você no chat "Você" (avisar).
// - Estado local em dados/observador.json; textos ficam lá só até a próxima checagem.
// - A cada 10 minutos (laço do agente): analisa as mensagens novas, cria/fecha cartões na lista
//   PENDÊNCIAS WHATSAPP do quadro "00. Pessoal", comenta esclarecimentos e marca "atrasado".
// - Conversas pessoais/família: só "aguardando você há X horas", com quem e desde quando (sem assunto).
// - Grupos: só os de trabalho (cartão fixo "CLIENTES – GRUPOS DE TRABALHO (fixo)"), e só mensagem que
//   menciona você, responde a mensagem sua ou pede algo pelo seu nome.
// - Um cartão por pessoa, com as pendências em checklist. Pendência nova entra no cartão aberto dessa pessoa;
//   se o cartão já foi concluído (marcado, movido ou arquivado), abre um cartão novo.
// - Fora do Trello: imóvel vindo de anúncio do Facebook/Instagram e assunto de marketplace (Mercado Livre,
//   Amazon, Shopee e semelhantes).
// - Cartões fixos (com "(fixo)" no nome) nunca são movidos nem fechados.
const { ler, gravar } = require('./arquivo');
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

/** Lojas online: em conversa pessoal o filtro é só este, local (o texto não vai para o Claude). */
const MARKETPLACE = /\b(mercado ?(livre|pago|envios)|amazon|shopee|ali ?express|magalu|magazine luiza|americanas|casas bahia|shein|temu|tiktok shop|hoomy)\b/;
/** Mensagens automáticas que nunca viram pendência (só em conversa individual): contato pelo nome exato, ou texto. */
const CONTATOS_AUTOMATICOS = new Set(['meta business agent']);
const TEXTO_AUTOMATICO = /\bproposta para o seu pedido na hoomy\b/;
const CHECKLIST = 'Pendências';

/**
 * A mensagem chegou por anúncio do Facebook/Instagram? Procura as marcas de origem nos dados crus da mensagem.
 * Os nomes dos campos são internos do WhatsApp e podem mudar; por isso a busca é por padrão, em qualquer nível.
 */
function veioDeAnuncio(dados, nivel = 0) {
  if (!dados || typeof dados !== 'object' || nivel > 4) return false;
  for (const [k, v] of Object.entries(dados)) {
    if (v === null || v === undefined || v === '' || v === false) continue;
    if (/^quoted/i.test(k)) continue; // mensagem citada não diz de onde veio esta conversa
    if (/^ctwa/i.test(k) && (typeof v !== 'object' || Object.keys(v).length)) return true;
    if (/conversionSource$/i.test(k) && /ctwa|fb_?ads|facebook|instagram|(^|_)ads?($|_)/i.test(String(v))) return true;
    if (/^externalAdReply$/i.test(k) && /"sourceType":"ad"|fb\.me|facebook\.com|instagram\.com/i.test(JSON.stringify(v))) return true;
    if (typeof v === 'object' && veioDeAnuncio(v, nivel + 1)) return true;
  }
  return false;
}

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
originou a pendência. Cada pedido diferente é uma pendência separada (vira um item de checklist). Não repita \
pedido que já está nas pendências abertas: cobrança ou detalhe novo do mesmo pedido é "complementos".
3. "resolvidas": ids de pendências abertas que uma mensagem do MANNUEL de fato atendeu (a resposta tem relação \
direta com o pedido e o resolve). Resposta sem relação, ou só "vou ver"/"já te retorno", NÃO resolve.
4. "esclarecimentos": quando o Mannuel pergunta algo sobre uma pendência e a outra pessoa responde (ou o \
contrário), sem resolver: registre {"id", "pergunta", "resposta"} (resuma; se ainda não houve resposta, \
"resposta": "(aguardando)").
5. "complementos": informação nova que a outra pessoa acrescentou a uma pendência já aberta: {"id", "texto"}.
6. "assunto" (da conversa, e também de cada pendência nova):
   - "imovel": interesse em comprar, visitar ou alugar um imóvel (preço, localização, metragem, financiamento). \
Projeto, obra ou serviço de engenharia em um imóvel NÃO é "imovel", é "outro".
   - "marketplace": Mercado Livre, Amazon, Shopee ou loja online semelhante (Magalu, AliExpress, Shein, Temu, \
TikTok Shop, Hoomy...): pedido, entrega, anúncio de produto, venda, devolução, cupom, promoção, atendimento. Cliente que \
só cita uma dessas lojas ao tratar de obra, projeto ou serviço NÃO é "marketplace", é "outro".
   - "outro": todo o resto. Na dúvida, "outro".
   Se as mensagens novas não deixam claro, use o "assunto anterior" informado.
7. "origem_anuncio": true só se o texto mostra que a pessoa chegou por anúncio do Facebook ou Instagram \
(diz que viu o anúncio lá, ou traz o link dele). Senão, false.

Responda APENAS com JSON:
{"conversa": "trabalho | pessoal", "assunto": "imovel | marketplace | outro", "origem_anuncio": false,
 "novas": [{"titulo": "", "indice": 0, "assunto": "imovel | marketplace | outro"}], "resolvidas": [{"id": 0, "como": "1 frase"}],
 "esclarecimentos": [{"id": 0, "pergunta": "", "resposta": ""}], "complementos": [{"id": 0, "texto": ""}]}`;

const ehVoz = (m) => ['ptt', 'audio'].includes(m.type) && Boolean(m.text);

class Observador {
  /**
   * @param trello  instância de TrelloCRM apontada para o quadro "00. Pessoal" (usa _req e _label)
   * @param ask     (system, user, maxTokens) => Promise<objeto JSON>  (Brain._ask)
   * @param avisar  (texto) => Promise  — SÓ o chat "Você" do dono. O observador não tem como falar com terceiros.
   * @param leadImovel (chatId) => boolean — o agente já atende essa conversa como interessado no imóvel anunciado
   */
  constructor({ trello, ask, avisar, arquivo, leadImovel = () => false, log = console, clock = () => Date.now(), opcoes = {} }) {
    Object.assign(this, { trello, ask, avisar, arquivo, leadImovel, log, clock });
    this.o = {
      ligado: config.OBSERVADOR, quadro: config.OBS_BOARD_ID, listaPendencias: config.OBS_LIST_PENDENCIAS, meusNomes: config.OBS_MEU_NOME,
      inicio: config.OBS_HORA_INICIO, fim: config.OBS_HORA_FIM, dias: config.OBS_DIAS_UTEIS,
      atrasoClienteH: config.OBS_ATRASO_CLIENTE_H, atrasoDemaisDias: config.OBS_ATRASO_DEMAIS_DIAS,
      etiqueta: config.OBS_ETIQUETA_ATRASADO, ...opcoes,
    };
    this.d = { next: 1, fila: {}, chats: {}, pend: [], privados: [], grupos: {}, sugestoes: [], cartoes: {} };
    if (arquivo) {
      const { dados, situacao } = ler(arquivo);
      this.situacao = situacao;
      if (dados) this.d = { ...this.d, ...dados };
    }
    if (!this.d.filtroAssunto) {
      // versão antiga: número não salvo classificado como "pessoal" passa uma vez pelo filtro de assunto
      this.d.filtroAssunto = 1;
      for (const c of Object.values(this.d.chats)) if (c.tipo === 'pessoal' && /^\+?[\d\s()-]+$/.test(c.nome || '')) delete c.tipo;
    }
    this.clientes = null;  // [{ nome, apelidos[] }] lidos do cartão fixo
    this.listasMes = {};   // nome -> id
    this.rodando = false;
  }

  get ligado() { return Boolean(this.o.ligado); }

  salvar() {
    if (!this.arquivo) return;
    gravar(this.arquivo, this.d);
  }

  _privado(...numeros) {
    return numeros.map(digits).filter((n) => n.length >= 8).some((n) => this.d.privados.some((p) => n.endsWith(p) || p.endsWith(n)));
  }

  _abertas(chatId) { return this.d.pend.filter((p) => p.status === 'aberta' && (!chatId || p.chatId === chatId)); }

  // ============================================================ entrada (chamado a cada mensagem)
  /**
   * ev: { chatId, isGroup, chatName, fromMe, authorName, authorPhone, phone, text, type, ts, mentionsMe, quotesMe, anuncio }
   * Só guarda localmente; a análise acontece na checagem de 10 em 10 minutos.
   */
  registrar(ev) {
    if (!this.ligado || !ev || !ev.chatId) return;
    if (this._privado(ev.phone, ev.authorPhone)) return;
    if (!ev.isGroup && (CONTATOS_AUTOMATICOS.has(norm(ev.chatName)) || (!ev.fromMe && TEXTO_AUTOMATICO.test(norm(ev.text))))) {
      this.log.info(`Observador: ignorei ${ev.chatName || ev.chatId} (mensagem automática)`);
      return;
    }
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
    fila.push({ fromMe: Boolean(ev.fromMe), text: (ev.text || '').slice(0, ['ptt', 'audio'].includes(ev.type) ? 4000 : 1500), type: ev.type || 'chat', ts,
      autor: ev.fromMe ? 'MANNUEL' : (ev.authorName || ev.chatName || ''),
      autorPhone: ev.isGroup && !ev.fromMe ? digits(ev.authorPhone) : '', gatilho });
    if (fila.length > 60) fila.splice(0, fila.length - 60);
    const c = this.d.chats[ev.chatId] ||= {};
    c.nome = ev.chatName || c.nome || '';
    c.grupo = Boolean(ev.isGroup);
    if (ev.phone) c.phone = digits(ev.phone);
    if (ev.anuncio && !ev.fromMe && !c.anuncio) {
      c.anuncio = true;
      if (c.tipo === 'pessoal') delete c.tipo;
      this.log.info(`Observador: conversa com ${c.nome || ev.chatId} veio de anúncio`);
    }
    this.salvar();
  }

  /**
   * Vale a pena transcrever este áudio? Não, quando o texto não seria guardado nem usado: contato excluído, conversa
   * pessoal, grupo fora do observador ou mensagem de grupo que não é com você.
   */
  querOuvir(ev) {
    if (!this.ligado || this._privado(ev.phone, ev.authorPhone)) return false;
    if (!ev.isGroup) return (this.d.chats[ev.chatId] || {}).tipo !== 'pessoal';
    if (((this.d.grupos[ev.chatId] || {}).status !== 'aguardando') && !this._clienteDoGrupo(ev.chatId, ev.chatName)) return false;
    return ev.fromMe ? Boolean(this._abertas(ev.chatId).length || (this.d.fila[ev.chatId] || []).length)
      : Boolean(ev.mentionsMe || ev.quotesMe);
  }

  _citaMeuNome(text) {
    const t = ` ${norm(text)} `;
    return (this.o.meusNomes || []).some((n) => n && t.includes(` ${norm(n)} `));
  }

  // ============================================================ clientes (cartão fixo)
  async _carregarClientes() {
    const cards = await this.trello._req('GET', `/lists/${this.o.listaPendencias}/cards`, { fields: 'name,desc,dueComplete' });
    this.fixos = new Set(cards.filter((c) => /\(fixo\)/i.test(c.name)).map((c) => c.id));
    this.naLista = new Map(cards.map((c) => [c.id, c]));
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

  /**
   * Traz para cá o que você fez no Trello:
   * - cartão movido, arquivado ou marcado como concluído: encerrado (a próxima pendência abre outro cartão);
   * - item marcado ou apagado no checklist: pendência fechada; item desmarcado: pendência reaberta.
   */
  async _conferirTrello() {
    const ids = new Set([...Object.keys(this.d.cartoes), ...this._abertas().map((p) => p.cardId).filter(Boolean)]);
    for (const id of ids) {
      if (this.fixos.has(id)) continue;
      const card = this.naLista.get(id);
      if (!card || card.dueComplete) {
        try {
          if (card) await this._mover(id);
          this._encerrar(id, card ? 'cartão concluído no Trello' : 'tirada da lista no Trello');
        } catch (e) { this.log.error('Observador: erro encerrando cartão', e.message); }
        continue;
      }
      try { await this._conferirChecklist(id); } catch (e) { this.log.error('Observador: erro conferindo cartão', e.message); }
    }
  }

  /** O cartão deixa de ser acompanhado, com todas as pendências dele. */
  _encerrar(cardId, como) {
    for (const p of this._abertas().filter((x) => x.cardId === cardId)) {
      Object.assign(p, { status: 'fechada', fechadaEm: this.clock(), como });
      const c = this.d.chats[p.chatId];
      if (p.tipo === 'pessoal' && c) c.esperandoDesde = null; // só mensagem nova abre outro cartão
    }
    delete this.d.cartoes[cardId];
    this.salvar();
  }

  async _conferirChecklist(cardId) {
    // cartão do formato antigo (uma pendência por cartão): passa para checklist
    for (const p of this._abertas().filter((x) => x.cardId === cardId && x.tipo !== 'pessoal' && !x.itemId)) await this._converter(p);
    if (!this.d.cartoes[cardId]) return;
    const itens = await this._itens(cardId);
    for (const p of this.d.pend.filter((x) => x.cardId === cardId && x.itemId)) {
      const it = itens.find((x) => x.id === p.itemId);
      const feito = !it || it.state === 'complete';
      if (p.status === 'aberta' && feito) {
        Object.assign(p, { status: 'fechada', fechadaEm: this.clock(), como: it ? 'marcada no Trello' : 'apagada no Trello' });
      } else if (p.status === 'fechada' && !feito) {
        p.status = 'aberta'; delete p.fechadaEm; delete p.como;
      }
    }
    await this._concluirSePronto(cardId, itens);
  }

  async _itens(cardId) {
    const cls = await this.trello._req('GET', `/cards/${cardId}/checklists`, { fields: 'name', checkItem_fields: 'name,state' });
    return (cls || []).flatMap((cl) => cl.checkItems || []);
  }

  /** Tudo marcado (inclusive itens que você acrescentou à mão): o cartão vai para a lista do mês. */
  async _concluirSePronto(cardId, itens) {
    if (this._abertas().some((p) => p.cardId === cardId)) return false;
    const todos = itens || await this._itens(cardId);
    if (!todos.length || todos.some((x) => x.state !== 'complete')) return false;
    await this._mover(cardId);
    delete this.d.cartoes[cardId];
    this.salvar();
    return true;
  }

  /** Move para a lista do mês, se ainda estiver em PENDÊNCIAS WHATSAPP. Cartão fixo nunca é movido. */
  async _mover(cardId) {
    const card = await this.trello._req('GET', `/cards/${cardId}`, { fields: 'name,closed,idList' });
    if (/\(fixo\)/i.test(card.name || '') || card.closed || card.idList !== this.o.listaPendencias) return;
    await this.trello._req('PUT', `/cards/${cardId}`, { idList: await this._listaDoMes(), pos: 'top' });
  }

  async _converter(p) {
    const c = this.d.chats[p.chatId] || {};
    const chave = c.grupo ? `${p.chatId}|${norm(p.autor)}` : (c.phone || p.chatId);
    const antigo = p.cardId;
    const outro = Object.entries(this.d.cartoes).find(([id, k]) => k.chave === chave && id !== antigo);
    p.chave = chave;
    if (outro) { // já há cartão desta pessoa: junta nele e arquiva este (dá para desarquivar no Trello)
      const destino = await this.trello._req('GET', `/cards/${outro[0]}`, { fields: 'shortUrl' });
      await this._novoItem(outro[0], p);
      p.atrasado = false; // a etiqueta é conferida de novo no cartão que ficou
      await this.trello._req('POST', `/cards/${antigo}/actions/comments`, { text: `Pendência reunida no cartão ${destino.shortUrl || outro[0]}` });
      await this.trello._req('PUT', `/cards/${antigo}`, { closed: 'true' });
    } else {
      this.d.cartoes[antigo] = { chave, atrasado: Boolean(p.atrasado) };
      await this._novoItem(antigo, p);
      await this.trello._req('PUT', `/cards/${antigo}`, { name: `${dataBR(p.desde)} – ${p.autor ? `${p.autor} (${p.nome})` : p.nome}`.slice(0, 250) });
    }
    this.salvar();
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

    const lead = !c.grupo && Boolean(this.leadImovel(chatId));
    if (lead) {
      c.anuncio = true; // interessado no imóvel anunciado: não é conversa pessoal
      if (c.tipo === 'pessoal') delete c.tipo;
    }

    if (c.tipo === 'pessoal') { await this._processarPessoal(chatId, c, fila); delete this.d.fila[chatId]; return; }

    // conversa de trabalho (ou ainda não classificada): o Claude analisa
    const abertas = this._abertas(chatId).filter((p) => p.tipo !== 'pessoal');
    const msgs = fila.map((m, i) => `${i}. [${dataHoraBR(m.ts)}] ${m.fromMe ? 'MANNUEL' : (m.autor || 'contato')}`
      + `${m.gatilho ? ' [GATILHO]' : ''}: ${m.type === 'chat' ? m.text : ehVoz(m) ? `[áudio transcrito, pode ter erros] ${m.text}` : `[${m.type}] ${m.text}`}`).join('\n');
    const r = await this.ask(PROMPT,
      `Conversa: ${c.grupo ? `grupo de trabalho "${c.nome}" (cliente ${cliente})` : `individual com ${c.nome || c.phone || 'contato'}`}`
      + `${cliente ? ' — é CLIENTE' : ''}${c.anuncio ? ' — chegou por ANÚNCIO de imóvel ou serviço' : ''}`
      + `${c.assunto ? `\nAssunto anterior: ${c.assunto}` : ''}\n\nPendências abertas:\n${abertas.map((p) => `- id ${p.id}: ${p.titulo}`).join('\n') || '(nenhuma)'}`
      + `\n\nMensagens novas:\n${msgs}`, 2500);
    if (r.origem_anuncio === true && !c.grupo) c.anuncio = true;
    if (['imovel', 'marketplace', 'outro'].includes(r.assunto)) c.assunto = r.assunto;
    const foraDoTrello = (assunto) => assunto === 'marketplace' || (assunto === 'imovel' && Boolean(c.anuncio));
    await this._respondeuPessoal(chatId, c, fila); // cartão "aguardando você" que tenha ficado de antes

    if (foraDoTrello(r.assunto) && !(r.novas || []).some((n) => n.assunto && !foraDoTrello(n.assunto)) && !abertas.length) {
      this.log.info(`Observador: ignorei ${c.nome || chatId} (${r.assunto === 'imovel' ? 'imóvel vindo de anúncio' : 'marketplace'})`);
      c.esperandoDesde = null;
      delete this.d.fila[chatId];
      return;
    }

    if (!c.grupo && !cliente && r.conversa === 'pessoal' && !abertas.length) {
      c.tipo = 'pessoal'; // a partir daqui, o texto desta conversa não vai mais para o Claude
      await this._processarPessoal(chatId, c, fila);
      delete this.d.fila[chatId];
      return;
    }
    if (!c.tipo) c.tipo = 'trabalho';

    // primeiro as novas, depois as resolvidas: o cartão não é concluído se acabou de ganhar um item
    const topicos = [];
    for (const n of r.novas || []) {
      const m = fila[Number(n.indice)] || fila.filter((x) => !x.fromMe).pop();
      if (!m || m.fromMe || !n.titulo) continue;
      if (c.grupo && !m.gatilho) continue; // em grupo, só mensagem que te menciona/responde/chama pelo nome
      if (foraDoTrello(n.assunto || r.assunto)) continue;
      topicos.push({ chatId, tipo: cliente ? 'cliente' : 'trabalho', cliente, nome: c.nome || c.phone || 'contato',
        autor: c.grupo ? m.autor : '', chave: this._chave(chatId, c, m),
        titulo: String(n.titulo).slice(0, 90), desde: m.ts, trecho: m.text.slice(0, 500) });
    }
    for (const chave of new Set(topicos.map((t) => t.chave))) await this._criarTopicos(chave, topicos.filter((t) => t.chave === chave));

    for (const e of r.esclarecimentos || []) {
      const p = abertas.find((x) => x.id === Number(e.id));
      if (p && e.pergunta) await this._comentar(p, `💬 Esclarecimento (${dataHoraBR(this.clock())}) – ${p.titulo}\nPergunta: ${e.pergunta}\nResposta: ${e.resposta || '(aguardando)'}`);
    }
    for (const e of r.complementos || []) {
      const p = abertas.find((x) => x.id === Number(e.id));
      if (p && e.texto) await this._comentar(p, `➕ ${p.titulo}: ${e.texto}`);
    }
    for (const e of r.resolvidas || []) {
      const p = abertas.find((x) => x.id === Number(e.id));
      if (p) await this._fechar(p, `✅ ${p.titulo} – resolvida pela sua resposta no WhatsApp${e.como ? `: ${String(e.como).replace(/\.+$/, '')}` : ''}.`);
    }
    delete this.d.fila[chatId];
  }

  /** Quem é a pessoa: o telefone, igual na conversa individual e no grupo; sem telefone, a conversa (e o autor). */
  _chave(chatId, c, m) {
    if (!c.grupo) return c.phone || chatId;
    return m.autorPhone || `${chatId}|${norm(m.autor)}`;
  }

  /** Conversa pessoal: só "aguardando você", sem assunto. Sua resposta na conversa fecha. */
  async _processarPessoal(chatId, c, fila) {
    for (const m of fila) {
      if (m.fromMe) { c.ultSaida = Math.max(c.ultSaida || 0, m.ts); continue; }
      const t = (m.text || '').trim();
      if (m.type === 'sticker' || (m.type === 'chat' && (SO_CONFIRMACAO.test(t) || SO_EMOJI.test(t)))) continue;
      if (MARKETPLACE.test(norm(t))) continue; // loja online: não entra no Trello
      if (!c.esperandoDesde || (c.ultSaida || 0) >= c.esperandoDesde) c.esperandoDesde = m.ts;
    }
    await this._respondeuPessoal(chatId, c, fila);
    if (c.esperandoDesde && c.esperandoDesde > (c.ultSaida || 0) && !this._abertas(chatId).some((p) => p.tipo === 'pessoal')) {
      await this._criar({ chatId, tipo: 'pessoal', nome: c.nome || c.phone, desde: c.esperandoDesde });
    }
  }

  /** Sua resposta fecha o cartão "aguardando você" da conversa. */
  async _respondeuPessoal(chatId, c, fila) {
    for (const m of fila) if (m.fromMe) c.ultSaida = Math.max(c.ultSaida || 0, m.ts);
    const aberta = this._abertas(chatId).find((p) => p.tipo === 'pessoal');
    if (aberta && (c.ultSaida || 0) > aberta.desde) {
      await this._fechar(aberta, '✅ Você respondeu.');
      if ((c.esperandoDesde || 0) <= c.ultSaida) c.esperandoDesde = null;
    }
  }

  // ============================================================ Trello
  _descPessoal(p) {
    const h = Math.max(0, Math.floor((this.clock() - p.desde) / 3600e3));
    return `Aguardando você há ${h} ${h === 1 ? 'hora' : 'horas'}.\nCom: ${p.nome}\nDesde: ${dataHoraBR(p.desde)}\n\n`
      + '(conversa pessoal: o assunto não é registrado)';
  }

  /** Cartão "aguardando você" (conversa pessoal, sem assunto). */
  async _criar(p) {
    const item = { id: this.d.next++, status: 'aberta', criadaEm: this.clock(), ...p };
    const card = await this.trello._req('POST', '/cards', { idList: this.o.listaPendencias,
      name: `${dataBR(p.desde)} – Aguardando você: ${p.nome}`.slice(0, 250), desc: this._descPessoal(item), pos: 'bottom' });
    item.cardId = card.id;
    item.horasDesc = Math.floor((this.clock() - p.desde) / 3600e3);
    this.d.pend.push(item);
    this.salvar();
    this.log.info(`Observador: nova pendência ${item.id} (pessoal) – ${p.nome}`);
    return item;
  }

  /** Cartão ainda aberto desta pessoa. Confere na hora: você pode ter concluído depois da última checagem. */
  async _cartaoAberto(chave) {
    for (const id of Object.keys(this.d.cartoes).filter((x) => this.d.cartoes[x].chave === chave)) {
      const card = await this.trello._req('GET', `/cards/${id}`, { fields: 'name,closed,idList,dueComplete' })
        .catch((e) => { if (/: 404 /.test(e.message)) return null; throw e; });
      if (card && !card.closed && !card.dueComplete && card.idList === this.o.listaPendencias) return id;
      this._encerrar(id, 'cartão concluído no Trello');
      if (card && card.dueComplete) await this._mover(id);
    }
    return null;
  }

  /** Põe as pendências da mesma pessoa num cartão só: usa o que está aberto ou cria um. */
  async _criarTopicos(chave, topicos) {
    let cardId = await this._cartaoAberto(chave);
    const abertas = new Set(this._abertas().filter((p) => cardId && p.cardId === cardId).map((p) => norm(p.titulo)));
    const novos = topicos.filter((t) => !abertas.has(norm(t.titulo)) && abertas.add(norm(t.titulo)));
    if (!novos.length) return;
    if (!cardId) {
      const p = novos[0];
      const desde = Math.min(...novos.map((t) => t.desde));
      const prazo = p.tipo === 'cliente' ? `${this.o.atrasoClienteH} horas úteis (cliente)` : `${this.o.atrasoDemaisDias} dia(s) útil(eis)`;
      const card = await this.trello._req('POST', '/cards', { idList: this.o.listaPendencias, pos: 'bottom',
        name: `${dataBR(desde)} – ${p.autor ? `${p.autor} (${p.nome})` : p.nome}`.slice(0, 250),
        desc: `**Conversa:** ${p.nome}${p.autor ? ` — de ${p.autor}` : ''}\n**Tipo:** ${p.tipo === 'cliente' ? `cliente (${p.cliente})` : 'trabalho'}\n`
          + `**Prazo:** ${prazo}\n\nMarque o item no checklist quando resolver, ou use ${'`'}*resolvido N${'`'} com o número do item. `
          + 'Com todos os itens marcados, o cartão vai para a lista do mês.' });
      cardId = card.id;
      this.d.cartoes[cardId] = { chave };
      this.salvar();
    }
    const trechos = [];
    for (const t of novos) {
      const { trecho, ...resto } = t; // o texto fica no Trello, não no arquivo local
      const p = { id: this.d.next++, status: 'aberta', criadaEm: this.clock(), ...resto };
      await this._novoItem(cardId, p);
      this.d.pend.push(p);
      this.salvar();
      if (trecho) trechos.push(`📩 nº ${p.id} – ${p.titulo} (${dataHoraBR(p.desde)})\n> ${trecho.replace(/\n/g, '\n> ')}`);
      this.log.info(`Observador: nova pendência ${p.id} (${p.tipo}) – ${p.titulo}`);
    }
    if (trechos.length) {
      await this._comentar({ cardId }, trechos.join('\n\n')).catch((e) => this.log.error('Observador: comentário falhou', e.message));
    }
  }

  /** Acrescenta a pendência ao checklist do cartão. */
  async _novoItem(cardId, p) {
    const k = this.d.cartoes[cardId];
    if (k.checklistId) {
      const cls = await this.trello._req('GET', `/cards/${cardId}/checklists`, { fields: 'name', checkItem_fields: 'name,state' });
      if (!(cls || []).some((x) => x.id === k.checklistId)) k.checklistId = null; // você apagou o checklist
    }
    if (!k.checklistId) {
      k.checklistId = (await this.trello._req('POST', '/checklists', { idCard: cardId, name: CHECKLIST })).id;
      this.salvar();
    }
    const onde = p.autor ? `[${p.nome}] ` : '';
    const it = await this.trello._req('POST', `/checklists/${k.checklistId}/checkItems`,
      { name: `${onde}${p.titulo} (${dataBR(p.desde).slice(0, 5)}, nº ${p.id})`, pos: 'bottom' });
    p.cardId = cardId;
    p.itemId = it.id;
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
      if (p.itemId) { // item do checklist; o cartão só sai da lista quando todos estiverem marcados
        await this.trello._req('PUT', `/cards/${p.cardId}/checkItem/${p.itemId}`, { state: 'complete' });
        p.status = 'fechada';
        p.fechadaEm = this.clock();
        this.salvar();
        if (comentario) await this._comentar(p, comentario).catch((e) => this.log.error('Observador: comentário falhou', e.message));
        const concluido = await this._concluirSePronto(p.cardId);
        this.log.info(`Observador: pendência ${p.id} fechada`);
        return concluido;
      }
      if (comentario && p.tipo !== 'pessoal') await this._comentar(p, comentario);
      const card = await this.trello._req('GET', `/cards/${p.cardId}`, { fields: 'name,closed' });
      if (/\(fixo\)/i.test(card.name || '')) { p.status = 'fechada'; return; }
      if (p.tipo === 'pessoal') await this.trello._req('PUT', `/cards/${p.cardId}`, { desc: `Respondido em ${dataHoraBR(this.clock())}.\nCom: ${p.nome}\nDesde: ${dataHoraBR(p.desde)}` });
      await this.trello._req('PUT', `/cards/${p.cardId}`, { idList: await this._listaDoMes(), pos: 'top' });
    }
    const c = this.d.chats[p.chatId];
    if (p.tipo === 'pessoal' && c) c.esperandoDesde = null; // resolvida à mão: só mensagem nova abre outro cartão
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
        const k = this.d.cartoes[p.cardId];
        if (!k || !k.atrasado) {
          const label = await this.trello._label(this.o.etiqueta, 'red');
          await this.trello._req('POST', `/cards/${p.cardId}/idLabels`, { value: label }).catch((e) => {
            if (!/already/i.test(e.message)) throw e;
          });
          if (k) k.atrasado = true;
        }
        p.atrasado = true;
        this.salvar();
      } catch (e) { this.log.error('Observador: erro marcando atraso', e.message); }
    }
    // resolvidos os itens atrasados, a etiqueta sai
    for (const [id, k] of Object.entries(this.d.cartoes)) {
      if (!k.atrasado || this._abertas().some((p) => p.cardId === id && p.atrasado)) continue;
      try {
        await this.trello._req('DELETE', `/cards/${id}/idLabels/${await this.trello._label(this.o.etiqueta, 'red')}`);
      } catch (e) { this.log.error('Observador: erro tirando etiqueta', e.message); }
      k.atrasado = false;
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
      const concluido = await this._fechar(p, `✅ ${p.titulo || 'Pendência'} – marcada como resolvida por você (comando *resolvido).`);
      const restam = this._abertas().filter((x) => x.cardId === p.cardId).length;
      await this._avisar(concluido === false
        ? `✅ Pendência ${n} marcada no checklist.${restam ? ` Ainda ${restam === 1 ? 'falta 1' : `faltam ${restam}`} no cartão de ${p.nome}.` : ''}`
        : `✅ Pendência ${n} fechada e cartão movido para ${nomeListaMes(this.clock())}.`);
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

module.exports = { Observador, veioDeAnuncio, horasUteis, nomeListaMes, ehListaDoMes };
