'use strict';

const fs = require('fs');

/** Lê um arquivo KEY=VALOR. Arquivo ausente devolve {}. */
function lerArquivoEnv(caminho) {
  if (!fs.existsSync(caminho)) return {};
  return interpretarEnv(fs.readFileSync(caminho, 'utf8'));
}

/**
 * Formato aceito: uma chave por linha, "#" no início comenta a linha.
 * Comentário no fim da linha NÃO é removido (o valor pode conter "#").
 * Aceita BOM e quebras de linha do Windows (CRLF).
 */
function interpretarEnv(texto) {
  const valores = {};
  for (const linhaBruta of String(texto).replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const linha = linhaBruta.trim();
    if (!linha || linha.startsWith('#')) continue;
    const i = linha.indexOf('=');
    if (i <= 0) continue;
    const chave = linha.slice(0, i).trim();
    let valor = linha.slice(i + 1).trim();
    const aspas = valor.length >= 2 && (valor[0] === '"' || valor[0] === "'") && valor.at(-1) === valor[0];
    if (aspas) valor = valor.slice(1, -1);
    valores[chave] = valor;
  }
  return valores;
}

function ehLigado(valor) {
  return /^(sim|s|true|1|yes|on)$/i.test(String(valor ?? '').trim());
}

function emLista(valor) {
  return String(valor ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
}

function criarConfig(valores = {}) {
  const tem = (chave) => Object.prototype.hasOwnProperty.call(valores, chave) && valores[chave] !== '';
  const obter = (chave, padrao) => (tem(chave) ? valores[chave] : padrao);

  return {
    valores,
    obter,
    ligado: (chave) => ehLigado(obter(chave)),
    lista: (chave) => emLista(obter(chave)),

    /**
     * Visão de um módulo: procura primeiro <MODULO>_<CHAVE> e, se não houver, <CHAVE>.
     * Ex.: no módulo "solar", obter('API_KEY') lê SOLAR_API_KEY ou, na falta, API_KEY.
     * Assim as chaves comuns ficam uma vez só e as que colidem ganham prefixo.
     */
    doModulo(nome) {
      const prefixo = `${String(nome).toUpperCase()}_`;
      const obterDoModulo = (chave, padrao) =>
        tem(prefixo + chave) ? valores[prefixo + chave] : obter(chave, padrao);
      return {
        obter: obterDoModulo,
        ligado: (chave) => ehLigado(obterDoModulo(chave)),
        lista: (chave) => emLista(obterDoModulo(chave)),
      };
    },
  };
}

/**
 * Copia as chaves para process.env sem sobrescrever o que já existe.
 * Serve para o código antigo dos agentes, que lê process.env, rodar sem mudança.
 */
function copiarParaProcessEnv(valores, env = process.env) {
  for (const [chave, valor] of Object.entries(valores)) {
    if (env[chave] === undefined) env[chave] = valor;
  }
}

module.exports = { lerArquivoEnv, interpretarEnv, criarConfig, copiarParaProcessEnv, ehLigado };
