require('../apoio-testes/ambiente'); // antes de tudo: sem o config.env de verdade e com IDs fictícios
// Testes do observador de pendências com Trello e Claude simulados (sem rede)
process.env.ANTHROPIC_API_KEY = 'x';
const test = require('node:test');
const assert = require('node:assert');
const { Observador, veioDeAnuncio, horasUteis, nomeListaMes, ehListaDoMes } = require('../src/observador');

const PEND = 'LPEND';
const T0 = Date.parse('2026-12-09T13:00:00Z'); // quarta, 10h em São Paulo

function fakeTrello() {
  const t = {
    lists: [{ id: 'L1', name: 'TAREFAS A FAZER', pos: 1 }, { id: PEND, name: 'PENDÊNCIAS WHATSAPP', pos: 2 },
      { id: 'LNOV', name: 'TAREFAS NOVEMBRO/26', pos: 4 }],
    cards: { FIXO: { id: 'FIXO', idList: PEND, name: 'CLIENTES – GRUPOS DE TRABALHO (fixo)', desc: '- Construtora Alfa\n- Condomínio Solar das Flores', idLabels: [], comments: [] } },
    labels: {}, checklists: {}, n: 0, calls: [],
    async _req(method, path, p = {}) {
      t.calls.push([method, path, p]);
      let m;
      if (method === 'GET' && (m = path.match(/^\/lists\/(\w+)\/cards$/))) return Object.values(t.cards).filter((c) => c.idList === m[1] && !c.closed);
      if (method === 'GET' && (m = path.match(/^\/cards\/(\w+)\/checklists$/))) return Object.values(t.checklists).filter((c) => c.idCard === m[1]);
      if (method === 'POST' && path === '/checklists') { const c = { id: `K${++t.n}`, ...p, checkItems: [] }; t.checklists[c.id] = c; return c; }
      if (method === 'POST' && (m = path.match(/^\/checklists\/(\w+)\/checkItems$/))) { const i = { id: `I${++t.n}`, name: p.name, state: 'incomplete' }; t.checklists[m[1]].checkItems.push(i); return i; }
      if (method === 'PUT' && (m = path.match(/^\/cards\/(\w+)\/checkItem\/(\w+)$/))) { const i = t.itens(m[1]).find((x) => x.id === m[2]); i.state = p.state; return i; }
      if (method === 'DELETE' && (m = path.match(/^\/cards\/(\w+)\/idLabels\/(\w+)$/))) { t.cards[m[1]].idLabels = t.cards[m[1]].idLabels.filter((x) => x !== m[2]); return {}; }
      if (method === 'GET' && /^\/boards\/\w+\/lists$/.test(path)) return t.lists;
      if (method === 'POST' && path === '/lists') { const l = { id: `L${++t.n}`, name: p.name, pos: Number(p.pos) }; t.lists.push(l); return l; }
      if (method === 'POST' && path === '/cards') { const c = { id: `C${++t.n}`, ...p, idLabels: [], comments: [] }; t.cards[c.id] = c; return c; }
      if (method === 'GET' && (m = path.match(/^\/cards\/(\w+)$/))) return t.cards[m[1]];
      if (method === 'PUT' && (m = path.match(/^\/cards\/(\w+)$/))) { Object.assign(t.cards[m[1]], p); return t.cards[m[1]]; }
      if (method === 'POST' && (m = path.match(/^\/cards\/(\w+)\/actions\/comments$/))) { t.cards[m[1]].comments.push(p.text); return {}; }
      if (method === 'POST' && (m = path.match(/^\/cards\/(\w+)\/idLabels$/))) { t.cards[m[1]].idLabels.push(p.value); return {}; }
      throw new Error(`rota não simulada ${method} ${path}`);
    },
    itens(cardId) { return Object.values(t.checklists).filter((c) => c.idCard === cardId).flatMap((c) => c.checkItems); },
    async _label(nome) { t.labels[nome] ||= `LB_${nome}`; return t.labels[nome]; },
  };
  return t;
}

function setup(respostas = [], extra = {}) {
  const trello = fakeTrello();
  const avisos = [];
  const prompts = [];
  let agora = T0;
  const obs = new Observador({
    trello, avisar: async (x) => avisos.push(x), log: { info() {}, error() {} },
    ask: async (system, user) => { prompts.push(user); const r = respostas.shift(); return typeof r === 'function' ? r(user) : (r || {}); },
    clock: () => agora, ...extra,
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
  assert.strictEqual(c.name, '09/12/2026 – Pedro Obra');
  assert.deepStrictEqual(trello.itens(c.id).map((i) => i.name), ['Enviar orçamento do quadro (09/12, nº 1)']);
  assert.match(c.comments[0], /me manda o orçamento/);
  passa(1);
  obs.registrar(dm('Segue o orçamento em anexo', { fromMe: true, ts: T0 + 3600e3 }));
  await obs.tick();
  const dez = trello.lists.find((l) => l.name === 'TAREFAS DEZEMBRO/26');
  assert.ok(dez, 'lista do mês criada');
  assert.strictEqual(trello.cards[c.id].idList, dez.id);
  assert.ok(dez.pos > 2 && dez.pos < 4, 'lista criada logo abaixo de PENDÊNCIAS WHATSAPP');
  assert.ok(trello.cards[c.id].comments.some((x) => /resolvida pela sua resposta/.test(x)));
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
  assert.strictEqual(c.name, '09/12/2026 – Ana (Obra Construtora Alfa)');
  assert.match(trello.itens(c.id)[0].name, /^\[Obra Construtora Alfa\] Revisar projeto/);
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

// ---------- um cartão por pessoa, com checklist
const nova = (titulo, indice = 0, assunto = 'outro') => ({ titulo, indice, assunto });
const trab = (...novas) => ({ conversa: 'trabalho', assunto: 'outro', novas });

test('várias pendências da mesma pessoa: um cartão com checklist, que é atualizado depois', async () => {
  const { obs, trello } = setup([
    trab(nova('Verificar caixa de passagem', 0), nova('Revisar as salas', 1)),
    { ...trab(nova('Enviar ART', 0), nova('revisar as salas', 0)), resolvidas: [{ id: 1, como: 'verificou.' }] },
  ]);
  obs.registrar(dm('verifica a caixa de passagem', { ts: T0 }));
  obs.registrar(dm('e revisa as salas', { ts: T0 + 1e3 }));
  await obs.tick();
  obs.registrar(dm('manda a ART também', { ts: T0 + 60e3 }));
  await obs.tick();
  assert.strictEqual(cardsPend(trello).length, 1);
  const itens = trello.itens(cardsPend(trello)[0].id);
  assert.deepStrictEqual(itens.map((i) => [i.name.split(' (')[0], i.state]),
    [['Verificar caixa de passagem', 'complete'], ['Revisar as salas', 'incomplete'], ['Enviar ART', 'incomplete']]);
  assert.strictEqual(Object.keys(trello.checklists).length, 1);
});

test('mesma pessoa no grupo e na conversa individual: o mesmo cartão', async () => {
  const { obs, trello } = setup([trab(nova('Enviar orçamento')), trab(nova('Revisar térreo'))]);
  obs.registrar(dm('manda o orçamento', { ts: T0 }));
  obs.registrar({ chatId: '1203@g.us', isGroup: true, chatName: 'Obra Construtora Alfa', authorName: 'Pedro', authorPhone: '5551911112222',
    text: 'Mannuel, revisa o térreo?', type: 'chat', ts: T0 });
  await obs.tick();
  assert.strictEqual(cardsPend(trello).length, 1);
  assert.strictEqual(trello.itens(cardsPend(trello)[0].id).length, 2);
});

for (const [como, muda] of [['marcado como concluído', (c) => { c.dueComplete = true; }], ['movido', (c) => { c.idList = 'LNOV'; }],
  ['arquivado', (c) => { c.closed = true; }]]) {
  for (const quando of ['antes da checagem', 'durante a checagem']) {
    test(`cartão ${como} ${quando}: a próxima pendência abre um cartão novo`, async () => {
      let fim = () => {};
      const { obs, trello } = setup([trab(nova('Primeira')), () => { fim(); return trab(nova('Segunda')); }]);
      obs.registrar(dm('primeira?', { ts: T0 }));
      await obs.tick();
      const [a] = cardsPend(trello);
      if (quando === 'antes da checagem') muda(a); else fim = () => muda(a);
      obs.registrar(dm('segunda?', { ts: T0 + 60e3 }));
      await obs.tick();
      const novos = cardsPend(trello).filter((c) => c.id !== a.id);
      assert.strictEqual(novos.length, 1);
      assert.deepStrictEqual(trello.itens(novos[0].id).map((i) => i.name.split(' (')[0]), ['Segunda']);
      assert.strictEqual(trello.itens(a.id).length, 1, 'o cartão concluído não muda');
      if (como === 'marcado como concluído') assert.notStrictEqual(a.idList, PEND, 'vai para a lista do mês');
      assert.strictEqual(obs._abertas().length, 1);
    });
  }
}

test('itens marcados no Trello fecham as pendências; com todos marcados o cartão vai para o mês', async () => {
  const { obs, trello, avisos } = setup([trab(nova('Um'), nova('Dois'), nova('Três'))]);
  obs.registrar(dm('três coisas', { ts: T0 }));
  await obs.tick();
  const [c] = cardsPend(trello);
  const itens = trello.itens(c.id);
  itens[0].state = 'complete';
  await obs.tick();
  assert.strictEqual(obs._abertas().length, 2);
  await obs.comando('*resolvido 2');
  assert.match(avisos.at(-1), /falta 1/);
  assert.strictEqual(c.idList, PEND);
  itens[0].state = 'incomplete'; // desmarcou: volta a ficar pendente
  await obs.tick();
  assert.strictEqual(obs._abertas().length, 2);
  itens.forEach((i) => { i.state = 'complete'; });
  await obs.tick();
  assert.notStrictEqual(c.idList, PEND);
  assert.strictEqual(obs._abertas().length, 0);
  assert.deepStrictEqual(obs.d.cartoes, {});
});

test('etiqueta atrasado sai quando o item atrasado é resolvido', async () => {
  const { obs, trello, passa, agora } = setup([trab(nova('Antiga')), trab(nova('Recente'))]);
  obs.registrar(dm('antiga', { ts: T0 })); await obs.tick();
  passa(25);
  obs.registrar(dm('recente', { ts: agora() })); await obs.tick();
  const [c] = cardsPend(trello);
  assert.deepStrictEqual(c.idLabels, ['LB_atrasado']);
  trello.itens(c.id)[0].state = 'complete';
  await obs.tick();
  assert.deepStrictEqual(c.idLabels, []);
  assert.strictEqual(c.idList, PEND);
});

test('cartões do formato antigo são reunidos num só, em checklist', async () => {
  const { obs, trello } = setup([trab(nova('Nova'))]);
  for (const [i, t] of ['Limitar a 75 kW', 'Enviar diagrama'].entries()) {
    trello.cards[`V${i}`] = { id: `V${i}`, idList: PEND, name: `09/12/2026 – Pedro Obra: ${t}`, desc: '', idLabels: [], comments: [] };
    obs.d.pend.push({ id: 50 + i, status: 'aberta', chatId: '5551911112222@c.us', tipo: 'trabalho', nome: 'Pedro Obra', autor: '', titulo: t, desde: T0, cardId: `V${i}` });
  }
  obs.registrar(dm('mais uma', { ts: T0 }));
  await obs.tick();
  assert.deepStrictEqual(cardsPend(trello).filter((c) => !c.closed).map((c) => c.name), ['09/12/2026 – Pedro Obra']);
  assert.deepStrictEqual(trello.itens('V0').map((i) => i.name.split(' (')[0]), ['Limitar a 75 kW', 'Enviar diagrama', 'Nova']);
  assert.ok(trello.cards.V1.closed, 'arquivado, não apagado');
});

// ---------- filtro de assunto
const imovel = { conversa: 'pessoal', assunto: 'imovel', novas: [nova('Informar valor do apartamento', 0, 'imovel')] };

test('imóvel vindo de anúncio não entra no Trello; sem sinal de anúncio, entra', async () => {
  for (const [nome, ev, extra, resp, cartoes] of [
    ['clique no anúncio', { anuncio: true }, {}, imovel, 0],
    ['lead do imóvel no agente', {}, { leadImovel: () => true }, imovel, 0],
    ['texto cita o anúncio', {}, {}, { ...imovel, origem_anuncio: true }, 0],
    ['sem sinal de anúncio', {}, {}, { ...imovel, conversa: 'trabalho' }, 1],
    ['anúncio, mas assunto é projeto', { anuncio: true }, {}, trab(nova('Enviar orçamento')), 1],
  ]) {
    const { obs, trello } = setup([resp], extra);
    obs.registrar(dm('Olá, qual a localização e valor?', { ts: T0, ...ev }));
    await obs.tick();
    assert.strictEqual(cardsPend(trello).length, cartoes, nome);
    assert.deepStrictEqual(obs.d.fila, {}, nome);
  }
});

test('interessado no imóvel antes tratado como pessoal deixa de gerar "aguardando você"', async () => {
  const { obs, trello } = setup([imovel], { leadImovel: () => true });
  obs.d.chats['5551911112222@c.us'] = { nome: 'Pedro Obra', tipo: 'pessoal' };
  obs.registrar(dm('e aí, quanto é?', { ts: T0 }));
  await obs.tick();
  assert.strictEqual(cardsPend(trello).length, 0);
});

test('marketplace não entra: conversa inteira, item no meio de outra conversa e conversa pessoal', async () => {
  const a = setup([{ conversa: 'trabalho', assunto: 'marketplace', novas: [nova('Confirmar entrega', 0, 'marketplace')] }]);
  a.obs.registrar(dm('Seu pedido da Shopee saiu', { ts: T0 }));
  await a.obs.tick();
  assert.strictEqual(cardsPend(a.trello).length, 0);

  const b = setup([{ conversa: 'trabalho', assunto: 'marketplace', novas: [nova('Ver anúncio', 0, 'marketplace'), nova('Enviar ART', 0)] }]);
  b.obs.registrar(dm('vê o anúncio e manda a ART', { ts: T0 }));
  await b.obs.tick();
  assert.deepStrictEqual(b.trello.itens(cardsPend(b.trello)[0].id).map((i) => i.name.split(' (')[0]), ['Enviar ART']);

  const c = setup();
  c.obs.d.chats['5551911112222@c.us'] = { nome: 'Mãe', tipo: 'pessoal' };
  c.obs.registrar(dm('chegou teu pacote do Mercado Livre?', { ts: T0 }));
  await c.obs.tick();
  assert.strictEqual(cardsPend(c.trello).length, 0);
  assert.strictEqual(c.prompts.length, 0, 'texto pessoal não vai ao Claude');
});

test('veioDeAnuncio reconhece as marcas de anúncio e ignora mensagem comum', () => {
  assert.ok(veioDeAnuncio({ ctwaContext: { sourceUrl: 'https://fb.me/abc' } }));
  assert.ok(veioDeAnuncio({ contextInfo: { entryPointConversionSource: 'ctwa_ad' } }));
  assert.ok(veioDeAnuncio({ contextInfo: { conversionSource: 'FB_Ads' } }));
  assert.ok(!veioDeAnuncio({ body: 'oi', ctwaContext: null, entryPointConversionSource: 'global_search_new_chat', id: { a: 1 } }));
  assert.ok(!veioDeAnuncio({ quotedMsg: { ctwaContext: { a: 1 } } }));
  assert.ok(!veioDeAnuncio(undefined));
});

test('"aguardando você" resolvido à mão (painel ou *resolvido): só mensagem nova abre outro, com a data dela', async () => {
  const { obs, trello, passa, agora } = setup([{ conversa: 'pessoal' }]);
  obs.registrar(dm('oi, tudo bem?', { ts: T0 }));
  await obs.tick();
  await obs._fechar(obs._abertas()[0]);
  assert.strictEqual(cardsPend(trello).length, 0);
  passa(24);
  obs.registrar(dm('ok', { ts: agora() }));
  await obs.tick();
  assert.strictEqual(cardsPend(trello).length, 0, 'um "ok" não recria o cartão resolvido');
  passa(24);
  obs.registrar(dm('consegue me ligar?', { ts: agora() }));
  await obs.tick();
  assert.match(cardsPend(trello)[0].name, /^11\/12\/2026/, 'data da mensagem nova');
});

test('mensagens automáticas (Meta Business Agent e proposta da Hoomy) não entram; a conversa normal continua', async () => {
  const { obs, trello, prompts } = setup([{ conversa: 'trabalho', novas: [nova('Enviar ART', 0)] }]);
  obs.registrar({ chatId: 'm@c.us', chatName: 'Meta Business Agent', text: 'Pode me compartilhar suas regras?', type: 'chat', ts: T0 });
  obs.registrar(dm('Olá, temos uma proposta para o seu pedido na Hoomy.\n\nClique no botão abaixo para ver.', { ts: T0 }));
  await obs.tick();
  assert.strictEqual(cardsPend(trello).length, 0);
  assert.strictEqual(prompts.length, 0);
  obs.registrar(dm('me manda a ART?', { ts: T0 }));
  await obs.tick();
  assert.strictEqual(cardsPend(trello).length, 1);
});
