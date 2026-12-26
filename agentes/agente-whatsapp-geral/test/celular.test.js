require('../apoio-testes/ambiente');
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { autorizado, iniciarPainel } = require('../src/painel');
const { Agent } = require('../src/agent');
const { Store } = require('../src/store');

const remoto = { host: 'agente.rede-teste.ts.net', usuario: 'dono@exemplo.invalid' };
const doDono = { host: remoto.host, 'x-forwarded-for': '100.64.0.2', 'tailscale-user-login': remoto.usuario };

test('acesso: só o próprio computador, ou o dono pelo endereço do Tailscale', () => {
  assert.equal(autorizado({ host: 'localhost:3789' }, remoto), true);
  assert.equal(autorizado(doDono, remoto), true);
  const comPorta = { ...remoto, host: `${remoto.host}:8443` }; // Tailscale Serve em outra porta
  assert.equal(autorizado({ ...doDono, host: comPorta.host }, comPorta), true);
  assert.equal(autorizado({ ...doDono, host: 'outro.rede-teste.ts.net:8443' }, comPorta), false);
  assert.equal(autorizado(doDono, {}), false);                                                    // remoto não configurado
  assert.equal(autorizado({ ...doDono, 'tailscale-user-login': 'outro@exemplo.invalid' }, remoto), false);
  assert.equal(autorizado({ host: remoto.host, 'x-forwarded-for': '1.2.3.4' }, remoto), false);   // Funnel: sem login
  assert.equal(autorizado({ host: 'localhost', 'x-forwarded-for': '100.64.0.9' }, remoto), false); // finge ser local
  assert.equal(autorizado({ host: 'localhost', 'tailscale-user-login': 'outro@exemplo.invalid' }, remoto), false);
  assert.equal(autorizado({ ...doDono, host: 'site-malicioso.invalid' }, remoto), false);
  assert.equal(autorizado({}, { host: '', usuario: '' }), false);
});

test('acesso negado vale para todas as rotas do painel', async () => {
  let acoes = 0;
  const agent = { painelEstado: () => ({}), painelPendencias: () => ({}), painelAcao: async () => { acoes++; return { ok: true }; } };
  const p = await iniciarPainel(agent, { porta: 0, log: { error() {} }, remoto });
  const pedir = (method, path, headers) => new Promise((ok, erro) => {
    const r = http.request({ host: '127.0.0.1', port: p.server.address().port, method, path, headers }, (res) => { res.resume(); ok(res.statusCode); });
    r.on('error', erro); r.end();
  });
  try {
    const estranho = { ...doDono, 'tailscale-user-login': 'outro@exemplo.invalid', 'x-painel': '1' };
    for (const [m, u] of [['GET', '/'], ['GET', '/api/estado'], ['GET', '/api/funil'], ['GET', '/api/pendencias'], ['POST', '/api/pausa-geral']]) {
      assert.equal(await pedir(m, u, estranho), 403, u);
    }
    assert.equal(acoes, 0);
    assert.equal(await pedir('POST', '/api/pausa-geral', doDono), 403); // sem o cabeçalho do painel
    assert.equal(await pedir('POST', '/api/pausa-geral', { ...doDono, 'x-painel': '1' }), 200);
    assert.equal(await pedir('GET', '/', doDono), 200);
  } finally { p.server.close(); }
});

function agente(enviar) {
  const crm = { async comment() {}, async comments() { return []; }, async move() {}, async addAprendizado() {}, async ficha() { return ''; }, async aprendizados() { return ''; }, async updateDesc() {}, async card() { return { name: 'x', desc: '' }; } };
  const agent = new Agent({ wa: { sendToLead: enviar, notifyOwner: async () => {} }, crms: { imovel: crm, mml: crm }, brain: {},
    store: new Store(null), log: { error() {}, info() {} } });
  agent.painel = 'http://localhost';
  const code = agent.store.add('draft', { chatId: 'c', key: '1', negocio: 'imovel', cardId: 'i1' }, { cardName: 'x', resposta: 'Olá, tudo bem?', auto: true });
  return { agent, item: agent.store.get(code) };
}

test('pausa geral: nada sai sozinho, mas a sua aprovação continua enviando', async () => {
  const enviados = [];
  const { agent, item } = agente(async (c, t) => { enviados.push(t); });
  agent.timers.set(item.code, setTimeout(() => enviados.push('timer'), 20));
  await agent.painelAcao('pausa-geral', { ligar: true });
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(agent.painelEstado().pausaGeral, true);
  assert.equal(item.payload.auto, false);
  await agent._sendToLead(item, 'automática', false, true);
  assert.deepEqual(enviados, []);
  assert.ok(agent.store.get(item.code));                          // continua esperando você
  assert.equal((await agent.painelAcao('aprovar', { code: item.code })).ok, true);
  assert.deepEqual(enviados, ['Olá, tudo bem?']);
  await agent.painelAcao('pausa-geral', { ligar: false });
  assert.equal(agent.painelEstado().pausaGeral, false);
});

test('pausa geral cancela até a resposta que já estava "digitando…"', async () => {
  const enviados = [];
  const { agent, item } = agente(async (c, t, podeEnviar) => {
    await new Promise((r) => setTimeout(r, 30));
    if (!podeEnviar()) throw new Error('cancelado');
    enviados.push(t);
  });
  const envio = agent._sendToLead(item, 'automática', false, true);
  await agent.painelAcao('pausa-geral', { ligar: true });
  await envio;
  assert.deepEqual(enviados, []);
  assert.ok(agent.store.get(item.code));
});

test('pendências do observador aparecem no painel e podem ser resolvidas', async () => {
  const { agent } = agente(async () => {});
  assert.deepEqual(agent.painelPendencias(), { ligado: false, itens: [] });
  const pend = [{ id: 7, tipo: 'cliente', nome: 'Obra', titulo: 'Enviar orçamento', desde: 2, status: 'aberta' },
    { id: 8, tipo: 'pessoal', nome: 'Ana', titulo: 'assunto', desde: 1, status: 'aberta' }];
  agent.observador = { ligado: true, salvar() {}, _abertas: () => pend.filter((p) => p.status === 'aberta'), async _fechar(p) { p.status = 'fechada'; } };
  assert.deepEqual(agent.painelPendencias().itens.map((p) => [p.id, p.titulo]), [[8, 'Aguardando você'], [7, 'Enviar orçamento']]);
  assert.equal((await agent.painelAcao('resolver-pendencia', { id: 7 })).ok, true);
  assert.equal((await agent.painelAcao('resolver-pendencia', { id: 7 })).ok, false);
});
