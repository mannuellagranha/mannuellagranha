require('../apoio-testes/ambiente'); // antes de tudo: sem o config.env de verdade e com IDs fictícios
// Testes do fluxo com WhatsApp, Trello e Claude simulados (sem rede)
process.env.AGRUPAR_S = '0';
process.env.AUTONOMIA = 'gradual';
process.env.VETO_MIN = '3';
process.env.IMOVEL_ESPERA_MAX_MIN = '0';
process.env.ANTHROPIC_API_KEY = 'x';
const test = require('node:test');
const assert = require('node:assert');
const { Agent } = require('../src/agent');
const { Store } = require('../src/store');
const { extractJson, toDraft } = require('../src/brain');

const LEAD = { chatId: '5551988887777@c.us', key: '5551988887777', name: 'João' };
const CLI = { chatId: '5551977776666@c.us', key: '5551977776666', name: 'Carla' };
let n = 0;
const msg = (text, who = LEAD, kind = 'chat') => ({ ...who, msgId: `m${++n}`, kind, text });

function fakeCRM(prefix) {
  return {
    cards: {}, comm: {}, fichaX: [], aprend: [], pend: [],
    async findLead(key) {
      const c = Object.values(this.cards).find((x) => x.name.includes(key));
      return c ? { ...c, idList: c.list } : null;
    },
    async setQuality(id, q) { this.cards[id].quality = q; },
    async getOrCreateLead(key, name, frente) {
      const f = await this.findLead(key); if (f) return { card: f, isNew: false };
      const id = `${prefix}${Object.keys(this.cards).length + 1}`;
      this.cards[id] = { id, name: `${name} – ${key}`, list: 'novo', desc: '', frente };
      return { card: this.cards[id], isNew: true };
    },
    async comment(id, t) { (this.comm[id] ||= []).push(t); },
    async comments(id) { return this.comm[id] || []; },
    async move(id, s) { this.cards[id].list = s; },
    async updateDesc(id, d) { this.cards[id].desc = d; },
    async card(id) { return { name: this.cards[id].name, desc: '' }; },
    async ficha() { return `FICHA ${prefix}\n${this.fichaX.join('\n')}`; },
    async aprendizados() { return this.aprend.join('\n'); },
    async manuais() { return `MANUAL ${prefix}`; },
    async addInfoFicha(t) { this.fichaX.push(t); },
    async addAprendizado(t) { this.aprend.push(t); },
    async addPendente(t) { this.pend.push(t); },
  };
}

function setup() {
  const sentLead = [];
  const owner = [];
  const chats = [
    { chatId: '5551933334444@c.us', key: '5551933334444', name: 'Ricardo Obra',
      hist: [{ fromMe: false, kind: 'chat', text: 'Oi Mannuel, preciso de um orçamento', ts: 1 },
        { fromMe: true, kind: 'chat', text: 'Oi! Me conta mais', ts: 2 },
        { fromMe: false, kind: 'chat', text: 'É uma casa de 200 m² em Canoas', ts: 3 }] },
    { chatId: '5551955556666@c.us', key: '5551955556666', name: 'Ricardo Primo', hist: [] },
  ];
  const wa = {
    sendToLead: async (c, t) => sentLead.push([c, t]),
    notifyOwner: async (t) => owner.push(t),
    findChats: async (q) => {
      const d = q.replace(/\D/g, '');
      return chats.filter((c) => (d.length >= 8 ? c.key.endsWith(d) : c.name.toLowerCase().includes(q.toLowerCase())));
    },
    fetchHistory: async (id) => chats.find((c) => c.chatId === id).hist,
  };
  const crms = { imovel: fakeCRM('i'), mml: fakeCRM('m') };
  const brain = {
    calls: [], classes: 0,
    async classify({ historico }) {
      this.classes++;
      const t = historico.join(' ').toLowerCase();
      if (/solar|placa/.test(t)) return { categoria: 'mml_solar' };
      if (/projeto|laudo|el[eé]tric/.test(t)) return { categoria: 'mml_engenharia' };
      if (/venda|im[oó]vel|apto/.test(t)) return { categoria: 'imovel' };
      return { categoria: 'outro', motivo: 'pessoal' };
    },
    async draftReply(a) {
      this.calls.push(a);
      if (a.followup) {
        return toDraft({ resposta: `Retomando ${a.followup.tentativa}`, etapa: 'conversa',
          qualidade: { classe: 'C', nota: 40, motivo: 'sem resposta' } });
      }
      const last = a.historico[a.historico.length - 1] || '';
      if (/condom/i.test(last) && !a.ficha.includes('R$ 500')) {
        return toDraft({ resposta: 'Vou confirmar e te retorno!', perguntas_para_mannuel: ['Valor do condomínio?'] });
      }
      return toDraft({ resposta: `[${a.negocio}${a.frente ? `/${a.frente}` : ''}] Olá ${a.leadNome}!`, etapa: 'conversa',
        confianca: this.confianca || 'alta',
        qualidade: { classe: 'B', nota: 65, motivo: 'interesse real, falta prazo' },
        resumo_conversa: 'Quer saber se está à venda.', proximo_passo: 'Perguntar forma de pagamento',
        dados_lead: { forma_pagamento: 'financiamento' } });
    },
  };
  const agent = new Agent({ wa, crms, brain, store: new Store(null), log: { error() {}, info() {} } });
  return { agent, sentLead, owner, crms, brain };
}

test('lead do imóvel vai para o CRM do imóvel e pede aprovação', async () => {
  const { agent, sentLead, owner, crms } = setup();
  await agent.onLeadMessage(msg('Oi, o apto ainda está à venda?'));
  assert.equal(Object.keys(crms.imovel.cards).length, 1);
  assert.equal(Object.keys(crms.mml.cards).length, 0);
  assert.match(crms.imovel.comm.i1[0], /📩 Lead/);
  assert.equal(crms.imovel.cards.i1.list, 'conversa');
  assert.match(crms.imovel.cards.i1.desc, /Forma pagamento: financiamento/);
  assert.equal(sentLead.length, 0);
  assert.match(owner.at(-1), /🏠 Imóvel/);
  assert.match(owner.at(-1), /Sugestão 1/);
});

test('lead de engenharia vai para o CRM da MML com frente engenharia', async () => {
  const { agent, owner, crms, brain } = setup();
  await agent.onLeadMessage(msg('Preciso de um projeto elétrico para minha loja', CLI));
  assert.equal(Object.keys(crms.mml.cards).length, 1);
  assert.equal(crms.mml.cards.m1.frente, 'engenharia');
  assert.equal(brain.calls.at(-1).negocio, 'mml');
  assert.match(brain.calls.at(-1).ficha, /FICHA m/);
  assert.match(owner.at(-1), /⚡ MML/);
});

test('lead solar recebe etiqueta solar e prompt da frente solar', async () => {
  const { agent, owner, crms, brain } = setup();
  await agent.onLeadMessage(msg('Quero colocar placas solares', CLI));
  assert.equal(crms.mml.cards.m1.frente, 'solar');
  assert.equal(brain.calls.at(-1).frente, 'solar');
  assert.match(owner.at(-1), /MML Solar/);
});

test('conversa seguinte não reclassifica (usa a rota salva)', async () => {
  const { agent, brain } = setup();
  await agent.onLeadMessage(msg('Preciso de um laudo elétrico', CLI));
  await agent.onLeadMessage(msg('Quanto custa?', CLI));
  assert.equal(brain.classes, 1);
  assert.equal(brain.calls.at(-1).negocio, 'mml');
});

test('ok envia e grava aprendizado no CRM certo', async () => {
  const { agent, sentLead, crms } = setup();
  await agent.onLeadMessage(msg('Preciso de projeto elétrico', CLI));
  await agent.onOwnerCommand('*ok');
  assert.deepEqual(sentLead, [[CLI.chatId, '[mml/engenharia] Olá Carla!']]);
  assert.match(crms.mml.aprend.at(-1), /^✅ APROVADA/);
  assert.equal(crms.imovel.aprend.length, 0);
});

test('correção vira aprendizado e é usada na próxima sugestão', async () => {
  const { agent, sentLead, crms, brain } = setup();
  await agent.onLeadMessage(msg('O imóvel está à venda?'));
  await agent.onOwnerCommand('*1 Oi João, tudo bem? Quer marcar uma visita?');
  assert.equal(sentLead.at(-1)[1], 'Oi João, tudo bem? Quer marcar uma visita?');
  assert.match(crms.imovel.aprend.at(-1), /CORREÇÃO/);
  await agent.onLeadMessage(msg('Quero sim'));
  assert.match(brain.calls.at(-1).aprendizados, /CORREÇÃO/);
});

test('dúvida vai para a ficha certa e a sugestão é refeita', async () => {
  const { agent, sentLead, owner, crms } = setup();
  await agent.onLeadMessage(msg('O apto à venda: quanto é o condomínio?'));
  assert.match(owner.at(-1), /Dúvida 1/);
  await agent.onOwnerCommand('*1 R$ 500 por mês');
  assert.ok(crms.imovel.fichaX.some((f) => f.includes('R$ 500 por mês')));
  assert.match(owner.at(-1), /Sugestão 3/);
  await agent.onOwnerCommand('*ok 2');
  assert.equal(sentLead.length, 0);
});

test('conversa pessoal é ignorada; "lead N mml" recupera para a MML', async () => {
  const { agent, owner, crms } = setup();
  const amigo = { chatId: '5551911112222@c.us', key: '5551911112222', name: 'Beto' };
  await agent.onLeadMessage(msg('E aí, futebol hoje?', amigo));
  assert.equal(Object.keys(crms.imovel.cards).length + Object.keys(crms.mml.cards).length, 0);
  assert.match(owner.at(-1), /Ignorei/);
  await agent.onLeadMessage(msg('Responde aí', amigo));
  assert.equal(Object.keys(crms.mml.cards).length, 0);
  await agent.onOwnerCommand('*lead 1');
  assert.match(owner.at(-1), /É lead de quê/);
  await agent.onOwnerCommand('*lead 1 mml');
  assert.equal(Object.keys(crms.mml.cards).length, 1);
  assert.match(owner.at(-1), /Sugestão/);
});

test('áudio de lead conhecido: avisa e aceita resposta manual', async () => {
  const { agent, sentLead, owner, brain } = setup();
  await agent.onLeadMessage(msg('O imóvel está à venda?'));
  const before = brain.calls.length;
  await agent.onLeadMessage(msg('', LEAD, 'ptt'));
  assert.equal(brain.calls.length, before);
  assert.match(owner.at(-1), /áudio/);
  await agent.onOwnerCommand('*2 Oi! Pode escrever?');
  assert.deepEqual(sentLead.at(-1), [LEAD.chatId, 'Oi! Pode escrever?']);
});

test('resposta manual pelo celular vira aprendizado só em conversa de lead', async () => {
  const { agent, crms } = setup();
  await agent.onLeadMessage(msg('O imóvel está à venda?'));
  await agent.onManualReply({ chatId: LEAD.chatId, key: LEAD.key, text: 'Oi, sou o Mannuel!' });
  assert.ok(crms.imovel.comm.i1.some((c) => c.includes('respondeu direto')));
  assert.match(crms.imovel.aprend.at(-1), /RESPOSTA MANUAL/);
  await agent.onManualReply({ chatId: 'outra@c.us', key: '123', text: 'oi mãe' }); // não é lead: ignora
  assert.equal(crms.imovel.aprend.length, 1);
});

test('info/aprender exigem o negócio', async () => {
  const { agent, owner, crms } = setup();
  await agent.onOwnerCommand('*info: IPTU R$ 1.500/ano');
  assert.match(owner.at(-1), /Para qual negócio/);
  await agent.onOwnerCommand('*info imovel: IPTU R$ 1.500/ano');
  await agent.onOwnerCommand('*aprender mml: sempre pedir foto da conta de luz');
  assert.match(crms.imovel.fichaX.at(-1), /IPTU/);
  assert.match(crms.mml.aprend.at(-1), /conta de luz/);
  await agent.onOwnerCommand('*pendentes');
  assert.match(owner.at(-1), /Nada pendente/);
});

test('mensagem duplicada é ignorada', async () => {
  const { agent, brain } = setup();
  const m = msg('O imóvel está à venda?');
  await agent.onLeadMessage(m);
  await agent.onLeadMessage(m);
  assert.equal(brain.calls.length, 1);
});

test('assumir: importa histórico, cria cartão e já sugere resposta', async () => {
  const { agent, owner, crms, brain } = setup();
  await agent.onOwnerCommand('*assumir 51933334444 mml');
  const card = crms.mml.cards.m1;
  assert.ok(card);
  assert.equal(crms.mml.comm.m1.length, 3);
  assert.match(crms.mml.comm.m1[1], /📤 Mannuel/);
  assert.equal(brain.classes, 0); // você escolheu o negócio: não precisa de triagem
  assert.match(owner.at(-1), /Sugestão 1/);
  assert.ok(agent.isRouted('5551933334444@c.us'));
});

test('assumir por nome ambíguo pede o número; sem negócio pergunta qual', async () => {
  const { agent, owner } = setup();
  await agent.onOwnerCommand('*assumir Ricardo mml');
  assert.match(owner.at(-1), /Achei 2 conversas/);
  await agent.onOwnerCommand('*assumir Ricardo Obra');
  assert.match(owner.at(-1), /De qual negócio/);
  await agent.onOwnerCommand('*assumir Ricardo Obra solar');
  assert.match(owner.at(-1), /MML Solar/);
});

test('assumir conversa ignorada a tira da lista de ignoradas', async () => {
  const { agent, owner, crms } = setup();
  const amigo = { chatId: '5551955556666@c.us', key: '5551955556666', name: 'Ricardo Primo' };
  await agent.onLeadMessage(msg('E aí, tudo certo?', amigo));
  assert.match(owner.at(-1), /Ignorei/);
  await agent.onOwnerCommand('*assumir 51955556666 imovel');
  assert.match(owner.at(-1), /quando ele escrever/);
  await agent.onLeadMessage(msg('Vi que você vende um apto', amigo));
  assert.match(owner.at(-1), /Sugestão/);
  assert.equal(Object.keys(crms.imovel.cards).length, 1);
});

test('pausar e retomar uma conversa assumida', async () => {
  const { agent, owner, crms } = setup();
  await agent.onOwnerCommand('*assumir 51933334444 mml');
  await agent.onOwnerCommand('*pausar 51933334444');
  assert.match(owner.at(-1), /Pausado/);
  const antes = owner.length;
  await agent.onLeadMessage(msg('Alguma novidade?', { chatId: '5551933334444@c.us', key: '5551933334444', name: 'Ricardo Obra' }));
  assert.equal(owner.length, antes); // nenhuma sugestão
  assert.match(crms.mml.comm.m1.at(-1), /Alguma novidade/); // mas registrou
  await agent.onOwnerCommand('*retomar 51933334444');
  assert.match(owner.at(-1), /Retomado/);
  await agent.onLeadMessage(msg('E aí?', { chatId: '5551933334444@c.us', key: '5551933334444', name: 'Ricardo Obra' }));
  assert.match(owner.at(-1), /Sugestão/);
});

test('qualidade do lead vira etiqueta e vai para a descrição do cartão', async () => {
  const { agent, owner, crms } = setup();
  await agent.onLeadMessage(msg('O apto está à venda?'));
  const c = crms.imovel.cards.i1;
  assert.equal(c.quality, 'B');
  assert.match(c.desc, /Qualidade: B \(65\/100\)/);
  assert.match(c.desc, /Próximo passo:\*\* Perguntar forma de pagamento/);
  assert.match(owner.at(-1), /qualidade: \*B\* \(65\)/);
});

test('limite de 2 mensagens sem resposta por dia; "forçar" passa por cima', async () => {
  const { agent, sentLead, owner } = setup();
  await agent.onLeadMessage(msg('O apto está à venda?'));
  agent._registrarSaida(LEAD.chatId);
  agent._registrarSaida(LEAD.chatId);
  await agent.onOwnerCommand('*ok 1');
  assert.equal(sentLead.length, 0);
  assert.match(owner.at(-1), /limite: 2/);
  await agent.onOwnerCommand('*forçar 1');
  assert.equal(sentLead.length, 1);
});

test('follow-up: 1 por dia, no máximo 3 dias, depois encerra e move para Perdido', async () => {
  const { agent, sentLead, owner, crms } = setup();
  const H = 3600e3;
  let t = Date.parse('2026-11-18T13:00:00Z'); // quarta, 10h em Porto Alegre
  agent.clock = () => t;
  await agent.onLeadMessage(msg('O apto está à venda?'));
  t += 60e3; await agent.onOwnerCommand('*ok 1');
  assert.equal(sentLead.length, 1);

  t += 23 * H; await agent.tick();                       // ainda não fez 24 h
  assert.doesNotMatch(owner.at(-1), /follow-up/);
  t += 1 * H; await agent.tick();                        // quinta 10h: tentativa 1
  assert.match(owner.at(-1), /follow-up 1\/3/);
  await agent.onOwnerCommand('*ok');
  assert.equal(sentLead.at(-1)[1], 'Retomando 1');

  t += 24 * H; await agent.tick();                       // sexta 10h: tentativa 2 (você não aprova)
  assert.match(owner.at(-1), /follow-up 2\/3/);
  t += 24 * H; await agent.tick();                       // sábado 10h: a 2 expira e vem a 3
  assert.match(owner.at(-1), /follow-up 3\/3/);
  await agent.onOwnerCommand('*ok');
  t += 24 * H; await agent.tick();                       // domingo: fora dos dias de follow-up
  assert.doesNotMatch(owner.at(-1), /Encerrei/);
  t += 24 * H; await agent.tick();                       // segunda: encerra
  assert.match(owner.at(-1), /Encerrei o follow-up/);
  assert.equal(crms.imovel.cards.i1.list, 'perdido');
  const n = owner.length;
  t += 24 * H; await agent.tick();                       // não insiste mais
  assert.equal(owner.length, n);
});

test('follow-up respeita horário e reinicia quando o lead responde', async () => {
  const { agent, owner } = setup();
  const H = 3600e3;
  let t = Date.parse('2026-11-18T13:00:00Z');
  agent.clock = () => t;
  await agent.onLeadMessage(msg('O apto está à venda?'));
  t += 60e3; await agent.onOwnerCommand('*ok 1');
  t += 34 * H; await agent.tick();                       // quinta 20h: fora do horário
  assert.doesNotMatch(owner.at(-1), /follow-up/);
  await agent.onLeadMessage(msg('Desculpa a demora, aceita financiamento?'));
  assert.match(owner.at(-1), /Sugestão/);
  assert.equal(agent._conv(LEAD.chatId).followups, 0);
  t += 14 * H; await agent.tick();                       // sexta 10h: a sugestão está aberta com você → não faz follow-up
  assert.doesNotMatch(owner.at(-1), /follow-up/);
});

test('extrai JSON mesmo com cerca de código', () => {
  const d = toDraft(extractJson('```json\n{"resposta":"Oi","etapa":"xyz"}\n```'));
  assert.equal(d.resposta, 'Oi');
  assert.equal(d.etapa, 'conversa');
});

test('Claude respondendo sem JSON: tenta de novo e, na triagem, cai em "outro"', async () => {
  const { Brain } = require('../src/brain');
  const respostas = ['Claro! Aqui está', '{"categoria":"imovel","motivo":"anúncio"}', 'texto', 'texto'];
  const fake = { messages: { create: async () => ({ content: [{ type: 'text', text: respostas.shift() }] }) } };
  const b = new Brain(fake);
  assert.equal((await b.classify({ historico: ['oi'], leadNome: 'x' })).categoria, 'imovel');
  const r = await b.classify({ historico: ['oi'], leadNome: 'x' });
  assert.equal(r.categoria, 'outro');
  assert.match(r.motivo, /falha na triagem/);
});

test('manual de atendimento vai para o Claude junto com a ficha', async () => {
  const { agent, brain } = setup();
  await agent.onLeadMessage(msg('Preciso de um projeto elétrico', CLI));
  assert.equal(brain.calls.at(-1).manual, 'MANUAL m');
  const { Brain } = require('../src/brain');
  let system = '';
  const fake = { messages: { create: async (r) => { system = r.system; return { content: [{ type: 'text', text: '{"resposta":"oi"}' }] }; } } };
  await new Brain(fake).draftReply({ negocio: 'mml', frente: 'engenharia', ficha: 'F', aprendizados: 'A',
    manual: 'Objeção "está caro": explicar o que inclui', historico: ['oi'], leadNome: 'x', isNew: true });
  assert.match(system, /MANUAL DE ATENDIMENTO/);
  assert.match(system, /está caro/);
});

test('manuais: lê cartões 📘 da lista de base e arquivos da pasta orientacoes', async () => {
  const fs = require('fs'); const os = require('os'); const path = require('path');
  const config = require('../src/config');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ori-'));
  fs.mkdirSync(path.join(dir, 'mml'));
  fs.writeFileSync(path.join(dir, 'mml', 'objecoes.md'), 'Se disser que está caro...');
  config.ORIENTACOES_DIR = dir;
  const { TrelloCRM } = require('../src/trello');
  const f = async (url) => {
    const u = new URL(url);
    const j = u.pathname.includes('/lists/') ? [{ id: 'c1', name: '📘 Roteiro', desc: 'Passo 1' }, { id: 'c2', name: '🧠 Aprendizados', desc: 'x' }]
      : [];
    return { ok: true, json: async () => j, text: async () => '' };
  };
  const txt = await new TrelloCRM(config.NEGOCIOS.mml, f).manuais('mml');
  assert.match(txt, /## Roteiro\nPasso 1/);
  assert.match(txt, /## objecoes\nSe disser que está caro/);
  assert.doesNotMatch(txt, /Aprendizados/);
});

test('comandos exigem * no início; sem * é ignorado (anotação)', async () => {
  const { agent, sentLead, owner } = setup();
  await agent.onLeadMessage(msg('O apto está à venda?'));
  const n = owner.length;
  await agent.onOwnerCommand('ok 1');               // sem *: ignorado
  await agent.onOwnerCommand('lembrar de ligar pro João');
  assert.equal(sentLead.length, 0);
  assert.equal(owner.length, n);                   // nem responde
  await agent.onOwnerCommand('*ok 1*');            // com * (até em negrito) funciona
  assert.equal(sentLead.length, 1);
});

test('*assumir 15 imovel: move um lead que foi para a MML para o CRM do imóvel', async () => {
  const { agent, owner, crms } = setup();
  await agent.onLeadMessage(msg('Preciso de um projeto elétrico', CLI)); // vai para a MML, sugestão 1
  assert.equal(Object.keys(crms.mml.cards).length, 1);
  await agent.onOwnerCommand('*assumir 1 imovel');
  assert.equal(Object.keys(crms.imovel.cards).length, 1);
  assert.match(crms.mml.comm.m1.at(-1), /Movido para o CRM 🏠 Imóvel/);
  assert.equal(agent.store.data.route[CLI.chatId].negocio, 'imovel');
  assert.equal(agent.store.get(1), null);          // a sugestão antiga (MML) foi substituída
});

test('mensagens mostram os comandos com *', async () => {
  const { agent, owner } = setup();
  await agent.onLeadMessage(msg('O apto está à venda?'));
  assert.match(owner.at(-1), /```\*ok 1```/);
  await agent.onOwnerCommand('*ajuda');
  assert.match(owner.at(-1), /```\*assumir 15 imovel```/);
});

// ---------------------------------------------------------------- autonomia
const config = require('../src/config');
const leadN = (i) => ({ chatId: `55519000${String(i).padStart(5, '0')}@c.us`, key: `55519000${String(i).padStart(5, '0')}`, name: `Lead${i}` });

let seq = 1000;
async function treinar(agent, n, comando = (c) => `*ok ${c}`) {
  for (let i = 0; i < n; i++) {
    const l = leadN(seq++);
    await agent.onLeadMessage(msg('O apto está à venda?', l));
    const d = agent.store.latestOpen('draft');
    await agent.onOwnerCommand(comando(d.code, i));
  }
}

test('autonomia gradual: depois de 15 aprovações sem alterar, responde sozinho', async () => {
  const { agent, sentLead, owner } = setup();
  const veto = config.VETO_MIN; config.VETO_MIN = 0;
  try {
    await treinar(agent, 14);
    assert.equal(agent._autonomo('imovel'), false);
    await treinar(agent, 1);
    assert.equal(agent._autonomo('imovel'), true);
    assert.ok(owner.some((o) => /respondo sozinho/.test(o)));
    const enviados = sentLead.length;
    await agent.onLeadMessage(msg('O imóvel aceita financiamento?', leadN(99)));
    assert.equal(sentLead.length, enviados + 1);          // foi sem comando
    assert.match(owner.at(-1), /🤖 Respondi/);
    assert.equal(agent._autonomo('mml'), false);           // cada negócio aprende separado
  } finally { config.VETO_MIN = veto; }
});

test('autonomia: edições derrubam a taxa e ele volta a pedir aprovação', async () => {
  const { agent, owner } = setup();
  await treinar(agent, 15);
  assert.equal(agent._autonomo('imovel'), true);
  await treinar(agent, 4, (c) => `*${c} Texto completamente diferente escrito pelo Mannuel`);
  assert.equal(agent._autonomo('imovel'), false);
  assert.ok(owner.some((o) => /Voltei a pedir sua aprovação/.test(o)));
});

test('autonomia: ajuste pequeno conta como aprovação', async () => {
  const { agent } = setup();
  await agent.onLeadMessage(msg('O apto está à venda?'));
  await agent.onOwnerCommand('*1 [imovel] Olá João!!');
  assert.equal(agent.store.data.stats.imovel.at(-1).r, 'aprovada');
});

test('autonomia: com confiança média ou negociação, continua pedindo aprovação', async () => {
  const { agent, sentLead, brain, owner } = setup();
  const veto = config.VETO_MIN; config.VETO_MIN = 0;
  try {
    await treinar(agent, 15);
    brain.confianca = 'media';
    const n = sentLead.length;
    await agent.onLeadMessage(msg('O imóvel aceita permuta?', leadN(50)));
    assert.equal(sentLead.length, n);
    assert.match(owner.at(-1), /Sugestão/);
  } finally { config.VETO_MIN = veto; }
});

test('autonomia: aviso com janela de veto e *não cancela', async () => {
  const { agent, sentLead, owner } = setup();
  const veto = config.VETO_MIN; config.VETO_MIN = 0.002; // ~120 ms
  try {
    await treinar(agent, 15);
    const n = sentLead.length;
    await agent.onLeadMessage(msg('O imóvel tem garagem?', leadN(60)));
    assert.match(owner.at(-1), /Vou responder em/);
    const code = agent.store.latestOpen('draft').code;
    await agent.onOwnerCommand(`*não ${code}`);
    await new Promise((r) => setTimeout(r, 250));
    assert.equal(sentLead.length, n);                      // vetado: não foi
    assert.equal(agent.store.data.stats.imovel.at(-1).r, 'vetada');
    await agent.onLeadMessage(msg('O apto tem vaga coberta?', leadN(61)));
    await new Promise((r) => setTimeout(r, 250));
    assert.equal(sentLead.length, n + 1);                  // sem veto: foi sozinho
  } finally { config.VETO_MIN = veto; }
});

test('*status e *autonomia mml sim', async () => {
  const { agent, owner } = setup();
  await agent.onOwnerCommand('*status');
  assert.match(owner.at(-1), /pedindo sua aprovação/);
  await agent.onOwnerCommand('*autonomia mml sim');
  assert.equal(agent._autonomo('mml'), true);
  assert.equal(agent._autonomo('imovel'), false);
});

// ---------------------------------------------------------------- respostas curtas, proativas e aprendizado
test('"*15 ok" aprova a sugestão em vez de enviar a palavra ok; "texto ..." não vai para o lead', async () => {
  const { agent, sentLead } = setup();
  await agent.onLeadMessage(msg('O apto está à venda?'));
  await agent.onOwnerCommand('*1 ok');
  assert.equal(sentLead.at(-1)[1], '[imovel] Olá João!');
  await agent.onLeadMessage(msg('Tem vaga no apto?'));
  await agent.onOwnerCommand('*2 texto Tem 1 vaga rotativa.');
  assert.equal(sentLead.at(-1)[1], 'Tem 1 vaga rotativa.');
});

test('mesma mensagem entregue com dois ids de conversa gera uma única sugestão', async () => {
  const { agent, brain, owner } = setup();
  await agent.onLeadMessage(msg('O apto está à venda?', { ...LEAD, chatId: '111@lid' }));
  await agent.onLeadMessage(msg('O apto está à venda?', { ...LEAD, chatId: '5551988887777@c.us' }));
  assert.equal(brain.calls.length, 1);
  assert.equal(owner.filter((o) => /Sugestão/.test(o)).length, 1);
  // a resposta manual vinda pelo outro id cai na mesma conversa
  await agent.onManualReply({ chatId: '5551988887777@c.us', key: LEAD.key, text: 'Oi, está sim!' });
  assert.equal(agent.store.openFor('111@lid', 'draft').length, 0);
});

test('aprende fatos novos das respostas do Mannuel e guarda na ficha', async () => {
  const { agent, owner, crms, brain } = setup();
  brain.extrairFatos = async ({ resposta }) => (/Stok/.test(resposta) ? ['Fica atrás do Stok Center da Manoel Elias'] : []);
  await agent.onLeadMessage(msg('Onde fica o apto?'));
  await agent.onManualReply({ chatId: LEAD.chatId, key: LEAD.key, text: 'Fica atrás do Stok center da Manoel Elias' });
  assert.match(crms.imovel.fichaX.at(-1), /Aprendido de uma resposta do Mannuel: Fica atrás do Stok/);
  assert.match(owner.at(-1), /Aprendi com a sua resposta/);
  const n = crms.imovel.fichaX.length;
  await agent.onManualReply({ chatId: LEAD.chatId, key: LEAD.key, text: 'Combinado, até amanhã então!' });
  assert.equal(crms.imovel.fichaX.length, n); // sem fato novo: não grava nada
});

test('avisos automáticos do WhatsApp não entram no histórico enviado ao Claude', async () => {
  const { agent, brain, crms } = setup();
  await agent.onLeadMessage(msg('O apto está à venda?'));
  crms.imovel.comm.i1.unshift('📩 Lead (20/11, 20:54): [notification_template]', '📤 Mannuel (20/11, 19:13): [automated_greeting_message]');
  await agent.onLeadMessage(msg('Qual o valor do imóvel?'));
  assert.ok(!brain.calls.at(-1).historico.some((l) => /notification_template|automated_greeting/.test(l)));
});

test('resposta longa é reescrita mais curta; lista de documentos fica inteira', async () => {
  const { Brain } = require('../src/brain');
  const longa = 'Oi! Aqui é o Mannuel, tudo bem? Obrigado pelo interesse no apartamento. '.repeat(6);
  const respostas = [JSON.stringify({ resposta: longa }), '{"resposta":"Oi! Tem 50 m² e 2 dormitórios. Quer fotos?"}'];
  const pedidos = [];
  const fake = { messages: { create: async (r) => { pedidos.push(r); return { content: [{ type: 'text', text: respostas.shift() }] }; } } };
  const b = new Brain(fake);
  const d = await b.draftReply({ negocio: 'imovel', ficha: 'F', aprendizados: 'A', exemplos: 'Lead: onde fica?\nMannuel: Atrás do Stok',
    historico: ['oi'], leadNome: 'x', isNew: true });
  assert.equal(d.resposta, 'Oi! Tem 50 m² e 2 dormitórios. Quer fotos?');
  assert.match(pedidos[0].system, /COMO O MANNUEL RESPONDE/);
  assert.match(pedidos[0].system, /Atrás do Stok/);
  const lista = `Para simular, preciso de:\n${'• documento muito importante e necessário\n'.repeat(12)}`;
  assert.equal(await b.encurtar(lista), lista);
});

test('exemplos: extrai pares lead → Mannuel dos cartões e ignora respostas do agente', async () => {
  const { TrelloCRM } = require('../src/trello');
  const acts = ['📩 Lead (20/11, 20:59): Onde está localizado?',
    '📤 Mannuel respondeu direto (20/11, 21:01): Fica atrás do Stok center da Manoel Elias',
    '📩 Lead (20/11, 21:02): [notification_template]',
    '📩 Lead (20/11, 21:03): Aceita financiamento?',
    '✅ Enviado (sugestão aprovada) (20/11, 21:04): Sim, aceita.',
    '📩 Lead (20/11, 21:05): E o valor?',
    '✏️ Enviado (versão do Mannuel) (20/11, 21:06): Está anunciado a R$200.000'];
  const f = async (url) => {
    const u = new URL(url);
    let j = [];
    if (u.pathname.endsWith('/cards')) j = [{ id: 'base', idList: config.NEGOCIOS.imovel.listaBase }, { id: 'c1', idList: 'x', dateLastActivity: '2026-11-20' }];
    else if (u.pathname.includes('/cards/c1/actions')) j = [...acts].reverse().map((text) => ({ data: { text } }));
    return { ok: true, json: async () => j, text: async () => '' };
  };
  const txt = await new TrelloCRM(config.NEGOCIOS.imovel, f).exemplos();
  assert.match(txt, /Lead: Onde está localizado\?\nMannuel: Fica atrás do Stok/);
  assert.match(txt, /Lead: E o valor\?\nMannuel: Está anunciado a R\$200\.000/);
  assert.doesNotMatch(txt, /Sim, aceita|notification_template|Aceita financiamento/);
});

// ---------------------------------------------------------------- fotos
test('fotos: sugestão com fotos envia texto + fotos ao aprovar e registra no cartão', async () => {
  const { agent, sentLead, owner, crms, brain } = setup();
  const fotos = [];
  agent.wa.sendPhotos = async (c, arqs) => fotos.push([c, arqs]);
  crms.imovel.fotos = async () => [{ id: 'a' }, { id: 'b' }];
  crms.imovel.baixarFotos = async () => ['/tmp/a.png', '/tmp/b.png'];
  const orig = brain.draftReply.bind(brain);
  brain.draftReply = async (a) => ({ ...(await orig(a)), enviarFotos: true });
  await agent.onLeadMessage(msg('Pode mandar fotos do apto?'));
  assert.equal(brain.calls.at(-1).fotos, 2);
  assert.match(owner.at(-1), /📷 \+ fotos/);
  await agent.onOwnerCommand('*ok 1');
  assert.equal(sentLead.length, 1);
  assert.deepEqual(fotos, [[LEAD.chatId, ['/tmp/a.png', '/tmp/b.png']]]);
  assert.match(crms.imovel.comm.i1.at(-1), /📷 Enviadas 2 fotos/);
  assert.match(owner.at(-1), /2 fotos/);
  await agent.onOwnerCommand('*fotos 1');
  assert.equal(fotos.length, 2);
});

test('fotos: lista só imagens do cartão da ficha, pula "nao enviar" e baixa com a chave do Trello', async () => {
  const fs = require('fs'); const os = require('os'); const path = require('path');
  const { TrelloCRM } = require('../src/trello');
  const heads = [];
  const f = async (url, opt = {}) => {
    if (String(url).includes('/download/')) { heads.push(opt.headers.Authorization); return { ok: true, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }; }
    return { ok: true, text: async () => '', json: async () => [
      { id: '1', name: 'Sala.png', mimeType: 'image/png', bytes: 3, url: 'https://trello.com/1/cards/x/attachments/1/download/Sala.png', isUpload: true },
      { id: '2', name: 'Banheiro (nao enviar).png', mimeType: 'image/png', bytes: 3, url: 'u', isUpload: true },
      { id: '3', name: 'contrato.pdf', mimeType: 'application/pdf', bytes: 3, url: 'u', isUpload: true }] };
  };
  const crm = new TrelloCRM(config.NEGOCIOS.imovel, f);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fotos-'));
  const arqs = await crm.baixarFotos(dir);
  assert.equal(arqs.length, 1);
  assert.equal(fs.statSync(arqs[0]).size, 3);
  assert.match(heads[0], /^OAuth oauth_consumer_key=/);
  await crm.baixarFotos(dir);
  assert.equal(heads.length, 1); // já baixada: não baixa de novo
});

test('modo "conhecidas": responde sozinho o que sabe, pede aprovação quando não tem certeza, avisa visita', async () => {
  const { agent, sentLead, owner, brain, crms } = setup();
  const veto = config.VETO_MIN; config.VETO_MIN = 0;
  try {
    await agent.onOwnerCommand('*autonomia imovel conhecidas');
    await agent.onLeadMessage(msg('O apto está à venda?'));
    assert.equal(sentLead.length, 1);                      // sem nenhum histórico de aprovações
    brain.confianca = 'media';
    await agent.onLeadMessage(msg('O imóvel aceita carro na troca?'));
    assert.equal(sentLead.length, 1);
    assert.match(owner.at(-1), /Sugestão/);
    brain.confianca = 'alta';
    const orig = brain.draftReply.bind(brain);
    brain.draftReply = async (a) => ({ ...(await orig(a)), etapa: 'visita', visita: 'sábado 28/11 às 10h' });
    await agent.onLeadMessage(msg('Pode ser sábado às 10h a visita no apto'));
    assert.equal(sentLead.length, 2);
    assert.ok(owner.some((o) => /Visita combinada.*sábado 28\/11 às 10h/.test(o)));
    assert.ok(crms.imovel.comm.i1.some((c) => /📅 Visita combinada/.test(c)));
  } finally { config.VETO_MIN = veto; }
});

test('retomada: lê o histórico do Trello e reativa conversa parada há mais de 1 dia, mesmo se o lead falou por último', async () => {
  const { agent, owner, crms, brain } = setup();
  const H = 3600e3;
  const t = Date.parse('2026-11-23T13:00:00Z'); // segunda, 10h
  agent.clock = () => t;
  crms.imovel.cards.i1 = { id: 'i1', name: 'Lead Exemplo – 555190004469', list: 'novo', desc: '' };
  crms.imovel.cards.i2 = { id: 'i2', name: 'Recente – 555190000001', list: 'conversa', desc: '' };
  crms.imovel.leadCards = async function () { return Object.values(this.cards); };
  crms.imovel.historico = async (id) => (id === 'i1'
    ? [{ text: '📩 Lead (19/11, 06:30): [enviou notification_template]', ts: t - 100 * H },
      { text: '📤 Mannuel respondeu direto (20/11, 21:03): O que voce gostaria de saber?', ts: t - 61 * H },
      { text: '📩 Lead (21/11, 09:00): Qual o valor do condomínio?', ts: t - 49 * H }]
    : [{ text: '📩 Lead (23/11, 08:00): Oi', ts: t - 2 * H }]);
  crms.imovel.comments = async (id) => (await crms.imovel.historico(id)).map((h) => h.text);
  agent.wa.findChats = async (q) => [{ chatId: `${q}@c.us`, key: q, name: 'x' }];
  await agent.tick();
  const fu = brain.calls.at(-1).followup;
  assert.equal(fu.leadFalouPorUltimo, true);
  assert.equal(Math.round(fu.horasSemResposta), 49);
  assert.equal(brain.calls.filter((c) => c.followup).length, 1);      // a conversa de 2 h atrás não é retomada
  assert.match(owner.at(-1), /follow-up 1\/3/);
  assert.equal(agent.store.data.route['555190004469@c.us'].name, 'Lead Exemplo');
});

test('retomada: no máximo 2 conversas por rodada', async () => {
  const { agent, crms, brain } = setup();
  const t = Date.parse('2026-11-23T13:00:00Z');
  agent.clock = () => t;
  for (let i = 1; i <= 5; i++) crms.imovel.cards[`i${i}`] = { id: `i${i}`, name: `L${i} – 55519111100${i}0`, list: 'novo', desc: '' };
  crms.imovel.leadCards = async function () { return Object.values(this.cards); };
  crms.imovel.historico = async () => [{ text: '📩 Lead (20/11, 10:00): Tenho interesse no apto', ts: t - 72 * 3600e3 }];
  crms.imovel.comments = async () => ['📩 Lead (20/11, 10:00): Tenho interesse no apto'];
  agent.wa.findChats = async (q) => [{ chatId: `${q}@c.us`, key: q, name: 'x' }];
  await agent.tick();
  assert.equal(brain.calls.filter((c) => c.followup).length, 2);
});

test('mensagens de grupo são ignoradas, mesmo falando do imóvel', async () => {
  const { agent, owner, crms, brain } = setup();
  await agent.onLeadMessage(msg('O apto ainda está à venda?', { chatId: '120363000000000001@g.us', key: '5551900001111', name: 'Fulano' }));
  assert.equal(brain.calls.length + brain.classes + owner.length + Object.keys(crms.imovel.cards).length, 0);
});

// ---------------------------------------------------------------- painel
test('painel: lista pendências, aprova com texto editado e conversa aprovada segue sozinha', async () => {
  const { iniciarPainel } = require('../src/painel');
  const { agent, sentLead, owner, brain } = setup();
  const veto = config.VETO_MIN; config.VETO_MIN = 0;
  const p = await iniciarPainel(agent, { porta: 0, log: { error() {} } });
  const porta = p.server.address().port;
  agent.painel = `http://localhost:${porta}`;
  const post = async (acao, d, h = { 'X-Painel': '1' }) => (await fetch(`http://localhost:${porta}/api/${acao}`, { method: 'POST', headers: h, body: JSON.stringify(d || {}) })).json();
  try {
    await agent.onLeadMessage(msg('O apto está à venda?'));
    assert.equal(owner.filter((o) => /Sugestão/.test(o)).length, 0);          // a sugestão não vai mais para o WhatsApp
    assert.match(owner.at(-1), /aguardando você no painel/);
    let e = await (await fetch(`http://localhost:${porta}/api/estado`)).json();
    assert.equal(e.pend.length, 1);
    assert.equal(e.pend[0].leadMsg, 'O apto está à venda?');
    assert.equal((await post('aprovar', { code: 1 }, {})).ok, false);          // sem o cabeçalho do painel: recusado
    assert.equal((await post('aprovar', { code: 1, texto: 'Está sim! Quer fotos?' })).ok, true);
    assert.equal(sentLead.at(-1)[1], 'Está sim! Quer fotos?');
    brain.confianca = 'media';                                                 // sem certeza: pediria aprovação…
    await post('conversa', { chatId: LEAD.chatId, modo: 'auto' });             // …mas a conversa foi aprovada
    await agent.onLeadMessage(msg('Quero fotos sim'));
    assert.equal(sentLead.length, 2);
    await post('conversa', { chatId: LEAD.chatId, modo: 'aprovar' });
    brain.confianca = 'alta';
    await agent.onLeadMessage(msg('Tem vaga?'));
    assert.equal(sentLead.length, 2);
    e = await (await fetch(`http://localhost:${porta}/api/estado`)).json();
    assert.equal(e.pend.length, 1);
    assert.equal(e.conversas[0].modo, 'aprovar');
    assert.equal((await post('descartar', { code: e.pend[0].code })).ok, true);
    const html = await (await fetch(`http://localhost:${porta}/`)).text();
    assert.match(html, /Painel do agente/);
  } finally { config.VETO_MIN = veto; p.server.close(); }
});

test('painel: funil pelo Trello, reclassificar (etapa/qualidade travadas), assumir e mudar de negócio', async () => {
  const { agent, crms, brain } = setup();
  const quadro = (crm) => async () => Object.values(crm.cards).filter((c) => !c.closed).map((c) => ({ cardId: c.id, nome: c.name, etapa: c.list, qualidade: c.quality || '', frente: c.frente || 'engenharia', ultima: 1 }));
  for (const c of Object.values(crms)) { c.quadro = quadro(c); c.arquivar = async function (id) { this.cards[id].closed = true; }; }
  await agent.onLeadMessage(msg('O apto está à venda?'));
  let f = await agent.painelFunil();
  const imv = f.negocios.find((n) => n.k === 'imovel');
  assert.deepEqual(imv.etapas.map((e) => e.k), ['novo', 'conversa', 'qualificado', 'visita', 'proposta', 'fechado', 'perdido']);
  assert.equal(imv.cards[0].etapa, 'conversa');
  assert.equal(imv.cards[0].chatId, LEAD.chatId);

  // reclassifica: qualidade A e etapa visita ficam travadas mesmo com nova mensagem
  assert.equal((await agent.painelAcao('reclassificar', { k: 'imovel', cardId: 'i1', qualidade: 'A', etapa: 'visita' })).ok, true);
  assert.equal(crms.imovel.cards.i1.quality, 'A');
  await agent.onLeadMessage(msg('Tem vaga no apto?'));
  assert.equal(crms.imovel.cards.i1.list, 'visita');
  assert.equal(crms.imovel.cards.i1.quality, 'A');
  f = await agent.painelFunil();
  assert.equal(f.negocios[0].cards[0].etapaFixa, true);
  // volta para automático
  await agent.painelAcao('reclassificar', { k: 'imovel', cardId: 'i1', qualidade: '', etapa: '' });
  await agent.onLeadMessage(msg('E o valor do apto?'));
  assert.equal(crms.imovel.cards.i1.list, 'conversa');
  // perdido encerra as retomadas
  await agent.painelAcao('reclassificar', { k: 'imovel', cardId: 'i1', etapa: 'perdido' });
  assert.equal(agent._conv(LEAD.chatId).encerrado, true);

  // muda de negócio: arquiva o cartão antigo e cria no outro CRM
  assert.equal((await agent.painelAcao('reclassificar', { k: 'imovel', cardId: 'i1', negocio: 'solar' })).ok, true);
  assert.equal(crms.imovel.cards.i1.closed, true);
  assert.equal(Object.values(crms.mml.cards)[0].frente, 'solar');
  assert.equal(agent.store.data.route[LEAD.chatId].negocio, 'mml');

  // botão "assumir um lead"
  let r = await agent.painelAcao('assumir', { query: 'Ricardo', negocio: 'mml' });
  assert.equal(r.ok, false); assert.equal(r.opcoes.length, 2);
  r = await agent.painelAcao('assumir', { query: '51933334444', negocio: 'imovel' });
  assert.equal(r.ok, true);
  assert.ok(Object.values(crms.imovel.cards).some((c) => c.name.includes('5551933334444')));

  // conversa ignorada → assumir pelo painel
  await agent.onLeadMessage(msg('E aí, futebol hoje?', { chatId: '5551911112222@c.us', key: '5551911112222', name: 'Beto' }));
  f = await agent.painelFunil();
  assert.equal(f.ignoradas.length, 1);
  assert.equal((await agent.painelAcao('assumir-ignorada', { code: f.ignoradas[0].code, negocio: 'imovel' })).ok, true);
  assert.equal((await agent.painelFunil()).ignoradas.length, 0);
});

test('"não é lead": arquiva, fecha pendências e passa a ignorar; cartão arquivado no Trello também sai', async () => {
  const { agent, crms, brain } = setup();
  const quadro = (crm) => async () => Object.values(crm.cards).filter((c) => !c.closed).map((c) => ({ cardId: c.id, nome: c.name, etapa: c.list, qualidade: '', frente: 'engenharia', ultima: 1 }));
  for (const c of Object.values(crms)) { c.quadro = quadro(c); c.arquivar = async function (id) { this.cards[id].closed = true; }; c.leadCards = async () => []; }
  await agent.onLeadMessage(msg('O apto está à venda?'));
  await agent.onLeadMessage(msg('Preciso de um projeto elétrico', CLI));
  assert.equal((await agent.painelAcao('reclassificar', { k: 'imovel', cardId: 'i1', negocio: 'nao' })).ok, true);
  assert.equal(crms.imovel.cards.i1.closed, true);
  assert.equal(agent.store.openFor(LEAD.chatId).length, 0);
  const n = brain.calls.length;
  await agent.onLeadMessage(msg('Promoção de Black Friday no apto!'));
  assert.equal(brain.calls.length, n);                                  // ignorado daqui em diante
  crms.mml.cards.m1.closed = true;                                      // você arquivou direto no Trello
  agent.clock = () => Date.parse('2026-11-24T13:00:00Z');
  await agent.tick();
  assert.equal(agent.store.data.route[CLI.chatId], undefined);
  assert.ok(agent.store.data.ignored.includes(CLI.chatId));
});

test('dois cliques em aprovar (ou aprovar + aprovar todas) enviam uma vez só', async () => {
  const { agent, sentLead } = setup();
  agent.wa.sendToLead = async (c, t) => { await new Promise((r) => setTimeout(r, 60)); sentLead.push([c, t]); };
  await agent.onLeadMessage(msg('O apto está à venda?'));
  await Promise.all([agent.painelAcao('aprovar', { code: 1 }), agent.painelAcao('aprovar', { code: 1 }), agent.painelAcao('aprovar-todas')]);
  assert.equal(sentLead.length, 1);
});

test('simulação CAIXA: roda quando o lead passa renda e idade, grava no cartão e refaz a resposta com o resultado', async () => {
  const { agent, owner, crms, brain } = setup();
  const pedidos = [];
  agent.wa.simularCaixa = async (d) => { pedidos.push(d); return { valorImovel: 200000, entradaMinima: 40000, financiamentoMaximo: 160000, primeiraParcela: 900.05, despesas: 10000, taxa: '5,38% a.a.', sistema: 'PRICE', prazoMeses: 420 }; };
  agent.clock = () => Date.parse('2026-11-24T15:00:00Z');
  const orig = brain.draftReply.bind(brain);
  brain.draftReply = async (a) => {
    const d = await orig(a);
    const temSim = a.historico.some((l) => l.startsWith('🏦 Simulação CAIXA'));
    return temSim ? { ...d, resposta: 'Entrada mínima R$ 40.000,00, parcela R$ 900,05.' } : { ...d, simular: { renda: 3000, nascimento: '', idade: 30 } };
  };
  await agent.onLeadMessage(msg('Quero financiar o apto. Ganho 3000 bruto e tenho 30 anos'));
  assert.deepEqual(pedidos, [{ dataNascimento: '24/11/1996', rendaBruta: 3000, valorImovel: 200000 }]);
  assert.ok(crms.imovel.comm.i1.some((c) => /🏦 Simulação CAIXA.*entrada mínima R\$\s?40\.000,00.*primeira parcela R\$\s?900,05/.test(c)));
  assert.match(owner.at(-1), /Entrada mínima R\$ 40\.000,00/);           // a sugestão já vem com o resultado
  await agent.onLeadMessage(msg('E a vaga do apto?'));
  assert.equal(pedidos.length, 1);                                        // não simula de novo com os mesmos dados
});

test('simulação CAIXA: se o site falhar, avisa você e encaminha', async () => {
  const { agent, owner, brain } = setup();
  agent.wa.simularCaixa = async () => { throw new Error('o site pode ter mudado'); };
  const orig = brain.draftReply.bind(brain);
  brain.draftReply = async (a) => ({ ...(await orig(a)), simular: { renda: 2000, nascimento: '10/05/1990', idade: 0 } });
  await agent.onLeadMessage(msg('Quero financiar o apto, ganho 2000, nasci em 10/05/1990'));
  assert.ok(owner.some((o) => /Não consegui simular na CAIXA/.test(o)));
  assert.match(owner.at(-1), /Precisa de você/);
});

test('painel: conversa sai da tela inicial quando você confirma; tags com a classificação provável', async () => {
  const { agent, crms } = setup();
  const quadro = (crm) => async () => Object.values(crm.cards).filter((c) => !c.closed).map((c) => ({ cardId: c.id, nome: c.name, etapa: c.list, qualidade: c.quality || '', frente: c.frente || 'engenharia', ultima: 1 }));
  for (const c of Object.values(crms)) { c.quadro = quadro(c); c.arquivar = async function (id) { this.cards[id].closed = true; }; }
  await agent.onLeadMessage(msg('O apto está à venda?'));
  await agent.onLeadMessage(msg('Preciso de um projeto elétrico', CLI));
  let e = agent.painelEstado();
  assert.equal(e.conversas.length, 2);
  const joao = e.conversas.find((c) => c.chatId === LEAD.chatId);
  assert.deepEqual([joao.negocio, joao.etapa, joao.etapaNome, joao.qualidade], ['imovel', 'conversa', 'Em conversa', 'B']);
  assert.equal(e.conversas.find((c) => c.chatId === CLI.chatId).negocio, 'mml');

  // tag do negócio provável: confirma; as aprovações continuam na tela inicial
  assert.equal((await agent.painelAcao('confirmar', { chatId: LEAD.chatId, negocio: 'imovel' })).ok, true);
  e = agent.painelEstado();
  assert.deepEqual(e.conversas.map((c) => c.chatId), [CLI.chatId]);
  assert.equal(e.classificadas, 1);
  assert.equal(e.pend.filter((p) => p.chatId === LEAD.chatId).length, 1);
  // nova mensagem: continua fora da tela inicial, e o agente segue mudando a etapa sozinho
  crms.imovel.cards.i1.list = 'novo';
  await agent.onLeadMessage(msg('Tem vaga no apto?'));
  assert.equal(crms.imovel.cards.i1.list, 'conversa');
  assert.deepEqual(agent.painelEstado().conversas.map((c) => c.chatId), [CLI.chatId]);

  // tag de outro negócio: muda e confirma
  assert.equal((await agent.painelAcao('confirmar', { chatId: CLI.chatId, negocio: 'solar' })).ok, true);
  assert.equal(agent.store.data.route[CLI.chatId].frente, 'solar');
  assert.equal(agent.painelEstado().conversas.length, 0);
  assert.equal(agent.painelEstado().classificadas, 2);

  // pedidos inválidos não confirmam nada
  assert.equal((await agent.painelAcao('confirmar', { chatId: 'nao-existe@c.us' })).ok, false);
  assert.equal((await agent.painelAcao('confirmar', { chatId: LEAD.chatId, negocio: 'nao' })).ok, false);

  // assumir pelo painel já é classificar
  assert.equal((await agent.painelAcao('assumir', { query: '51933334444', negocio: 'mml' })).ok, true);
  assert.equal(agent.painelEstado().conversas.length, 0);

  // "não é lead" tira a conversa e a confirmação
  assert.equal((await agent.painelAcao('reclassificar', { k: 'imovel', cardId: 'i1', negocio: 'nao' })).ok, true);
  assert.equal(agent.store.data.confirmadas[LEAD.chatId], undefined);
});

test('painel: reclassificar confirma, e "confirmar todas" esvazia a tela inicial', async () => {
  const { agent, crms } = setup();
  const quadro = (crm) => async () => Object.values(crm.cards).map((c) => ({ cardId: c.id, nome: c.name, etapa: c.list, qualidade: c.quality || '', frente: c.frente || 'engenharia', ultima: 1 }));
  for (const c of Object.values(crms)) c.quadro = quadro(c);
  await agent.onLeadMessage(msg('O apto está à venda?'));
  await agent.onLeadMessage(msg('Preciso de um projeto elétrico', CLI));
  await agent.onLeadMessage(msg('Quero ver o apto', { chatId: '5551944445555@c.us', key: '5551944445555', name: 'Ana' }));
  assert.equal(agent.painelEstado().conversas.length, 3);
  assert.equal((await agent.painelAcao('reclassificar', { k: 'imovel', cardId: 'i1', qualidade: 'A' })).ok, true);
  assert.equal(agent.painelEstado().conversas.length, 2);
  assert.deepEqual(await agent.painelAcao('confirmar-todas'), { ok: true, n: 2 });
  assert.equal(agent.painelEstado().conversas.length, 0);
  assert.equal(agent.painelEstado().classificadas, 3);
});

test('painel: foto e nome do WhatsApp, buscados em segundo plano e servidos pelo painel', async (t) => {
  const fs = require('fs'); const os = require('os'); const path = require('path');
  const { iniciarPainel } = require('../src/painel');
  const { agent } = setup();
  agent.fotosDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fotos-'));
  t.after(() => fs.rmSync(agent.fotosDir, { recursive: true, force: true }));
  let conectado = false;
  const pedidos = [];
  agent.wa.perfil = async (chatId) => {
    pedidos.push(chatId);
    return conectado ? { nome: 'João Silva', foto: 'https://pps.whatsapp.net/v/t61/foto.jpg' } : null;
  };
  const baixados = [];
  agent.baixar = async (url) => { baixados.push(url); return { ok: true, headers: new Headers({ 'content-type': 'image/jpeg' }), arrayBuffer: async () => Buffer.from('JPEG') }; };
  await agent.onLeadMessage(msg('O apto está à venda?'));

  // WhatsApp ainda não conectou: sem foto e sem nome, e tenta de novo na próxima atualização
  assert.equal(agent.painelEstado().conversas[0].nomeWa, '');
  await agent.filaPerfis;
  conectado = true;
  agent.painelEstado();
  await agent.filaPerfis;
  const e = agent.painelEstado();
  const c = e.conversas[0];
  assert.equal(c.nomeWa, 'João Silva');
  assert.match(c.foto, /^\/api\/foto\/[0-9a-f]{40}\?v=\d+$/);
  assert.equal(e.pend[0].nomeWa, 'João Silva');
  assert.equal(e.pend[0].foto, c.foto);
  await agent.filaPerfis;
  assert.equal(pedidos.length, 2);                 // não busca de novo antes de 6 h
  assert.equal(baixados.length, 1);

  const p = await iniciarPainel(agent, { porta: 0, log: { error() {} } });
  const url = (x) => `http://localhost:${p.server.address().port}${x}`;
  try {
    const r = await fetch(url(c.foto));
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'image/jpeg');
    assert.equal(await r.text(), 'JPEG');
    assert.equal((await fetch(url('/api/foto/' + 'a'.repeat(40)))).status, 404);
    assert.equal((await fetch(url('/api/foto/..%2Fconfig.env'))).status, 404);
  } finally { p.server.close(); }

  // 6 h depois: busca de novo; sem foto (privacidade do contato) ela some, o nome fica
  agent.wa.perfil = async () => ({ nome: '', foto: '' });
  agent.clock = () => Date.now() + 7 * 3600e3;
  agent.painelEstado();
  await agent.filaPerfis;
  assert.deepEqual([agent.painelEstado().conversas[0].nomeWa, agent.painelEstado().conversas[0].foto], ['João Silva', '']);

  // endereço que não é https não é baixado
  assert.equal(await agent._guardarFoto(LEAD.chatId, 'http://exemplo.invalid/x.jpg'), '');
  assert.equal(baixados.length, 1);
});

test('dúvida com dados do lead: a resposta fica no cartão dele e só o fato geral vai para a ficha', async () => {
  const { agent, brain, crms } = setup();
  await agent.onLeadMessage(msg('O apto à venda: quanto é o condomínio?'));
  const q = agent.store.openFor(LEAD.chatId, 'question')[0];
  q.payload.pergunta = 'Lead de 61 anos, renda bruta R$9.000: qual parcela passar?';
  brain.extrairFatos = async () => ['O FGTS pode entrar na compra', 'A parcela fica em torno de R$1.111,22'];
  await agent.onOwnerCommand(`*${q.code} Primeira parcela em torno de R$1.111,22, e pode usar o FGTS`);
  const ficha = crms.imovel.fichaX.join('\n');
  assert.match(ficha, /O FGTS pode entrar na compra/);
  assert.doesNotMatch(ficha, /9\.000|61 anos|1\.111/);
  assert.ok(Object.values(crms.imovel.comm).flat().some((t) => t.startsWith('📌 O Mannuel respondeu sobre este lead') && t.includes('R$1.111,22')));
  assert.ok(brain.calls.at(-1).historico.some((l) => l.includes('R$1.111,22'))); // a sugestão refeita enxerga a resposta
});
