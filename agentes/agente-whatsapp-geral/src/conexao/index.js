'use strict';

const path = require('path');

/**
 * Bibliotecas de WhatsApp disponíveis.
 *
 * PENDENTE: ainda não está confirmado no código dos agentes qual biblioteca eles usam
 * (whatsapp-web.js, Baileys ou outra). Quando for confirmado no PC, crie o adaptador
 * em src/conexao/<biblioteca>.js seguindo src/conexao/LEIA-ME.md, a partir do código de
 * conexão que já funciona no Agente WhatsApp Imóvel, e registre-o aqui.
 */
const FABRICAS = {
  simulada: () => require('./simulada'),
};

/**
 * Cria uma conexão para cada id em CONEXOES (padrão: "principal").
 * - Mesmo número para todos os módulos: CONEXOES=principal.
 * - Números diferentes: CONEXOES=principal,segundo e MML_CONEXAO=segundo, por exemplo.
 * A sessão de cada conexão fica em dados/_conexoes/<id>/ (fora do Git).
 */
function criarConexoes(config, pastaDados) {
  const biblioteca = config.obter('WHATSAPP_BIBLIOTECA');
  if (!biblioteca) {
    throw new Error(
      'WHATSAPP_BIBLIOTECA não está definida no config.env. A biblioteca usada pelos agentes ainda precisa ser confirmada no código (ver README.md).',
    );
  }
  const fabrica = FABRICAS[biblioteca];
  if (!fabrica) {
    throw new Error(
      `WHATSAPP_BIBLIOTECA=${biblioteca} não tem adaptador em src/conexao/. Disponíveis: ${Object.keys(FABRICAS).join(', ')}.`,
    );
  }

  const ids = config.lista('CONEXOES');
  const conexoes = new Map();
  for (const id of ids.length ? ids : ['principal']) {
    conexoes.set(
      id,
      fabrica().criar({ id, config, pastaSessao: path.join(pastaDados, '_conexoes', id) }),
    );
  }
  return conexoes;
}

module.exports = { criarConexoes, FABRICAS };
