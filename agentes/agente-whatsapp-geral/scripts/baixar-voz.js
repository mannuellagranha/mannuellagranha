// Baixa o modelo de voz (Whisper, gratuito) que o agente usa para ouvir os áudios, confere e testa.
// Origem: publicação oficial do projeto sherpa-onnx no GitHub. Uso: node scripts/baixar-voz.js [small|base]
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { pipeline } = require('stream/promises');
const { Readable, Transform } = require('stream');
const config = require('../src/config');
const { Ouvido, ARQUIVOS, pastaDoModelo, modeloCompleto } = require('../src/audio');

const MODELOS = {
  small: { mb: 639, sha: '486a46afbb7ba798507190ffe02fea2dd726049af212e774537efac6afb210a6' },
  base: { mb: 207, sha: '911b2083efd7c0dca2ac3b358b75222660dc09fb716d64fbfc417ba6c99ff3de' },
};

async function baixar(modelo) {
  const { mb, sha } = MODELOS[modelo];
  fs.mkdirSync(config.VOZ_DIR, { recursive: true });
  const pacote = path.join(config.VOZ_DIR, `${modelo}.tar.bz2.parte`);
  console.log(`Baixando o modelo "${modelo}" (${mb} MB). Pode demorar alguns minutos...`);
  const resp = await fetch(`https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-${modelo}.tar.bz2`);
  if (!resp.ok) throw new Error(`o GitHub respondeu ${resp.status}`);
  const hash = crypto.createHash('sha256');
  let lido = 0; let aviso = 0;
  await pipeline(Readable.fromWeb(resp.body), new Transform({ transform(b, _, cb) {
    hash.update(b); lido += b.length;
    const p = Math.floor(lido / (mb * 1e6) * 10);
    if (p > aviso && p <= 10) { aviso = p; console.log(`  ${p * 10}%`); }
    cb(null, b);
  } }), fs.createWriteStream(pacote));
  if (hash.digest('hex') !== sha) { fs.rmSync(pacote, { force: true }); throw new Error('o arquivo baixado não confere com o original. Rode de novo.'); }
  console.log('Arquivo conferido. Abrindo o pacote (pode levar uns 3 minutos)...');
  await extrair(pacote, modelo);
  fs.rmSync(pacote, { force: true });
}

/** Guarda só os 3 arquivos usados. Cada um só ganha o nome final depois de completo. */
async function extrair(pacote, modelo) {
  const pasta = pastaDoModelo(config.VOZ_DIR, modelo);
  fs.mkdirSync(pasta, { recursive: true });
  const quero = new Set(ARQUIVOS.map((a) => `${modelo}-${a}`));
  const tar = require('tar-stream').extract();
  const chega = new AbortController(); // com os 3 arquivos prontos, o resto do pacote não interessa
  let faltam = quero.size;
  tar.on('entry', (h, conteudo, prox) => {
    const nome = path.posix.basename(h.name);
    if (h.type !== 'file' || !quero.has(nome)) { conteudo.on('end', prox); conteudo.resume(); return; }
    const destino = path.join(pasta, nome);
    pipeline(conteudo, fs.createWriteStream(`${destino}.parte`)).then(() => { fs.renameSync(`${destino}.parte`, destino); if (--faltam) prox(); else chega.abort(); }, prox);
  });
  await pipeline(fs.createReadStream(pacote), require('unbzip2-stream')(), tar, { signal: chega.signal })
    .catch((e) => { if (faltam) throw e; });
  if (faltam) throw new Error('o pacote baixado não tem os arquivos esperados');
}

(async () => {
  const modelo = (process.argv[2] || config.VOZ_MODELO).toLowerCase();
  if (!MODELOS[modelo]) throw new Error('modelo deve ser small ou base');
  if (modeloCompleto(config.VOZ_DIR, modelo)) console.log(`O modelo "${modelo}" já está nesta pasta.`);
  else await baixar(modelo);
  console.log('Testando com um áudio de exemplo...');
  const ouvido = new Ouvido({ raiz: config.VOZ_DIR, modelo, log: { error: (...a) => console.error(...a) } });
  const t = Date.now();
  const texto = await ouvido.transcrever(fs.readFileSync(path.join(__dirname, '..', 'apoio-testes', 'voz-teste.ogg')), 8);
  ouvido.fechar();
  if (!/apartamento|financiamento/i.test(texto)) throw new Error(`o teste de voz não funcionou (ouvi: "${texto}")`);
  console.log(`Ouvi: "${texto}"\nTempo: ${((Date.now() - t) / 1000).toFixed(0)} s para um áudio de cerca de 8 s, contando a abertura do modelo.`);
  console.log(config.OUVIR_AUDIO ? '[OK] Pronto. O agente já passa a ouvir os próximos áudios.' : '[OK] Modelo pronto, mas OUVIR_AUDIO=nao no config.env.');
  if (modelo !== config.VOZ_MODELO) console.log(`Para usar este modelo, ponha VOZ_MODELO=${modelo} no config.env e reinicie o agente.`);
})().catch((e) => { console.error(`[ERRO] ${e.message}`); process.exitCode = 1; });
