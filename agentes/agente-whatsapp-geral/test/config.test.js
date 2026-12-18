'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { interpretarEnv, criarConfig, copiarParaProcessEnv } = require('../src/config');

test('lê KEY=VALOR com BOM, CRLF, comentários e aspas', () => {
  const v = interpretarEnv('\uFEFF# comentario\r\nMODULO_SOLAR=sim\r\n\r\nNOME="Agente Geral"\r\nURL=http://x/#a\r\nsem_igual\r\n');
  assert.deepEqual(v, { MODULO_SOLAR: 'sim', NOME: 'Agente Geral', URL: 'http://x/#a' });
});

test('ligado aceita sim/s/true/1 e recusa o resto', () => {
  const c = criarConfig({ A: 'sim', B: 'S', C: 'true', D: '1', E: 'nao', F: '' });
  assert.equal(c.ligado('A'), true);
  assert.equal(c.ligado('B'), true);
  assert.equal(c.ligado('C'), true);
  assert.equal(c.ligado('D'), true);
  assert.equal(c.ligado('E'), false);
  assert.equal(c.ligado('F'), false);
  assert.equal(c.ligado('INEXISTENTE'), false);
});

test('lista separa por vírgula e ignora vazios', () => {
  const c = criarConfig({ L: ' a, b ,,c ' });
  assert.deepEqual(c.lista('L'), ['a', 'b', 'c']);
  assert.deepEqual(c.lista('NADA'), []);
});

test('valor vazio conta como ausente e usa o padrão', () => {
  const c = criarConfig({ X: '' });
  assert.equal(c.obter('X', 'padrao'), 'padrao');
});

test('doModulo: <MODULO>_CHAVE tem prioridade sobre CHAVE', () => {
  const c = criarConfig({ API_KEY: 'comum', SOLAR_API_KEY: 'do-solar', OBSERVADOR: 'nao' });
  assert.equal(c.doModulo('solar').obter('API_KEY'), 'do-solar');
  assert.equal(c.doModulo('imovel').obter('API_KEY'), 'comum');
  assert.equal(c.doModulo('imovel').ligado('OBSERVADOR'), false);
  assert.equal(c.doModulo('mml').obter('NAO_EXISTE', 'p'), 'p');
});

test('copiarParaProcessEnv não sobrescreve o que já existe', () => {
  const env = { A: 'antigo' };
  copiarParaProcessEnv({ A: 'novo', B: 'b' }, env);
  assert.deepEqual(env, { A: 'antigo', B: 'b' });
});
