require('../apoio-testes/ambiente');
process.env.AGRUPAR_S = '0';
process.env.AUTONOMIA = 'sim';
process.env.VETO_MIN = '0';
process.env.IMOVEL_ESPERA_MAX_MIN = '0';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const config = require('../src/config');
const { Agent } = require('../src/agent');
const { Store } = require('../src/store');
const { TrelloCRM } = require('../src/trello');
const { toDraft } = require('../src/brain');
const { veioDeAnuncio } = require('../src/observador');
const { recuperar } = require('../src/recuperar');

const z = (ms) => new Promise((r) => setTimeout(r, ms));
const pasta = () => fs.mkdtempSync(path.join(os.tmpdir(), 'agente-'));

function setup({ rota = true, store = new Store(null), ...o } = {}) {
  const s = { o, notas: [], enviados: [], fotos: 0, avisos: [], historicos: [], t: Date.parse('2026-12-29T15:00:00Z'), triagem: { categoria: 'outro', motivo: 'dúvida' } };
  const falhaTrello = () => { if (o.trelloFora) throw new Error('Trello 503'); };
  const crm = { async findLead() { falhaTrello(); return { id: 'i', name: 'Ana' }; }, async comment(i, t) { falhaTrello(); s.notas.push(t); },
    async comments() { falhaTrello(); return s.notas.slice(); }, async move() {}, async updateDesc() {}, async setQuality() {}, async ficha() { return ''; },
    async aprendizados() { return ''; }, async addAprendizado() {}, async addPendente() {}, async fotos() { return [1]; }, async baixarFotos() { return ['f']; } };
  if (!rota) { crm.findLead = async () => null; crm.getOrCreateLead = async () => ({ card: { id: 'i', name: 'Ana' }, isNew: true }); }
  const brain = { async classify() { return s.triagem; },
    async draftReply(a) { s.historicos.push(a.historico); await z(2); if (o.claudeFora) throw new Error('529 overloaded');
      return toDraft({ resposta: `resposta de número ${s.historicos.length}`, etapa: 'conversa', confianca: 'alta', enviar_fotos: Boolean(o.fotos) }); } };
  // como o index.js: digita por um tempo e confere podeEnviar no último instante
  const wa = { sendToLead: async (c, t, pode = () => true) => { await z(o.digitando || 0); if (!pode()) throw new Error('cancelado'); s.enviados.push(t); await z(o.saindo || 0); },
    sendPhotos: async () => { s.fotos += 1; }, notifyOwner: async (t) => { s.avisos.push(t); } };
  s.nova = (st) => { const a = new Agent({ wa, crms: { imovel: crm, mml: crm }, brain, store: st, log: { error() {}, info() {} } }); a.clock = () => s.t; return a; };
  s.agent = s.nova(store);
  if (rota) s.agent.store.data.route.a = { negocio: 'imovel', frente: null, key: '1', name: 'Ana' };
  let n = 0;
  s.msg = (text, extra) => s.agent.onLeadMessage({ msgId: `m${++n}`, chatId: 'a', key: '1', name: 'Ana', kind: 'chat', text, ...extra });
  return s;
}

test('texto enviado com fotos entra no histórico', async () => {
  const s = setup({ fotos: true });
  await s.msg('quero saber mais');
  assert.equal(s.fotos, 1);
  const i = s.notas.findIndex((x) => /🤖 Enviado automaticamente .*resposta de número 1/.test(x));
  assert.ok(i > 0 && i < s.notas.findIndex((x) => x.startsWith('📷')));
  await s.msg('e o valor?');
  assert.ok(s.historicos[1].some((x) => x.includes('resposta de número 1')));
  assert.equal(s.fotos, 1); // o álbum não vai duas vezes em seguida
});

test('lead escreve enquanto a resposta automática está sendo digitada: recebe uma só', async () => {
  const s = setup({ digitando: 40 });
  const p = s.msg('qual a parcela?'); await z(20);
  await Promise.all([p, s.msg('ou só à vista?')]);
  assert.deepEqual(s.enviados, ['resposta de número 2']);
  assert.ok(s.historicos[1].some((x) => x.includes('parcela')) && s.historicos[1].some((x) => x.includes('à vista')));
  assert.equal(s.agent.store.openItems().length, 0);
});

test('lead escreve logo depois de a resposta sair: a próxima já conhece a anterior', async () => {
  const s = setup({ saindo: 40 });
  const p = s.msg('oi'); await z(20);
  assert.equal(s.enviados.length, 1);
  await Promise.all([p, s.msg('tem garagem?')]);
  assert.ok(s.historicos[1].some((x) => x.includes('resposta de número 1')));
});

test('você responde no celular enquanto o agente digita: a dele não sai', async () => {
  const s = setup({ digitando: 40 });
  const p = s.msg('oi'); await z(20);
  await s.agent.onManualReply({ chatId: 'a', key: '1', text: 'eu respondo' }); await p;
  assert.deepEqual(s.enviados, []);
  assert.equal(s.agent.store.openItems().length, 0);
});

for (const [quem, chave] of [['Trello', 'trelloFora'], ['Claude', 'claudeFora']]) {
  test(`${quem} fora do ar: a mensagem fica guardada e é tratada depois, sem repetir anotação`, async () => {
    const s = setup({ [chave]: true });
    await s.msg('oi');
    assert.equal(s.enviados.length, 0); assert.equal(s.agent.store.data.fila.length, 1);
    assert.match(s.avisos[0], /tento de novo/);
    await s.agent.reprocessar(); // ainda não deu 1 minuto
    s.o[chave] = false; s.t += 61e3;
    await s.agent.reprocessar();
    assert.equal(s.enviados.length, 1); assert.equal(s.agent.store.data.fila.length, 0);
    assert.equal(s.notas.filter((x) => x.startsWith('📩')).length, 1);
    assert.equal(s.avisos.filter((x) => /tento de novo/.test(x)).length, 1);
  });
}

test('falha longa: a resposta atrasada espera aprovação; depois de um dia avisa e desiste', async () => {
  const s = setup({ trelloFora: true });
  await s.msg('oi'); s.t += 20 * 60e3; s.o.trelloFora = false;
  await s.agent.reprocessar();
  assert.equal(s.enviados.length, 0); assert.equal(s.agent.store.openFor('a', 'draft').length, 1);
  const d = setup({ trelloFora: true });
  await d.msg('oi'); d.t += 25 * 3600e3; await d.agent.reprocessar();
  assert.equal(d.agent.store.data.fila.length, 0); assert.match(d.avisos.at(-1), /Responda direto/);
});

test('Trello cai depois do envio: a anotação vai mais tarde e já conta no histórico', async () => {
  const s = setup();
  s.agent.wa.sendToLead = async (c, t) => { s.enviados.push(t); s.o.trelloFora = true; };
  await s.msg('oi');
  assert.equal(s.enviados.length, 1); assert.equal(s.agent.store.data.notas.length, 1);
  s.o.trelloFora = false;
  assert.ok((await s.agent._historico('imovel', 'i')).some((x) => x.includes('resposta de número 1')));
  await s.agent.reprocessar();
  assert.equal(s.agent.store.data.notas.length, 0); assert.ok(s.notas.some((x) => x.includes('resposta de número 1')));
  assert.equal(s.enviados.length, 1);
});

test('queda no meio do tratamento: ao religar, a mensagem ainda está lá e pede aprovação', async () => {
  const dir = pasta(); const arq = path.join(dir, 'estado.json');
  const s = setup({ trelloFora: true, store: new Store(arq) });
  await s.msg('oi'); s.o.trelloFora = false;
  s.agent = s.nova(new Store(arq));
  await s.agent.reprocessar();
  assert.equal(s.enviados.length, 0); assert.equal(s.agent.store.openFor('a', 'draft').length, 1);
  fs.rmSync(dir, { recursive: true });
});

test('estado cortado volta da cópia; sem cópia, liga a pausa geral', () => {
  const dir = pasta(); const arq = path.join(dir, 'estado.json');
  const st = new Store(arq); st.data.ignored = ['x']; st.save();
  assert.deepEqual(fs.readdirSync(dir).sort(), ['estado.json', 'estado.json.bak']);
  fs.writeFileSync(arq, '{"next":9,"ignored":["x"');
  const v = new Store(arq);
  assert.equal(v.situacao, 'copia'); assert.deepEqual(v.data.ignored, ['x']);
  assert.ok(fs.existsSync(`${arq}.corrompido`));
  fs.writeFileSync(arq, ''); fs.writeFileSync(`${arq}.bak`, '\0\0\0');
  const p = new Store(arq);
  assert.equal(p.situacao, 'perdido'); assert.equal(p.data.pausaGeral, true); assert.equal(p.add('draft', {}, {}), 1);
  assert.equal(new Store(path.join(dir, 'outro.json')).situacao, 'novo');
  fs.rmSync(dir, { recursive: true });
});

test('Trello: repete o que é seguro repetir e nunca duplica um POST', async () => {
  const roda = async (method, respostas) => {
    let n = 0;
    const crm = new TrelloCRM(config.NEGOCIOS.imovel, async () => { const r = respostas[n++]; if (r instanceof Error) throw r;
      return { ok: r === 200, status: r, headers: { get: () => null }, json: async () => ({}), text: async () => '' }; });
    crm.esperar = async () => {};
    const ok = await crm._req(method, '/x').then(() => true, () => false);
    return [ok, n];
  };
  const caiu = (code) => Object.assign(new TypeError('fetch failed'), { cause: { code } });
  assert.deepEqual(await roda('GET', [503, 429, 200]), [true, 3]);
  assert.deepEqual(await roda('GET', [503, 503, 503]), [false, 3]);
  assert.deepEqual(await roda('GET', [401]), [false, 1]);
  assert.deepEqual(await roda('POST', [429, 200]), [true, 2]);
  assert.deepEqual(await roda('POST', [caiu('ENOTFOUND'), 200]), [true, 2]);
  assert.deepEqual(await roda('POST', [503]), [false, 1]);
  assert.deepEqual(await roda('POST', [caiu('ECONNRESET')]), [false, 1]);
});

test('lead do anúncio entra no imóvel mesmo com a triagem em dúvida; pedido para a MML e corretor não', async () => {
  const rota = async (text, extra, triagem) => {
    const s = setup({ rota: false }); if (triagem) s.triagem = triagem;
    await s.msg(text, extra); return (s.agent.store.data.route.a || {}).negocio;
  };
  assert.equal(await rota('Olá, vi seu anúncio de apartamento com 1 quarto e gostaria de mais informações'), 'imovel');
  assert.equal(await rota('oi', { anuncio: true }), 'imovel');
  assert.equal(await rota('oi'), undefined);
  assert.equal(await rota('quero placa solar', { anuncio: true }, { categoria: 'mml_solar' }), 'mml');
  assert.equal(await rota('Sou corretor, vi seu anúncio de apartamento'), undefined);
});

test('triagem fora do ar não joga o contato nas ignoradas', async () => {
  const s = setup({ rota: false }); s.triagem = { categoria: 'outro', motivo: 'falha na triagem: 529' };
  await s.msg('quero um laudo');
  assert.deepEqual(s.agent.store.data.ignored, []);
  s.triagem = { categoria: 'mml_engenharia' }; s.t += 61e3; await s.agent.reprocessar();
  assert.equal(s.agent.store.data.route.a.negocio, 'mml');
});

test('recupera o que chegou com o agente desligado', async () => {
  const s = setup({ rota: false });
  const agora = Date.now(); let n = 0;
  const m = (min, body, fromMe = false, type = 'chat') => ({ id: { _serialized: `${fromMe}_c@c.us_ABCDEF0123456${n++}` }, timestamp: Math.floor((agora - min * 60e3) / 1000), body, fromMe, type, _data: {} });
  const conversa = (id, msgs, isGroup = false) => ({ id: { _serialized: id }, isGroup, timestamp: msgs.at(-1).timestamp, getContact: async () => ({ pushname: 'Bia' }), fetchMessages: async () => msgs });
  const chats = [
    conversa('1@c.us', [m(500, 'antiga'), m(50, 'Olá, vi seu anúncio de apartamento'), m(49, 'Quanto custa?')]),
    conversa('2@c.us', [m(50, 'vi seu anúncio do imóvel'), m(40, 'Oi! R$ 155 mil', true)]),
    conversa('3@g.us', [m(30, 'grupo')], true),
    conversa('4@c.us', [m(30, 'oi filho')]),
    conversa('5@c.us', [m(30, 'só eu falei', true)]),
  ];
  const op = { client: { getChats: async () => chats }, agent: s.agent, desde: agora - 60 * 60e3, tipos: new Set(['chat']), marca: '\u200b',
    atende: (c, id) => id !== '4@c.us', telefone: async (id) => id.split('@')[0], ouvir: async () => '', ehAudio: () => false, veioDeAnuncio, log: { info() {}, error() {} } };
  assert.equal(await recuperar(op), 2);
  assert.deepEqual(Object.keys(s.agent.store.data.route).sort(), ['1@c.us', '2@c.us']);
  assert.equal(s.enviados.length, 0); // nada recuperado sai sozinho
  assert.equal(s.agent.store.openFor('1@c.us', 'draft').length, 1);
  assert.equal(s.agent.store.openFor('2@c.us', 'draft').length, 0); // você já tinha respondido
  assert.ok(!s.notas.some((x) => x.includes('antiga'))); assert.ok(s.notas.some((x) => /^📤 Mannuel respondeu direto .*155/.test(x)));
  assert.equal(await recuperar(op), 0); // de novo: nada repetido
  await assert.rejects(recuperar({ ...op, client: { getChats: async () => { throw new Error('página fechou'); } } }));
});
