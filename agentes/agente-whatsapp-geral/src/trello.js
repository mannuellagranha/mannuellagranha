// Trello como CRM e como memória do agente (API REST). Uma instância por negócio (quadro).
const fs = require('fs');
const path = require('path');
const config = require('./config');
const privacidade = require('./privacidade');

const API = 'https://api.trello.com/1';
// a ligação nem chegou a abrir: repetir é seguro até para POST
const SEM_CONEXAO = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT']);
const digits = (s) => (s || '').replace(/\D/g, '');

const QUALIDADE = {
  A: { nome: 'Qualidade A 🔥', cor: 'green' },
  B: { nome: 'Qualidade B', cor: 'lime' },
  C: { nome: 'Qualidade C', cor: 'orange' },
  D: { nome: 'Qualidade D ❄️', cor: 'red' },
};

class TrelloCRM {
  /** @param negocio  um item de config.NEGOCIOS */
  constructor(negocio, fetchImpl = globalThis.fetch) {
    this.n = negocio;
    this.fetch = fetchImpl;
    this.labelCache = null;
    this.esperar = (ms) => new Promise((r) => setTimeout(r, ms)); // substituível nos testes
  }

  async _req(method, path, params = {}) {
    const qs = new URLSearchParams({ key: config.TRELLO_KEY, token: config.TRELLO_TOKEN, ...params });
    for (let tentativa = 1; ; tentativa++) {
      let erro; let deNovo; let espera = tentativa * tentativa * 1000;
      try {
        const r = await this.fetch(`${API}${path}?${qs}`, { method, signal: AbortSignal.timeout(20e3) });
        if (r.ok) return await r.json();
        erro = new Error(`Trello ${method} ${path}: ${r.status} ${await r.text()}`);
        // POST que deu erro no servidor pode ter sido gravado: repetir duplicaria. No 429 o Trello nem executou.
        deNovo = r.status === 429 || (r.status >= 500 && method !== 'POST');
        if (r.status === 429) espera = Math.min(Number(r.headers && r.headers.get('retry-after')) * 1000 || 10e3, 30e3);
      } catch (e) {
        const codigo = (e.cause && e.cause.code) || e.name;
        erro = new Error(`Trello ${method} ${path}: sem resposta (${codigo})`);
        deNovo = method !== 'POST' || SEM_CONEXAO.has(codigo);
      }
      if (!deNovo || tentativa >= 3) throw erro;
      await this.esperar(espera);
    }
  }

  // ---------- etiquetas ----------
  /** Devolve o id da etiqueta com esse nome no quadro, criando se não existir. */
  async _label(nome, cor) {
    if (!this.labelCache) {
      const existing = await this._req('GET', `/boards/${this.n.boardId}/labels`, { fields: 'name,color', limit: '200' });
      this.labelCache = Object.fromEntries(existing.filter((l) => l.name).map((l) => [l.name.toLowerCase(), l.id]));
    }
    const k = nome.toLowerCase();
    if (!this.labelCache[k]) {
      const l = await this._req('POST', '/labels', { name: nome, color: cor, idBoard: this.n.boardId });
      this.labelCache[k] = l.id;
    }
    return this.labelCache[k];
  }

  /** Troca a etiqueta de qualidade do cartão (Qualidade A/B/C/D). */
  async setQuality(cardId, classe) {
    const ids = {};
    for (const [c, { nome, cor }] of Object.entries(QUALIDADE)) ids[c] = await this._label(nome, cor);
    const card = await this._req('GET', `/cards/${cardId}`, { fields: 'idLabels' });
    for (const [c, id] of Object.entries(ids)) {
      const tem = (card.idLabels || []).includes(id);
      if (c === classe && !tem) await this._req('POST', `/cards/${cardId}/idLabels`, { value: id });
      if (c !== classe && tem) await this._req('DELETE', `/cards/${cardId}/idLabels/${id}`);
    }
  }

  // ---------- leads ----------
  async findLead(key) {
    const cards = await this._req('GET', `/boards/${this.n.boardId}/cards`, { fields: 'name,desc,idList' });
    const k = digits(key);
    return cards.find((c) => k && digits(c.name).includes(k)) || null;
  }

  async getOrCreateLead(key, name, frente) {
    const found = await this.findLead(key);
    if (found) return { card: found, isNew: false };
    const params = {
      idList: this.n.lists.novo,
      name: `${name || 'Lead sem nome'} – ${key}`,
      desc: '(o agente preenche a qualificação aqui)',
      pos: 'top',
    };
    const et = frente && this.n.etiquetas && this.n.etiquetas[frente];
    if (et) params.idLabels = await this._label(et.nome, et.cor).catch(() => undefined);
    if (!params.idLabels) delete params.idLabels;
    const card = await this._req('POST', '/cards', params);
    return { card, isNew: true };
  }

  comment(cardId, text) {
    return this._req('POST', `/cards/${cardId}/actions/comments`, { text: text.slice(0, 16000) });
  }

  async comments(cardId, limit = 50) {
    const acts = await this._req('GET', `/cards/${cardId}/actions`, { filter: 'commentCard', limit: String(limit) });
    return acts.map((a) => a.data.text).reverse(); // mais antigo primeiro
  }

  /** Cartões de lead ainda em andamento (fora da base, de Fechado/Vendido e de Perdido). */
  async leadCards() {
    const fora = [this.n.listaBase, this.n.lists.fechado, this.n.lists.perdido];
    const cards = await this._req('GET', `/boards/${this.n.boardId}/cards`, { fields: 'name,idList' });
    return cards.filter((c) => !fora.includes(c.idList));
  }

  /** Todos os cartões de lead do quadro, com etapa (lista), qualidade e frente. Cache de 20 s. */
  async quadro(forcar = false) {
    if (!forcar && this.qCache && Date.now() - this.qCache.ts < 20e3) return this.qCache.cards;
    const etapaDe = Object.fromEntries(Object.entries(this.n.lists).map(([k, id]) => [id, k]));
    const raw = await this._req('GET', `/boards/${this.n.boardId}/cards`, { fields: 'name,idList,labels,dateLastActivity' });
    const cards = raw.filter((c) => etapaDe[c.idList]).map((c) => {
      const nomes = (c.labels || []).map((l) => l.name || '');
      const q = nomes.map((x) => (x.match(/^Qualidade ([A-D])/) || [])[1]).find(Boolean) || '';
      return { cardId: c.id, nome: c.name, etapa: etapaDe[c.idList], qualidade: q,
        frente: nomes.some((x) => /^solar$/i.test(x)) ? 'solar' : 'engenharia', ultima: Date.parse(c.dateLastActivity) || 0 };
    });
    this.qCache = { ts: Date.now(), cards };
    return cards;
  }

  /** Troca a etiqueta de frente (Engenharia/Solar) do cartão. */
  async setFrente(cardId, frente) {
    if (!this.n.etiquetas) return;
    const card = await this._req('GET', `/cards/${cardId}`, { fields: 'idLabels' });
    for (const [f, { nome, cor }] of Object.entries(this.n.etiquetas)) {
      const id = await this._label(nome, cor);
      const tem = (card.idLabels || []).includes(id);
      if (f === frente && !tem) await this._req('POST', `/cards/${cardId}/idLabels`, { value: id });
      if (f !== frente && tem) await this._req('DELETE', `/cards/${cardId}/idLabels/${id}`);
    }
    this.qCache = null;
  }

  arquivar(cardId) { this.qCache = null; return this._req('PUT', `/cards/${cardId}`, { closed: 'true' }); }

  /** Comentários do cartão com data, do mais antigo para o mais recente. */
  async historico(cardId, limit = 100) {
    const acts = await this._req('GET', `/cards/${cardId}/actions`, { filter: 'commentCard', limit: String(limit) });
    return acts.map((a) => ({ text: a.data.text, ts: Date.parse(a.date) })).reverse();
  }

  move(cardId, stage) {
    const idList = this.n.lists[stage];
    this.qCache = null;
    return idList ? this._req('PUT', `/cards/${cardId}`, { idList }) : null;
  }

  updateDesc(cardId, desc) {
    return this._req('PUT', `/cards/${cardId}`, { desc });
  }

  card(cardId) {
    return this._req('GET', `/cards/${cardId}`, { fields: 'name,desc,idList' });
  }

  // ---------- base de conhecimento ----------
  async ficha() {
    const c = await this.card(this.n.ficha);
    const extras = (await this.comments(this.n.ficha, 100)).map(privacidade.daFicha);
    return c.desc + (extras.length ? `\n\n## Informações acrescentadas depois\n${extras.map((e) => `- ${e}`).join('\n')}` : '');
  }

  async aprendizados() {
    const c = await this.card(this.n.aprendizados);
    const extras = (await this.comments(this.n.aprendizados, config.MAX_APRENDIZADOS)).map(privacidade.aprendizado);
    return c.desc + (extras.length ? `\n\n## Lições registradas (mais recentes por último)\n${extras.join('\n---\n')}` : '');
  }

  /**
   * Orientações longas: todo cartão da lista de base cujo nome começa com 📘 (descrição inteira + comentários)
   * e os arquivos .md/.txt da pasta orientacoes/<negócio>/.
   */
  async manuais(negocioKey) {
    const partes = [];
    if (this.n.listaBase) {
      const cards = await this._req('GET', `/lists/${this.n.listaBase}/cards`, { fields: 'name,desc' });
      for (const c of cards.filter((x) => x.name.trim().startsWith('📘'))) {
        const extras = await this.comments(c.id, 50);
        partes.push(`## ${c.name.replace('📘', '').trim()}\n${c.desc}${extras.length ? `\n${extras.map((e) => `- ${e}`).join('\n')}` : ''}`);
      }
    }
    const dir = path.join(config.ORIENTACOES_DIR, negocioKey || '');
    if (negocioKey && fs.existsSync(dir)) {
      for (const f of fs.readdirSync(dir).filter((x) => /\.(md|txt)$/i.test(x)).sort()) {
        partes.push(`## ${f.replace(/\.(md|txt)$/i, '')}\n${fs.readFileSync(path.join(dir, f), 'utf8')}`);
      }
    }
    return partes.join('\n\n');
  }

  /**
   * Respostas reais do Mannuel nas conversas dos leads deste quadro (o que o lead disse → o que ele respondeu).
   * Sai sem dados pessoais: isto entra na conversa com outros leads.
   * Lê os cartões de lead mais recentes; resultado em cache por 10 minutos.
   */
  async exemplos(max = 14) {
    if (this.exCache && Date.now() - this.exCache.ts < 10 * 60e3) return this.exCache.txt;
    const cards = await this._req('GET', `/boards/${this.n.boardId}/cards`, { fields: 'name,idList,dateLastActivity' });
    const leads = cards.filter((c) => c.idList !== this.n.listaBase)
      .sort((a, b) => String(b.dateLastActivity || '').localeCompare(String(a.dateLastActivity || ''))).slice(0, 8);
    const pares = [];
    for (const c of leads) {
      let lead = [];
      for (const t of await this.comments(c.id, 60)) {
        let m;
        if ((m = t.match(/^📩 Lead \([^)]*\): ([\s\S]*)$/))) {
          if (!m[1].startsWith('[')) lead.push(m[1].trim());
        } else if ((m = t.match(/^(?:📤 Mannuel respondeu direto|✏️ Enviado \(versão do Mannuel\)|📤 Mannuel) \([^)]*\): ([\s\S]*)$/))) {
          const r = m[1].trim();
          if (r.startsWith('[') || r.length < 3 || r.length > 350) continue; // mídia, aviso automático ou texto longo demais para servir de modelo
          if (lead.length) pares.push(`Lead: ${privacidade.falaDoLead(lead.join('\n')).replace(/\n/g, ' / ').slice(0, 220)}\nMannuel: ${privacidade.semDadosDoLead(r).slice(0, 320)}`);
          lead = [];
        } else if (/^(✅|🤖) Enviado/.test(t)) {
          lead = []; // resposta do agente: não é exemplo do Mannuel
        }
      }
    }
    const txt = pares.slice(-max).join('\n---\n');
    this.exCache = { ts: Date.now(), txt };
    return txt;
  }

  /** Fotos = imagens anexadas ao cartão da Ficha (lista em cache por 5 min). */
  async fotos() {
    if (this.fotoCache && Date.now() - this.fotoCache.ts < 5 * 60e3) return this.fotoCache.lista;
    const atts = await this._req('GET', `/cards/${this.n.ficha}/attachments`, { fields: 'name,url,mimeType,bytes,fileName,isUpload' });
    const lista = atts.filter((a) => a.isUpload !== false && /^image\//.test(a.mimeType || '')
      && !/n[aã]o[ _-]?enviar/i.test(a.name || '') && (a.bytes || 0) < 15e6)
      .sort((a, b) => (a.name || '').localeCompare(b.name || '')).slice(0, config.FOTOS_MAX);
    this.fotoCache = { ts: Date.now(), lista };
    return lista;
  }

  /** Baixa as fotos para uma pasta local (só o que ainda não foi baixado) e devolve os caminhos. */
  async baixarFotos(dir) {
    fs.mkdirSync(dir, { recursive: true });
    const arquivos = [];
    for (const a of await this.fotos()) {
      const ext = (a.mimeType.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
      const arq = path.join(dir, `${a.id}.${ext}`);
      if (!fs.existsSync(arq) || fs.statSync(arq).size !== a.bytes) {
        const r = await this.fetch(a.url, { signal: AbortSignal.timeout(60e3), headers: {
          Authorization: `OAuth oauth_consumer_key="${config.TRELLO_KEY}", oauth_token="${config.TRELLO_TOKEN}"` } });
        if (!r.ok) throw new Error(`Trello: não consegui baixar a foto "${a.name}" (${r.status})`);
        fs.writeFileSync(arq, Buffer.from(await r.arrayBuffer()));
      }
      arquivos.push(arq);
    }
    return arquivos;
  }

  // cartões compartilhados por todas as conversas: nada de dados pessoais de um lead (src/privacidade.js)
  addInfoFicha(t) { return this.comment(this.n.ficha, privacidade.daFicha(t)); }
  addAprendizado(t) { return this.comment(this.n.aprendizados, privacidade.aprendizado(t)); }
  addPendente(t) { return this.comment(this.n.pendentes, privacidade.pendente(t)); }
}

module.exports = { TrelloCRM, digits, QUALIDADE };
