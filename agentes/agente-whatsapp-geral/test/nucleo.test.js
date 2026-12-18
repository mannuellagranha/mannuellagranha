'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { criarConfig } = require('../src/config');
const { logMudo } = require('../src/log');
const { iniciarNucleo } = require('../src/nucleo');
const simulada = require('../src/conexao/simulada');

function pastaTemporaria(t) {
  const p = fs.mkdtempSync(path.join(os.tmpdir(), 'agente-geral-'));
  t.after(() => fs.rmSync(p, { recursive: true, force: true }));
  return p;
}

function moduloEspiao(nome, comandos, extra = {}) {
  const recebidas = [];
  return {
    recebidas,
    def: {
      nome,
      comandos,
      async tratar(msg, ctx) {
        recebidas.push(msg);
        await ctx.responder(msg, `${nome} recebeu ${msg.texto}`);
      },
      ...extra,
    },
  };
}

async function montar(t, { valores = {}, modulos, ids = ['principal'] }) {
  const conexoes = new Map(ids.map((id) => [id, simulada.criar({ id })]));
  const pastaDados = pastaTemporaria(t);
  const nucleo = await iniciarNucleo({
    config: criarConfig(valores),
    definicoes: modulos,
    conexoes,
    pastaDados,
    log: logMudo(),
  });
  return { nucleo, conexoes, pastaDados };
}

test('mensagem roteada chega ao módulo certo e a resposta sai pela conexão', async (t) => {
  const solar = moduloEspiao('solar', ['orcamento']);
  const imovel = moduloEspiao('imovel', ['imoveis']);
  const { conexoes } = await montar(t, { modulos: [solar.def, imovel.def] });
  const c = conexoes.get('principal');

  await c.injetar({ chatId: 'a@c.us', de: 'a@c.us', texto: '*orcamento 5kWp' });

  assert.equal(solar.recebidas.length, 1);
  assert.equal(imovel.recebidas.length, 0);
  assert.equal(solar.recebidas[0].rota.motivo, 'comando');
  assert.deepEqual(c.enviados.map((e) => e.texto), ['solar recebeu *orcamento 5kWp']);
});

test('prefixo explícito entrega o texto sem o nome do módulo e guarda o original', async (t) => {
  const solar = moduloEspiao('solar', ['ajuda']);
  const imovel = moduloEspiao('imovel', ['ajuda']);
  const { conexoes } = await montar(t, { modulos: [solar.def, imovel.def] });

  await conexoes.get('principal').injetar({ chatId: 'a@c.us', texto: '*solar ajuda' });

  assert.equal(solar.recebidas[0].texto, '*ajuda');
  assert.equal(solar.recebidas[0].textoOriginal, '*solar ajuda');
  assert.equal(imovel.recebidas.length, 0);
});

test('conflito de comando responde pedindo o prefixo e não chama nenhum módulo', async (t) => {
  const solar = moduloEspiao('solar', ['ajuda']);
  const imovel = moduloEspiao('imovel', ['ajuda']);
  const { conexoes } = await montar(t, { modulos: [solar.def, imovel.def] });
  const c = conexoes.get('principal');

  await c.injetar({ chatId: 'a@c.us', texto: '*ajuda' });

  assert.equal(solar.recebidas.length + imovel.recebidas.length, 0);
  assert.equal(c.enviados.length, 1);
  assert.match(c.enviados[0].texto, /\*solar ajuda/);
});

test('erro em um módulo não derruba os outros', async (t) => {
  const quebrado = {
    nome: 'imovel',
    comandos: ['imoveis'],
    async tratar() {
      throw new Error('falha proposital');
    },
    async observar() {
      throw new Error('falha proposital no observador');
    },
  };
  const solar = moduloEspiao('solar', ['orcamento']);
  const { conexoes } = await montar(t, { modulos: [quebrado, solar.def] });
  const c = conexoes.get('principal');

  await c.injetar({ chatId: 'a@c.us', texto: '*imoveis' });
  await c.injetar({ chatId: 'a@c.us', texto: '*orcamento' });

  assert.equal(solar.recebidas.length, 1);
});

test('módulo que falha ao iniciar fica desligado e os outros funcionam', async (t) => {
  const ruim = { nome: 'mml', comandos: ['relatorio'], async iniciar() { throw new Error('sem chave'); }, async tratar() {} };
  const solar = moduloEspiao('solar', ['orcamento']);
  const { nucleo, conexoes } = await montar(t, { modulos: [ruim, solar.def] });

  assert.deepEqual(nucleo.ativos, ['solar']);
  const d = await nucleo.despachar({ conexao: 'principal', chatId: 'a@c.us', texto: '*relatorio' });
  assert.equal(d.tipo, 'nenhum');
  assert.equal(conexoes.get('principal').enviados.length, 0);
});

test('observar recebe toda mensagem; as próprias mensagens enviadas são ignoradas', async (t) => {
  const vistas = [];
  const observador = { nome: 'imovel', comandos: [], async observar(msg) { vistas.push(msg.texto); } };
  const solar = moduloEspiao('solar', ['orcamento']);
  const { nucleo, conexoes } = await montar(t, { modulos: [observador, solar.def] });
  const c = conexoes.get('principal');

  await c.injetar({ chatId: 'a@c.us', texto: 'qualquer coisa' });
  await c.injetar({ chatId: 'a@c.us', texto: '*orcamento' });
  const propria = c.enviados[0];
  const d = await nucleo.despachar({ id: propria.id, conexao: 'principal', chatId: 'a@c.us', texto: propria.texto });

  assert.deepEqual(vistas, ['qualquer coisa', '*orcamento']);
  assert.equal(d.tipo, 'proprio');
});

test('cada módulo ganha a sua pasta em dados/ e lê a própria config', async (t) => {
  let visto;
  const mod = {
    nome: 'solar',
    comandos: [],
    async iniciar(ctx) {
      visto = { pasta: ctx.pastaDados, chave: ctx.config.obter('API_KEY') };
    },
  };
  const { pastaDados } = await montar(t, {
    valores: { API_KEY: 'comum', SOLAR_API_KEY: 'do-solar' },
    modulos: [mod],
  });

  assert.equal(visto.pasta, path.join(pastaDados, 'solar'));
  assert.ok(fs.existsSync(visto.pasta));
  assert.equal(visto.chave, 'do-solar');
});

test('números diferentes: cada módulo só recebe mensagens da sua conexão', async (t) => {
  const solar = moduloEspiao('solar', ['ajuda']);
  const imovel = moduloEspiao('imovel', ['ajuda']);
  const { conexoes } = await montar(t, {
    ids: ['principal', 'solar'],
    valores: { SOLAR_CONEXAO: 'solar' },
    modulos: [solar.def, imovel.def],
  });

  // Em conexões separadas não há conflito: cada uma só tem um dono de *ajuda.
  await conexoes.get('solar').injetar({ chatId: 'a@c.us', texto: '*ajuda' });
  await conexoes.get('principal').injetar({ chatId: 'a@c.us', texto: '*ajuda' });

  assert.equal(solar.recebidas.length, 1);
  assert.equal(imovel.recebidas.length, 1);
  assert.equal(conexoes.get('solar').enviados[0].texto, 'solar recebeu *ajuda');
  assert.equal(conexoes.get('principal').enviados[0].texto, 'imovel recebeu *ajuda');
});

test('módulo ligado a conexão inexistente é pulado', async (t) => {
  const solar = moduloEspiao('solar', ['ajuda']);
  const { nucleo } = await montar(t, { valores: { SOLAR_CONEXAO: 'nao-existe' }, modulos: [solar.def] });
  assert.deepEqual(nucleo.ativos, []);
});

test('conectado é repassado aos módulos da conexão', async (t) => {
  let info;
  const mod = { nome: 'mml', comandos: [], async conectado(i) { info = i; } };
  const { conexoes } = await montar(t, { modulos: [mod] });
  await conexoes.get('principal').iniciar();
  assert.deepEqual(info, { conta: 'simulada' });
});
