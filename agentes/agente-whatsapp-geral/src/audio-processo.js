// Processo separado que transforma áudio em texto com o Whisper, neste computador. O áudio não sai daqui.
// Fica fora do processo do agente para não travar o painel nem o WhatsApp, e para devolver a memória quando ocioso.
'use strict';
const os = require('os');
const path = require('path');

const TAXA = 16000;
const MAX_TRECHO = 28 * TAXA; // o Whisper entende no máximo 30 s por vez

/** Corta o áudio em trechos de até 28 s, no ponto mais silencioso dos últimos 8 s de cada um. */
function trechos(pcm) {
  const partes = [];
  let ini = 0;
  while (pcm.length - ini > MAX_TRECHO) {
    const janela = TAXA / 10;
    let melhor = ini + MAX_TRECHO; let menor = Infinity;
    for (let i = ini + 20 * TAXA; i + janela <= ini + MAX_TRECHO; i += janela) {
      let soma = 0;
      for (let j = i; j < i + janela; j++) soma += pcm[j] * pcm[j];
      if (soma < menor) { menor = soma; melhor = i + janela / 2; }
    }
    partes.push(pcm.subarray(ini, melhor));
    ini = melhor;
  }
  if (pcm.length - ini > TAXA / 5) partes.push(pcm.subarray(ini)); // sobra menor que 0,2 s não tem fala
  return partes;
}

/** Tira o que o Whisper inventa quando não há fala: [Música], (risos), créditos de legenda. */
function limparTexto(t) {
  const s = String(t || '').replace(/\[[^\]]*\]|\([^)]*\)|[♪♫]/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^(legendas?|legendado|transcri[çc][ãa]o)\b.{0,60}(amara\.org|comunidade)/i.test(s)) return '';
  return /[\p{L}\p{N}]/u.test(s) ? s : '';
}

let motor = null;
async function iniciar({ pasta, modelo }) {
  const { OfflineRecognizer } = require('sherpa-onnx-node');
  const { OggOpusDecoder } = await import('ogg-opus-decoder');
  const arq = (n) => path.join(pasta, `${modelo}-${n}`);
  const dec = new OggOpusDecoder({ sampleRate: TAXA });
  const [rec] = await Promise.all([OfflineRecognizer.createAsync({
    featConfig: { sampleRate: TAXA, featureDim: 80 },
    modelConfig: { whisper: { encoder: arq('encoder.int8.onnx'), decoder: arq('decoder.int8.onnx'), language: 'pt',
      task: 'transcribe', tailPaddings: -1 }, tokens: arq('tokens.txt'), provider: 'cpu', debug: 0,
    numThreads: Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2))) } }), dec.ready]);
  return { rec, dec };
}

async function transcrever(dados) {
  motor ||= iniciar(dados);
  const { rec, dec } = await motor;
  const r = await dec.decodeFile(new Uint8Array(dados.audio));
  await dec.reset();
  if (!r.samplesDecoded) throw new Error('não consegui abrir o áudio');
  const textos = [];
  for (const parte of trechos(r.channelData[0])) {
    const st = rec.createStream();
    st.setOption('max_tokens_per_second', '20'); // o padrão (6) corta o fim de quem fala rápido
    st.acceptWaveform({ sampleRate: TAXA, samples: Float32Array.from(parte) });
    textos.push(limparTexto((await rec.decodeAsync(st)).text));
  }
  return textos.filter(Boolean).join(' ');
}

if (process.send && require.main === module) {
  try { os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* sem permissão: segue normal */ }
  process.on('message', async (m) => {
    try { process.send({ id: m.id, texto: await transcrever(m) }); } catch (e) { process.send({ id: m.id, erro: e.message }); }
  });
  process.on('disconnect', () => process.exit(0)); // o agente fechou
}

module.exports = { trechos, limparTexto };
