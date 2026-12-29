// Leitura e gravação seguras dos arquivos de estado (dados/*.json). Uma queda de luz no meio da gravação não pode
// deixar o arquivo pela metade: grava ao lado, confirma no disco e só então troca. Uma cópia (.bak) fica de reserva.
const fs = require('fs');
const path = require('path');

const COPIA_A_CADA = 10 * 60e3;
const TRAVADO = new Set(['EPERM', 'EBUSY', 'EACCES']); // no Windows, antivírus ou backup segurando o arquivo
const pausa = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function insistir(fn) {
  for (let i = 0; ; i++) {
    try { return fn(); } catch (e) {
      if (!TRAVADO.has(e.code) || i >= 5) throw e;
      pausa(50 * (i + 1));
    }
  }
}

/** Devolve o objeto do arquivo; undefined se não existe; null se está corrompido. Erro de disco sobe (não é corrupção). */
function lerUm(arquivo) {
  let texto;
  try { texto = insistir(() => fs.readFileSync(arquivo, 'utf8')); } catch (e) {
    if (e.code === 'ENOENT') return undefined;
    throw e;
  }
  try {
    const d = JSON.parse(texto);
    return d && typeof d === 'object' && !Array.isArray(d) ? d : null;
  } catch { return null; }
}

/** @returns {{ dados: object|null, situacao: 'ok'|'novo'|'copia'|'perdido' }} */
function ler(arquivo) {
  const dados = lerUm(arquivo);
  if (dados) return { dados, situacao: 'ok' };
  const copia = lerUm(`${arquivo}.bak`);
  if (dados === undefined && copia === undefined) return { dados: null, situacao: 'novo' };
  // guarda o arquivo ruim para análise, em vez de gravar por cima
  if (dados === null) try { insistir(() => fs.renameSync(arquivo, `${arquivo}.corrompido`)); } catch { /* segue com a cópia */ }
  return copia ? { dados: copia, situacao: 'copia' } : { dados: null, situacao: 'perdido' };
}

const ultimaCopia = new Map(); // arquivo -> quando a reserva foi feita

function gravar(arquivo, dados) {
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  const texto = JSON.stringify(dados, null, 1);
  const escrever = (destino) => {
    const tmp = `${destino}.tmp`;
    insistir(() => {
      const fd = fs.openSync(tmp, 'w');
      try { fs.writeFileSync(fd, texto); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    });
    insistir(() => fs.renameSync(tmp, destino));
  };
  escrever(arquivo);
  if (Date.now() - (ultimaCopia.get(arquivo) || 0) < COPIA_A_CADA) return;
  try { escrever(`${arquivo}.bak`); ultimaCopia.set(arquivo, Date.now()); } catch { /* o principal já está gravado */ }
}

module.exports = { ler, gravar };
