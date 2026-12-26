require('../apoio-testes/ambiente'); // antes de tudo: sem o config.env de verdade e com IDs fictícios
// Testes do observador de pendências com Trello e Claude simulados (sem rede)
process.env.ANTHROPIC_API_KEY = 'x';
const test = require('node:test');
const assert = require('node:assert');
const { Observador, horasUteis, nomeListaMes, ehListaDoMes } = require('../src/observador');

const PEND = 'LPEND';
const T0 = Date.parse('2026-12-09T13:00:00Z'); // quarta, 10h em São Paulo

function fakeTrello() {
  const t = {
    lists: [{ id: 'L1', name: 'TAREFAS A FAZER', pos: 1 }, { id: PEND, name: 'PENDÊNCIAS WHATSAPP', pos: 2 },
      { id: 'LNOV', name: 'TAREFAS NOVEMBRO/26', pos: 4 }],
    cards: { FIXO: { id: 'FIXO', idList: PEND, name: 'CLIENTES – GRUPOS DE TRABALHO (fixo)', desc: '- Construtora Alfa\n- Condomínio Solar das Flores', idLabels: [], comments: [] } },
    labels: {}, n: 0, calls: [],
    async _req(method, path, p = {}) {
      t.calls.push([method, path, p]);
      let m;
      if (method === 'GET' && (m = path.match(/^\/lists\/(\w+)\/cards$/))) return Object.values(t.cards).filter((c) => c.idList === m[1]);
      if (method === 'GET' && /\/checklists$/.test(path)) return [];
      if (method === 'GET' && /^\/boards\/\w+\/lists$/.test(path)) return t.lists;
      if (method === 'POST' && path === '/lists') { const l = { id: `L${++t.n}`, name: p.name, pos: Number(p.pos) }; t.lists.push(l); return l; }
      if (method === 'POST' && path === '/cards') { const c = { id: `C${++t.n}`, ...p, idLabels: [], comments: [] }; t.cards[c.id] = c; return c; }
      if (method === 'GET' && (m = path.match(/^\/cards\/(\w+)$/))) return t.cards[m[1]];
      if (method === 'PUT' && (m = path.match(/^\/cards\/(\w+)$/))) { Object.assign(t.cards[m[1]], p); return t.cards[m[1]]; }
      if (method === 'POST' && (m = path.match(/^\/cards\/(\w+)\/actions\/comments$/))) { t.cards[m[1]].comments.push(p.text); return {}; }
      if (method === 'POST' && (m = path.match(/^\/cards\/(\w+)\/idLabels$/))) { t.cards[m[1]].idLabels.push(p.value); return {}; }
      throw new Error(`rota não simulada ${method} ${path}`);
    },
    async _label(nome) { t.labels[nome] ||= `LB_${nome}`; return t.labels[nome]; },
  };
  return t;
}

function setup(respostas = []) {
  const trello = fakeTrello();
  const avisos = [];
  const prompts = [];
  let agora = T0;
  const obs = new Observador({
    trello, avisar: async (x) => avisos.push(x), log: { info() {}, error() {} },
    ask: async (system, user) => { prompts.push(user); const r = respostas.shift(); return typeof r === 'function' ? r(user) : (r || {}); },
    clock: () => agora,
    opcoes: { ligado: true, quadro: 'B', listaPendencias: PEND, meusNomes: ['Mannuel'], inicio: 8, fim: 18,
      dias: [1, 2, 3, 4, 5], atrasoClienteH: 4, atrasoDemaisDias: 1, etiqueta: 'atrasado' },
  });
  return { obs, trello, avisos, prompts, passa: (h) => { agora += h * 3600e3; }, agora: () => agora };
}
const dm = (texto, extra = {}) => ({ chatId: '5551911112222@c.us', chatName: 'Pedro Obra', phone: '5551911112222', text: texto, type: 'chat', ...extra });
const cardsPend = (trello) => Object.values(trello.cards).filter((c) => c.idList === PEND && c.id !== 'FIXO');

test('desligado: não registra nem cria nada', async () => {
  const { obs, trello } = setup();
  obs.o.ligado = false;
  obs.registrar(dm('me manda o orçamento?', { ts: T0 }));
  await obs.tick();
  assert.strictEqual(trello.calls.length, 0);
  assert.deepStrictEqual(obs.d.fila, {});
});

test('pedido de trabalho vira cartão com a data no título; resposta relacionada fecha no mês corrente', async () => {
  const { obs, trello, passa } = setup([
    { conversa: 'trabalho', novas: [{ titulo: 'Enviar orçamento do quadro', indice: 0 }] },
    (u) => { assert.match(u, /id \d+: Enviar orçamento/); return { conversa: 'trabalho', resolvidas: [{ id: 1, como: 'enviou o orçamento' }] }; },
  ]);
  obs.registrar(dm('Mannuel, me manda o orçamento do quadro?', { ts: T0 }));
  await obs.tick();
  const [c] = cardsPend(trello);
  assert.ok(c, 'cartão criado');
  assert.match(c.name, /^09\/12\/2026 – Pedro Obra: Enviar orçamento do quadro$/);
  passa(1);
  obs.registrar(dm('Segue o orçamento em anexo', { fromMe: true, ts: T0 + 3600e3 }));
  await obs.tick();
  const dez = trello.lists.find((l) => l.name === 'TAREFAS DEZEMBRO/26');
  assert.ok(dez, 'lista do mês criada');
  assert.strictEqual(trello.cards[c.id].idList, dez.id);
  assert.ok(dez.pos > 2 && dez.pos < 4, 'lista criada logo abaixo de PENDÊNCIAS WHATSAPP');
  assert.ok(trello.cards[c.id].comments.some((x) => /Resolvida/.test(x)));
});

test('resposta sem relação não fecha; esclarecimento vira comentário com pergunta e resposta', async () => {
  const { obs, trello } = setup([
    { conversa: 'trabalho', novas: [{ titulo: 'Definir data da vistoria', indice: 0 }] },
    { conversa: 'trabalho', resolvidas: [], esclarecimentos: [{ id: 1, pergunta: 'Manhã ou tarde?', resposta: 'Manhã' }] },
  ]);
  obs.registrar(dm('Quando você faz a vistoria?', { ts: T0 }));
  await obs.tick();
  obs.registrar(dm('Manhã ou tarde?', { fromMe: true, ts: T0 + 60e3 }));
  obs.registrar(dm('Manhã', { ts: T0 + 120e3 }));
  await obs.tick();
  const [c] = cardsPend(trello);
  assert.strictEqual(c.idList, PEND, 'continua aberto');
  assert.ok(c.comments.some((x) => /Pergunta: Manhã ou tarde\?\nResposta: Manhã/.test(x)));
});

test('conversa pessoal: só "aguardando você", sem assunto, e o texto não volta ao Claude', async () => {
  const { obs, trello, prompts, passa } = setup([{ conversa: 'pessoal', novas: [{ titulo: 'Jantar de domingo', indice: 0 }] }]);
  const mae = (t, x = {}) => ({ chatId: '5551933334444@c.us', chatName: 'Mãe', phone: '5551933334444', text: t, type: 'chat', ...x });
  obs.registrar(mae('Filho, vem jantar domingo?', { ts: T0 }));
  await obs.tick();
  const [c] = cardsPend(trello);
  assert.strictEqual(c.name, '09/12/2026 – Aguardando você: Mãe');
  assert.doesNotMatch(c.name + c.desc, /jantar/i);
  assert.match(c.desc, /Aguardando você há 0 horas/);
  passa(3);
  obs.registrar(mae('??', { ts: T0 + 3 * 3600e3 }));
  await obs.tick();
  assert.strictEqual(prompts.length, 1, 'conversa já classificada como pessoal não vai mais ao Claude');
  assert.match(trello.cards[c.id].desc, /há 3 horas/);
  obs.registrar(mae('vou sim', { fromMe: true, ts: T0 + 3.1 * 3600e3 }));
  await obs.tick();
  assert.notStrictEqual(trello.cards[c.id].idList, PEND);
  assert.doesNotMatch(JSON.stringify(obs.d), /jantar/i, 'nada do assunto no arquivo local');
  assert.strictEqual(trello.cards[c.id].comments.length, 0);
});

test('grupos: só os de clientes e só mensagem que te menciona, responde ou chama pelo nome', async () => {
  const { obs, trello, prompts } = setup([
    (u) => { assert.doesNotMatch(u, /bom dia pessoal/); return { conversa: 'trabalho', novas: [{ titulo: 'Revisar projeto do térreo', indice: 0 }] }; },
  ]);
  const g = (t, x = {}) => ({ chatId: '1203@g.us', isGroup: true, chatName: 'Obra Construtora Alfa', authorName: 'Ana', text: t, type: 'chat', ts: T0, ...x });
  obs.registrar(g('bom dia pessoal'));
  obs.registrar(g('Mannuel, pode revisar o projeto do térreo?'));
  obs.registrar({ chatId: '9999@g.us', isGroup: true, chatName: 'Futebol de quinta', text: 'Mannuel vem hoje?', type: 'chat', ts: T0 });
  await obs.tick();
  assert.strictEqual(prompts.length, 1, 'só o grupo de cliente vai ao Claude');
  const [c] = cardsPend(trello);
  assert.match(c.name, /Obra Construtora Alfa \(Ana\): Revisar projeto/);
  assert.match(c.desc, /cliente \(Construtora Alfa\)/);
  assert.strictEqual(obs.d.fila['9999@g.us'], undefined);
});

test('grupo parecido com cliente pede confirmação no chat "Você"; *observar N inclui', async () => {
  const { obs, avisos, trello } = setup([{ conversa: 'trabalho', novas: [{ titulo: 'Ver orçamento', indice: 0 }] }]);
  obs.registrar({ chatId: '77@g.us', isGroup: true, chatName: 'Residencial Flores', authorName: 'Bia', text: 'Mannuel viu o orçamento?', type: 'chat', ts: T0 });
  await obs.tick();
  assert.match(avisos.join('\n'), /parece ser do cliente "Condomínio Solar das Flores"/);
  assert.strictEqual(cardsPend(trello).length, 0, 'não cria antes da confirmação');
  const code = obs.d.grupos['77@g.us'].code;
  assert.ok(await obs.comando(`*observar ${code}`));
  await obs.tick();
  assert.strictEqual(cardsPend(trello).length, 1);
});

test('atraso: 4 horas úteis para cliente, 1 dia útil para os demais', async () => {
  const { obs, trello, passa } = setup([
    { conversa: 'trabalho', novas: [{ titulo: 'Responder fornecedor', indice: 0 }] },
  ]);
  obs.registrar(dm('Preciso da confirmação do pedido', { ts: T0 }));
  await obs.tick();
  const [c] = cardsPend(trello);
  passa(5); await obs.tick();
  assert.strictEqual(c.idLabels.length, 0, 'não-cliente: 5 h ainda não é 1 dia útil');
  passa(20); await obs.tick(); // quinta 11h: 10 h úteis passadas
  assert.deepStrictEqual(c.idLabels, ['LB_atrasado']);
  const cli = obs._criar({ chatId: 'x', tipo: 'cliente', cliente: 'Alfa', nome: 'Alfa', titulo: 't', desde: Date.parse('2026-12-11T19:00:00Z'), trecho: '' });
  await cli;
  assert.ok(Math.abs(horasUteis(Date.parse('2026-12-11T19:00:00Z'), Date.parse('2026-12-14T13:00:00Z')) - 4) < 0.01,
    'sexta 16h → segunda 10h = 4 horas úteis');
});

test('nunca move cartão fixo; *resolvido N move só para o mês corrente', async () => {
  const { obs, trello } = setup([{ conversa: 'trabalho', novas: [{ titulo: 'X', indice: 0 }] }]);
  obs.registrar(dm('me liga?', { ts: T0 }));
  await obs.tick();
  obs.d.pend.push({ id: 99, status: 'aberta', cardId: 'FIXO', tipo: 'trabalho', desde: T0, chatId: 'z' });
  await obs.comando('*resolvido 99');
  assert.strictEqual(trello.cards.FIXO.idList, PEND);
  await obs.comando('*resolvido 1');
  const card = trello.cards[obs.d.pend.find((p) => p.id === 1).cardId];
  assert.strictEqual(trello.lists.find((l) => l.id === card.idList).name, 'TAREFAS DEZEMBRO/26');
  assert.strictEqual(nomeListaMes(Date.parse('2026-12-31T23:30:00-03:00')), 'TAREFAS DEZEMBRO/26');
  assert.ok(ehListaDoMes('TAREFAS CONCLUÍDAS JANEIRO/27', Date.parse('2027-01-05T12:00:00Z')));
});

test('*privado exclui o contato; *observar com o número volta', async () => {
  const { obs, avisos } = setup();
  await obs.comando('*privado 51 91111-2222');
  obs.registrar(dm('oi', { ts: T0 }));
  assert.deepStrictEqual(obs.d.fila, {});
  await obs.comando('*observar 51911112222');
  obs.registrar(dm('oi', { ts: T0 }));
  assert.strictEqual(Object.keys(obs.d.fila).length, 1);
  assert.match(avisos.join('\n'), /excluído do observador/);
  assert.strictEqual(await obs.comando('*pendentes'), false, '*pendentes continua sendo do agente');
  assert.ok(await obs.comando('*pendências'));
});

test('o observador não tem nenhum caminho de envio a terceiros', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'observador.js'), 'utf8');
  assert.doesNotMatch(src, /sendMessage|sendToLead|sendSeen|sendStateTyping/);
});
