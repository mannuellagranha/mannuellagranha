require('../apoio-testes/ambiente');
process.env.AGRUPAR_S = '0';
process.env.AUTONOMIA = 'sim';
process.env.VETO_MIN = '1';
delete process.env.IMOVEL_ESPERA_MAX_MIN;
const test = require('node:test');
const assert = require('node:assert');
const config = require('../src/config');
const { Agent } = require('../src/agent');
const { Store } = require('../src/store');
const { Brain, toDraft } = require('../src/brain');

function setup(t, store = new Store(null)) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.parse('2026-12-29T15:00:00Z') });
  const enviados = []; const notas = [];
  const crm = { async findLead() { return { id: 'i1', name: 'Ana' }; }, async comment(id, x) { notas.push(x); }, async comments() { return notas; },
    async move() {}, async updateDesc() {}, async setQuality() {}, async ficha() { return ''; }, async aprendizados() { return ''; } };
  const brain = { async draftReply() { return toDraft({ resposta: 'Tem interesse em conhecer?', etapa: 'conversa', confianca: 'alta' }); } };
  const agent = new Agent({ wa: { sendToLead: async (c, x) => enviados.push([Date.now(), x]), notifyOwner: async () => {} },
    crms: { imovel: crm, mml: crm }, brain, store, log: { error() {}, info() {} } });
  agent.painel = 'x';
  let n = 0;
  const chega = (negocio = 'imovel', chatId = 'a') => {
    agent.store.data.route[chatId] = { negocio, frente: negocio === 'mml' ? 'solar' : null, key: chatId, name: 'Ana' };
    return agent.onLeadMessage({ msgId: `m${++n}`, chatId, key: chatId, name: 'Ana', kind: 'chat', text: `oi ${n}` });
  };
  const passa = async (min) => { t.mock.timers.tick(min * 60e3); for (let i = 0; i < 20; i++) await Promise.resolve(); };
  return { agent, enviados, chega, passa };
}

test('imóvel: resposta automática sai em tempo sorteado, entre 1 e 8 minutos; MML mantém o VETO_MIN', (t) => {
  const { agent } = setup(t);
  const v = Array.from({ length: 500 }, () => agent._espera('imovel'));
  assert.ok(v.every((x) => x >= 1 && x <= 8));
  assert.ok(Math.max(...v) - Math.min(...v) > 4);
  assert.equal(agent._espera('mml'), config.VETO_MIN);
});

test('imóvel: nova mensagem durante a espera não empurra a resposta para depois do prazo', async (t) => {
  t.mock.method(Math, 'random', () => 0.999);
  const s = setup(t);
  const t0 = Date.now();
  await s.chega(); await s.passa(6);
  assert.equal(s.enviados.length, 0);
  assert.ok(s.agent.painelEstado().pend[0].envioEm > Date.now());
  await s.chega(); await s.passa(2.1);
  assert.equal(s.enviados.length, 1);
  assert.ok(s.enviados[0][0] - t0 < 9 * 60e3);
});

test('reinício durante a espera: a resposta passa a esperar a sua aprovação', async (t) => {
  const s = setup(t); await s.chega();
  assert.equal(s.agent.painelEstado().pend[0].auto, true);
  const outro = new Agent({ wa: {}, crms: {}, brain: {}, store: s.agent.store, log: { error() {}, info() {} } });
  assert.equal(outro.painelEstado().pend[0].auto, false);
});

test('imóvel: pergunta o interesse em visitar antes de oferecer dias, também na retomada', async () => {
  const pedidos = [];
  const brain = new Brain({ messages: { create: async (p) => { pedidos.push(p); return { content: [{ type: 'text', text: '{"resposta":"oi"}' }] }; } } });
  const base = { ficha: 'F', aprendizados: '', historico: [], followup: { tentativa: 1, max: 3, horasSemResposta: 24 } };
  await brain.draftReply({ ...base, negocio: 'imovel' });
  await brain.draftReply({ ...base, negocio: 'mml', frente: 'solar' });
  assert.match(pedidos[0].system, /SEM citar dia nem horário/);
  assert.match(pedidos[0].system, /valem mesmo que a FICHA/);
  assert.match(pedidos[0].messages[0].content, /interesse em conhecer o imóvel/);
  assert.doesNotMatch(pedidos[1].system, /imóveis populares/);
  assert.match(pedidos[1].messages[0].content, /propor uma visita/);
});
