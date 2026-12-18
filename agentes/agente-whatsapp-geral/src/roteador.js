'use strict';

const { normalizar, chaveId } = require('./texto');

class ErroConfiguracao extends Error {}

/**
 * Decide qual módulo trata cada mensagem de UMA conexão.
 *
 * Ordem:
 *  1. "*<modulo> <comando>" (prefixo explícito) vai para o módulo nomeado.
 *  2. "*<comando>" que só um módulo tem vai para ele.
 *  3. "*<comando>" que mais de um módulo tem: vai para o dono do grupo/contato, se for um deles;
 *     senão a decisão é "conflito" e o núcleo responde pedindo o prefixo.
 *  4. Mensagem de grupo: dono do grupo. Mensagem individual: dono do contato.
 *  5. MODULO_PADRAO, se estiver definido e ligado.
 *  6. Nenhum módulo.
 *
 * Texto com "*" que não é comando conhecido (ex.: *negrito* do WhatsApp) segue a ordem a partir do passo 4.
 *
 * @param {Array<{nome:string, comandos?:string[], grupos?:string[], contatos?:string[]}>} modulos
 * @param {{marcador?:string, padrao?:string}} opcoes
 */
function criarRoteador(modulos, opcoes = {}) {
  const marcador = opcoes.marcador ?? '*';
  const avisos = [];
  const porNome = new Map();
  const donosDoComando = new Map();
  const donoDoGrupo = new Map();
  const donoDoContato = new Map();

  for (const m of modulos) {
    const nome = normalizar(m.nome);
    if (!nome) throw new ErroConfiguracao('Módulo sem nome.');
    if (porNome.has(nome)) throw new ErroConfiguracao(`Módulo repetido: ${m.nome}`);
    porNome.set(nome, m.nome);

    for (const comando of m.comandos ?? []) {
      const chave = normalizar(comando);
      if (!chave) continue;
      const donos = donosDoComando.get(chave) ?? [];
      if (!donos.includes(m.nome)) donos.push(m.nome);
      donosDoComando.set(chave, donos);
    }
    registrarExclusivo(donoDoGrupo, m.grupos, m.nome, 'grupo');
    registrarExclusivo(donoDoContato, m.contatos, m.nome, 'contato');
  }

  let padrao = null;
  if (opcoes.padrao) {
    padrao = porNome.get(normalizar(opcoes.padrao)) ?? null;
    if (!padrao) avisos.push(`MODULO_PADRAO=${opcoes.padrao} não está entre os módulos ligados desta conexão; ignorado.`);
  }

  const conflitos = [...donosDoComando]
    .filter(([, donos]) => donos.length > 1)
    .map(([comando, donos]) => ({ comando, modulos: [...donos] }));

  function donoDaConversa(msg) {
    return msg.grupo ? donoDoGrupo.get(chaveId(msg.chatId)) : donoDoContato.get(chaveId(msg.de ?? msg.chatId));
  }

  function decidir(msg) {
    const texto = String(msg.texto ?? '');
    const comando = lerComando(texto, marcador);

    if (comando) {
      const modulo = porNome.get(normalizar(comando.palavra));
      if (modulo) {
        const resto = lerComando(marcador + comando.resto, marcador);
        return {
          tipo: 'modulo',
          modulo,
          motivo: 'prefixo',
          comando: resto ? normalizar(resto.palavra) : '',
          texto: marcador + comando.resto,
        };
      }

      const chave = normalizar(comando.palavra);
      const donos = donosDoComando.get(chave);
      if (donos && donos.length === 1) {
        return { tipo: 'modulo', modulo: donos[0], motivo: 'comando', comando: chave, texto };
      }
      if (donos && donos.length > 1) {
        const dono = donoDaConversa(msg);
        if (dono && donos.includes(dono)) {
          return { tipo: 'modulo', modulo: dono, motivo: 'comando-na-conversa-do-modulo', comando: chave, texto };
        }
        return { tipo: 'conflito', comando: chave, modulos: [...donos] };
      }
    }

    const dono = donoDaConversa(msg);
    if (dono) return { tipo: 'modulo', modulo: dono, motivo: msg.grupo ? 'grupo' : 'contato', texto };
    if (padrao) return { tipo: 'modulo', modulo: padrao, motivo: 'padrao', texto };
    return { tipo: 'nenhum' };
  }

  function textoDoConflito(decisao) {
    const opcoesDeUso = decisao.modulos.map((m) => `${marcador}${m} ${decisao.comando}`).join('\n');
    return `O comando ${marcador}${decisao.comando} existe em mais de um módulo. Envie um destes:\n${opcoesDeUso}`;
  }

  return { decidir, textoDoConflito, conflitos, avisos };
}

/** "*ajuda   agora" -> { palavra: 'ajuda', resto: 'agora' }. Preserva quebras de linha no resto. */
function lerComando(texto, marcador) {
  const t = String(texto).trimStart();
  if (!marcador || !t.startsWith(marcador)) return null;
  const corpo = t.slice(marcador.length);
  const m = /^\s*(\S+)(?:\s+([\s\S]*))?$/.exec(corpo);
  if (!m) return null;
  return { palavra: m[1], resto: (m[2] ?? '').trimEnd() };
}

function registrarExclusivo(mapa, ids, nome, tipo) {
  for (const id of ids ?? []) {
    const chave = chaveId(id);
    if (!chave) continue;
    const atual = mapa.get(chave);
    if (atual && atual !== nome) {
      throw new ErroConfiguracao(
        `O ${tipo} ${id} está configurado em dois módulos (${atual} e ${nome}). Deixe em um só.`,
      );
    }
    mapa.set(chave, nome);
  }
}

module.exports = { criarRoteador, lerComando, ErroConfiguracao };
