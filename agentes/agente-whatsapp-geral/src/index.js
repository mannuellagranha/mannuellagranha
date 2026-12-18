'use strict';

/**
 * AGENTE WHATSAPP GERAL: ponto de entrada.
 * Rodar pelo INICIAR.bat, que reinicia o processo quando ele encerra.
 */

const fs = require('fs');
const path = require('path');
const { lerArquivoEnv, criarConfig, copiarParaProcessEnv } = require('./config');
const { criarLog } = require('./log');
const { carregarModulos } = require('./modulos');
const { criarConexoes } = require('./conexao');
const { iniciarNucleo } = require('./nucleo');

const RAIZ = path.join(__dirname, '..');
const ARQUIVO_REINICIO = path.join(RAIZ, 'reiniciar.flag');
const INTERVALO_VIGIA_MS = 30 * 1000;

async function principal() {
  const log = criarLog(path.join(RAIZ, 'logs'));
  const valores = lerArquivoEnv(path.join(RAIZ, 'config.env'));
  if (!Object.keys(valores).length) {
    log.erro('config.env ausente ou vazio. Copie config.env.exemplo para config.env e preencha.');
    process.exitCode = 1;
    return;
  }
  copiarParaProcessEnv(valores);
  const config = criarConfig(valores);
  const pastaDados = path.join(RAIZ, 'dados');

  let encerrando = false;
  let nucleo = null;
  let conexoes = new Map();

  async function encerrar(motivo, codigo) {
    if (encerrando) return;
    encerrando = true;
    log.info(`Encerrando: ${motivo}`);
    if (nucleo) await nucleo.parar().catch((e) => log.erro('falha ao parar módulos:', e));
    for (const [id, c] of conexoes) await Promise.resolve(c.parar()).catch((e) => log.erro(`[${id}] falha ao fechar:`, e));
    process.exit(codigo);
  }

  process.on('unhandledRejection', (erro) => log.erro('Promessa rejeitada sem tratamento:', erro));
  process.on('uncaughtException', (erro) => {
    log.erro('Erro não tratado:', erro);
    encerrar('erro não tratado', 1);
  });
  process.on('SIGINT', () => encerrar('interrompido (Ctrl+C)', 0));
  process.on('SIGTERM', () => encerrar('SIGTERM', 0));

  const definicoes = carregarModulos(path.join(__dirname, 'modulos'), config, log);
  if (!definicoes.length) {
    log.aviso('Nenhum módulo ligado e migrado. Nada a fazer.');
  }

  try {
    conexoes = criarConexoes(config, pastaDados);
    nucleo = await iniciarNucleo({ config, definicoes, conexoes, pastaDados, log });
  } catch (erro) {
    log.erro(`Não foi possível iniciar: ${erro.message}`);
    // exit direto: algum módulo pode já ter agendado tarefas que manteriam o processo aberto.
    process.exit(1);
  }

  for (const [id, c] of conexoes) {
    if (typeof c.aoCair === 'function') {
      c.aoCair((motivo) => encerrar(`[${id}] conexão caiu: ${motivo}`, 2));
    }
  }
  for (const [id, c] of conexoes) {
    log.info(`[${id}] Conectando...`);
    await c.iniciar();
  }

  // Vigia: o ATUALIZAR.bat cria reiniciar.flag depois de baixar e testar a versão nova.
  // O intervalo também mantém o processo vivo mesmo que o adaptador não segure o Node aberto.
  setInterval(() => {
    if (!fs.existsSync(ARQUIVO_REINICIO)) return;
    try {
      fs.unlinkSync(ARQUIVO_REINICIO);
    } catch {
      // Se não conseguir apagar, tenta de novo na próxima volta.
      return;
    }
    encerrar('versão nova instalada pelo ATUALIZAR.bat', 0);
  }, INTERVALO_VIGIA_MS);

  log.info(`Pronto. Módulos ativos: ${nucleo.ativos.join(', ') || 'nenhum'}.`);
}

principal().catch((erro) => {
  console.error(erro);
  process.exit(1);
});
