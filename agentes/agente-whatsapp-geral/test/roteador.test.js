'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { criarRoteador, lerComando, ErroConfiguracao } = require('../src/roteador');

const GRUPO_SOLAR = '120363000000000001@g.us';

function modulos() {
  return [
    { nome: 'imovel', comandos: ['ajuda', 'imoveis'], contatos: ['+55 51 99999-0001'] },
    { nome: 'solar', comandos: ['ajuda', 'orcamento'], grupos: [GRUPO_SOLAR] },
    { nome: 'mml', comandos: ['relatorio'] },
  ];
}

test('comando que só um módulo tem vai para ele', () => {
  const r = criarRoteador(modulos());
  const d = r.decidir({ texto: '*orcamento 10kWp', chatId: 'x@c.us', de: 'x@c.us' });
  assert.equal(d.tipo, 'modulo');
  assert.equal(d.modulo, 'solar');
  assert.equal(d.motivo, 'comando');
  assert.equal(d.texto, '*orcamento 10kWp');
});

test('comando em dois módulos fora das conversas deles é conflito', () => {
  const r = criarRoteador(modulos());
  const d = r.decidir({ texto: '*ajuda', chatId: '5551888880000@c.us', de: '5551888880000@c.us' });
  assert.equal(d.tipo, 'conflito');
  assert.deepEqual(d.modulos, ['imovel', 'solar']);
  assert.match(r.textoDoConflito(d), /\*imovel ajuda\n\*solar ajuda/);
  assert.deepEqual(r.conflitos, [{ comando: 'ajuda', modulos: ['imovel', 'solar'] }]);
});

test('comando em conflito dentro do grupo de um dos módulos vai para esse módulo', () => {
  const r = criarRoteador(modulos());
  const d = r.decidir({ texto: '*ajuda', chatId: GRUPO_SOLAR, de: '5551777770000@c.us', grupo: true });
  assert.equal(d.tipo, 'modulo');
  assert.equal(d.modulo, 'solar');
});

test('prefixo explícito, com acento e maiúscula, tira o nome do módulo do texto', () => {
  const r = criarRoteador(modulos());
  const d = r.decidir({ texto: '*Imóvel ajuda\nlinha 2', chatId: 'x@c.us' });
  assert.equal(d.tipo, 'modulo');
  assert.equal(d.modulo, 'imovel');
  assert.equal(d.motivo, 'prefixo');
  assert.equal(d.comando, 'ajuda');
  assert.equal(d.texto, '*ajuda\nlinha 2');
});

test('negrito do WhatsApp não é tratado como comando', () => {
  const r = criarRoteador(modulos());
  assert.equal(r.decidir({ texto: '*Bom dia*', chatId: 'x@c.us', de: 'x@c.us' }).tipo, 'nenhum');
});

test('mensagem comum vai para o dono do grupo ou do contato', () => {
  const r = criarRoteador(modulos());
  const g = r.decidir({ texto: 'oi', chatId: GRUPO_SOLAR, de: '5551000000000@c.us', grupo: true });
  assert.equal(g.modulo, 'solar');
  assert.equal(g.motivo, 'grupo');
  const c = r.decidir({ texto: 'oi', chatId: '5551999990001@c.us', de: '5551999990001@c.us' });
  assert.equal(c.modulo, 'imovel');
  assert.equal(c.motivo, 'contato');
  const baileys = r.decidir({ texto: 'oi', chatId: '5551999990001@s.whatsapp.net', de: '5551999990001@s.whatsapp.net' });
  assert.equal(baileys.modulo, 'imovel');
});

test('sem dono: MODULO_PADRAO, se houver; senão nenhum', () => {
  const sem = criarRoteador(modulos());
  assert.equal(sem.decidir({ texto: 'oi', chatId: 'z@c.us', de: 'z@c.us' }).tipo, 'nenhum');
  const com = criarRoteador(modulos(), { padrao: 'mml' });
  const d = com.decidir({ texto: 'oi', chatId: 'z@c.us', de: 'z@c.us' });
  assert.equal(d.modulo, 'mml');
  assert.equal(d.motivo, 'padrao');
});

test('MODULO_PADRAO desligado vira aviso, não erro', () => {
  const r = criarRoteador(modulos(), { padrao: 'inexistente' });
  assert.equal(r.avisos.length, 1);
  assert.equal(r.decidir({ texto: 'oi', chatId: 'z@c.us', de: 'z@c.us' }).tipo, 'nenhum');
});

test('mesmo grupo em dois módulos impede a inicialização', () => {
  assert.throws(
    () =>
      criarRoteador([
        { nome: 'imovel', grupos: [GRUPO_SOLAR] },
        { nome: 'solar', grupos: [GRUPO_SOLAR] },
      ]),
    ErroConfiguracao,
  );
});

test('mesmo contato escrito de formas diferentes em dois módulos também é detectado', () => {
  assert.throws(
    () =>
      criarRoteador([
        { nome: 'imovel', contatos: ['+55 51 99999-0001'] },
        { nome: 'solar', contatos: ['5551999990001@c.us'] },
      ]),
    ErroConfiguracao,
  );
});

test('marcador configurável', () => {
  const r = criarRoteador(modulos(), { marcador: '!' });
  assert.equal(r.decidir({ texto: '!relatorio', chatId: 'x@c.us' }).modulo, 'mml');
  assert.equal(r.decidir({ texto: '*relatorio', chatId: 'x@c.us' }).tipo, 'nenhum');
});

test('lerComando', () => {
  assert.deepEqual(lerComando('  *ajuda  agora ', '*'), { palavra: 'ajuda', resto: 'agora' });
  assert.equal(lerComando('ajuda', '*'), null);
  assert.equal(lerComando('*', '*'), null);
});
