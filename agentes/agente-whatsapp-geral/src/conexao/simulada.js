'use strict';

/**
 * Conexão de mentira, sem WhatsApp: usada nos testes.
 * `injetar(msg)` simula uma mensagem recebida; `enviados` guarda o que o agente mandou.
 */
function criar({ id = 'principal', conta = 'simulada' } = {}) {
  const ouvintes = { mensagem: [], conectado: [], caiu: [] };
  const enviados = [];
  let contador = 0;

  return {
    id,
    enviados,
    aoReceber(fn) {
      ouvintes.mensagem.push(fn);
    },
    aoConectar(fn) {
      ouvintes.conectado.push(fn);
    },
    aoCair(fn) {
      ouvintes.caiu.push(fn);
    },
    async iniciar() {
      for (const fn of ouvintes.conectado) await fn({ conta });
    },
    async enviar(chatId, texto, opcoes) {
      const enviado = { id: `sim-${id}-${++contador}`, chatId, texto, opcoes };
      enviados.push(enviado);
      return { id: enviado.id };
    },
    async parar() {},

    async injetar(msg) {
      const completa = { id: `rec-${id}-${++contador}`, grupo: false, deMim: false, ...msg, conexao: id };
      for (const fn of ouvintes.mensagem) await fn(completa);
      return completa;
    },
    async derrubar(motivo = 'simulado') {
      for (const fn of ouvintes.caiu) await fn(motivo);
    },
  };
}

module.exports = { criar };
