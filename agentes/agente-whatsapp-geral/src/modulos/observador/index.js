'use strict';

/**
 * Módulo OBSERVADOR (observador de pendências do WhatsApp, só leitura).
 *
 * Origem: src/observador.js do agente de E:\IA\Claude\agente-whatsapp-imovel\agente-whatsapp,
 * que hoje roda no mesmo processo das respostas de imóveis e da MML (iniciado em src/index.js do agente antigo).
 * Lá ele vem desligado por padrão (OBSERVADOR=nao) e só fala com o dono, nunca com terceiros.
 *
 * PENDENTE: migrar seguindo src/modulos/LEIA-ME.md (ele usa o gancho `observar`) e apagar `migrado: false`.
 */
module.exports = {
  nome: 'observador',
  migrado: false,
  comandos: [],
};
