// Ouve os áudios do WhatsApp: transcreve no próprio computador, um de cada vez, num processo separado.
const { fork } = require('child_process');
const fs = require('fs');
const path = require('path');

const ARQUIVOS = ['encoder.int8.onnx', 'decoder.int8.onnx', 'tokens.txt'];
const OCIOSO = 10 * 60e3; // sem áudio por 10 min: fecha o processo e devolve a memória

const pastaDoModelo = (raiz, modelo) => path.join(raiz, `whisper-${modelo}`);
const modeloCompleto = (raiz, modelo) => ARQUIVOS.every((a) => fs.existsSync(path.join(pastaDoModelo(raiz, modelo), `${modelo}-${a}`)));

class Ouvido {
  constructor({ raiz, modelo = 'small', maxSegundos = 600, log = console, programa = path.join(__dirname, 'audio-processo.js') }) {
    Object.assign(this, { raiz, modelo, maxSegundos, log, programa });
    this.fila = Promise.resolve();
    this.proc = null;
    this.seq = 0;
  }

  pronto() { return modeloCompleto(this.raiz, this.modelo); }

  /**
   * @param audio    Buffer do arquivo (Ogg/Opus, o formato dos áudios do WhatsApp)
   * @param segundos duração informada pelo WhatsApp (0 = desconhecida)
   * @returns {Promise<string>} o texto, ou '' quando não deu para entender. Nunca lança erro.
   */
  transcrever(audio, segundos = 0) {
    if (!this.pronto() || !audio || !audio.length || segundos > this.maxSegundos) return Promise.resolve('');
    const r = this.fila.then(() => this._pedir(audio, segundos)).catch((e) => { this.log.error('Não consegui transcrever o áudio:', e.message); return ''; });
    this.fila = r;
    return r;
  }

  _pedir(audio, segundos) {
    clearTimeout(this.ocioso);
    if (!this.proc) {
      this.proc = fork(this.programa, [], { serialization: 'advanced', stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true });
      this.proc.on('error', () => {}); // um erro tardio não pode derrubar o agente
    }
    const { proc } = this;
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      // computador lento: até 6x a duração do áudio, mais 90 s para carregar o modelo
      const limite = setTimeout(() => { this.fechar(); fim(new Error('demorou demais')); }, 90e3 + 6e3 * (segundos || this.maxSegundos));
      const aoSair = (code) => { if (this.proc === proc) this.proc = null; fim(new Error(`o processo de voz fechou (código ${code})`)); };
      const aoFalhar = (e) => aoSair(e.message);
      const aoResponder = (m) => { if (m.id === id) fim(m.erro ? new Error(m.erro) : null, m.texto); };
      const fim = (erro, texto) => {
        clearTimeout(limite);
        proc.off('exit', aoSair); proc.off('error', aoFalhar); proc.off('message', aoResponder);
        if (this.proc) { this.ocioso = setTimeout(() => this.fechar(), OCIOSO); this.ocioso.unref(); }
        if (erro) reject(erro); else resolve(texto || '');
      };
      proc.on('exit', aoSair); proc.on('error', aoFalhar); proc.on('message', aoResponder);
      proc.send({ id, audio, pasta: pastaDoModelo(this.raiz, this.modelo), modelo: this.modelo });
    });
  }

  fechar() {
    clearTimeout(this.ocioso);
    if (this.proc) { const p = this.proc; this.proc = null; p.kill(); }
  }
}

module.exports = { Ouvido, ARQUIVOS, pastaDoModelo, modeloCompleto };
