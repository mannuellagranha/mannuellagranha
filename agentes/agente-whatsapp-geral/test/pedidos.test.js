require('../apoio-testes/ambiente');
const test = require('node:test');
const assert = require('node:assert');
const { Agent } = require('../src/agent');
const { Store } = require('../src/store');
const { TOOLS } = require('../src/pedidos');

const usa = (...u) => ({ stop_reason: 'tool_use', content: u.map(([name, input], i) => ({ type: 'tool_use', id: `t${++usa.n}_${i}`, name, input })) });
usa.n = 0;
const fala = (text) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text }] });

/** roteiro: respostas do Claude, em ordem; uma função recebe as mensagens até ali. */
function setup(roteiro) {
  const enviados = []; const notas = []; const avisos = []; const vistos = [];
  const crm = { async findLead(k) { return k === '5551900000001' ? { id: 'i1', name: 'Ana – 5551900000001' } : null; }, async comment(id, t) { notas.push(t); },
    async comments() { return ['📩 Lead (01/01 10:00): Oi, aceita financiamento?']; }, async ficha() { return 'Preço X'; },
    async addInfoFicha(t) { notas.push(t); } };
  const brain = { async conversar({ messages }) {
    vistos.push(JSON.parse(JSON.stringify(messages)));
    const r = roteiro.shift(); if (!r) throw new Error('roteiro acabou');
    return typeof r === 'function' ? r(messages) : r;
  } };
  const wa = { sendToLead: async (c, t) => { if (wa.falha) throw new Error('sem conexão'); enviados.push([c, t]); }, notifyOwner: async (t) => { if (wa.falha) throw new Error('sem conexão'); avisos.push(t); },
    fetchHistory: async () => [{ fromMe: false, kind: 'chat', text: 'segredo', ts: 1 }],
    findChats: async (q) => [{ chatId: 'a@c.us', key: '5551900000001', name: 'Ana' }, { chatId: 'p@c.us', key: '5551900000002', name: 'Primo' }].filter((c) => c.name.toLowerCase().includes(q.toLowerCase())) };
  const agent = new Agent({ wa, crms: { imovel: crm, mml: crm }, brain, store: new Store(null), log: { error() {}, info() {} } });
  agent.painel = 'http://localhost';
  agent.store.data.route['a@c.us'] = { negocio: 'imovel', frente: null, key: '5551900000001', name: 'Ana' };
  const pedir = async (texto) => { const r = await agent.painelAcao('pedido', { texto }); await agent.pedidos.rodando; return r; };
  const confirmar = async (itens) => { const r = await agent.painelAcao('pedido-confirmar', { id: agent.pedidos.lista[0].id, itens }); await agent.pedidos.rodando; return r; };
  return { agent, wa, enviados, notas, avisos, vistos, pedir, confirmar, atual: () => agent.painelEstado().pedidos[0] };
}

/** Toda chamada de ferramenta precisa de um resultado na mensagem seguinte, senão a API recusa. */
function conferePares(msgs) {
  msgs.forEach((m, i) => {
    const ids = m.role === 'assistant' ? m.content.filter((b) => b.type === 'tool_use').map((b) => b.id) : [];
    if (ids.length) assert.deepEqual(msgs[i + 1].content.filter((b) => b.type === 'tool_result').map((b) => b.tool_use_id), ids);
  });
}

test('pedido: nada é enviado antes de confirmar; o texto pode ser editado e fica no Trello', async () => {
  const s = setup([usa(['buscar_conversas', { busca: 'ana' }]), usa(['enviar_mensagem', { conversa: 'c1', texto: 'Oi Ana' }]), fala('Mensagem enviada.')]);
  const cod = s.agent.store.add('draft', { chatId: 'a@c.us', key: '5551900000001', negocio: 'imovel', cardId: 'i1' }, { resposta: 'velha', cardName: 'Ana' });
  await s.pedir('mande oi para a Ana');
  assert.equal(s.enviados.length, 0);
  assert.equal(s.atual().status, 'confirmar');
  assert.match(s.atual().acoes[0].titulo, /Ana · \(51\) 90000-0001/);
  assert.doesNotMatch(JSON.stringify(s.vistos), /5551900000001/); // o Claude não recebe o número
  assert.equal((await s.confirmar([{ sim: true, texto: 'Oi, Ana!' }])).ok, true);
  assert.deepEqual(s.enviados, [['a@c.us', 'Oi, Ana!']]);
  assert.match(s.notas.at(-1), /📤 .*Oi, Ana!/);
  assert.equal(s.agent.store.get(cod), null);
  assert.equal(s.atual().status, 'pronto');
  assert.match(s.atual().feito, /✓ Enviar para Ana/);
  assert.equal((await s.confirmar([{ sim: true }])).ok, false); // segundo clique não envia de novo
  assert.equal(s.enviados.length, 1);
  conferePares(s.vistos.at(-1));
});

test('pedido: ação desmarcada, cancelada ou trocada por outro pedido não acontece', async () => {
  const s = setup([usa(['buscar_conversas', { busca: 'a' }]),
    usa(['enviar_mensagem', { conversa: 'c1', texto: 'um' }], ['ver_ficha', { negocio: 'imovel' }], ['criar_lembrete', { quando: '2099-01-02T10:00', texto: 'ligar' }]), fala('ok'),
    usa(['pausar_respostas', { pausar: true }]), usa(['pausar_respostas', { pausar: true }]), fala('certo')]);
  await s.pedir('x');
  await s.confirmar([{ sim: false }, { sim: true }]);
  assert.equal(s.enviados.length, 0);
  assert.equal(s.agent.store.data.lembretes.length, 1);
  await s.pedir('pause');
  await s.pedir('pause de novo'); // substitui o que esperava
  assert.equal(s.agent.painelEstado().pedidos[1].status, 'cancelado');
  assert.equal((await s.agent.painelAcao('pedido-cancelar', { id: s.atual().id })).ok, true);
  assert.equal(s.agent.store.data.pausaGeral, false);
  await s.pedir('então deixa');
  assert.equal(s.atual().status, 'pronto');
  conferePares(s.vistos.at(-1));
});

test('pedido: conversa pessoal só é lida com autorização; a excluída nunca', async () => {
  const s = setup([usa(['buscar_conversas', { busca: 'primo' }]), usa(['ler_conversa', { conversa: 'c1' }]), fala('resumo'), usa(['ler_conversa', { conversa: 'c1' }]), fala('não posso')]);
  await s.pedir('resuma a conversa com o primo');
  assert.equal(s.atual().status, 'confirmar');
  assert.doesNotMatch(JSON.stringify(s.vistos), /segredo/);
  await s.confirmar([{ sim: true }]);
  assert.match(JSON.stringify(s.vistos.at(-1)), /segredo/);
  s.agent.observador = { _privado: () => true };
  await s.pedir('de novo');
  assert.equal(s.atual().status, 'pronto');
  assert.match(JSON.stringify(s.vistos.at(-1)), /excluiu esta conversa/);
});

test('pedido: falha no envio aparece como falha; erro da API não trava o próximo pedido', async () => {
  const s = setup([usa(['buscar_conversas', { busca: 'ana' }]), usa(['enviar_mensagem', { conversa: 'c1', texto: 'oi' }]), () => { throw new Error('fora do ar'); }, fala('voltei')]);
  await s.pedir('x'); s.wa.falha = true; await s.confirmar([{ sim: true }]);
  assert.equal(s.atual().status, 'erro');
  assert.match(s.atual().feito, /✗ Enviar para Ana.*sem conexão/);
  await s.pedir('e agora?');
  assert.equal(s.atual().resposta, 'voltei');
  assert.equal(s.vistos.at(-1).length, 1);
});

test('pedido: dados inválidos do modelo viram erro para ele corrigir, sem confirmação', async () => {
  const s = setup([usa(['enviar_mensagem', { conversa: 'c9', texto: 'oi' }], ['adiar_retorno', { conversa: 'c1' }], ['apagar_tudo', {}]), fala('não achei')]);
  await s.pedir('x');
  assert.equal(s.atual().status, 'pronto');
  assert.equal(s.vistos.at(-1).at(-1).content.filter((b) => b.is_error).length, 3);
});

test('pedido: lembrete chega na hora e só sai da lista depois de enviado', async () => {
  const s = setup([]);
  let t = Date.parse('2026-12-29T12:00:00Z'); s.agent.clock = () => t;
  s.agent.store.data.lembretes.push({ ts: t + 60e3, texto: 'ligar para a síndica' });
  await s.agent.retornos(); assert.equal(s.avisos.length, 0);
  t += 61e3; s.wa.falha = true; await s.agent.retornos(); assert.equal(s.agent.store.data.lembretes.length, 1);
  s.wa.falha = false; await s.agent.retornos();
  assert.match(s.avisos[0], /ligar para a síndica/); assert.equal(s.agent.store.data.lembretes.length, 0);
});

test('toda ferramenta que não é consulta tem descrição para a confirmação', async () => {
  const s = setup([]);
  for (const t of TOOLS) if (await s.agent.pedidos._precisaDeVoce(t.name, { conversa: s.agent.pedidos._ref('p@c.us', '5551900000002', 'P') })) {
    assert.throws(() => { s.agent.pedidos._descrever(t.name, { conversa: 'c1', ate: '2099-01-01T10:00', quando: '2099-01-01T10:00' }); throw new Error('ok'); }, (e) => e.message !== 'ferramenta desconhecida');
  }
});
