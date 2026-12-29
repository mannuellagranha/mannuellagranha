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
const { toDraft } = require('../src/brain');
const { Observador } = require('../src/observador');
const { Ouvido, ARQUIVOS, modeloCompleto } = require('../src/audio');
const { trechos, limparTexto } = require('../src/audio-processo');

const log = { error() {}, info() {} };

/** Ouvido com um processo de voz falso, para testar fila, queda e recuperação sem o modelo. */
function falso(t, codigo) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'voz-'));
  fs.mkdirSync(path.join(raiz, 'whisper-small'));
  for (const a of ARQUIVOS) fs.writeFileSync(path.join(raiz, 'whisper-small', `small-${a}`), '');
  fs.writeFileSync(path.join(raiz, 'p.js'), `process.on('disconnect',()=>process.exit());process.on('message',(m)=>{${codigo}})`);
  const o = new Ouvido({ raiz, log, programa: path.join(raiz, 'p.js') });
  t.after(() => { o.fechar(); fs.rmSync(raiz, { recursive: true, force: true }); });
  return o;
}

test('áudio: um de cada vez, e uma queda do processo não derruba o próximo', async (t) => {
  const o = falso(t, "const s=String(Buffer.from(m.audio));if(s==='cai')process.exit(3);process.send({id:m.id,texto:'ouvi '+s})");
  const r = await Promise.all(['a', 'cai', 'b'].map((x) => o.transcrever(Buffer.from(x), 3)));
  assert.deepEqual(r, ['ouvi a', '', 'ouvi b']);
  assert.equal(await o.transcrever(Buffer.from('a'), 601), ''); // longo demais
});

test('áudio: sem o modelo baixado, devolve vazio', async () => {
  assert.equal(await new Ouvido({ raiz: '/nao-existe', log }).transcrever(Buffer.from('a'), 3), '');
});

test('áudio: corta trechos longos no silêncio e não perde som', () => {
  const pcm = new Float32Array(16000 * 60).fill(0.5);
  pcm.fill(0, 16000 * 24, 16000 * 24.2);
  const p = trechos(pcm);
  assert.ok(p.every((x) => x.length <= 28 * 16000));
  assert.equal(p.reduce((s, x) => s + x.length, 0), pcm.length);
  assert.ok(Math.abs(p[0].length / 16000 - 24.1) < 0.11);
});

test('áudio: descarta o que o modelo inventa no silêncio', () => {
  assert.equal(limparTexto('[Música]'), '');
  assert.equal(limparTexto('Legendas pela comunidade Amara.org'), '');
  assert.equal(limparTexto(' Oi, tudo bem? '), 'Oi, tudo bem?');
});

function agente() {
  const enviados = []; const notas = []; const pedidos = [];
  const crm = { async findLead() { return { id: 'i1', name: 'Ana – 5551900000001' }; }, async comment(id, x) { notas.push(x); }, async comments() { return notas; },
    async move() {}, async updateDesc() {}, async setQuality() {}, async ficha() { return ''; }, async aprendizados() { return ''; } };
  const brain = { async draftReply(a) { pedidos.push(a); return toDraft({ resposta: 'Sim, aceita!', etapa: 'conversa', confianca: 'alta' }); } };
  const agent = new Agent({ wa: { sendToLead: async (c, x) => enviados.push(x), notifyOwner: async () => {} }, crms: { imovel: crm, mml: crm }, brain, store: new Store(null), log });
  agent.painel = 'x';
  agent.store.data.route.a = { negocio: 'imovel', frente: null, key: '5551900000001', name: 'Ana' };
  let n = 0;
  return { agent, enviados, notas, pedidos, chega: (d) => agent.onLeadMessage({ msgId: `m${++n}`, chatId: 'a', key: '5551900000001', name: 'Ana', ...d }) };
}

test('áudio transcrito de lead: vira mensagem, gera sugestão e espera a sua aprovação', async () => {
  const s = agente();
  await s.chega({ kind: 'ptt', text: 'Aceita financiamento?', transcrito: true });
  assert.match(s.notas[0], /📩 Lead \([^)]*\): 🎤 Aceita financiamento\?/);
  assert.equal(s.pedidos.length, 1);
  assert.equal(s.enviados.length, 0);
  assert.equal(s.agent.painelEstado().pend[0].resposta, 'Sim, aceita!');
  await s.chega({ kind: 'chat', text: 'Aceita?' }); // por escrito, segue a regra de sempre
  assert.deepEqual(s.enviados, ['Sim, aceita!']);
});

test('áudio: só ouve o que vai usar', () => {
  const { agent } = agente();
  agent.store.data.ignored.push('fora');
  assert.equal(agent.querOuvir('fora', '1'), false);
  assert.equal(agent.querOuvir('novo', '2'), true);
  assert.equal(agent.querOuvir('novo', '2', true), false); // áudio seu para quem não é lead
  assert.equal(agent.querOuvir('a', '5551900000001', true), true);
  const o = new Observador({ trello: {}, ask: async () => ({}), avisar: async () => {}, arquivo: null, log });
  o.o.ligado = true;
  o.d.chats.p = { tipo: 'pessoal' };
  o.d.grupos.g = { nome: 'Obra', status: 'confirmado', cliente: 'Obra' };
  assert.equal(o.querOuvir({ chatId: 'p' }), false);
  assert.equal(o.querOuvir({ chatId: 'q' }), true);
  assert.equal(o.querOuvir({ chatId: 'g', isGroup: true }), false);
  assert.equal(o.querOuvir({ chatId: 'g', isGroup: true, mentionsMe: true }), true);
  assert.equal(o.querOuvir({ chatId: 'h', isGroup: true, chatName: 'Família', mentionsMe: true }), false);
});

test('áudio: transcrição de verdade', { skip: !(process.env.TESTAR_VOZ === '1' && modeloCompleto(config.VOZ_DIR, 'small')) && 'use TESTAR_VOZ=1 (precisa do modelo e de 1,5 GB de memória livre)' }, async () => {
  const o = new Ouvido({ raiz: config.VOZ_DIR, log });
  const texto = await o.transcrever(fs.readFileSync(path.join(__dirname, '..', 'apoio-testes', 'voz-teste.ogg')), 8);
  o.fechar();
  assert.match(texto, /apartamento/i);
});
