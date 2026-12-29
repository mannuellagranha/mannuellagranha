// Dados pessoais de um lead não podem chegar aos cartões compartilhados nem à conversa com outro lead.
// Todos os dados abaixo são inventados (o CPF é o número de teste 111.444.777-35).
const test = require('node:test');
const assert = require('node:assert');
const config = require('../src/config');
const P = require('../src/privacidade');
const { TrelloCRM } = require('../src/trello');

const M = P.MARCA;
const NEG = { ...config.NEGOCIOS.imovel, ficha: 'cFicha', aprendizados: 'cAprend', pendentes: 'cPend' };

test('fala do lead: some CPF, nascimento, renda, idade, link, e-mail e número solto', () => {
  for (const t of ['Cpf 111444 77735', '111.444.777-35', 'Dn 03 04 75', '03 04 75', 'Renda 6 mil bruto', '3500', '2000 bruto',
    '61 anos', 'Salário de 9 mil', 'ganho sete mil reais', 'tenho sessenta e um anos', 'Sem entrada e com entrada de 45 mil',
    'https://rh.exemplo.com.br/Contracheque/abc', 'maria@exemplo.com', 'nasci em 03/04/1975']) {
    const r = P.falaDoLead(`📩 Lead (25/12, 09:27): ${t}`);
    assert.ok(r.startsWith('📩 Lead (25/12, 09:27): ') && r.includes(M), `${t} → ${r}`);
    assert.doesNotMatch(r.slice(24), /\d{2}|mil|sessenta|exemplo/, r);
  }
});

test('fala do lead: conversa comum não muda', () => {
  for (const t of ['📩 Lead (25/12, 08:17): Tem garagem?', '(conversa parada há 209 h)', '(sugestão refeita após sua resposta)',
    'Pode ser amanhã às 10h', 'Tem 41 m²?', 'Volta só dia 10/01', 'Sou aposentada']) assert.equal(P.falaDoLead(t), t);
});

test('texto do agente: tira os números do lead e mantém preço e regras gerais', () => {
  assert.equal(P.semDadosDoLead('Com sua renda, e os R$45 mil de entrada, a primeira parcela fica em torno de R$1.111,22 e a última em torno de R$333,44.'),
    `Com sua renda, e os ${M} de entrada, a primeira parcela fica em torno de ${M} e a última em torno de ${M}.`);
  assert.doesNotMatch(P.semDadosDoLead('Lead de 61 anos, renda bruta R$9.000 (líquido ~R$7.100) e entrada de aproximadamente R$45 mil'), /61|9\.000|7\.100|45/);
  assert.match(P.semDadosDoLead('Lead de 61 anos, renda R$9.000: qual estimativa de parcela passar para o imóvel de R$155.000?'), /imóvel de R\$155\.000/);
  for (const t of ['Está anunciado a R$155.000', 'O condomínio fica em torno de R$300 por mês', 'Parcelas a partir de R$900,00',
    'Renda mínima de R$2.000', 'O financiamento tem 35 anos de prazo', 'O aluguel é 900', 'Atende das 9h às 17h',
    'A entrada pode ser o FGTS. O valor é R$155.000', 'Av. Karl Iwers, 1800, bloco 7, ap. 104']) assert.equal(P.semDadosDoLead(t), t);
});

test('o que o Mannuel manda guardar só perde CPF e nascimento', () => {
  const t = '📌 Orientação do Mannuel (29/12, 10:00): entrada de R$20 mil; ligar para 51999998888';
  assert.equal(P.aprendizado(t), t);
  assert.equal(P.daFicha('(29/12, 10:00) IPTU R$ 60, visita em 05/01/2027'), '(29/12, 10:00) IPTU R$ 60, visita em 05/01/2027');
  assert.doesNotMatch(P.daFicha('CPF 111.444.777-35, nascimento 03/04/1975'), /111|1975/);
});

test('ficha antiga: pergunta com dados de um lead leva junto os valores da resposta', () => {
  assert.doesNotMatch(P.daFicha('Lead com renda R$9.000: qual parcela? → primeira parcela em torno de R$1111,22'), /9\.000|1111/);
  assert.equal(P.daFicha('Qual a parcela mais baixa? → parcela de R$900'), 'Qual a parcela mais baixa? → parcela de R$900');
});

test('pergunta pendente mantém o nome e o telefone, sem os dados', () => {
  const r = P.pendente('#7 (Fulana – 5551999990000): Lead negativado, renda de R$9 mil. Tem alternativa?');
  assert.ok(r.startsWith('#7 (Fulana – 5551999990000): '));
  assert.doesNotMatch(r, /negativad|9 mil/);
});

function trelloFalso(porCartao, cards = []) {
  const gravado = [];
  const f = async (url, opts = {}) => {
    const u = new URL(url);
    let j = {};
    if (opts.method === 'POST') gravado.push(decodeURIComponent(`${u.search} ${opts.body || ''}`.replace(/\+/g, ' ')));
    else if (u.pathname.endsWith('/actions')) j = [...(porCartao[u.pathname.split('/').at(-2)] || [])].reverse().map((text) => ({ data: { text } }));
    else if (u.pathname.endsWith('/cards')) j = cards;
    else j = { name: 'x', desc: 'DESCRIÇÃO: R$155.000' };
    return { ok: true, json: async () => j, text: async () => '' };
  };
  return { crm: new TrelloCRM(NEG, f), gravado };
}

test('Trello: grava filtrado e filtra também o que já estava gravado', async () => {
  const velho = '✏️ CORREÇÃO (25/12, 09:33)\nLead disse: 📩 Lead (25/12, 09:27): Cpf 111444 77735\nSugestão do agente: Obrigado!\nMannuel enviou: Preciso da data de nascimento';
  const { crm, gravado } = trelloFalso({ [NEG.aprendizados]: [velho], [NEG.ficha]: ['(1/1) Lead com renda R$9 mil: e a parcela? → Não sei'] });
  const lido = `${await crm.aprendizados()}\n${await crm.ficha()}`;
  assert.doesNotMatch(lido, /77735|R\$9 mil/);
  assert.match(lido, /Mannuel enviou: Preciso da data de nascimento/);
  assert.match(lido, /R\$155\.000/);
  await crm.addAprendizado(velho);
  await crm.addPendente('#1 (F – 55): renda de R$9 mil, nascimento 03/04/1975');
  assert.equal(gravado.length, 2);
  assert.doesNotMatch(gravado.join('\n'), /77735|9 mil|1975/);
});

test('exemplos: os dados de um lead não entram na conversa de outro', async () => {
  const { crm } = trelloFalso({ c1: ['📩 Lead (25/12, 09:26): Nao tenho restrição', '📩 Lead (25/12, 09:27): Cpf 111444 77735',
    '📩 Lead (25/12, 09:28): 03 04 75', '✏️ Enviado (versão do Mannuel) (25/12, 09:33): Vou simular com os R$45 mil de entrada. O valor é R$155.000'] },
  [{ id: 'c1', idList: 'x', dateLastActivity: '2026-12-25' }]);
  const t = await crm.exemplos();
  assert.match(t, /Mannuel: Vou simular/);
  assert.match(t, /R\$155\.000/);
  assert.doesNotMatch(t, /77735|03 04|45 mil/);
});
