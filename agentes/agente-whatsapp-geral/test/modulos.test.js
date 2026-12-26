'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { criarConfig } = require('../src/config');
const { logMudo } = require('../src/log');
const { carregarModulos } = require('../src/modulos');
const { criarConexoes } = require('../src/conexao');

function pastaComModulos(t, arquivos) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'agente-geral-mod-'));
  t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
  for (const [nome, codigo] of Object.entries(arquivos)) {
    fs.mkdirSync(path.join(raiz, nome));
    fs.writeFileSync(path.join(raiz, nome, 'index.js'), codigo);
  }
  return raiz;
}

test('carrega só os módulos ligados e migrados; quebrado ou com nome errado é pulado', (t) => {
  const pasta = pastaComModulos(t, {
    alfa: "module.exports = { nome: 'alfa', comandos: [] };",
    beta: "module.exports = { nome: 'beta', comandos: [] };",
    gama: "module.exports = { nome: 'gama', migrado: false };",
    delta: 'isto não é javascript válido (',
    epsilon: "module.exports = { nome: 'outro' };",
  });
  const config = criarConfig({
    MODULO_ALFA: 'sim',
    MODULO_BETA: 'nao',
    MODULO_GAMA: 'sim',
    MODULO_DELTA: 'sim',
    MODULO_EPSILON: 'sim',
  });

  const nomes = carregarModulos(pasta, config, logMudo()).map((d) => d.nome);
  assert.deepEqual(nomes, ['alfa']);
});

test('os três módulos do repositório ainda estão reservados (migrado: false)', () => {
  const config = criarConfig({ MODULO_IMOVEL: 'sim', MODULO_OBSERVADOR: 'sim', MODULO_MML: 'sim' });
  const definicoes = carregarModulos(path.join(__dirname, '..', 'src', 'modulos'), config, logMudo());
  assert.deepEqual(definicoes, []);
});

test('sem WHATSAPP_BIBLIOTECA o agente não inicia e explica o motivo', () => {
  assert.throws(() => criarConexoes(criarConfig({}), os.tmpdir()), /WHATSAPP_BIBLIOTECA/);
  assert.throws(() => criarConexoes(criarConfig({ WHATSAPP_BIBLIOTECA: 'desconhecida' }), os.tmpdir()), /não tem adaptador/);
});

test('CONEXOES cria uma conexão por id', () => {
  const c = criarConexoes(criarConfig({ WHATSAPP_BIBLIOTECA: 'simulada', CONEXOES: 'principal, solar' }), os.tmpdir());
  assert.deepEqual([...c.keys()], ['principal', 'solar']);
});
