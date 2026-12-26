require('../apoio-testes/ambiente');
process.env.VETO_MIN = '3';
const test = require('node:test');
const assert = require('node:assert');
const { Agent } = require('../src/agent');
const { Store } = require('../src/store');
const { toDraft } = require('../src/brain');

function setup() {
  const notas = []; const avisos = []; const estado = { falha: false, resposta: 'Oi! Podemos retomar?', chamadas: 0 };
  const crm = { async findLead() { return { id: 'i1', name: 'Lead – 5551900000001', idList: 'x' }; }, async comment(id, t) { notas.push(t); },
    async comments() { return ['📩 Lead (01/01 10:00): Me chama depois']; }, async move() {}, async updateDesc() {}, async setQuality() {},
    async ficha() { return ''; }, async aprendizados() { return ''; } };
  const brain = { async draftReply() { estado.chamadas++; if (estado.falha) throw new Error('fora do ar'); return toDraft({ resposta: estado.resposta, etapa: 'conversa', confianca: 'media' }); } };
  const agent = new Agent({ wa: { sendToLead: async () => {}, notifyOwner: async (t) => avisos.push(t) }, crms: { imovel: crm, mml: crm }, brain,
    store: new Store(null), log: { error() {}, info() {} } });
  agent.painel = 'http://localhost';
  let t = Date.parse('2026-12-28T13:00:00Z'); // segunda, 10h em São Paulo
  agent.clock = () => t;
  agent.store.data.route.c = { negocio: 'imovel', frente: null, key: '5551900000001', name: 'Lead' };
  agent._registrarEntrada('c');
  agent.store.data.ultSync = t; agent._sincronizarHistorico = async () => {};
  return { agent, notas, avisos, estado, em: (x) => { t = Date.parse(x); } };
}
const ATE = Date.parse('2026-12-31T17:30:00Z');

test('adiar: descarta a sugestão, some da tela inicial, não retoma antes e retorna na hora', async () => {
  const { agent, notas, avisos, estado, em } = setup();
  agent.store.add('draft', { chatId: 'c', key: '1', negocio: 'imovel', cardId: 'i1' }, { cardName: 'x', resposta: 'oi' });
  assert.equal((await agent.painelAcao('adiar', { chatId: 'c', ate: ATE })).ok, true);
  assert.match(notas[0], /Retorno adiado até 31\/12\/2026,? 14:30/);
  const e = agent.painelEstado();
  assert.deepEqual([e.pend.length, e.conversas.length, e.adiadas, e.classificadas], [0, 0, 1, 0]);
  em('2026-12-30T13:00:00Z');
  await agent.tick(); await agent.retornos();
  assert.equal(estado.chamadas, 0);
  em('2026-12-31T17:30:20Z');
  await agent.retornos(); await agent.retornos();
  assert.equal(estado.chamadas, 1);
  assert.equal(agent.painelEstado().pend[0].resposta, 'Oi! Podemos retomar?');
  assert.ok(avisos.some((a) => /Hora de retornar/.test(a)));
});

test('adiar: se o lead escrever antes, o adiamento cai; também dá para cancelar', async () => {
  const { agent } = setup();
  await agent.painelAcao('adiar', { chatId: 'c', ate: ATE });
  agent._registrarEntrada('c');
  assert.equal(agent.painelEstado().conversas.length, 1);
  await agent.painelAcao('adiar', { chatId: 'c', ate: ATE });
  assert.equal((await agent.painelAcao('adiar', { chatId: 'c', ate: 0 })).ok, true);
  assert.equal(agent.painelEstado().adiadas, 0);
});

test('adiar: recusa data passada e conversa desconhecida', async () => {
  const { agent } = setup();
  assert.equal((await agent.painelAcao('adiar', { chatId: 'c', ate: 1000 })).ok, false);
  assert.equal((await agent.painelAcao('adiar', { chatId: 'zzz', ate: ATE })).ok, false);
});

test('retorno vencido com o computador desligado espera o horário permitido; falha tenta de novo', async () => {
  const { agent, estado, em } = setup();
  await agent.painelAcao('adiar', { chatId: 'c', ate: ATE });
  em('2027-01-01T06:00:00Z'); // 3h da manhã
  await agent.retornos();
  assert.equal(estado.chamadas, 0);
  em('2027-01-01T13:00:00Z');
  estado.falha = true;
  await agent.retornos();
  assert.equal(agent.store.data.conv.c.adiadoAte, Date.parse('2027-01-01T13:10:00Z'));
});

test('retorno marcado por você nunca encerra a conversa sozinho; conversa pausada só avisa', async () => {
  const { agent, estado, avisos, em } = setup();
  estado.resposta = '';
  await agent.painelAcao('adiar', { chatId: 'c', ate: ATE });
  em('2026-12-31T17:31:00Z');
  await agent.retornos();
  assert.equal(agent.store.data.conv.c.encerrado, false);
  await agent.painelAcao('adiar', { chatId: 'c', ate: ATE + 86400e3 });
  await agent.painelAcao('conversa', { chatId: 'c', modo: 'pausada' });
  em('2027-01-01T17:31:00Z');
  const n = estado.chamadas; const a = avisos.length;
  await agent.retornos();
  assert.equal(estado.chamadas, n);
  assert.equal(avisos.length, a + 1);
});
