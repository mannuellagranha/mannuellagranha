// Configuração lida do arquivo config.env (na pasta do programa)
const path = require('path');
// Nos testes (AGENTE_TESTE=1, ver test/_ambiente.js) o config.env de verdade não é lido.
if (process.env.AGENTE_TESTE !== '1') require('dotenv').config({ path: path.join(__dirname, '..', 'config.env'), quiet: true });
const CHAVES = require('./chaves');

const env = (k, d = '') => (process.env[k] ?? d).toString().trim();

const config = {
  // "exclusivo": o WhatsApp conectado é um chip só do imóvel; toda conversa individual é lead.
  // "pessoal":   o WhatsApp conectado é o seu número do dia a dia; só contatos NÃO salvos na agenda
  //              são tratados como lead (os seus contatos são ignorados).
  MODO: env('MODO', 'exclusivo').toLowerCase(),

  // Para onde vão as sugestões de resposta:
  //   vazio  → para o chat "Você" (mensagem para si mesmo) do próprio WhatsApp conectado
  //   número → para esse WhatsApp (só dígitos, com 55 + DDD), por exemplo o seu pessoal
  OWNER_PHONE: env('OWNER_PHONE').replace(/\D/g, ''),

  // Envio automático sem aprovação (deixe "nao" no início)
  ENVIO_AUTOMATICO: ['sim', 'true', '1'].includes(env('ENVIO_AUTOMATICO', 'nao').toLowerCase()),

  // Autonomia: o agente passa a responder sozinho conforme você aprova as sugestões sem alterar.
  //   gradual = começa pedindo aprovação; responde sozinho quando a taxa de aprovação ficar alta (por negócio)
  //   nao     = sempre pede aprovação · sim = sempre responde sozinho (com janela de veto)
  //   conhecidas = responde sozinho sempre que a resposta está na ficha, no manual ou nas Perguntas e respostas;
  //                só chama você quando não sabe, em negociação ou assunto sensível (padrão)
  AUTONOMIA: env('AUTONOMIA', '') || (['sim', 'true', '1'].includes(env('ENVIO_AUTOMATICO', 'nao').toLowerCase()) ? 'sim' : 'conhecidas'),
  AUTONOMIA_MIN_DECISOES: Number(env('AUTONOMIA_MIN_DECISOES', '15')), // mínimo de sugestões avaliadas por você
  AUTONOMIA_JANELA: Number(env('AUTONOMIA_JANELA', '20')),             // olha as últimas N avaliações
  AUTONOMIA_TAXA: Number(env('AUTONOMIA_TAXA', '0.85')),               // % aprovadas sem alteração
  VETO_MIN: Number(env('VETO_MIN', '1')),                              // minutos para você vetar antes de enviar

  // Imóvel: a resposta automática sai num momento sorteado, até este limite (máximo 8, para chegar em menos de 10 min). 0 = usa só o VETO_MIN
  IMOVEL_ESPERA_MAX_MIN: Math.min(8, Number(env('IMOVEL_ESPERA_MAX_MIN', '8')) || 0),

  ANTHROPIC_API_KEY: env('ANTHROPIC_API_KEY'),
  CLAUDE_MODEL: env('CLAUDE_MODEL', 'claude-sonnet-5-5'),

  TRELLO_KEY: env('TRELLO_KEY'),
  TRELLO_TOKEN: env('TRELLO_TOKEN'),
  // Negócios atendidos pelo mesmo WhatsApp. Cada um tem seu quadro no Trello.
  // Etapas padronizadas: novo, conversa, qualificado, visita, proposta, fechado, perdido
  NEGOCIOS: {
    imovel: {
      nome: 'Imóvel',
      emoji: '🏠',
      boardId: env('TRELLO_BOARD_ID'),
      ficha: env('TRELLO_CARD_FICHA'),
      aprendizados: env('TRELLO_CARD_APRENDIZADOS'),
      pendentes: env('TRELLO_CARD_PENDENTES'),
      listaBase: env('TRELLO_LIST_BASE'),
      lists: {
        novo: env('TRELLO_LIST_NOVO'),
        conversa: env('TRELLO_LIST_CONVERSA'),
        qualificado: env('TRELLO_LIST_QUALIFICADO'),
        visita: env('TRELLO_LIST_VISITA'),
        proposta: env('TRELLO_LIST_PROPOSTA'),
        fechado: env('TRELLO_LIST_VENDIDO'),
        perdido: env('TRELLO_LIST_PERDIDO'),
      },
      etiquetas: null,
    },
    mml: {
      nome: 'MML',
      emoji: '⚡',
      boardId: env('MML_BOARD_ID'),
      ficha: env('MML_CARD_FICHA'),
      aprendizados: env('MML_CARD_APRENDIZADOS'),
      pendentes: env('MML_CARD_PENDENTES'),
      listaBase: env('MML_LIST_BASE'),
      lists: {
        novo: env('MML_LIST_NOVO'),
        conversa: env('MML_LIST_CONVERSA'),
        qualificado: env('MML_LIST_QUALIFICADO'),
        visita: env('MML_LIST_VISITA'),
        proposta: env('MML_LIST_PROPOSTA'),
        fechado: env('MML_LIST_FECHADO'),
        perdido: env('MML_LIST_PERDIDO'),
      },
      // frente -> cor da etiqueta no cartão
      etiquetas: { engenharia: { nome: 'Engenharia', cor: 'blue' }, solar: { nome: 'Solar', cor: 'yellow' } },
    },
  },

  // Avisar você quando uma conversa de número desconhecido for ignorada (não é lead)
  AVISAR_IGNORADOS: !['nao', 'não', 'false', '0'].includes(env('AVISAR_IGNORADOS', 'sim').toLowerCase()),

  // Comportamento "humano" para reduzir risco de bloqueio
  ATRASO_MIN_S: Number(env('ATRASO_MIN_S', '8')),
  ATRASO_MAX_S: Number(env('ATRASO_MAX_S', '25')),
  MAX_ENVIOS_POR_HORA: Number(env('MAX_ENVIOS_POR_HORA', '30')),

  // Espera X segundos após a última mensagem do lead antes de gerar a sugestão
  // (o lead costuma mandar várias mensagens seguidas)
  AGRUPAR_S: Number(env('AGRUPAR_S', '20')),

  // Follow-up de quem parou de responder
  FOLLOWUP_MAX_DIAS: Number(env('FOLLOWUP_MAX_DIAS', '3')),          // tentativas (1 por dia) antes de encerrar
  FOLLOWUP_INTERVALO_H: Number(env('FOLLOWUP_INTERVALO_H', '24')),   // horas sem resposta antes de cada tentativa
  MAX_SEM_RESPOSTA_DIA: Number(env('MAX_SEM_RESPOSTA_DIA', '2')),    // mensagens sem resposta por lead por dia
  FOLLOWUP_POR_RODADA: Number(env('FOLLOWUP_POR_RODADA', '2')),      // no máximo N retomadas a cada 10 min
  HORARIO_INICIO: Number(env('HORARIO_INICIO', '9')),               // follow-ups só nesse horário
  HORARIO_FIM: Number(env('HORARIO_FIM', '19')),
  DIAS_FOLLOWUP: env('DIAS_FOLLOWUP', '1,2,3,4,5,6').split(',').map(Number), // 0=domingo ... 6=sábado

  // Respostas curtas: acima disso o agente reescreve mais curto (listas, como a de documentos, são exceção)
  MAX_CHARS_RESPOSTA: Number(env('MAX_CHARS_RESPOSTA', '280')),
  // Aprende fatos novos com as respostas que você dá aos leads e guarda na ficha
  APRENDER_FATOS: !['nao', 'não', 'false', '0'].includes(env('APRENDER_FATOS', 'sim').toLowerCase()),

  // Simulação na calculadora da CAIXA (só para o negócio "imovel")
  SIMULACAO_CAIXA: !['nao', 'não', 'false', '0'].includes(env('SIMULACAO_CAIXA', 'sim').toLowerCase()),
  VALOR_IMOVEL: Number(env('VALOR_IMOVEL', '0')), // preço anunciado, só no config.env

  // Fotos: imagens anexadas ao cartão da Ficha no Trello. Anexo com "nao enviar" no nome é pulado.
  FOTOS_MAX: Number(env('FOTOS_MAX', '10')),

  MAX_APRENDIZADOS: Number(env('MAX_APRENDIZADOS', '40')),
  // Painel local de aprovação (abre no navegador deste computador)
  PAINEL: !['nao', 'não', 'false', '0'].includes(env('PAINEL', 'sim').toLowerCase()),
  PAINEL_PORTA: Number(env('PAINEL_PORTA', '3789')),
  PAINEL_ABRIR: !['nao', 'não', 'false', '0'].includes(env('PAINEL_ABRIR', 'sim').toLowerCase()),
  // Painel pelo celular, só pela rede privada do Tailscale (ver CELULAR.md). Vazio = só neste computador.
  PAINEL_REMOTO_HOST: env('PAINEL_REMOTO_HOST').trim().toLowerCase(),       // ex.: agente.sua-rede.ts.net ou agente.sua-rede.ts.net:8443
  PAINEL_REMOTO_USUARIO: env('PAINEL_REMOTO_USUARIO').trim().toLowerCase(), // o seu login do Tailscale
  // ---- Observador de pendências do WhatsApp (só leitura; nunca envia mensagens). Desligado por padrão.
  OBSERVADOR: ['sim', 'true', '1'].includes(env('OBSERVADOR', 'nao').toLowerCase()),
  OBS_BOARD_ID: env('OBS_BOARD_ID'),          // quadro "00. Pessoal"
  OBS_LIST_PENDENCIAS: env('OBS_LIST_PENDENCIAS'), // lista PENDÊNCIAS WHATSAPP
  OBS_MEU_NOME: env('OBS_MEU_NOME', 'Mannuel').split(',').map((x) => x.trim()).filter(Boolean), // nomes que te chamam em grupo
  OBS_HORA_INICIO: Number(env('OBS_HORA_INICIO', '8')),   // horário útil (atraso conta só dentro dele)
  OBS_HORA_FIM: Number(env('OBS_HORA_FIM', '18')),
  OBS_DIAS_UTEIS: env('OBS_DIAS_UTEIS', '1,2,3,4,5').split(',').map(Number), // 0=domingo ... 6=sábado
  OBS_ATRASO_CLIENTE_H: Number(env('OBS_ATRASO_CLIENTE_H', '4')),     // horas úteis para clientes
  OBS_ATRASO_DEMAIS_DIAS: Number(env('OBS_ATRASO_DEMAIS_DIAS', '1')), // dias úteis para os demais
  OBS_ETIQUETA_ATRASADO: env('OBS_ETIQUETA_ATRASADO', 'atrasado'),

  // ---- Áudios do WhatsApp: transcritos neste computador (o áudio não vai para nenhum serviço). Precisa do BAIXAR-VOZ.bat.
  OUVIR_AUDIO: !['nao', 'não', 'false', '0'].includes(env('OUVIR_AUDIO', 'sim').toLowerCase()),
  VOZ_MODELO: env('VOZ_MODELO', 'small').toLowerCase() === 'base' ? 'base' : 'small', // small entende melhor; base é mais leve
  AUDIO_MAX_MIN: Number(env('AUDIO_MAX_MIN', '10')),  // áudio mais longo que isso não é transcrito
  // responder sozinho quando o lead mandou áudio (a transcrição pode errar um nome ou número): nao = pede aprovação
  AUDIO_SOZINHO: ['sim', 'true', '1'].includes(env('AUDIO_SOZINHO', 'nao').toLowerCase()),
  VOZ_DIR: path.join(__dirname, '..', 'voz'),

  DATA_DIR: path.join(__dirname, '..', 'dados'),
  // Orientações longas em arquivos: orientacoes/imovel/*.md|*.txt e orientacoes/mml/*.md|*.txt
  ORIENTACOES_DIR: path.join(__dirname, '..', 'orientacoes'),
  CHROME_PATH: env('CHROME_PATH'), // opcional: caminho do Chrome instalado
};

config.validate = () => {
  const faltando = ['ANTHROPIC_API_KEY', 'TRELLO_KEY', 'TRELLO_TOKEN'].filter((k) => !config[k]);
  // IDs do Trello e valor do imóvel não têm mais valor padrão no código (ver src/chaves.js)
  faltando.push(...[...CHAVES.TRELLO_IMOVEL, ...CHAVES.TRELLO_MML, ...(config.OBSERVADOR ? CHAVES.TRELLO_OBSERVADOR : [])]
    .filter((k) => !env(k)));
  if (config.SIMULACAO_CAIXA && !(config.VALOR_IMOVEL > 0)) faltando.push('VALOR_IMOVEL');
  if (faltando.length) {
    throw new Error(`Preencha no arquivo config.env: ${faltando.join(', ')}`
      + ' (na troca de pasta, o TRAZER-DA-PASTA-ANTIGA.bat copia esses valores da instalação antiga)');
  }
  if (Boolean(config.PAINEL_REMOTO_HOST) !== Boolean(config.PAINEL_REMOTO_USUARIO)) {
    throw new Error('Para abrir o painel no celular, preencha PAINEL_REMOTO_HOST e PAINEL_REMOTO_USUARIO (os dois).');
  }
  if (config.PAINEL_REMOTO_HOST && !/^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d{1,5})?$/.test(config.PAINEL_REMOTO_HOST)) {
    throw new Error('PAINEL_REMOTO_HOST deve ter só o nome, sem https:// e sem barra. Ex.: agente.sua-rede.ts.net ou agente.sua-rede.ts.net:8443');
  }
  if (!['exclusivo', 'pessoal'].includes(config.MODO)) {
    throw new Error('MODO deve ser "exclusivo" ou "pessoal"');
  }
};

module.exports = config;
