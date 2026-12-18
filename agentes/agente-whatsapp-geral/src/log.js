'use strict';

const fs = require('fs');
const path = require('path');
const util = require('util');

function doisDigitos(n) {
  return String(n).padStart(2, '0');
}

function dia(d) {
  return `${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}-${doisDigitos(d.getDate())}`;
}

function carimbo(d) {
  return `${dia(d)} ${doisDigitos(d.getHours())}:${doisDigitos(d.getMinutes())}:${doisDigitos(d.getSeconds())}`;
}

/**
 * Log com origem ([geral], [imovel], [solar]...), na tela e em logs/agente-AAAA-MM-DD.log.
 * pastaLogs = null grava só na saída (usado nos testes).
 */
function criarLog(pastaLogs, { saida = console, agora = () => new Date() } = {}) {
  if (pastaLogs) fs.mkdirSync(pastaLogs, { recursive: true });

  function escrever(nivel, origem, partes) {
    const d = agora();
    const linha = `[${carimbo(d)}] [${nivel}] [${origem}] ${util.format(...partes)}`;
    if (saida) (nivel === 'ERRO' ? saida.error : saida.log).call(saida, linha);
    if (pastaLogs) {
      try {
        fs.appendFileSync(path.join(pastaLogs, `agente-${dia(d)}.log`), linha + '\n');
      } catch {
        // Falha ao gravar o arquivo de log não pode derrubar o agente.
      }
    }
  }

  const criar = (origem) => ({
    info: (...p) => escrever('INFO', origem, p),
    aviso: (...p) => escrever('AVISO', origem, p),
    erro: (...p) => escrever('ERRO', origem, p),
    filho: (outra) => criar(outra),
  });

  return criar('geral');
}

/** Log que não escreve nada (testes). */
function logMudo() {
  const nada = () => {};
  const l = { info: nada, aviso: nada, erro: nada, filho: () => l };
  return l;
}

module.exports = { criarLog, logMudo };
