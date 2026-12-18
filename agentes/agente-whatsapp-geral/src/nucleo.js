'use strict';

const fs = require('fs');
const path = require('path');
const { criarRoteador } = require('./roteador');

const LIMITE_ENVIADOS = 1000;

/**
 * Liga módulos e conexões:
 * - cada módulo roda isolado: erro em um não derruba os outros;
 * - cada módulo tem a sua pasta dados/<modulo>/;
 * - cada conexão tem o seu roteador, com só os módulos ligados a ela (<MODULO>_CONEXAO).
 *
 * @param {object} p
 * @param {ReturnType<import('./config').criarConfig>} p.config
 * @param {object[]} p.definicoes  módulos carregados por carregarModulos
 * @param {Map<string, object>} p.conexoes  id -> adaptador (ver src/conexao/LEIA-ME.md)
 * @param {string} p.pastaDados
 * @param {object} p.log
 */
async function iniciarNucleo({ config, definicoes, conexoes, pastaDados, log }) {
  const marcador = config.obter('PREFIXO_COMANDO', '*');
  const enviadosRecentes = new Set();
  const ativos = [];

  async function enviar(conexaoId, chatId, texto, opcoes) {
    const conexao = conexoes.get(conexaoId);
    if (!conexao) throw new Error(`Conexão inexistente: ${conexaoId}`);
    const resultado = await conexao.enviar(chatId, texto, opcoes);
    if (resultado && resultado.id) {
      enviadosRecentes.add(resultado.id);
      if (enviadosRecentes.size > LIMITE_ENVIADOS) {
        enviadosRecentes.delete(enviadosRecentes.values().next().value);
      }
    }
    return resultado;
  }

  async function protegido(ativo, etapa, fn) {
    try {
      await fn();
    } catch (erro) {
      ativo.ctx.log.erro(`erro em ${etapa}:`, erro);
    }
  }

  for (const def of definicoes) {
    const prefixo = def.nome.toUpperCase();
    const conexao = config.obter(`${prefixo}_CONEXAO`, 'principal');
    const logModulo = log.filho(def.nome);
    if (!conexoes.has(conexao)) {
      logModulo.erro(`${prefixo}_CONEXAO=${conexao} não está em CONEXOES; módulo pulado.`);
      continue;
    }

    const pasta = path.join(pastaDados, def.nome);
    fs.mkdirSync(pasta, { recursive: true });

    const ctx = {
      nome: def.nome,
      conexao,
      pastaDados: pasta,
      config: config.doModulo(def.nome),
      log: logModulo,
      enviar: (chatId, texto, opcoes) => enviar(conexao, chatId, texto, opcoes),
      responder: (msg, texto, opcoes) => enviar(msg.conexao, msg.chatId, texto, opcoes),
    };

    try {
      if (def.iniciar) await def.iniciar(ctx);
    } catch (erro) {
      logModulo.erro('falhou ao iniciar; módulo desligado nesta execução.', erro);
      continue;
    }

    ativos.push({
      def,
      ctx,
      nome: def.nome,
      conexao,
      comandos: def.comandos ?? [],
      grupos: config.lista(`${prefixo}_GRUPOS`),
      contatos: config.lista(`${prefixo}_CONTATOS`),
    });
    logModulo.info(`ligado (conexão ${conexao}).`);
  }

  const roteadores = new Map();
  for (const id of conexoes.keys()) {
    const daConexao = ativos.filter((a) => a.conexao === id);
    const roteador = criarRoteador(daConexao, { marcador, padrao: config.obter('MODULO_PADRAO') });
    for (const aviso of roteador.avisos) log.aviso(`[${id}] ${aviso}`);
    for (const c of roteador.conflitos) {
      log.info(`[${id}] ${marcador}${c.comando} existe em ${c.modulos.join(', ')}: fora das conversas desses módulos, exige prefixo.`);
    }
    roteadores.set(id, { roteador, ativos: daConexao });
  }

  async function despachar(msg) {
    if (msg.id && enviadosRecentes.has(msg.id)) return { tipo: 'proprio' };
    const daConexao = roteadores.get(msg.conexao);
    if (!daConexao) {
      log.erro(`Mensagem de conexão desconhecida: ${msg.conexao}`);
      return { tipo: 'nenhum' };
    }

    const decisao = daConexao.roteador.decidir(msg);
    const tarefas = daConexao.ativos
      .filter((a) => typeof a.def.observar === 'function')
      .map((a) => protegido(a, 'observar', () => a.def.observar(msg, a.ctx)));

    if (decisao.tipo === 'modulo') {
      const ativo = daConexao.ativos.find((a) => a.nome === decisao.modulo);
      if (ativo && typeof ativo.def.tratar === 'function') {
        const roteada = { ...msg, texto: decisao.texto, textoOriginal: msg.texto, rota: decisao };
        tarefas.push(protegido(ativo, 'tratar', () => ativo.def.tratar(roteada, ativo.ctx)));
      }
    } else if (decisao.tipo === 'conflito') {
      tarefas.push(
        enviar(msg.conexao, msg.chatId, daConexao.roteador.textoDoConflito(decisao)).catch((erro) =>
          log.erro('falha ao responder conflito de comando:', erro),
        ),
      );
    }

    await Promise.all(tarefas);
    return decisao;
  }

  async function conectado(conexaoId, info) {
    const daConexao = roteadores.get(conexaoId);
    if (!daConexao) return;
    await Promise.all(
      daConexao.ativos
        .filter((a) => typeof a.def.conectado === 'function')
        .map((a) => protegido(a, 'conectado', () => a.def.conectado(info, a.ctx))),
    );
  }

  for (const [id, conexao] of conexoes) {
    conexao.aoReceber((msg) =>
      despachar({ ...msg, conexao: id }).catch((erro) => log.erro(`[${id}] falha ao despachar mensagem:`, erro)),
    );
    if (typeof conexao.aoConectar === 'function') {
      conexao.aoConectar((info) => {
        log.info(`[${id}] Conectado como ${info && info.conta ? info.conta : '(conta não informada)'}`);
        return conectado(id, info);
      });
    }
  }

  async function parar() {
    await Promise.all(
      ativos.filter((a) => typeof a.def.parar === 'function').map((a) => protegido(a, 'parar', () => a.def.parar(a.ctx))),
    );
  }

  return { despachar, conectado, parar, ativos: ativos.map((a) => a.nome) };
}

module.exports = { iniciarNucleo };
