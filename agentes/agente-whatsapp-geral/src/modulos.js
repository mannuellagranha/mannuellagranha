'use strict';

const fs = require('fs');
const path = require('path');

/**
 * Carrega os módulos de src/modulos/<nome>/ que estão ligados no config.env (MODULO_<NOME>=sim).
 * Um módulo que falha ao carregar é registrado no log e pulado: os outros seguem.
 * Um módulo com `migrado: false` ainda é só o lugar reservado para o código antigo e é pulado.
 */
function carregarModulos(pastaModulos, config, log) {
  const nomes = fs
    .readdirSync(pastaModulos, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  const definicoes = [];
  for (const nome of nomes) {
    const chave = `MODULO_${nome.toUpperCase()}`;
    if (!config.ligado(chave)) {
      log.info(`${nome}: desligado (${chave}).`);
      continue;
    }

    let def;
    try {
      def = require(path.join(pastaModulos, nome));
    } catch (erro) {
      log.erro(`${nome}: não carregou; módulo pulado.`, erro);
      continue;
    }

    if (!def || def.nome !== nome) {
      log.erro(`${nome}: o index.js precisa exportar nome: '${nome}'; módulo pulado.`);
      continue;
    }
    if (def.migrado === false) {
      log.aviso(`${nome}: ligado no config.env, mas o código ainda não foi migrado; módulo pulado.`);
      continue;
    }
    definicoes.push(def);
  }
  return definicoes;
}

module.exports = { carregarModulos };
