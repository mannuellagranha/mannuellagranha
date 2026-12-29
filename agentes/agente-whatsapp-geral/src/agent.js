// Lógica do agente, independente do WhatsApp:
// mensagem → triagem (imóvel / MML Engenharia / MML Solar / outro) → CRM certo no Trello →
// sugestão do Claude → aprovação do Mannuel → envio → aprendizado
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const config = require('./config');
const { MARCA, temDadosDoLead } = require('./privacidade');
const { Pedidos } = require('./pedidos');

const ETAPAS = { novo: 'Novo lead', conversa: 'Em conversa', qualificado: 'Qualificado', visita: 'Visita', proposta: 'Proposta',
  fechado: 'Fechado', perdido: 'Perdido' };
const PERFIL_VALIDADE = 6 * 3600e3; // foto e nome do WhatsApp são buscados de novo depois de 6 h

// Comandos começam com * (ex.: *ok 15). Na mensagem, aparecem em monoespaçado para o * ficar visível.
const C = (x) => '```*' + x + '```';

const HELP = [
  'Comandos (sempre começando com *):',
  `• ${C('ok 15')} → aprova e envia a sugestão 15 (${C('ok')} sozinho = a mais recente)`,
  `• ${C('15 seu texto')} → envia a SUA versão para o lead (eu aprendo com ela)`,
  `• ${C('16 resposta')} → responde à minha dúvida 16; guardo na ficha e refaço a sugestão`,
  `• ${C('não 15')} → descarta a sugestão 15`,
  `• ${C('forçar 15')} → envia mesmo passando do limite de mensagens sem resposta no dia`,
  `• ${C('assumir 15 imovel')} → assume o lead do aviso 15 e inclui no CRM do imóvel (ou ${C('assumir 15 mml')} / ${C('assumir 15 solar')})`,
  `• ${C('assumir 51999998888 mml')} ou ${C('assumir Nome mml')} → assume qualquer conversa pelo número ou nome`,
  `• ${C('pausar 51999998888')} → você atende; eu só registro no Trello · ${C('retomar 51999998888')} volta`,
  `• ${C('info imovel: texto')} / ${C('info mml: texto')} → acrescenta informação à ficha`,
  `• ${C('aprender imovel: texto')} / ${C('aprender mml: texto')} → orientação de atendimento`,
  `• ${C('fotos 15')} → envia as fotos do Trello para o lead do aviso 15`,
  `• ${C('simular 3000 01/01/1990')} (ou ${C('simular 3000 35')} com a idade) → simula na CAIXA e mostra o resultado só para você`,
  `• ${C('pendentes')} → lista o que está aguardando você`,
  `• ${C('status')} → mostra quanto eu já aprendi e se estou respondendo sozinho`,
  `• ${C('autonomia imovel nao')} (sempre pede aprovação) / ${C('autonomia imovel conhecidas')} (responde sozinho o que sabe) → muda a autonomia de um negócio`,
  'Observador de pendências (quando OBSERVADOR=sim no config.env):',
  `• ${C('pendencias')} → lista as pendências do WhatsApp em aberto · ${C('resolvido 7')} → fecha a pendência 7`,
  `• ${C('privado 51999998888')} → exclui esse contato do observador · ${C('observar 51999998888')} → volta a observar`,
  `• ${C('observar')} → situação do observador · ${C('observar 12')} / ${C('observar 12 nao')} → confirma ou recusa grupo parecido com cliente`,
  'Mensagens sem * no início são ignoradas (pode usar este chat para anotações).',
].join('\n');

const KIND = { audio: 'um áudio', ptt: 'um áudio', image: 'uma imagem', video: 'um vídeo', document: 'um documento',
  sticker: 'uma figurinha', location: 'uma localização', vcard: 'um contato' };

const ROTA_POR_CATEGORIA = {
  imovel: { negocio: 'imovel', frente: null },
  mml_engenharia: { negocio: 'mml', frente: 'engenharia' },
  mml_solar: { negocio: 'mml', frente: 'solar' },
};

function rotaDoTexto(s) {
  const t = (s || '').toLowerCase();
  if (/im[oó]vel|casa|apto/.test(t)) return ROTA_POR_CATEGORIA.imovel;
  if (/solar/.test(t)) return ROTA_POR_CATEGORIA.mml_solar;
  if (/mml|eng/.test(t)) return ROTA_POR_CATEGORIA.mml_engenharia;
  return null;
}

const spParts = (ts) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false, weekday: 'short' })
  .formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
const diaSP = (ts) => { const p = spParts(ts); return `${p.year}-${p.month}-${p.day}`; };
const WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

const quando = (ts) => new Date(ts).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit',
  hour: '2-digit', minute: '2-digit' });
const now = () => quando(Date.now());
const isText = (k) => k === 'chat' || k === 'text';
// avisos automáticos do WhatsApp que versões antigas gravaram no Trello: não entram no histórico enviado ao Claude
const RUIDO = /\[(?:enviou )?(?:notification_template|automated_greeting_message|protocol|e2e_notification|ciphertext)[^\]]*\]/;
const limpar = (linhas) => linhas.filter((l) => !RUIDO.test(l));

/** Semelhança 0..1 entre dois textos (palavras em comum). Ajuste de vírgula ou emoji conta como aprovação. */
function semelhanca(a, b) {
  const tok = (x) => (x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  const ta = tok(a); const tb = tok(b);
  if (!ta.length && !tb.length) return 1;
  const cont = new Map();
  for (const w of ta) cont.set(w, (cont.get(w) || 0) + 1);
  let comum = 0;
  for (const w of tb) if (cont.get(w) > 0) { comum++; cont.set(w, cont.get(w) - 1); }
  return (2 * comum) / (ta.length + tb.length);
}

// Texto pronto do botão do anúncio do imóvel ("Olá, vi seu anúncio de apartamento…"). Corretor que cita o anúncio não conta.
const pareceAnuncio = (msgs) => msgs.some((m) => /\bvi (?:o |o seu |seu )?an[úu]ncio d[eoa] (?:seu )?(?:apartamento|apto|ap\b|im[óo]vel)/i.test(m))
  && !msgs.some((m) => /corretor|imobili[áa]ria|parceria/i.test(m));

const TENTAR_EM = [1, 2, 5, 15, 30]; // minutos até tentar de novo uma mensagem que não consegui tratar
const DESISTIR_EM = 24 * 3600e3;
const SOZINHO_ATE = 15 * 60e3; // resposta preparada com mais atraso que isto espera a sua aprovação

class Agent {
  /**
   * @param wa    { sendToLead(chatId, text), notifyOwner(text) }
   * @param crms  { imovel: TrelloCRM, mml: TrelloCRM }
   */
  constructor({ wa, crms, brain, store, log = console }) {
    Object.assign(this, { wa, crms, brain, store, log });
    this.store.data.fila ||= [];       // mensagens recebidas ainda não tratadas: ficam no disco até ir para o Trello e ter sugestão
    this.store.data.notas ||= [];      // comentários que o Trello não aceitou na hora: { negocio, cardId, texto, ts }
    for (const e of this.store.data.fila) Object.assign(e, { reinicio: true, proxima: 0 });
    this.timersFila = new Map();       // conversa -> espera do AGRUPAR_S
    this.emCurso = new Set();          // entradas da fila sendo tratadas agora
    this.fluxo = new Map();            // conversa -> Promise: uma leva de mensagens por vez
    this.envios = new Map();           // conversa -> Promise: um envio por vez
    this.enviando = new Set();         // sugestões na vez de enviar
    this.chegadas = new Map();         // conversa -> quantas mensagens do lead chegaram desde que ligou
    this.manuais = new Map();          // conversa -> quantas vezes você respondeu direto desde que ligou
    this.store.data.route ||= {};
    this.store.data.ignored ||= [];
    this.store.data.paused ||= [];
    this.store.data.conv ||= {};
    this.store.data.stats ||= {};      // negócio -> [{ ts, r: 'aprovada'|'editada'|'descartada'|'manual'|'vetada' }]
    this.store.data.autonomia ||= {};  // negócio -> 'nao'|'gradual'|'sim' (sobrepõe o config.env)
    this.timers = new Map();
    this.store.data.manual ||= {};     // cartão -> { etapa?, qualidade? } fixados por você no painel
    this.store.data.autoConv ||= {};   // conversa -> true (agente responde sozinho) | false (sempre pedir aprovação)
    this.atividade = [];               // últimas ações, mostradas no painel
    this.painelRemoto = null;          // endereço para abrir no celular (Tailscale), quando configurado
    this.observador = null;            // observador de pendências, mostrado no painel
    this.store.data.pausaGeral ||= false; // true: nenhuma resposta sai sozinha; o monitoramento continua
    this.painel = null;                // endereço do painel local, quando ligado
    this.store.data.chatOfKey ||= {};  // telefone -> id da conversa (o WhatsApp usa dois ids para a mesma pessoa)
    this.store.data.confirmadas ||= {}; // conversa -> quando você confirmou a classificação no painel (sai da tela inicial)
    this.perfis = new Map();           // conversa -> { nome, foto, ts }: nome e foto do WhatsApp, mostrados no painel
    this.filaPerfis = Promise.resolve(); // busca um perfil de cada vez, para não sobrecarregar o WhatsApp Web
    this.fotosDir = path.join(config.DATA_DIR, 'fotos');
    this.baixar = (url) => fetch(url, { signal: AbortSignal.timeout(15e3) }); // substituível nos testes
    this.recentes = new Map();         // telefone|texto -> horário (evita processar a mesma mensagem duas vezes)
    for (const d of this.store.openItems()) { // sugestões vazias criadas por avisos automáticos do WhatsApp
      if (d.kind === 'draft' && !d.payload.resposta && RUIDO.test(d.payload.leadMsg || '')) this.store.close(d.code, 'expired');
      else if (d.payload.auto) d.payload.auto = false; // reiniciou durante a espera: você pode ter respondido nesse meio-tempo, então aprova
    }
    this.store.data.lembretes ||= [];  // { ts, texto }: avisos que você pediu no painel
    this.pedidos = new Pedidos(this);
    this.clock = () => Date.now(); // substituível nos testes
    this.store.now = () => this.clock(); // sugestões datadas pelo mesmo relógio do follow-up
  }

  /**
   * Aviso de rotina (sugestão, envio feito, aprendizado). Com o painel ligado, fica só no painel; o WhatsApp
   * recebe no máximo um lembrete a cada 30 min quando há respostas aguardando aprovação.
   */
  async _info(text, aguardaAprovacao = false) {
    this.atividade.unshift({ ts: Date.now(), text });
    if (this.atividade.length > 80) this.atividade.length = 80;
    if (!this.painel) return this.wa.notifyOwner(text);
    if (!aguardaAprovacao || Date.now() - (this.ultLembrete || 0) < 30 * 60e3) return undefined;
    this.ultLembrete = Date.now();
    const n = this.store.openItems().filter((i) => i.kind !== 'ignored').length;
    return this.wa.notifyOwner(`🔔 ${n} resposta(s) aguardando você no painel: ${this.painelRemoto || this.painel}`);
  }

  /** Estado mostrado no painel. */
  painelEstado() {
    const pend = this.store.openItems().filter((i) => i.kind === 'draft' || i.kind === 'question').map((i) => ({
      code: i.code, kind: i.kind, tag: i.negocio ? this._tag(i) : '', nome: i.payload.cardName || i.payload.leadName || i.key,
      telefone: i.key || '', nomeWa: this._perfil(i.chatId).nome || '', foto: this._perfil(i.chatId).foto || '',
      leadMsg: (i.payload.leadMsg || '').replace(/📩 Lead \([^)]*\): /g, ''), resposta: i.payload.resposta || '',
      pergunta: i.payload.pergunta || '', followup: i.payload.followup || 0, fotos: Boolean(i.payload.fotos),
      auto: Boolean(i.payload.auto), envioEm: i.payload.envioEm || 0, ts: i.ts, chatId: i.chatId, cardId: i.cardId || '', k: i.negocio || '' }));
    // tela inicial: só as conversas cuja classificação você ainda não confirmou; as confirmadas ficam no Funil
    const rotas = Object.entries(this.store.data.route).filter(([, r]) => r.key);
    const adiada = (chatId) => Boolean((this.store.data.conv[chatId] || {}).adiadoAte); // adiadas só aparecem no Funil
    const conversas = rotas.filter(([chatId]) => !this.store.data.confirmadas[chatId] && !adiada(chatId)).map(([chatId, r]) => {
      const c = this.store.data.conv[chatId] || {};
      const a = this.store.data.autoConv[chatId];
      const palpite = c.palpite || {};
      const perfil = this._perfil(chatId);
      return { chatId, nome: r.name || r.key, telefone: r.key, tag: this._tag(r), nomeWa: perfil.nome || '', foto: perfil.foto || '',
        negocio: this._negocioDaRota(r), etapa: palpite.etapa || '', etapaNome: ETAPAS[palpite.etapa] || '',
        qualidade: palpite.qualidade || '',
        modo: this.store.data.paused.includes(chatId) ? 'pausada' : a === true ? 'auto' : a === false ? 'aprovar' : 'padrao',
        ultima: Math.max(c.lastIn || 0, c.lastOut || 0), leadPorUltimo: (c.lastIn || 0) > (c.lastOut || 0),
        followups: c.followups || 0, encerrado: Boolean(c.encerrado), visita: c.visita || '' };
    }).sort((x, y) => y.ultima - x.ultima);
    const negocios = Object.entries(config.NEGOCIOS).map(([k, n]) => ({ k, nome: `${n.emoji} ${n.nome}`, modo: this._modo(k) }));
    return { pend, conversas, classificadas: rotas.filter(([id]) => this.store.data.confirmadas[id]).length,
      adiadas: rotas.filter(([id]) => adiada(id)).length, pausaGeral: this.store.data.pausaGeral, negocios, atividade: this.atividade.slice(0, 40),
      maxFollowup: config.FOLLOWUP_MAX_DIAS, pedidos: this.pedidos.estado() };
  }

  /** Visão do funil: todas as conversas agrupadas pela etapa em que o cartão está no Trello. */
  async painelFunil() {
    const negocios = [];
    for (const [k, n] of Object.entries(config.NEGOCIOS)) {
      const crm = this.crms[k];
      const cards = crm.quadro ? await crm.quadro() : [];
      negocios.push({ k, nome: `${n.emoji} ${n.nome}`, etapas: Object.keys(n.lists).map((e) => ({ k: e, nome: ETAPAS[e] || e })),
        cards: cards.map((c) => {
          const telefone = ((c.nome.split('–').pop() || '').match(/\d{8,}/) || [''])[0];
          const chatId = this.store.data.chatOfKey[telefone] || '';
          const conv = this.store.data.conv[chatId] || {};
          const a = this.store.data.autoConv[chatId];
          const fixo = this.store.data.manual[c.cardId] || {};
          const perfil = chatId ? this._perfil(chatId) : {};
          return { ...c, nome: c.nome.split('–')[0].trim(), telefone, chatId, nomeWa: perfil.nome || '', foto: perfil.foto || '', negocio: k === 'mml' && c.frente === 'solar' ? 'solar' : k,
            modo: !chatId ? '' : this.store.data.paused.includes(chatId) ? 'pausada' : a === true ? 'auto' : a === false ? 'aprovar' : 'padrao',
            etapaFixa: Boolean(fixo.etapa), qualidadeFixa: Boolean(fixo.qualidade), visita: conv.visita || '',
            followups: conv.followups || 0, encerrado: Boolean(conv.encerrado), adiadoAte: conv.adiadoAte || 0 };
        }) });
    }
    const ignoradas = this.store.openItems().filter((i) => i.kind === 'ignored').slice(-30).reverse().map((i) => ({
      code: i.code, nome: i.payload.name || i.key, telefone: i.key, ts: i.ts,
      msg: (i.payload.msgs || []).join(' ').replace(/📩 Lead \([^)]*\): /g, '').slice(0, 200) }));
    return { negocios, ignoradas };
  }

  /** Deixa de tratar a conversa como lead: fecha pendências, tira das retomadas e passa a ignorar. */
  _naoELead(chatId) {
    for (const i of this.store.openFor(chatId)) { clearTimeout(this.timers.get(i.code)); this.store.close(i.code, 'dismissed'); }
    this.store.data.fila = this.store.data.fila.filter((e) => e.chatId !== chatId);
    delete this.store.data.route[chatId];
    delete this.store.data.conv[chatId];
    delete this.store.data.autoConv[chatId];
    delete this.store.data.confirmadas[chatId];
    this.store.data.paused = this.store.data.paused.filter((x) => x !== chatId);
    if (!this.store.data.ignored.includes(chatId)) this.store.data.ignored.push(chatId);
    this.store.save();
  }

  /** Reclassificação feita por você no painel: etapa, qualidade e/ou negócio do lead. */
  async _reclassificar(d) {
    const crm = this.crms[d.k];
    if (!crm) return { ok: false, erro: 'Negócio inválido.' };
    const card = (await crm.quadro(true)).find((c) => c.cardId === d.cardId);
    if (!card) return { ok: false, erro: 'Não achei o cartão no Trello.' };
    const telefone = ((card.nome.split('–').pop() || '').match(/\d{8,}/) || [''])[0];
    const nome = card.nome.split('–')[0].trim();
    let chatId = this.store.data.chatOfKey[telefone] || '';
    const fixo = (this.store.data.manual[card.cardId] ||= {});
    const feito = [];

    if (d.qualidade !== undefined) {
      if (['A', 'B', 'C', 'D'].includes(d.qualidade)) { fixo.qualidade = d.qualidade; await crm.setQuality(card.cardId, d.qualidade); feito.push(`qualidade ${d.qualidade}`); }
      else { delete fixo.qualidade; feito.push('qualidade automática'); }
    }
    if (d.etapa !== undefined) {
      if (config.NEGOCIOS[d.k].lists[d.etapa]) {
        fixo.etapa = d.etapa; await crm.move(card.cardId, d.etapa); feito.push(`etapa ${d.etapa}`);
        const conv = chatId && this.store.data.conv[chatId];
        if (conv) { // Perdido/Fechado param as retomadas; voltar ao funil religa
          conv.encerrado = ['perdido', 'fechado'].includes(d.etapa);
          if (!conv.encerrado) conv.followups = 0; else conv.adiadoAte = 0;
          if (conv.encerrado) for (const i of this.store.openFor(chatId, 'draft')) this.store.close(i.code, 'expired');
        }
      } else { delete fixo.etapa; feito.push('etapa automática'); }
    }
    this.store.save();
    if (chatId) { this.store.data.confirmadas[chatId] = this.clock(); this.store.save(); } // classificada por você: sai da tela inicial
    if (feito.length) await crm.comment(card.cardId, `🏷️ Reclassificado pelo Mannuel no painel (${now()}): ${feito.join(', ')}`);

    const atual = d.k === 'mml' && card.frente === 'solar' ? 'solar' : d.k;
    if (d.negocio === 'nao') { // "Não é lead": arquiva o cartão e o agente para de atender essa conversa
      await crm.comment(card.cardId, `🚫 Marcado como "não é lead" pelo Mannuel (${now()}).`);
      await crm.arquivar(card.cardId);
      delete this.store.data.manual[card.cardId];
      if (chatId) this._naoELead(chatId); else this.store.save();
      for (const c of Object.values(this.crms)) if (c.quadro) c.qCache = null;
      return { ok: true };
    }
    if (d.negocio && d.negocio !== atual) {
      const rota = rotaDoTexto(d.negocio);
      if (!rota) return { ok: false, erro: 'Negócio inválido.' };
      if (!chatId) {
        const achados = this.wa.findChats ? await this.wa.findChats(telefone).catch(() => []) : [];
        if (achados.length !== 1) return { ok: false, erro: 'Não achei essa conversa no WhatsApp para mudar de negócio.' };
        chatId = this._canon(achados[0].chatId, telefone);
      }
      for (const i of this.store.openFor(chatId)) if (i.kind !== 'ignored') this.store.close(i.code, 'superseded');
      if (rota.negocio === d.k) { // só troca Engenharia <-> Solar: mesma etiqueta de quadro
        this.store.data.route[chatId] = { ...(this.store.data.route[chatId] || {}), ...rota, key: telefone, name: nome };
        this.store.save();
        if (crm.setFrente) await crm.setFrente(card.cardId, rota.frente);
        await crm.comment(card.cardId, `🏷️ Frente alterada para ${this._tag(rota)} pelo Mannuel (${now()}).`);
      } else {
        delete this.store.data.manual[card.cardId];
        await crm.comment(card.cardId, `↪️ Movido para o CRM ${this._tag(rota)} pelo Mannuel (${now()}).`);
        await crm.arquivar(card.cardId);
        await this._assumirConversa({ chatId, key: telefone, name: nome }, rota);
      }
    }
    for (const c of Object.values(this.crms)) if (c.quadro) c.qCache = null;
    return { ok: true };
  }

  /** Ações vindas do painel. Devolve { ok, erro? }. */
  async painelAcao(acao, d = {}) {
    if (acao === 'reclassificar') return this._reclassificar(d);
    if (acao === 'pedido') return this.pedidos.novo(d.texto);
    if (acao === 'pedido-confirmar') return this.pedidos.confirmar(Number(d.id), d.itens);
    if (acao === 'pedido-cancelar') return this.pedidos.cancelar(Number(d.id));
    if (acao === 'pausa-geral') return this._pausaGeral(d.ligar === true);
    if (acao === 'adiar') return this._adiar(d.chatId, Number(d.ate) || 0);
    if (acao === 'resolver-pendencia') return this._resolverPendencia(Number(d.id));
    if (acao === 'confirmar') return this._confirmar(d);
    if (acao === 'confirmar-todas') { // confirma todas as conversas da tela inicial com a classificação provável
      let n = 0;
      for (const [chatId, r] of Object.entries(this.store.data.route)) {
        if ((this.store.data.conv[chatId] || {}).adiadoAte) continue; // não está na lista que você viu
        if (r.key && !this.store.data.confirmadas[chatId]) { this.store.data.confirmadas[chatId] = this.clock(); n++; }
      }
      this.store.save();
      return { ok: true, n };
    }
    if (acao === 'assumir') { // botão "Assumir um lead": número ou nome + negócio
      const rota = rotaDoTexto(d.negocio);
      const q = String(d.query || '').trim();
      if (!rota || !q) return { ok: false, erro: 'Informe o número ou o nome e escolha o negócio.' };
      const achados = await this.wa.findChats(q);
      if (!achados.length) return { ok: false, erro: 'Não achei essa conversa no WhatsApp. Tente o número com DDD.' };
      if (achados.length > 1) return { ok: false, erro: 'Achei mais de uma conversa. Escolha:', opcoes: achados.map((c) => ({ nome: c.name, telefone: c.key })) };
      await this._assumirConversa(achados[0], rota);
      for (const c of Object.values(this.crms)) if (c.quadro) c.qCache = null;
      return { ok: true, nome: achados[0].name };
    }
    if (acao === 'assumir-ignorada') {
      const it = this.store.get(Number(d.code));
      if (!it || it.kind !== 'ignored' || !rotaDoTexto(d.negocio)) return { ok: false, erro: 'Essa conversa não está mais na lista.' };
      await this._assumirCodigo(it.code, d.negocio);
      for (const c of Object.values(this.crms)) if (c.quadro) c.qCache = null;
      return { ok: true };
    }
    if (acao === 'dispensar-ignorada') {
      const it = this.store.get(Number(d.code));
      if (it && it.kind === 'ignored') this.store.close(it.code, 'dismissed');
      return { ok: true };
    }
    const item = d.code ? this.store.get(Number(d.code)) : null;
    if (['aprovar', 'descartar', 'responder'].includes(acao) && !item) return { ok: false, erro: 'Esse item não está mais em aberto.' };
    if (acao === 'aprovar') {
      const texto = String(d.texto || '').trim() || item.payload.resposta;
      if (!texto) return { ok: false, erro: 'Escreva a resposta antes de enviar.' };
      if (!d.forcar && this._semRespostaHoje(item.chatId) >= config.MAX_SEM_RESPOSTA_DIA) return { ok: false, limite: true, erro: 'Este lead já tem 2 mensagens sem resposta hoje.' };
      await this._sendToLead(item, texto, texto !== item.payload.resposta, false, true);
      return this.store.get(item.code) ? { ok: false, erro: 'Não consegui enviar. Veja o registro de atividade.' } : { ok: true };
    }
    if (acao === 'descartar') { await this.onOwnerCommand(`*não ${item.code}`); return { ok: true }; }
    if (acao === 'responder') {
      if (!String(d.texto || '').trim()) return { ok: false, erro: 'Escreva a resposta.' };
      await this._answerQuestion(item, String(d.texto).trim());
      return { ok: true };
    }
    if (acao === 'aprovar-todas') {
      let n = 0;
      for (const i of this.store.openItems().filter((x) => x.kind === 'draft' && x.payload.resposta)) {
        if (this._semRespostaHoje(i.chatId) >= config.MAX_SEM_RESPOSTA_DIA) continue;
        await this._sendToLead(i, i.payload.resposta, false, false, true); n++;
      }
      return { ok: true, n };
    }
    if (acao === 'conversa') {
      const { chatId, modo } = d;
      if (!this.store.data.route[chatId]) return { ok: false, erro: 'Conversa não encontrada.' };
      this.store.data.paused = this.store.data.paused.filter((x) => x !== chatId);
      delete this.store.data.autoConv[chatId];
      if (modo === 'auto') this.store.data.autoConv[chatId] = true;
      if (modo === 'aprovar') this.store.data.autoConv[chatId] = false;
      if (modo === 'pausada') this.store.data.paused.push(chatId);
      this.store.save();
      if (modo === 'auto') { // libera o que já estava esperando aprovação nessa conversa
        for (const i of this.store.openFor(chatId, 'draft').filter((x) => x.payload.resposta && !this.store.openFor(chatId, 'question').length)) {
          if (this._semRespostaHoje(chatId) < config.MAX_SEM_RESPOSTA_DIA) await this._sendToLead(i, i.payload.resposta, false, true);
        }
      }
      return { ok: true };
    }
    if (acao === 'negocio') {
      if (!config.NEGOCIOS[d.k] || !['nao', 'conhecidas', 'sim'].includes(d.modo)) return { ok: false, erro: 'Opção inválida.' };
      this.store.data.autonomia[d.k] = d.modo; this.store.save();
      return { ok: true };
    }
    return { ok: false, erro: 'Ação desconhecida.' };
  }

  // ---------------------------------------------------------- autonomia (aprende com suas decisões)
  _modo(negocio) { return this.store.data.autonomia[negocio] || config.AUTONOMIA; }

  _placar(negocio) {
    const ult = (this.store.data.stats[negocio] || []).slice(-config.AUTONOMIA_JANELA);
    const ok = ult.filter((x) => x.r === 'aprovada').length;
    return { total: ult.length, ok, taxa: ult.length ? ok / ult.length : 0 };
  }

  _autonomo(negocio) {
    const modo = this._modo(negocio);
    if (modo === 'sim' || modo === 'conhecidas') return true;
    if (modo !== 'gradual') return false;
    const p = this._placar(negocio);
    return p.total >= config.AUTONOMIA_MIN_DECISOES && p.taxa >= config.AUTONOMIA_TAXA;
  }

  /** Registra sua decisão sobre uma sugestão e avisa quando o agente ganha ou perde autonomia. */
  async _decisao(negocio, r) {
    if (!negocio) return;
    const antes = this._autonomo(negocio);
    (this.store.data.stats[negocio] ||= []).push({ ts: this.clock(), r });
    if (this.store.data.stats[negocio].length > 200) this.store.data.stats[negocio] = this.store.data.stats[negocio].slice(-100);
    this.store.save();
    const depois = this._autonomo(negocio);
    if (antes === depois || this._modo(negocio) !== 'gradual') return;
    const p = this._placar(negocio);
    const nome = `${config.NEGOCIOS[negocio].emoji} ${config.NEGOCIOS[negocio].nome}`;
    if (depois) {
      return this.wa.notifyOwner(`🎓 ${nome}: você aprovou ${p.ok} das últimas ${p.total} sugestões sem alterar. `
        + `A partir de agora respondo sozinho as conversas em que tenho certeza; você recebe um aviso e tem `
        + `${config.VETO_MIN} min para vetar. Negociação, dúvidas e assuntos novos continuam passando por você.`);
    }
    return this.wa.notifyOwner(`📉 ${nome}: a taxa de aprovação caiu para ${Math.round(p.taxa * 100)}%. `
      + 'Voltei a pedir sua aprovação antes de enviar.');
  }

  // ---------------------------------------------------------- estado da conversa (follow-up/limites)
  /** Botão "Pausar respostas": nada sai sozinho até você retomar. Mensagens, sugestões e observador continuam. */
  async _pausaGeral(ligar) {
    this.store.data.pausaGeral = ligar;
    if (ligar) { // o que ia sair sozinho passa a esperar a sua aprovação
      for (const t of this.timers.values()) clearTimeout(t);
      this.timers.clear();
      for (const i of this.store.openItems()) if (i.kind === 'draft') i.payload.auto = false;
    }
    this.store.save();
    await this._info(ligar ? '⏸️ Respostas automáticas pausadas. Continuo monitorando e preparando sugestões.'
      : '▶️ Respostas automáticas retomadas. O que ficou esperando na pausa ainda precisa da sua aprovação.');
    return { ok: true };
  }

  /** Pendências abertas do observador, para o painel (as mais antigas primeiro). */
  painelPendencias() {
    const o = this.observador;
    if (!o || !o.ligado) return { ligado: false, itens: [] };
    return { ligado: true, itens: o._abertas().sort((a, b) => a.desde - b.desde).map((p) => ({
      id: p.id, tipo: p.tipo, nome: p.nome || '', autor: p.autor || '', desde: p.desde, atrasado: Boolean(p.atrasado),
      titulo: p.tipo === 'pessoal' ? 'Aguardando você' : p.titulo })) };
  }

  async _resolverPendencia(id) {
    const o = this.observador;
    const p = o && o.ligado && o._abertas().find((x) => x.id === id);
    if (!p) return { ok: false, erro: 'Essa pendência não está mais aberta.' };
    await o._fechar(p, `✅ ${p.titulo || 'Pendência'} – marcada como resolvida por você no painel.`);
    o.salvar();
    return { ok: true };
  }

  /** Negócio no formato do painel: imovel, mml (Engenharia) ou solar. */
  _negocioDaRota(r) { return r.negocio === 'mml' && r.frente === 'solar' ? 'solar' : r.negocio; }

  /** Tag clicada na tela inicial: confirma a classificação; se for outro negócio, muda antes de confirmar. */
  async _confirmar(d) {
    const rota = this.store.data.route[d.chatId];
    if (!rota || !rota.key) return { ok: false, erro: 'Conversa não encontrada.' };
    if (d.negocio && d.negocio !== this._negocioDaRota(rota)) {
      if (!rotaDoTexto(d.negocio)) return { ok: false, erro: 'Negócio inválido.' };
      const card = await this.crms[rota.negocio].findLead(rota.key);
      if (!card) return { ok: false, erro: 'Não achei o cartão deste lead no Trello.' };
      const r = await this._reclassificar({ k: rota.negocio, cardId: card.id, negocio: d.negocio });
      if (!r.ok) return r;
    }
    this.store.data.confirmadas[d.chatId] = this.clock();
    this.store.save();
    return { ok: true };
  }

  /**
   * Nome e foto do WhatsApp da conversa, para o painel. Devolve o que já tem e, se estiver velho, busca em segundo
   * plano, um de cada vez. A foto fica em dados/fotos e o painel a serve em /api/foto/<código>.
   */
  _perfil(chatId) {
    if (!chatId || !this.wa.perfil) return {};
    let p = this.perfis.get(chatId);
    if (!p) { // depois de reiniciar: mostra a foto que já estava guardada enquanto busca de novo
      const arq = this._arquivoFoto(chatId);
      p = { nome: '', foto: fs.existsSync(arq.caminho) ? `/api/foto/${arq.nome}` : '', ts: 0 };
      this.perfis.set(chatId, p);
    }
    if (!p.buscando && this.clock() - p.ts > PERFIL_VALIDADE) {
      p.buscando = true;
      this.filaPerfis = this.filaPerfis.then(() => this._buscarPerfil(chatId));
    }
    return p;
  }

  _arquivoFoto(chatId) {
    const nome = crypto.createHash('sha1').update(chatId).digest('hex');
    return { nome, caminho: path.join(this.fotosDir, `${nome}.jpg`) };
  }

  async _buscarPerfil(chatId) {
    const p = this.perfis.get(chatId);
    try {
      const r = await this.wa.perfil(chatId);
      if (!r) return; // o WhatsApp ainda não conectou: tenta de novo na próxima atualização do painel
      p.ts = this.clock();
      if (r.nome) p.nome = r.nome;
      if (!r.foto) { p.foto = ''; return; } // sem foto ou foto escondida pela privacidade do contato
      const foto = await this._guardarFoto(chatId, r.foto);
      if (foto) p.foto = foto;
    } catch (e) {
      p.ts = this.clock();
      this.log.error('Não consegui buscar a foto do WhatsApp', e.message);
    } finally { p.buscando = false; }
  }

  /** Baixa a foto do WhatsApp e guarda em dados/fotos. Devolve o endereço dela no painel, ou '' se não deu. */
  async _guardarFoto(chatId, url) {
    if (!/^https:\/\//.test(url)) return '';
    const resp = await this.baixar(url);
    if (!resp.ok || !/^image\//.test(resp.headers.get('content-type') || '')) return '';
    const buf = Buffer.from(await resp.arrayBuffer());
    if (!buf.length || buf.length > 2e6) return '';
    const arq = this._arquivoFoto(chatId);
    fs.mkdirSync(this.fotosDir, { recursive: true });
    fs.writeFileSync(arq.caminho, buf);
    return `/api/foto/${arq.nome}?v=${this.clock()}`;
  }

  _conv(chatId) {
    this.store.data.conv[chatId] ||= { lastIn: 0, lastOut: 0, outs: [], followups: 0, lastFollowupAt: 0, encerrado: false };
    return this.store.data.conv[chatId];
  }

  _registrarEntrada(chatId, ts = this.clock()) {
    const c = this._conv(chatId);
    Object.assign(c, { lastIn: ts, outs: [], followups: 0, lastFollowupAt: 0, encerrado: false, adiadoAte: 0 });
    this.store.save();
  }

  _registrarSaida(chatId, t = this.clock()) {
    const c = this._conv(chatId);
    c.lastOut = t;
    c.outs = [...c.outs.filter((x) => x >= c.lastIn), t];
    this.store.save();
  }

  /** Mensagens enviadas hoje que ainda não tiveram resposta do lead. */
  _semRespostaHoje(chatId) {
    const c = this._conv(chatId);
    const hoje = diaSP(this.clock());
    return c.outs.filter((x) => x >= c.lastIn && diaSP(x) === hoje).length;
  }

  /** A conversa já foi atribuída a um negócio (o agente acompanha mesmo se o contato estiver salvo). */
  isRouted(chatId) { return Boolean(this.store.data.route[chatId]); }

  _tag(rota) {
    const n = config.NEGOCIOS[rota.negocio];
    return `${n.emoji} ${n.nome}${rota.frente === 'solar' ? ' Solar' : ''}`;
  }

  /** Uma pessoa = uma conversa, mesmo que o WhatsApp entregue mensagens com ids diferentes. */
  _canon(chatId, key) {
    if (!key) return chatId;
    const m = this.store.data.chatOfKey;
    if (!m[key]) { m[key] = chatId; this.store.save(); }
    return m[key];
  }

  // =============================================================== lead
  /** Vale a pena transcrever o áudio desta conversa? (meu = áudio que você mandou: só interessa em conversa de lead) */
  querOuvir(chatId, key, meu = false) {
    const id = this.store.data.chatOfKey[key] || chatId;
    return meu ? this.isRouted(id) : !this.store.data.ignored.includes(id);
  }

  /** lead = { msgId, chatId, key, name, kind, text, transcrito }. transcrito: o texto veio de um áudio. */
  async onLeadMessage(lead) {
    if (/@(g\.us|newsletter|broadcast)$/.test(lead.chatId || '')) return; // grupo: nunca é lead
    if (this.store.alreadySeen(lead.msgId)) return;
    lead = { ...lead, chatId: this._canon(lead.chatId, lead.key) };
    const dk = `${lead.key}|${lead.kind}|${lead.text}`;
    const t0 = Date.now();
    if (isText(lead.kind) && t0 - (this.recentes.get(dk) || 0) < 10e3) return; // mesma mensagem entregue duas vezes
    this.recentes.set(dk, t0);
    if (this.recentes.size > 500) this.recentes.clear();
    if (this.store.data.ignored.includes(lead.chatId)) return;
    this._somar(this.chegadas, lead.chatId);
    const e = this._entrada(lead);
    this._juntar(e, lead, now());
    Object.assign(e, { respondida: false, proxima: 0 });
    this.store.save();

    if (config.AGRUPAR_S > 0) { // agrupa mensagens seguidas antes de responder
      clearTimeout(this.timersFila.get(lead.chatId));
      this.timersFila.set(lead.chatId, setTimeout(() => {
        this.timersFila.delete(lead.chatId);
        this._flush(lead.chatId);
      }, config.AGRUPAR_S * 1000));
      return;
    }
    await this._flush(lead.chatId);
  }

  // =============================================================== fila de mensagens (sobrevive a erro e a reinício)
  _somar(mapa, chatId) { mapa.set(chatId, (mapa.get(chatId) || 0) + 1); }

  /** Entrada da fila que ainda aceita mensagens desta conversa; cria se não houver. */
  _entrada({ chatId, key, name }) {
    const { fila } = this.store.data;
    let e = fila.find((x) => x.chatId === chatId && !this.emCurso.has(x));
    if (!e) {
      e = { chatId, lead: { chatId, key, name }, msgs: [], kinds: [], feitas: 0, desde: this.clock() };
      fila.push(e);
    }
    Object.assign(e.lead, { key, name: name || e.lead.name });
    return e;
  }

  _juntar(e, m, hora) {
    const audio = Boolean(m.transcrito && m.text);
    const content = audio ? `🎤 ${m.text}` : isText(m.kind) ? m.text : `[enviou ${KIND[m.kind] || m.kind}]`;
    e.msgs.push(`📩 Lead (${hora}): ${content}`);
    e.kinds.push(audio ? 'chat' : m.kind);
    e.audio ||= audio;
    e.anuncio ||= Boolean(m.anuncio);
  }

  /** Trata as mensagens da conversa, uma leva por vez. Nunca rejeita: o que falha volta para a fila. */
  _flush(chatId) {
    const vez = (this.fluxo.get(chatId) || Promise.resolve()).then(() => this._processar(chatId))
      .catch((err) => this.log.error('Erro na fila de mensagens', err));
    this.fluxo.set(chatId, vez);
    return vez.then(() => { if (this.fluxo.get(chatId) === vez) this.fluxo.delete(chatId); });
  }

  async _processar(chatId) {
    const [e, ...outras] = this.store.data.fila.filter((x) => x.chatId === chatId);
    if (!e) return;
    for (const o of outras) { // chegou mais enquanto a primeira falhava: trata tudo junto
      e.msgs.push(...o.msgs); e.kinds.push(...o.kinds); e.lead = o.lead;
      for (const k of ['audio', 'anuncio', 'recuperada', 'reinicio']) e[k] ||= o[k];
      e.respondida = o.respondida; e.manual = o.manual || e.manual;
    }
    this.store.data.fila = this.store.data.fila.filter((x) => !outras.includes(x));
    this.emCurso.add(e);
    try {
      await this._tratar(e);
      this._tirarDaFila(e);
    } catch (err) {
      e.tentativas = (e.tentativas || 0) + 1;
      if (this.clock() - e.desde > DESISTIR_EM) {
        this._tirarDaFila(e);
        this.log.error('Desisti de uma mensagem', err);
        await this._avisar(`❌ Não consegui tratar a mensagem de ${e.lead.name || e.lead.key} depois de um dia tentando: ${err.message}\n`
          + 'Responda direto pelo WhatsApp.');
        return;
      }
      e.proxima = this.clock() + TENTAR_EM[Math.min(e.tentativas, TENTAR_EM.length) - 1] * 60e3;
      this.store.save();
      this.log.error('Erro processando lead; vou tentar de novo', err);
      if (e.tentativas === 1) await this._avisar(`⚠️ Erro ao processar mensagem de ${e.lead.name || e.lead.key}: ${err.message}\nEla está guardada e eu tento de novo sozinho.`);
    } finally { this.emCurso.delete(e); }
  }

  _tirarDaFila(e) { this.store.data.fila = this.store.data.fila.filter((x) => x !== e); this.store.save(); }

  async _avisar(texto) { try { await this.wa.notifyOwner(texto); } catch (e) { this.log.error('Aviso não enviado', e.message); } }

  /** A cada minuto: mensagens e anotações que falharam ou que sobraram de antes de reiniciar. */
  async reprocessar() {
    const t = this.clock();
    const prontas = this.store.data.fila.filter((e) => !this.emCurso.has(e) && !this.timersFila.has(e.chatId) && (e.proxima || 0) <= t);
    for (const chatId of new Set(prontas.map((e) => e.chatId))) await this._flush(chatId);
    if (this.anotando) return;
    this.anotando = true;
    try {
      const falhou = new Set(); // mantém a ordem dentro de cada cartão
      for (const n of [...this.store.data.notas]) {
        if (falhou.has(n.cardId)) continue;
        try { await this.crms[n.negocio].comment(n.cardId, n.texto); } catch (e) {
          if (!/: 404 /.test(e.message) && t - n.ts < 7 * 86400e3) { falhou.add(n.cardId); continue; }
          this.log.error('Anotação descartada (cartão apagado ou uma semana sem conseguir)', e.message);
        }
        this.store.data.notas = this.store.data.notas.filter((x) => x !== n);
        this.store.save();
      }
    } finally { this.anotando = false; }
  }

  /** Comentário no cartão do lead que não pode se perder: se o Trello falhar, fica guardado e vai depois. */
  async _anotar(negocio, cardId, texto) {
    if (!this.store.data.notas.some((n) => n.cardId === cardId)) {
      try { await this.crms[negocio].comment(cardId, texto); return; } catch (e) { this.log.error('Trello não gravou a anotação; tento depois', e.message); }
    }
    this.store.data.notas.push({ negocio, cardId, texto, ts: this.clock() });
    this.store.save();
  }

  /** Histórico do cartão, com o que ainda não foi gravado no Trello. */
  async _historico(negocio, cardId) {
    const gravados = await this.crms[negocio].comments(cardId);
    return [...gravados, ...this.store.data.notas.filter((n) => n.cardId === cardId).map((n) => n.texto)];
  }

  jaVista(id) { return this.store.viu(id); }

  /** Mensagens de quando o agente estava desligado, em ordem. msgs = [{ id, fromMe, kind, text, transcrito, ts, anuncio }] */
  async recuperarConversa({ chatId, key, name, msgs }) {
    chatId = this._canon(chatId, key);
    const novas = msgs.filter((m) => !this.jaVista(m.id));
    if (!novas.length || this.store.data.ignored.includes(chatId)) return false;
    const recebidas = novas.filter((m) => !m.fromMe);
    if (!recebidas.length && !this.isRouted(chatId)) return false;
    if (recebidas.length) this._somar(this.chegadas, chatId);
    const e = this._entrada({ chatId, key, name });
    for (const m of novas) {
      if (!m.fromMe) { this._juntar(e, m, quando(m.ts)); continue; }
      const texto = isText(m.kind) ? m.text : m.transcrito ? `🎤 ${m.text}` : `[${KIND[m.kind] || m.kind}]`;
      e.msgs.push(`📤 Mannuel respondeu direto (${quando(m.ts)}): ${texto}`);
    }
    const ultima = novas[novas.length - 1];
    if (recebidas.length) e.chegou = recebidas[recebidas.length - 1].ts;
    Object.assign(e, { recuperada: true, respondida: ultima.fromMe, saiu: ultima.fromMe ? ultima.ts : 0, proxima: 0 });
    for (const m of novas) this.store.alreadySeen(m.id);
    this.store.save();
    await this._flush(chatId);
    return true;
  }

  /** Descobre de qual negócio é a conversa: memória local → cartão existente → triagem pelo Claude */
  async _rota({ lead, msgs, kinds, anuncio, tentativas = 0 }) {
    const saved = this.store.data.route[lead.chatId];
    if (saved) return { negocio: saved.negocio, frente: saved.frente, card: await this.crms[saved.negocio].findLead(lead.key) };
    for (const [negocio, crm] of Object.entries(this.crms)) {
      const card = await crm.findLead(lead.key);
      if (card) return { negocio, frente: negocio === 'mml' ? 'engenharia' : null, card };
    }
    // veio do anúncio do imóvel: é lead mesmo que a triagem fique na dúvida (ela só pode mandar para a MML)
    const doAnuncio = anuncio || pareceAnuncio(msgs) ? { ...ROTA_POR_CATEGORIA.imovel, card: null } : null;
    if (!kinds.some(isText)) return doAnuncio || { categoria: 'midia' };
    const { categoria, motivo } = await this.brain.classify({ historico: msgs, leadNome: lead.name });
    if (!ROTA_POR_CATEGORIA[categoria]) {
      if (doAnuncio) return doAnuncio;
      if (/^falha na triagem/.test(motivo || '') && tentativas < 3) throw new Error(motivo); // API fora do ar não é "não é lead"
      return { categoria, motivo };
    }
    return { ...ROTA_POR_CATEGORIA[categoria], card: null };
  }

  async _tratar(e) {
    const { chatId, lead, msgs, kinds } = e;
    if (this.store.data.ignored.includes(chatId)) return undefined;
    const ordem = this.chegadas.get(chatId) || 0;
    const manuais = this.manuais.get(chatId) || 0;

    const r = await this._rota(e);
    if (!r.negocio) return this._ignorar(lead, msgs, r);

    const crm = this.crms[r.negocio];
    let { card } = r;
    if (!card && !kinds.length) return undefined; // só respostas suas, e o cartão não existe mais
    if (!card) { ({ card, isNew: e.isNew } = await crm.getOrCreateLead(lead.key, lead.name, r.frente)); }
    const { isNew = false } = e; // vale também para a nova tentativa
    const rota = { negocio: r.negocio, frente: r.frente };
    this.store.data.route[chatId] = { ...rota, key: lead.key, name: lead.name };
    if (kinds.length) this._registrarEntrada(chatId, e.chegou || (e.tentativas || e.reinicio ? e.desde : this.clock()));

    while (e.feitas < msgs.length) { await crm.comment(card.id, msgs[e.feitas]); e.feitas += 1; this.store.save(); }

    // uma resposta saindo agora termina e entra no histórico antes de eu preparar a próxima
    await this.envios.get(chatId);
    if (e.respondida) { // você já respondeu depois da última mensagem: só registra
      this._registrarSaida(chatId, e.saiu || this.clock());
      for (const d of this.store.openFor(chatId, 'draft')) this.store.close(d.code, 'manual');
      if (e.manual) await this._aprenderFatos(rota, msgs.filter((m) => m.startsWith('📩')).join('\n'), e.manual);
      return undefined;
    }
    if (this.store.data.paused.includes(chatId)) return undefined; // você está atendendo: só registra
    let prazo = 0; // o lead escreveu de novo durante a espera: a resposta refeita respeita o prazo da primeira
    for (const d of this.store.openFor(chatId, 'draft')) {
      if (d.payload.auto) prazo = d.payload.prazo || 0;
      this.store.close(d.code, 'superseded');
    }

    const lastText = msgs.join('\n');
    if (!kinds.some(isText)) {
      const code = this.store.add('draft', { ...this._ref(lead), ...rota, cardId: card.id },
        { leadName: lead.name, leadMsg: lastText, resposta: '', cardName: card.name });
      return this._avisar(`${this._tag(rota)} · *${card.name}* enviou ${KIND[kinds[0]] || 'mídia'}, `
        + `que eu não consigo ler.\nOuça/veja no celular e responda aqui com ${C(`${code} sua resposta`)}`);
    }

    let draft = await this._draft(rota, await this._historico(r.negocio, card.id), lead.name, isNew);
    if (await this._simular(rota, card, lead.chatId, draft)) { // resultado entrou no histórico: refaz a resposta com ele
      draft = await this._draft(rota, await this._historico(r.negocio, card.id), lead.name, false);
      draft.simular = null;
    }
    // a transcrição pode errar um nome ou um número: não responde sozinho, a menos que você tenha liberado.
    // Áudio que não consegui ouvir junto com texto: a resposta pode ignorar o que foi dito, então também espera você.
    const naoOuvi = kinds.some((k) => k === 'ptt' || k === 'audio');
    if ((naoOuvi || (e.audio && !config.AUDIO_SOZINHO)) && draft.confianca === 'alta') draft.confianca = 'media';
    if ((this.manuais.get(chatId) || 0) !== manuais) return undefined; // você respondeu enquanto eu preparava
    // atrasada (agente desligado, Trello fora do ar): a conversa pode ter andado, então espera a sua aprovação
    const atrasada = Boolean(e.recuperada || e.reinicio || this.clock() - e.desde > SOZINHO_ATE);
    const antes = this.store.data.next;
    try {
      await this._present(card, lead, rota, draft, lastText, { prazo, ordem, aprovar: atrasada });
    } catch (err) {
      if (this.store.data.next === antes) throw err;
      await this._erro(err, lead); // a sugestão já está guardada: tentar de novo criaria outra igual
    }
    return undefined;
  }

  /** Roda a calculadora da CAIXA quando o Claude pede; grava o resultado no cartão. Devolve true se gravou algo. */
  async _simular(rota, card, chatId, draft) {
    const sm = draft.simular;
    if (!sm || rota.negocio !== 'imovel' || !config.SIMULACAO_CAIXA || !this.wa.simularCaixa) return false;
    const crm = this.crms[rota.negocio];
    let nasc = (sm.nascimento.match(/^(\d{2})\/(\d{2})\/(\d{4})$/) || [])[0];
    if (!nasc && sm.idade >= 16 && sm.idade <= 90) { // só a idade: usa hoje menos a idade (aniversário já feito)
      const p = spParts(this.clock());
      nasc = `${p.day}/${p.month}/${Number(p.year) - sm.idade}`;
    }
    if (!nasc) return false;
    const conv = this._conv(chatId);
    const chave = `${sm.renda}|${nasc}`;
    if (conv.sim === chave) return false; // já simulado com esses dados
    conv.sim = chave; this.store.save();
    const brl = (n) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    try {
      const r = await this.wa.simularCaixa({ dataNascimento: nasc, rendaBruta: sm.renda, valorImovel: config.VALOR_IMOVEL });
      const txt = `🏦 Simulação CAIXA (${now()}) | renda bruta ${brl(sm.renda)}, nascimento ${nasc}${sm.nascimento ? '' : ` (idade ${sm.idade})`}, `
        + `imóvel ${brl(r.valorImovel || config.VALOR_IMOVEL)} → entrada mínima ${brl(r.entradaMinima)}; financiamento máximo `
        + `${brl(r.financiamentoMaximo)}; primeira parcela ${brl(r.primeiraParcela)}; taxa ${r.taxa}; sistema ${r.sistema}; `
        + `prazo máximo ${r.prazoMeses} meses; ITBI e outras despesas ~${brl(r.despesas)}. Estimativa da calculadora da CAIXA, sujeita a análise de crédito.`;
      await crm.comment(card.id, txt);
      await this._info(`${txt}\n(${card.name})`);
      return true;
    } catch (e) {
      conv.sim = ''; this.store.save();
      this.log.error('Falha na simulação da CAIXA', e);
      await crm.comment(card.id, `🏦 Simulação CAIXA (${now()}): não foi possível simular agora (${String(e.message).slice(0, 120)}). O Mannuel fará manualmente.`);
      await this.wa.notifyOwner(`⚠️ Não consegui simular na CAIXA para ${card.name} (renda ${brl(sm.renda)}, nascimento ${nasc}): ${String(e.message).slice(0, 150)}`);
      draft.encaminhar = true; draft.motivo = draft.motivo || 'simulação da CAIXA falhou; fazer manualmente';
      return false;
    }
  }

  async _ignorar(lead, msgs, r) {
    const code = this.store.add('ignored', this._ref(lead), { name: lead.name, msgs, motivo: r.motivo || '' });
    this.store.data.ignored.push(lead.chatId);
    this.store.save();
    if (!config.AVISAR_IGNORADOS) return;
    const oque = r.categoria === 'midia' ? 'mandou só mídia e eu não sei do que se trata'
      : (r.motivo || '').startsWith('falha') ? 'não consegui fazer a triagem' : 'não parece ser lead';
    return this.wa.notifyOwner(`🙈 Ignorei *${lead.name || lead.key}* (${oque}):\n_${msgs.join(' ').slice(0, 300)}_\n`
      + `Se for lead: ${C(`assumir ${code} imovel`)}, ${C(`assumir ${code} mml`)} ou ${C(`assumir ${code} solar`)}`);
  }

  async _draft(rota, historico, leadNome, isNew) {
    const crm = this.crms[rota.negocio];
    return this.brain.draftReply({ negocio: rota.negocio, frente: rota.frente, ...(await this._fichas(crm, rota.negocio)),
      historico: limpar(historico), leadNome, isNew });
  }

  _ref(lead) { return { chatId: lead.chatId, key: lead.key }; }

  async _present(card, lead, rota, draft, lastText, opts = {}) {
    const crm = this.crms[rota.negocio];
    await this._updateCard(crm, card, draft);
    this._conv(lead.chatId).palpite = { etapa: draft.etapa || '', qualidade: (draft.qualidade && draft.qualidade.classe) || '' };

    const qCodes = [];
    for (const q of draft.perguntas) {
      const qc = this.store.add('question', { ...this._ref(lead), ...rota, cardId: card.id },
        { pergunta: q, leadName: lead.name, cardName: card.name });
      qCodes.push(qc);
      await crm.addPendente(`#${qc} (${card.name}): ${q}`).catch((e) => this.log.error('Dúvida não anotada no Trello', e.message));
    }

    // uma sugestão por conversa: a nova substitui a que estava esperando
    for (const d of this.store.openFor(lead.chatId, 'draft')) if (!this.enviando.has(d.code)) this.store.close(d.code, 'superseded');
    const code = this.store.add('draft', { ...this._ref(lead), ...rota, cardId: card.id },
      { ordem: opts.ordem, leadName: lead.name, leadMsg: lastText, resposta: draft.resposta, cardName: card.name,
        followup: opts.followup || 0, fotos: Boolean(draft.enviarFotos), visita: draft.visita || '' });

    // conversa aprovada no painel: o agente segue sozinho; "sempre aprovar": nunca; padrão: regra do negócio
    if (draft.resposta && draft.resposta.replace(/[^\p{L}\p{N}]/gu, '').length < 6) draft.confianca = 'baixa'; // "ok", "sim": nunca sozinho
    if ((draft.resposta || '').includes(MARCA)) draft.confianca = 'baixa'; // marca do filtro de privacidade não vai sozinha para o lead
    const convAuto = this.store.data.autoConv[lead.chatId];
    const podeSozinho = !opts.aprovar && !this.store.data.pausaGeral && draft.resposta && !draft.encaminhar && !qCodes.length
      && !['proposta'].includes(draft.etapa) && !this.store.data.paused.includes(lead.chatId)
      && (convAuto === true || (convAuto !== false && draft.confianca === 'alta' && this._autonomo(rota.negocio)));
    if (podeSozinho) return this._agendarEnvio(code, card, rota, draft, lastText, opts);

    const q = draft.qualidade;
    const lines = [`${this._tag(rota)} · *${card.name}*`,
      `etapa: ${draft.etapa}${q ? `  ·  qualidade: *${q.classe}* (${q.nota})` : ''}`
        + (opts.followup ? `  ·  🔁 follow-up ${opts.followup}/${config.FOLLOWUP_MAX_DIAS}` : ''),
      `💬 _${lastText.slice(0, 500)}_`, '',
      `✍️ *Sugestão ${code}:*`, draft.resposta || '(sem texto)', ...(draft.enviarFotos ? ['📷 + fotos do apartamento'] : []), ''];
    if (draft.encaminhar) lines.push(`⚠️ *Precisa de você:* ${draft.motivo || 'negociação/assunto sensível'}`);
    draft.perguntas.forEach((q, i) => lines.push(`❓ *Dúvida ${qCodes[i]}:* ${q}`));
    lines.push('', `${C(`ok ${code}`)} envia`, `${C(`${code} seu texto`)} envia a sua versão`, `${C(`não ${code}`)} descarta`);
    if (qCodes.length) lines.push(`${C(`${qCodes[0]} resposta`)} responde a dúvida e eu refaço a sugestão`);
    await this._info(lines.join('\n'), true);
  }

  /** Minutos até o envio automático. Imóvel: sorteado, para não responder sempre no mesmo ritmo. */
  _espera(negocio, prazo) {
    const max = config.IMOVEL_ESPERA_MAX_MIN;
    if (negocio !== 'imovel' || max <= 0) return config.VETO_MIN;
    const min = Math.min(max, Math.max(1, config.VETO_MIN));
    const sorteado = min + Math.random() * (max - min);
    return prazo ? Math.max(0.5, Math.min(sorteado, (prazo - Date.now()) / 60e3)) : sorteado;
  }

  /** Envio automático: avisa você e espera; se você não vetar, envia. */
  async _agendarEnvio(code, card, rota, draft, lastText, opts = {}) {
    const item = this.store.get(code);
    const espera = this._espera(rota.negocio, opts.prazo);
    item.payload.auto = true;
    item.payload.envioEm = Date.now() + espera * 60e3;
    item.payload.prazo = opts.prazo || Date.now() + config.IMOVEL_ESPERA_MAX_MIN * 60e3;
    this.store.save();
    if (espera <= 0) return this._sendToLead(item, draft.resposta, false, true);
    await this._info([`🤖 ${this._tag(rota)} · *${card.name}*`
      + (opts.followup ? `  ·  🔁 follow-up ${opts.followup}/${config.FOLLOWUP_MAX_DIAS}` : ''),
    `💬 _${lastText.slice(0, 300)}_`, '', `Vou responder em ${Math.max(1, Math.round(espera))} min:`, draft.resposta,
    ...(draft.enviarFotos ? ['📷 + fotos do apartamento'] : []), '',
    `${C(`não ${code}`)} cancela`, `${C(`${code} seu texto`)} envia a sua versão`, `${C(`ok ${code}`)} envia agora`].join('\n'));
    clearTimeout(this.timers.get(code));
    this.timers.set(code, setTimeout(() => {
      this.timers.delete(code);
      const ainda = this.store.get(code);
      if (ainda) this._sendToLead(ainda, ainda.payload.resposta, false, true).catch((e) => this.log.error('Envio automático', e));
    }, espera * 60e3));
  }

  async _updateCard(crm, card, draft) {
    const d = draft.dadosLead || {};
    const q = draft.qualidade;
    const label = (k) => k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
    const desc = [
      q ? `**Qualidade: ${q.classe} (${q.nota}/100)** — ${q.motivo}` : '**Qualidade:** (sem avaliação)',
      '', `**Resumo:** ${draft.resumo || ''}`, `**Próximo passo:** ${draft.proximoPasso || ''}`, '',
      ...Object.entries(d).map(([k, v]) => `- ${label(k)}: ${v || ''}`),
      '', `_Atualizado pelo agente em ${now()}_`,
    ];
    try {
      await crm.updateDesc(card.id, desc.join('\n'));
      const fixo = this.store.data.manual[card.id] || {};
      if (!fixo.etapa) await crm.move(card.id, draft.etapa);
      if (crm.setQuality && (fixo.qualidade || q)) await crm.setQuality(card.id, fixo.qualidade || q.classe);
    } catch (e) { this.log.error('Falha ao atualizar cartão', e.message); }
  }

  // ============================================ você respondeu o lead direto no celular
  async onManualReply({ chatId, key, text }) {
    if (!text) return;
    chatId = this._canon(chatId, key);
    this._somar(this.manuais, chatId);
    const linha = `📤 Mannuel respondeu direto (${now()}): ${text}`;
    const rota = this.store.data.route[chatId];
    const naFila = () => this.store.data.fila.find((e) => e.chatId === chatId && !this.emCurso.has(e));
    const guardar = (e) => {
      e.msgs.push(linha);
      Object.assign(e, { respondida: true, manual: [e.manual, text].filter(Boolean).join('\n') });
      this.store.save();
    };
    const esperando = naFila();
    if (esperando) guardar(esperando); // a mensagem do lead ainda não foi para o Trello: a sua entra depois dela
    if (!rota) return; // conversa que não é lead (ou que ainda vai passar pela triagem)
    const crm = this.crms[rota.negocio];
    // primeiro fecha o que ia sair sozinho; o Trello pode demorar ou falhar
    this._registrarSaida(chatId);
    const open = this.store.openFor(chatId, 'draft');
    for (const d of open) { clearTimeout(this.timers.get(d.code)); this.store.close(d.code, 'manual'); }
    if (open.some((d) => d.payload.resposta)) await this._decisao(rota.negocio, 'manual');
    const last = open[open.length - 1];
    let card = null;
    if (!esperando) {
      try { card = await crm.findLead(key); } catch (e) {
        this.log.error('Trello fora do ar; guardei a sua resposta', e.message);
        guardar(this._entrada({ chatId, key, name: rota.name }));
        return;
      }
      if (!card) return;
      await this._anotar(rota.negocio, card.id, linha);
    }
    if (last) {
      await crm.addAprendizado(`💬 RESPOSTA MANUAL (${now()})\nLead disse: ${last.payload.leadMsg}\n`
        + (last.payload.resposta ? `Sugestão do agente: ${last.payload.resposta}\n` : '') + `Mannuel enviou: ${text}`)
        .catch((e) => this.log.error('Aprendizado não anotado no Trello', e.message));
    }
    if (!card) return; // os fatos são aprendidos quando a fila andar
    const ult = limpar(await crm.comments(card.id)).filter((l) => l.startsWith('📩 Lead')).slice(-3).join('\n');
    await this._aprenderFatos(rota, (last && last.payload.leadMsg) || ult, text);
  }

  /** Guarda na ficha os fatos gerais novos que aparecem numa resposta sua a um lead. */
  async _aprenderFatos(rota, leadMsg, resposta) {
    if (!config.APRENDER_FATOS || !this.brain.extrairFatos || (resposta || '').length < 12) return;
    try {
      const crm = this.crms[rota.negocio];
      const fatos = (await this.brain.extrairFatos({ ficha: await crm.ficha(), leadMsg, resposta })).filter((f) => !temDadosDoLead(f));
      if (!fatos.length) return;
      for (const f of fatos) await crm.addInfoFicha(`(${now()}) Aprendido de uma resposta do Mannuel: ${f}`);
      await this._info(`📚 Aprendi com a sua resposta e guardei na ficha (${this._tag(rota)}):\n`
        + `${fatos.map((f) => `• ${f}`).join('\n')}\nSe algo estiver errado, corrija no cartão da ficha no Trello.`);
    } catch (e) { this.log.error('Falha ao aprender fatos', e.message); }
  }

  // =============================================================== comandos do dono
  async onOwnerCommand(text) {
    const raw = (text || '').trim();
    if (!raw.startsWith('*')) return; // sem * no início não é comando (anotações suas no chat)
    const t = raw.replace(/^\*+\s*/, '').replace(/\*+$/, '').trim(); // aceita *ok 15 e *ok 15* (negrito)
    const low = t.toLowerCase();
    let m;

    if (['ajuda', 'help', '?', 'comandos'].includes(low)) return this.wa.notifyOwner(HELP);
    if (['pendentes', 'pendente', 'lista'].includes(low)) return this.wa.notifyOwner(this._listPending());

    if (low === 'status') return this.wa.notifyOwner(this._status());
    if ((m = t.match(/^simular\s+([\d.,]+)\s+(\d{2}\/\d{2}\/\d{4}|\d{2})\s*$/i))) { // *simular 3000 01/01/1990  (ou idade)
      if (!this.wa.simularCaixa) return this.wa.notifyOwner('Simulação indisponível.');
      const renda = Number(m[1].replace(/\./g, '').replace(',', '.'));
      let nasc = m[2];
      if (nasc.length === 2) { const p = spParts(this.clock()); nasc = `${p.day}/${p.month}/${Number(p.year) - Number(nasc)}`; }
      await this.wa.notifyOwner('🏦 Simulando na CAIXA…');
      try {
        const r = await this.wa.simularCaixa({ dataNascimento: nasc, rendaBruta: renda, valorImovel: config.VALOR_IMOVEL });
        const brl = (n) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
        return this.wa.notifyOwner(`🏦 Renda ${brl(renda)}, nascimento ${nasc}, imóvel ${brl(config.VALOR_IMOVEL)}\n• Entrada mínima: ${brl(r.entradaMinima)}\n`
          + `• Financiamento máximo: ${brl(r.financiamentoMaximo)}\n• Primeira parcela: ${brl(r.primeiraParcela)}\n• Taxa: ${r.taxa} (${r.sistema})\n• Prazo máximo: ${r.prazoMeses} meses\n• ITBI e despesas: ~${brl(r.despesas)}`);
      } catch (e) { return this.wa.notifyOwner(`❌ A simulação falhou: ${e.message}`); }
    }
    if ((m = low.match(/^autonomia\s+(\S+)\s+(nao|não|gradual|conhecidas|sim)$/u))) {
      const rota = rotaDoTexto(m[1]);
      if (!rota) return this.wa.notifyOwner(`De qual negócio? ${C('autonomia imovel gradual')} ou ${C('autonomia mml gradual')}`);
      this.store.data.autonomia[rota.negocio] = m[2].replace('não', 'nao');
      this.store.save();
      return this.wa.notifyOwner(`OK. ${this._status()}`);
    }
    if ((m = t.match(/^(info|aprender)\s*([^:]*):\s*([\s\S]+)$/i))) {
      const rota = rotaDoTexto(m[2]);
      if (!rota) {
        return this.wa.notifyOwner(`Para qual negócio? Ex.: ${C(`${m[1].toLowerCase()} imovel: ...`)} ou ${C(`${m[1].toLowerCase()} mml: ...`)}`);
      }
      const crm = this.crms[rota.negocio];
      if (m[1].toLowerCase() === 'info') {
        await crm.addInfoFicha(`(${now()}) ${m[3].trim()}`);
        return this.wa.notifyOwner(`📚 Guardado na ficha (${this._tag(rota)}).`);
      }
      await crm.addAprendizado(`📌 Orientação do Mannuel (${now()}): ${m[3].trim()}`);
      return this.wa.notifyOwner(`🧠 Anotado (${this._tag(rota)}). Vou seguir isso nas próximas respostas.`);
    }
    if ((m = low.match(/^(ok|sim|enviar|envia|👍)\s*#?(\d+)?\s*$/u))) {
      const item = m[2] ? this.store.get(Number(m[2])) : this.store.latestOpen('draft');
      if (!item || item.kind !== 'draft') return this.wa.notifyOwner(`Não achei essa sugestão em aberto. Mande ${C('pendentes')}`);
      if (!item.payload.resposta) return this.wa.notifyOwner(`A ${item.code} não tem texto. Use ${C(`${item.code} sua resposta`)}`);
      return this._sendToLead(item, item.payload.resposta, false);
    }
    if ((m = low.match(/^fotos?\s*#?(\d+)\s*$/))) {
      const item = this.store.data.pending.find((x) => x.code === Number(m[1]) && x.chatId && x.negocio);
      if (!item) return this.wa.notifyOwner(`Não achei o aviso ${m[1]}. Mande ${C('pendentes')}`);
      const n = await this._enviarFotos(item);
      return n ? this.wa.notifyOwner(`📷 ${n} fotos enviadas para ${item.payload.cardName}.`) : undefined;
    }
    if ((m = low.match(/^for[çc]ar\s*#?(\d+)\s*$/u))) {
      const item = this.store.get(Number(m[1]));
      if (!item || item.kind !== 'draft' || !item.payload.resposta) return this.wa.notifyOwner('Não achei essa sugestão em aberto.');
      return this._sendToLead(item, item.payload.resposta, false, false, true);
    }
    if ((m = low.match(/^(n[ãa]o|descartar|x)\s*#?(\d+)\s*$/u))) {
      const item = this.store.get(Number(m[2]));
      if (!item) return this.wa.notifyOwner('Não achei esse item em aberto.');
      this.store.close(item.code, 'discarded');
      clearTimeout(this.timers.get(item.code));
      if (item.kind === 'draft' && item.payload.resposta) await this._decisao(item.negocio, item.payload.auto ? 'vetada' : 'descartada');
      return this.wa.notifyOwner(`🗑️ ${item.code} descartado.`);
    }
    if ((m = low.match(/^(?:lead|assumir)\s*#?(\d{1,6})(?:\s+(.*))?$/))) return this._assumirCodigo(Number(m[1]), m[2]);
    if ((m = t.match(/^assumir\s+(.+?)(?:\s+(im[oó]vel|mml|solar|engenharia))?\s*$/i))) {
      return this._assumir(m[1].trim(), m[2]);
    }
    if ((m = t.match(/^(pausar|retomar)\s+(.+)$/i))) return this._pausar(m[2].trim(), m[1].toLowerCase() === 'pausar');
    if ((m = t.match(/^#?(\d+)\s+([\s\S]+)$/))) {
      const item = this.store.get(Number(m[1]));
      if (!item) return this.wa.notifyOwner(`Não achei esse número em aberto. Mande ${C('pendentes')}`);
      const corpo = m[2].trim().replace(/^(?:seu texto|sua resposta|texto|resposta)\s*[:\-]?\s+/i, '').trim();
      const so = corpo.toLowerCase().replace(/[.!]+$/, '');
      if (item.kind === 'draft') {
        // "*15 ok" quer dizer aprovar a 15, e não enviar a palavra "ok" ao lead
        if (['ok', 'sim', 'enviar', 'envia', 'pode', 'pode enviar', 'aprovado', '👍'].includes(so)) {
          if (!item.payload.resposta) return this.wa.notifyOwner(`A ${item.code} não tem texto. Use ${C(`${item.code} sua resposta`)}`);
          return this._sendToLead(item, item.payload.resposta, false);
        }
        if (['não', 'nao', 'descartar', 'cancela', 'cancelar'].includes(so)) return this.onOwnerCommand(`*não ${item.code}`);
        return this._sendToLead(item, corpo, true);
      }
      if (item.kind === 'question') return this._answerQuestion(item, corpo);
      if (item.kind === 'ignored') return this._assumirCodigo(item.code, m[2]);
    }
    return this.wa.notifyOwner(`Não entendi. ${HELP}`);
  }

  /** Procura a conversa pelo número ou pelo nome; devolve 1 conversa ou avisa o dono. */
  async _acharConversa(query, comando) {
    const found = await this.wa.findChats(query);
    if (!found.length) {
      await this.wa.notifyOwner(`Não achei conversa com "${query}". Use o número com DDD (ex.: ${C(`${comando} 51999998888 mml`)})`);
      return null;
    }
    if (found.length > 1) {
      await this.wa.notifyOwner(`Achei ${found.length} conversas com "${query}":\n`
        + `${found.map((c) => `• ${c.name} – ${c.key}`).join('\n')}\nRepita o comando com o número.`);
      return null;
    }
    return found[0];
  }

  async _assumir(query, qual) {
    const rota = rotaDoTexto(qual);
    if (!rota) return this.wa.notifyOwner(`De qual negócio? ${C(`assumir ${query} imovel`)}, ${C(`assumir ${query} mml`)} ou ${C(`assumir ${query} solar`)}`);
    const c = await this._acharConversa(query, 'assumir');
    if (!c) return;
    return this._assumirConversa(c, rota);
  }

  /** *assumir 15 imovel: 15 é o número de um aviso (conversa ignorada, sugestão ou dúvida). */
  async _assumirCodigo(code, qual) {
    const item = this.store.data.pending.find((p) => p.code === code && p.chatId);
    if (!item) return this.wa.notifyOwner(`Não achei o aviso ${code}. Mande ${C('pendentes')}`);
    const rota = rotaDoTexto(qual);
    if (!rota) return this.wa.notifyOwner(`É lead de quê? ${C(`assumir ${code} imovel`)}, ${C(`assumir ${code} mml`)} ou ${C(`assumir ${code} solar`)}`);
    const atual = this.store.data.route[item.chatId];
    const name = item.payload.name || item.payload.leadName || (atual && atual.name) || '';
    if (atual && (atual.negocio !== rota.negocio || atual.frente !== rota.frente)) {
      // estava em outro CRM: registra a mudança no cartão antigo
      const old = await this.crms[atual.negocio].findLead(item.key).catch(() => null);
      if (old) await this.crms[atual.negocio].comment(old.id, `↪️ Movido para o CRM ${this._tag(rota)} pelo Mannuel (${now()}).`);
      for (const d of this.store.openFor(item.chatId)) if (d.kind !== 'ignored') this.store.close(d.code, 'superseded');
    }
    return this._assumirConversa({ chatId: item.chatId, key: item.key, name, msgs: item.payload.msgs }, rota);
  }

  async _assumirConversa(c, rota) {
    if (/@(g\.us|newsletter|broadcast)$/.test(c.chatId || '')) return this.wa.notifyOwner('Essa conversa é um grupo; eu não atendo grupos.');

    // tira da lista de ignoradas e da pausa, e fixa o negócio
    this.store.data.ignored = this.store.data.ignored.filter((x) => x !== c.chatId);
    this.store.data.paused = this.store.data.paused.filter((x) => x !== c.chatId);
    for (const i of this.store.openFor(c.chatId, 'ignored')) this.store.close(i.code, 'restored');
    this.store.data.route[c.chatId] = { ...rota, key: c.key, name: c.name };
    this.store.data.confirmadas[c.chatId] = this.clock(); // você escolheu o negócio: já está classificada
    this.store.save();

    const crm = this.crms[rota.negocio];
    const { card, isNew } = await crm.getOrCreateLead(c.key, c.name, rota.frente);
    let hist = await Promise.resolve().then(() => this.wa.fetchHistory(c.chatId, 20, { ouvirAudios: config.OUVIR_AUDIO })).catch(() => []);
    if (!hist.length && c.msgs && c.msgs.length) { // sem acesso ao histórico: usa as mensagens guardadas no aviso
      if (isNew) for (const m of c.msgs) await crm.comment(card.id, m);
      hist = [{ fromMe: false, kind: 'chat', text: c.msgs.join('\n').replace(/📩 Lead \([^)]*\): /g, ''), ts: this.clock() }];
    } else if (isNew) { // importa o histórico recente da conversa para o cartão
      for (const h of hist) {
        const quando = new Date(h.ts).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit',
          month: '2-digit', hour: '2-digit', minute: '2-digit' });
        const txt = isText(h.kind) ? h.text : `[${KIND[h.kind] || h.kind}]`;
        if (txt) await crm.comment(card.id, `${h.fromMe ? '📤 Mannuel' : '📩 Lead'} (${quando}): ${txt}`);
      }
      // o histórico importado já inclui o que estava na fila
      this.store.data.fila = this.store.data.fila.filter((e) => e.chatId !== c.chatId || this.emCurso.has(e));
    }
    const conv = this._conv(c.chatId);
    const ins = hist.filter((h) => !h.fromMe).map((h) => h.ts);
    conv.lastIn = ins.length ? Math.max(...ins) : 0;
    conv.outs = hist.filter((h) => h.fromMe && h.ts > conv.lastIn).map((h) => h.ts);
    conv.lastOut = conv.outs.length ? Math.max(...conv.outs) : 0;
    Object.assign(conv, { followups: 0, lastFollowupAt: 0, encerrado: false, adiadoAte: 0 });
    this.store.save();
    const last = hist[hist.length - 1];
    if (last && !last.fromMe && isText(last.kind)) { // está esperando resposta: já sugere
      await this._info(`✅ Assumi a conversa com *${c.name}* (${this._tag(rota)}). Preparando sugestão…`);
      const draft = await this._draft(rota, await crm.comments(card.id), c.name, isNew);
      return this._present(card, c, rota, draft, last.text);
    }
    return this._info(`✅ Assumi a conversa com *${c.name}* (${this._tag(rota)}). `
      + 'Vou sugerir a resposta quando ele escrever de novo.');
  }

  async _pausar(query, pausar) {
    const c = await this._acharConversa(query, pausar ? 'pausar' : 'retomar');
    if (!c) return;
    const p = this.store.data.paused.filter((x) => x !== c.chatId);
    if (pausar) p.push(c.chatId);
    this.store.data.paused = p;
    if (pausar) for (const d of this.store.openFor(c.chatId, 'draft')) this.store.close(d.code, 'paused');
    this.store.save();
    if (pausar) {
      return this.wa.notifyOwner(`⏸️ Pausado para *${c.name}*: continuo registrando no Trello, mas não sugiro respostas. `
        + `Para voltar: ${C(`retomar ${c.key}`)}`);
    }
    return this.wa.notifyOwner(`▶️ Retomado para *${c.name}*.${this.isRouted(c.chatId) ? ''
      : ` Essa conversa ainda não é lead; use ${C(`assumir ${c.key} mml`)} (ou imovel/solar).`}`);
  }

  /** Mensagem escrita a seu pedido no painel, para qualquer conversa individual. */
  async enviarAPedido(conversa, texto) {
    const { chatId } = conversa;
    if (/@(g\.us|newsletter|broadcast)$/.test(chatId)) throw new Error('não envio mensagens para grupos');
    const rota = this.store.data.route[chatId];
    const abertas = this.store.openFor(chatId, 'draft');
    if (abertas.some((i) => this.enviando.has(i.code))) throw new Error('outra resposta está sendo enviada agora para esta conversa');
    // a sugestão que estava na fila não pode sair sozinha junto com esta mensagem
    for (const i of abertas) { clearTimeout(this.timers.get(i.code)); this.timers.delete(i.code); i.payload.auto = false; }
    for (const i of abertas) this.enviando.add(i.code); // nem um clique em "Aprovar" durante o envio
    try { await this._comEnvio(chatId, () => this.wa.sendToLead(chatId, texto)); } finally { for (const i of abertas) this.enviando.delete(i.code); }
    for (const i of abertas) this.store.close(i.code, 'manual');
    this.atividade.unshift({ ts: Date.now(), text: `📤 Enviado a seu pedido para ${conversa.nome}: ${texto}` });
    if (!rota || !rota.key) return;
    this._registrarSaida(chatId);
    try {
      const card = await this.crms[rota.negocio].findLead(rota.key);
      if (card) await this._anotar(rota.negocio, card.id, `📤 Mannuel respondeu pelo painel (${now()}): ${texto}`);
    } catch (e) { this.log.error('Mensagem enviada, mas não anotei no Trello', e.message); }
  }

  /** Um envio por vez em cada conversa. */
  async _comEnvio(chatId, fn) {
    const vez = (this.envios.get(chatId) || Promise.resolve()).then(fn);
    const fim = vez.then(() => {}, () => {});
    this.envios.set(chatId, fim);
    try { return await vez; } finally { if (this.envios.get(chatId) === fim) this.envios.delete(chatId); }
  }

  async _sendToLead(item, text, edited, automatico = false, forcar = false) {
    const p = item.payload;
    // o envio leva alguns segundos (pausa "humana"): um segundo clique ou "aprovar todas" não pode enviar de novo
    if (this.enviando.has(item.code) || !this.store.get(item.code)) return undefined;
    const hoje = this._semRespostaHoje(item.chatId);
    if (!forcar && hoje >= config.MAX_SEM_RESPOSTA_DIA) {
      return this._info(`⏳ ${p.cardName} já tem ${hoje} mensagens sem resposta hoje `
        + `(limite: ${config.MAX_SEM_RESPOSTA_DIA}). Para enviar mesmo assim: ${C(`forçar ${item.code}`)}`);
    }
    // conferido até o último instante. Automática: se o lead escreveu mais, a resposta é refeita com tudo junto.
    const chegouMais = () => p.ordem !== undefined && (this.chegadas.get(item.chatId) || 0) > p.ordem;
    const podeEnviar = () => Boolean(this.store.get(item.code)) && !(automatico && (this.store.data.pausaGeral || chegouMais()));
    if (!podeEnviar()) return undefined; // pausa geral: a sugestão continua aberta, esperando você
    this.enviando.add(item.code);
    try {
      return await this._comEnvio(item.chatId, () => this._enviarAgora(item, text, edited, automatico, podeEnviar));
    } finally { this.enviando.delete(item.code); }
  }

  async _enviarAgora(item, text, edited, automatico, podeEnviar) {
    const p = item.payload;
    const crm = this.crms[item.negocio];
    if (!podeEnviar()) return undefined;
    try {
      await this.wa.sendToLead(item.chatId, text, podeEnviar);
    } catch (e) {
      if (!podeEnviar()) { p.auto = false; this.store.save(); return undefined; }
      this.log.error('Falha no envio', e);
      return this.wa.notifyOwner(`❌ Não consegui enviar para ${p.cardName}: ${e.message}`);
    }
    this.store.close(item.code, 'sent');
    clearTimeout(this.timers.get(item.code));
    this._registrarSaida(item.chatId);
    // o texto entra no histórico antes de tudo, com ou sem fotos: é por ele que o agente sabe o que já perguntou
    const tag = automatico ? '🤖 Enviado automaticamente' : edited ? '✏️ Enviado (versão do Mannuel)' : '✅ Enviado (sugestão aprovada)';
    await this._anotar(item.negocio, item.cardId, `${tag} (${now()}): ${text}`);
    const conv = this._conv(item.chatId);
    if (p.visita && !edited && conv.visita !== p.visita) {
      conv.visita = p.visita;
      this.store.save();
      await this._anotar(item.negocio, item.cardId, `📅 Visita combinada: ${p.visita} (${now()})`);
      await this._avisar(`📅 *Visita combinada* com ${p.cardName}: *${p.visita}*. Se não puder, avise o lead direto pelo WhatsApp.`);
    }
    let nFotos = 0;
    if (p.fotos && !edited) { // álbum que acabou de ir não vai de novo
      if (this.clock() - (conv.fotosEm || 0) > 10 * 60e3) nFotos = await this._enviarFotos(item);
    } else if (p.fotos) await this._avisar(`A sugestão incluía fotos; como você trocou o texto, não enviei. Para enviar: ${C(`fotos ${item.code}`)}`);
    try {
      if (!automatico && p.resposta) {
        const igual = !edited || semelhanca(p.resposta, text) >= 0.9;
        await this._decisao(item.negocio, igual ? 'aprovada' : 'editada');
      }
      if (edited) await this._aprenderFatos({ negocio: item.negocio, frente: item.frente }, p.leadMsg, text);
      if (edited && p.resposta) {
        await crm.addAprendizado(`✏️ CORREÇÃO (${now()})\nLead disse: ${p.leadMsg}\nSugestão do agente: ${p.resposta}\nMannuel enviou: ${text}`);
      } else if (edited) {
        await crm.addAprendizado(`💬 RESPOSTA DO MANNUEL (${now()})\nLead disse: ${p.leadMsg}\nMannuel enviou: ${text}`);
      } else if (!automatico) {
        await crm.addAprendizado(`✅ APROVADA (${now()})\nLead disse: ${p.leadMsg}\nResposta: ${text}`);
      }
    } catch (e) { this.log.error('Mensagem enviada, mas não anotei o aprendizado', e.message); }
    const fotos = nFotos ? ` + 📷 ${nFotos} fotos` : '';
    return this._info(automatico ? `🤖 Respondi ${p.cardName}: ${text}${fotos}` : `📤 Enviado para ${p.cardName}${fotos}.`);
  }

  /** Envia ao lead as fotos anexadas à Ficha no Trello. Devolve quantas foram. */
  async _enviarFotos(item) {
    const crm = this.crms[item.negocio];
    try {
      const arquivos = await crm.baixarFotos(require('path').join(config.DATA_DIR, 'fotos', item.negocio));
      if (!arquivos.length) { await this.wa.notifyOwner('📷 Não há imagens anexadas ao cartão da Ficha no Trello.'); return 0; }
      await this.wa.sendPhotos(item.chatId, arquivos);
      this._conv(item.chatId).fotosEm = this.clock();
      await this._anotar(item.negocio, item.cardId, `📷 Enviadas ${arquivos.length} fotos (${now()})`);
      return arquivos.length;
    } catch (e) {
      this.log.error('Falha ao enviar fotos', e);
      await this.wa.notifyOwner(`❌ Não consegui enviar as fotos para ${item.payload.cardName}: ${e.message}`);
      return 0;
    }
  }

  async _answerQuestion(item, answer) {
    const p = item.payload;
    const rota = { negocio: item.negocio, frente: item.frente };
    const crm = this.crms[item.negocio];
    this.store.close(item.code, 'answered');
    // pergunta com renda, idade etc.: a resposta só vale para este lead e fica no cartão dele; para a ficha vão só os fatos gerais
    const soDele = temDadosDoLead(p.pergunta) || /\b(?:sua|dele|dela)\s+(?:idade|renda)\b/i.test(answer);
    if (soDele) {
      await this._anotar(item.negocio, item.cardId, `📌 O Mannuel respondeu sobre este lead (${now()}): ${p.pergunta} → ${answer}`);
      await this._aprenderFatos(rota, p.pergunta, answer);
    } else await crm.addInfoFicha(`(${now()}) ${p.pergunta} → ${answer}`);
    await crm.addPendente(`#${item.code} respondida: ${answer}`);
    const still = this.store.openFor(item.chatId, 'question');
    if (still.length) {
      return this.wa.notifyOwner(`📚 Guardado. Ainda falta: ${still.map((i) => `${i.code} ${i.payload.pergunta}`).join('; ')}`);
    }
    for (const d of this.store.openFor(item.chatId, 'draft')) this.store.close(d.code, 'superseded');
    await this._info(`📚 Guardado ${soDele ? 'no cartão deste lead (tem dados pessoais)' : 'na ficha'}. Refazendo a sugestão…`);
    const card = { ...(await crm.card(item.cardId)), id: item.cardId };
    const draft = await this._draft(rota, await this._historico(item.negocio, card.id), p.leadName, false);
    return this._present(card, { chatId: item.chatId, key: item.key, name: p.leadName }, rota, draft,
      '(sugestão refeita após sua resposta)');
  }

  _status() {
    const linhas = ['*Aprendizado e autonomia*'];
    for (const [k, n] of Object.entries(config.NEGOCIOS)) {
      const p = this._placar(k);
      const modo = this._modo(k);
      const estado = this._autonomo(k) ? '🤖 respondendo sozinho (com veto)' : '🧑 pedindo sua aprovação';
      const meta = modo === 'gradual' && !this._autonomo(k)
        ? ` · falta: ${Math.max(0, config.AUTONOMIA_MIN_DECISOES - p.total)} avaliações e/ou taxa ≥ ${Math.round(config.AUTONOMIA_TAXA * 100)}%` : '';
      linhas.push(`${n.emoji} ${n.nome}: ${estado}`, `   modo ${modo} · aprovadas sem alterar: ${p.ok}/${p.total} (${Math.round(p.taxa * 100)}%)${meta}`);
    }
    return linhas.join('\n');
  }

  _listPending() {
    const items = this.store.openItems();
    if (!items.length) return 'Nada pendente. 👌';
    return ['*Pendentes:*', ...items.map((i) => {
      const tag = i.negocio ? `${this._tag(i)} · ` : '';
      if (i.kind === 'draft') return `✍️ ${i.code} · ${tag}${i.payload.cardName}: ${(i.payload.resposta || '(mídia)').slice(0, 120)}`;
      if (i.kind === 'question') return `❓ ${i.code} · ${tag}${i.payload.cardName}: ${i.payload.pergunta}`;
      return `🙈 ${i.code} · ${i.payload.name || i.key}: ignorada`;
    })].join('\n');
  }

  // =============================================================== follow-up
  _horarioPermitido(ts) {
    const p = spParts(ts);
    const h = Number(p.hour) % 24;
    return config.DIAS_FOLLOWUP.includes(WD[p.weekday]) && h >= config.HORARIO_INICIO && h < config.HORARIO_FIM;
  }

  /**
   * Lê o histórico dos cartões de lead no Trello e reconstrói, para conversas que o agente ainda não acompanha,
   * quando o lead falou por último e quando foi a última resposta. No máximo uma vez por hora.
   */
  async _sincronizarHistorico() {
    const t = this.clock();
    if (this.ultSync && t - this.ultSync < 3600e3) return;
    this.ultSync = t;
    for (const [negocio, crm] of Object.entries(this.crms)) {
      if (!crm.leadCards) continue;
      // cartão arquivado ou apagado no Trello: a conversa deixa de ser lead
      if (crm.quadro) {
        const abertos = (await crm.quadro(true)).map((c) => c.nome);
        for (const [chatId, r] of Object.entries(this.store.data.route)) {
          if (r.negocio === negocio && r.key && !abertos.some((n) => n.includes(r.key))) this._naoELead(chatId);
        }
      }
      for (const card of await crm.leadCards()) {
        try {
          const key = ((card.name.split('–').pop() || '').match(/\d{8,}/) || [])[0];
          if (!key) continue;
          let chatId = this.store.data.chatOfKey[key];
          if (chatId && this.store.data.conv[chatId] && (this.store.data.route[chatId] || {}).key) continue; // já acompanhada
          if (!chatId) {
            const achados = this.wa.findChats ? await this.wa.findChats(key).catch(() => []) : [];
            if (achados.length !== 1) continue;
            chatId = this._canon(achados[0].chatId, key);
          }
          if (this.store.data.ignored.includes(chatId)) continue;
          const hist = (await crm.historico(card.id)).filter((h) => !RUIDO.test(h.text));
          const ult = (re) => Math.max(0, ...hist.filter((h) => re.test(h.text)).map((h) => h.ts));
          const lastIn = ult(/^📩 Lead/);
          const lastOut = ult(/^(?:📤|✅ Enviado|✏️ Enviado|🤖 Enviado)/);
          if (!lastIn && !lastOut) continue;
          // só mídia/avisos, sem nenhum texto do lead: não dá para saber se é lead (propaganda costuma ser assim)
          if (!hist.some((h) => /^📩 Lead \([^)]*\): (?!\[)/.test(h.text))) continue;
          const nome = card.name.split('–')[0].trim().replace(/^Lead sem nome$/, '');
          this.store.data.route[chatId] = { negocio, frente: negocio === 'mml' ? 'engenharia' : null,
            ...(this.store.data.route[chatId] || {}), key, name: nome };
          const conv = this._conv(chatId);
          Object.assign(conv, { lastIn, lastOut, outs: hist.filter((h) => h.ts > lastIn && /^(?:📤|✅|✏️|🤖)/.test(h.text)).map((h) => h.ts),
            encerrado: ult(/^❄️ Follow-up encerrado/) > lastIn });
          this.store.save();
        } catch (e) { this.log.error('Erro lendo histórico do cartão', card.name, e.message); }
      }
    }
  }

  /** Chamado periodicamente: retoma conversas paradas há pelo menos FOLLOWUP_INTERVALO_H (1 dia). */
  async tick() {
    const t = this.clock();
    if (!this._horarioPermitido(t)) return;
    await this._sincronizarHistorico().catch((e) => this.log.error('Erro ao sincronizar histórico', e));
    if (this.store.data.pausaGeral) return; // sem retomadas durante a pausa
    const intervalo = config.FOLLOWUP_INTERVALO_H * 3600e3;
    let feitos = 0;
    for (const [chatId, rota] of Object.entries(this.store.data.route)) {
      if (feitos >= config.FOLLOWUP_POR_RODADA) break; // as demais ficam para a próxima rodada (10 min)
      try {
        const c = this.store.data.conv[chatId];
        if (!c || c.encerrado || c.adiadoAte || !rota.key) continue; // adiada: quem cuida é o retornos()
        if (this.store.data.paused.includes(chatId) || this.store.data.ignored.includes(chatId)) continue;

        // sugestões paradas há quase um dia expiram; uma sugestão recente ainda aberta bloqueia a retomada
        for (const d of this.store.openFor(chatId, 'draft')) if (t - d.ts >= intervalo * 0.8) this.store.close(d.code, 'expired');
        if (this.store.openFor(chatId, 'draft').length) continue;

        // parada = tempo desde a última mensagem de qualquer lado (ou da última retomada)
        if (t - Math.max(c.lastIn || 0, c.lastOut || 0, c.lastFollowupAt || 0) < intervalo) continue;
        if (c.followups >= config.FOLLOWUP_MAX_DIAS) { await this._encerrar(chatId, rota, c); continue; }
        if (this._semRespostaHoje(chatId) >= config.MAX_SEM_RESPOSTA_DIA) continue;

        c.followups += 1;
        c.lastFollowupAt = t;
        this.store.save();
        feitos += 1;
        await this._followup(chatId, rota, c);
      } catch (e) { this.log.error('Erro no follow-up', e); }
    }
  }

  /** "Adiar retorno até": sem retomadas até a data (ms). ate = 0 cancela. Se o lead escrever antes, o adiamento cai. */
  async _adiar(chatId, ate) {
    const rota = this.store.data.route[chatId];
    if (!rota || !rota.key) return { ok: false, erro: 'Conversa não encontrada.' };
    if (ate && ate <= this.clock()) return { ok: false, erro: 'Escolha uma data e um horário no futuro.' };
    if (ate > this.clock() + 366 * 86400e3) return { ok: false, erro: 'Escolha uma data em até 1 ano.' };
    const abertas = this.store.openFor(chatId, 'draft');
    if (ate && abertas.some((i) => this.enviando.has(i.code))) return { ok: false, erro: 'Uma resposta está sendo enviada agora. Tente de novo em instantes.' };
    if (ate) for (const i of abertas) { clearTimeout(this.timers.get(i.code)); this.timers.delete(i.code); this.store.close(i.code, 'postponed'); }
    const c = this._conv(chatId);
    c.adiadoAte = ate;
    if (ate) Object.assign(c, { encerrado: false, followups: 0 });
    this.store.save();
    const quando = new Date(ate).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
    const txt = ate ? `⏰ Retorno adiado até ${quando}` : '⏰ Adiamento do retorno cancelado';
    try {
      const crm = this.crms[rota.negocio];
      const card = await crm.findLead(rota.key);
      if (card) await crm.comment(card.id, `${txt} (${now()}).`);
    } catch (e) { this.log.error('Não consegui anotar o adiamento no Trello', e.message); }
    await this._info(`${txt}: *${rota.name || rota.key}*`);
    return { ok: true };
  }

  /** A cada minuto: prepara os retornos adiados que venceram, no horário que você escolheu. */
  async retornos() {
    const t = this.clock();
    for (const l of this.store.data.lembretes.filter((x) => x.ts <= t)) {
      try { await this.wa.notifyOwner(`🔔 Lembrete: ${l.texto}`); } catch (e) { // tenta de novo no próximo minuto
        this.log.error('Lembrete não enviado', e.message); continue;
      }
      this.store.data.lembretes = this.store.data.lembretes.filter((x) => x !== l);
      this.store.save();
      this.atividade.unshift({ ts: Date.now(), text: `🔔 Lembrete: ${l.texto}` });
    }
    for (const [chatId, rota] of Object.entries(this.store.data.route)) {
      const c = this.store.data.conv[chatId];
      if (!c || !c.adiadoAte || c.adiadoAte > t) continue;
      // o computador estava desligado na hora marcada: não escreve para o lead de madrugada
      if (t - c.adiadoAte > 3600e3 && !this._horarioPermitido(t)) continue;
      Object.assign(c, { adiadoAte: 0, followups: 1, lastFollowupAt: t });
      this.store.save();
      const aviso = `⏰ Hora de retornar para *${rota.name || rota.key}* (${this._tag(rota)}).`;
      await this._info(aviso);
      if (this.painel) await Promise.resolve(this.wa.notifyOwner(aviso)).catch((e) => this.log.error('Aviso de retorno', e.message));
      if (this.store.data.paused.includes(chatId)) continue; // você atende essa conversa: só avisa
      try { await this._followup(chatId, rota, c, true); } catch (e) {
        this.log.error('Erro preparando o retorno adiado', e);
        if (!c.adiadoAte && (c.lastIn || 0) < t) { c.adiadoAte = this.clock() + 10 * 60e3; this.store.save(); } // tenta de novo em 10 min
      }
    }
  }

  /** pedido = retorno que você marcou: nunca encerra a conversa por conta própria. */
  async _followup(chatId, rota, c, pedido = false) {
    const crm = this.crms[rota.negocio];
    const ordem = this.chegadas.get(chatId) || 0;
    const card = await crm.findLead(rota.key);
    if (!card) return;
    const hLead = limpar(await crm.comments(card.id)).filter((l) => /^📩 Lead \([^)]*\): (?!\[)/.test(l));
    if (!hLead.length && pedido) return undefined;
    if (!hLead.length) { c.encerrado = true; this.store.save(); return undefined; } // nunca escreveu texto: não insiste
    const horas = (this.clock() - Math.max(c.lastIn || 0, c.lastOut || 0)) / 3600e3;
    const draft = await this.brain.draftReply({
      negocio: rota.negocio, frente: rota.frente, ...(await this._fichas(crm, rota.negocio)),
      historico: limpar(await this._historico(rota.negocio, card.id)), leadNome: rota.name, isNew: false,
      followup: { tentativa: c.followups, max: config.FOLLOWUP_MAX_DIAS, horasSemResposta: horas,
        leadFalouPorUltimo: (c.lastIn || 0) > (c.lastOut || 0) },
    });
    if ((c.lastIn || 0) > (c.lastFollowupAt || 0) || (this.chegadas.get(chatId) || 0) !== ordem) return undefined; // o lead escreveu enquanto preparava
    if (!draft.resposta && pedido) return this._info(`✍️ Não consegui sugerir um retorno para *${rota.name || rota.key}*. Escreva direto pelo WhatsApp.`);
    if (!draft.resposta) return this._encerrar(chatId, rota, c, 'o agente avaliou que não vale insistir');
    const lead = { chatId, key: rota.key, name: rota.name };
    return this._present(card, lead, rota, draft,
      `(conversa parada há ${Math.round(horas)} h)`, { followup: c.followups, ordem });
  }

  async _fichas(crm, negocioKey) {
    const [ficha, aprendizados, manual, exemplos] = await Promise.all([crm.ficha(), crm.aprendizados(),
      crm.manuais ? crm.manuais(negocioKey).catch((e) => { this.log.error('Falha ao ler manuais', e.message); return ''; }) : '',
      crm.exemplos ? crm.exemplos().catch((e) => { this.log.error('Falha ao ler exemplos', e.message); return ''; }) : '']);
    const fotos = crm.fotos ? (await crm.fotos().catch((e) => { this.log.error('Falha ao listar fotos', e.message); return []; })).length : 0;
    return { ficha, aprendizados, manual, exemplos, fotos };
  }

  async _encerrar(chatId, rota, c, motivo) {
    c.encerrado = true;
    this.store.save();
    for (const d of this.store.openFor(chatId, 'draft')) this.store.close(d.code, 'expired');
    const crm = this.crms[rota.negocio];
    const card = await crm.findLead(rota.key);
    const por = motivo || `sem resposta após ${config.FOLLOWUP_MAX_DIAS} dias de tentativa`;
    let movido = false;
    if (card) {
      await crm.comment(card.id, `❄️ Follow-up encerrado (${now()}): ${por}.`);
      const L = config.NEGOCIOS[rota.negocio].lists;
      const etapa = (Object.entries(L).find(([, id]) => id === card.idList) || [card.idList])[0];
      // só move se ainda estava no começo do funil (não mexe em visita/proposta)
      if (['novo', 'conversa', 'qualificado'].includes(etapa)) { await crm.move(card.id, 'perdido'); movido = true; }
    }
    return this._info(`❄️ Encerrei o follow-up de *${rota.name || rota.key}* (${this._tag(rota)}): ${por}.`
      + (movido ? ' Cartão movido para Perdido.' : '') + ' Se ele voltar a escrever, eu retomo.');
  }

  async _erro(e, lead) {
    this.log.error('Erro processando lead', e);
    try { await this.wa.notifyOwner(`⚠️ Erro ao processar mensagem de ${lead.name || lead.key}: ${e.message}`); } catch { /* */ }
  }
}

module.exports = { Agent, HELP };
