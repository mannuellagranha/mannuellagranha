// Chaves do config.env que identificam o negócio (quadros, cartões e listas do Trello, valor do imóvel).
// Elas não têm valor padrão no código porque o código fica num repositório: os valores ficam só no config.env.
// O scripts/trazer-da-pasta-antiga.js copia esses valores da instalação antiga quando faltam no config.env.

const TRELLO_IMOVEL = [
  'TRELLO_BOARD_ID', 'TRELLO_CARD_FICHA', 'TRELLO_CARD_APRENDIZADOS', 'TRELLO_CARD_PENDENTES', 'TRELLO_LIST_BASE',
  'TRELLO_LIST_NOVO', 'TRELLO_LIST_CONVERSA', 'TRELLO_LIST_QUALIFICADO', 'TRELLO_LIST_VISITA', 'TRELLO_LIST_PROPOSTA',
  'TRELLO_LIST_VENDIDO', 'TRELLO_LIST_PERDIDO',
];

const TRELLO_MML = [
  'MML_BOARD_ID', 'MML_CARD_FICHA', 'MML_CARD_APRENDIZADOS', 'MML_CARD_PENDENTES', 'MML_LIST_BASE',
  'MML_LIST_NOVO', 'MML_LIST_CONVERSA', 'MML_LIST_QUALIFICADO', 'MML_LIST_VISITA', 'MML_LIST_PROPOSTA',
  'MML_LIST_FECHADO', 'MML_LIST_PERDIDO',
];

const TRELLO_OBSERVADOR = ['OBS_BOARD_ID', 'OBS_LIST_PENDENCIAS'];

// Todas as chaves que antes tinham valor padrão no src/config.js e agora ficam só no config.env
const DO_NEGOCIO = [...TRELLO_IMOVEL, ...TRELLO_MML, ...TRELLO_OBSERVADOR, 'VALOR_IMOVEL'];

module.exports = { TRELLO_IMOVEL, TRELLO_MML, TRELLO_OBSERVADOR, DO_NEGOCIO };
