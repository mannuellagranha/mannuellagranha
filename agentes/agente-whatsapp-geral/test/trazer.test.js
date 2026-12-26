// Testes do scripts/trazer-da-pasta-antiga.js (pastas temporárias, valores fictícios)
require('../apoio-testes/ambiente');
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { padroesDoConfigAntigo, valoresDoEnv, completarConfig, trazer } = require('../scripts/trazer-da-pasta-antiga');

const CONFIG_JS_ANTIGO = `module.exports = {
  MODO: env('MODO', 'exclusivo'),
  OWNER_PHONE: env('OWNER_PHONE'),
  boardId: env('TRELLO_BOARD_ID', 'aaaaaaaaaaaaaaaaaaaaaaaa'),
  mml: env('MML_BOARD_ID', 'bbbbbbbbbbbbbbbbbbbbbbbb'),
  lista: env('MML_LIST_NOVO', 'cccccccccccccccccccccccc'),
  VALOR_IMOVEL: Number(env('VALOR_IMOVEL', '123456')),
};`;

function pastas(t) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'trazer-'));
  t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
  const antiga = path.join(raiz, 'antiga');
  const nova = path.join(raiz, 'nova');
  fs.mkdirSync(path.join(antiga, 'src'), { recursive: true });
  fs.mkdirSync(path.join(antiga, 'dados', 'sessao', 'session'), { recursive: true });
  fs.mkdirSync(path.join(antiga, 'orientacoes', 'imovel'), { recursive: true });
  fs.mkdirSync(path.join(nova, 'orientacoes', 'imovel'), { recursive: true });
  fs.writeFileSync(path.join(antiga, 'src', 'config.js'), CONFIG_JS_ANTIGO);
  fs.writeFileSync(path.join(antiga, 'config.env'), 'MODO=pessoal\r\nANTHROPIC_API_KEY=chave-ficticia\r\nTRELLO_BOARD_ID=dddddddddddddddddddddddd\r\nMML_LIST_NOVO=\r\n');
  fs.writeFileSync(path.join(antiga, 'dados', 'estado.json'), '{"antigo":true}');
  fs.writeFileSync(path.join(antiga, 'dados', 'sessao', 'session', 'Preferences'), 'sessao');
  fs.writeFileSync(path.join(antiga, 'orientacoes', 'imovel', 'manual.md'), 'manual antigo');
  return { antiga, nova };
}

function retrato(pasta) {
  const out = {};
  const andar = (d) => {
    for (const nome of fs.readdirSync(d)) {
      const p = path.join(d, nome);
      if (fs.statSync(p).isDirectory()) andar(p); else out[path.relative(pasta, p)] = fs.readFileSync(p, 'utf8');
    }
  };
  andar(pasta);
  return out;
}

test('padroesDoConfigAntigo: só os valores padrão não vazios', () => {
  assert.deepEqual(padroesDoConfigAntigo(CONFIG_JS_ANTIGO), {
    MODO: 'exclusivo',
    TRELLO_BOARD_ID: 'aaaaaaaaaaaaaaaaaaaaaaaa',
    MML_BOARD_ID: 'bbbbbbbbbbbbbbbbbbbbbbbb',
    MML_LIST_NOVO: 'cccccccccccccccccccccccc',
    VALOR_IMOVEL: '123456',
  });
});

test('valoresDoEnv: ignora vazios e a última linha de cada chave vale', () => {
  assert.deepEqual(valoresDoEnv('A=1\nB=\n# C=3\nA=2\r\n'), { A: '2' });
});

test('completarConfig: preenche linha vazia no lugar e acrescenta o que falta, sem mexer no que já tem', () => {
  const r = completarConfig('X=1\r\nMML_LIST_NOVO=\r\nTRELLO_BOARD_ID=meu\r\n',
    { MML_LIST_NOVO: 'c', TRELLO_BOARD_ID: 'outro', MML_BOARD_ID: 'b' }, undefined, new Date('2026-12-26T12:00:00Z'));
  assert.deepEqual(r.trazidas.sort(), ['MML_BOARD_ID', 'MML_LIST_NOVO']);
  assert.match(r.texto, /^X=1\r\nMML_LIST_NOVO=c\r\nTRELLO_BOARD_ID=meu\r\n\r\n# Trazido da instalação antiga em 26\/12\/2026\r\nMML_BOARD_ID=b\r\n$/);
  assert.deepEqual(completarConfig(r.texto, { MML_BOARD_ID: 'b' }).trazidas, []);
});

test('trazer: copia config.env, dados e orientações, completa as chaves do negócio e não altera a pasta antiga', async (t) => {
  const { antiga, nova } = pastas(t);
  const antes = retrato(antiga);
  const rel = await trazer({ antiga, nova, verificarPorta: false });
  assert.deepEqual(rel.copiados, ['config.env', 'dados', 'orientacoes/imovel']);
  const env = valoresDoEnv(fs.readFileSync(path.join(nova, 'config.env'), 'utf8'));
  assert.equal(env.MODO, 'pessoal');                                    // o config.env antigo vale
  assert.equal(env.TRELLO_BOARD_ID, 'dddddddddddddddddddddddd');        // não troca o que já estava preenchido
  assert.equal(env.MML_BOARD_ID, 'bbbbbbbbbbbbbbbbbbbbbbbb');           // vem do src/config.js antigo
  assert.equal(env.MML_LIST_NOVO, 'cccccccccccccccccccccccc');          // linha vazia preenchida
  assert.equal(env.VALOR_IMOVEL, '123456');
  assert.equal(fs.readFileSync(path.join(nova, 'dados', 'sessao', 'session', 'Preferences'), 'utf8'), 'sessao');
  assert.equal(fs.readFileSync(path.join(nova, 'orientacoes', 'imovel', 'manual.md'), 'utf8'), 'manual antigo');
  assert.deepEqual(retrato(antiga), antes);
});

test('trazer: com config.env já criado aqui, completa com o antigo em vez de trocar o arquivo', async (t) => {
  const { antiga, nova } = pastas(t);
  fs.writeFileSync(path.join(nova, 'config.env'), 'MODO=exclusivo\nANTHROPIC_API_KEY=\n');
  const rel = await trazer({ antiga, nova, verificarPorta: false });
  assert.deepEqual(rel.mantidos, ['config.env']);
  const env = valoresDoEnv(fs.readFileSync(path.join(nova, 'config.env'), 'utf8'));
  assert.equal(env.MODO, 'exclusivo');
  assert.equal(env.ANTHROPIC_API_KEY, 'chave-ficticia');
  assert.equal(env.MML_BOARD_ID, 'bbbbbbbbbbbbbbbbbbbbbbbb');
  assert.ok(!('MODO' in Object.fromEntries(rel.chaves.map((k) => [k, 1]))));
});

test('trazer: não copia nada se esta pasta já tem uma sessão do WhatsApp', async (t) => {
  const { antiga, nova } = pastas(t);
  fs.mkdirSync(path.join(nova, 'dados', 'sessao'), { recursive: true });
  await assert.rejects(trazer({ antiga, nova, verificarPorta: false }), /já tem dados\\sessao/);
  assert.equal(fs.existsSync(path.join(nova, 'config.env')), false);
});

test('trazer: recusa pasta antiga sem o agente', async (t) => {
  const { nova } = pastas(t);
  await assert.rejects(trazer({ antiga: path.join(nova, 'nao-existe'), nova, verificarPorta: false }), /Não achei o agente antigo/);
});

test('trazer: para se a porta do painel antigo está em uso (agente antigo aberto)', async (t) => {
  const { antiga, nova } = pastas(t);
  const servidor = require('net').createServer().listen(0);
  await new Promise((r) => servidor.once('listening', r));
  t.after(() => servidor.close());
  fs.appendFileSync(path.join(antiga, 'config.env'), `PAINEL_PORTA=${servidor.address().port}\r\n`);
  await assert.rejects(trazer({ antiga, nova }), /parece aberto/);
  assert.equal(fs.existsSync(path.join(nova, 'config.env')), false);
});

test('trazer de outro computador: vem sem a sessão, troca o config.env de exemplo e esvazia o CHROME_PATH que não existe', async (t) => {
  const { antiga, nova } = pastas(t);
  fs.appendFileSync(path.join(antiga, 'config.env'), 'CHROME_PATH=/nao/existe/chrome.exe\r\nOBSERVADOR=sim\r\n');
  for (const f of ['config.env', 'config.exemplo.env']) fs.writeFileSync(path.join(nova, f), 'MODO=exclusivo\nANTHROPIC_API_KEY=\n');
  fs.mkdirSync(path.join(nova, 'dados', 'sessao'), { recursive: true }); // QR já lido no notebook: a sessão dele fica
  const antes = retrato(antiga);
  const rel = await trazer({ antiga, nova, verificarPorta: false, outroComputador: true });
  const env = valoresDoEnv(fs.readFileSync(path.join(nova, 'config.env'), 'utf8'));
  assert.deepEqual([env.MODO, env.OBSERVADOR, env.CHROME_PATH, rel.chromeEsvaziado], ['pessoal', 'sim', undefined, true]);
  assert.equal(fs.readFileSync(path.join(nova, 'dados', 'estado.json'), 'utf8'), '{"antigo":true}');
  assert.deepEqual(fs.readdirSync(path.join(nova, 'dados', 'sessao')), []);
  assert.deepEqual(retrato(antiga), antes);
  await assert.rejects(trazer({ antiga, nova, verificarPorta: false, outroComputador: true }), /já tem dados do agente/);
});

test('trazer de outro computador: recusa cópia incompleta', async (t) => {
  const { antiga, nova } = pastas(t);
  fs.rmSync(path.join(antiga, 'dados', 'estado.json'));
  await assert.rejects(trazer({ antiga, nova, verificarPorta: false, outroComputador: true }), /Falta dados.estado\.json/);
  assert.equal(fs.existsSync(path.join(nova, 'config.env')), false);
});
