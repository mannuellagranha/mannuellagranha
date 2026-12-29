// Dados pessoais de um lead ficam só no cartão dele. Aqui ficam os filtros usados em tudo o que é compartilhado
// entre conversas: 🏠/🏢 Ficha, 🧠 Aprendizados, ❓ Perguntas pendentes e os exemplos lidos dos cartões.
// LGPD (Lei 13.709/2018), art. 6º, III (necessidade) e VII (segurança), e art. 46.
const MARCA = '[dado removido]';

const EXTENSO = '(?:um|uma|dois|duas|tr[êe]s|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|quatorze|catorze|quinze|dezesseis|'
  + 'dezessete|dezoito|dezenove|vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa|cem|cento|duzentos|trezentos|'
  + 'quatrocentos|quinhentos|seiscentos|setecentos|oitocentos|novecentos)';
const POR_EXTENSO = `${EXTENSO}(?:\\s+(?:e\\s+)?${EXTENSO})*`;
// R$ 1.326,48 | 40 mil | 8.000 | 3500 | sete mil
const VALOR = `(?:R\\$\\s*\\d+(?:[.,]\\d+)*(?:\\s*mil\\b)?|\\d+(?:[.,]\\d+)?\\s*mil\\b|\\d{1,3}(?:\\.\\d{3})+(?:,\\d{2})?|\\d{4,}(?:,\\d{2})?|${POR_EXTENSO}\\s+mil\\b)`;
// entre a palavra e o valor: sem trocar de frase e sem virar regra geral ("renda mínima", "a partir de") ou preço do imóvel
const ENTRE = '(?:(?!m[ií]nim|m[áa]xim|limite|at[ée]\\s|a partir|im[óo]vel|apartamento|anunciad|condom[ií]nio|iptu|pre[çc]o|\\.\\s)[^\\n;?!]){0,40}?';

const re = (s, f = 'giu') => new RegExp(s, f);
const DEPOIS = re(`((?<!\\p{L})(?:renda|sal[áa]rio|ganh[oa]|ganhando|recebo|recebe|aposentadoria|contracheque|holerite|l[ií]quid[oa]|brut[oa]|`
  + `entrada|fgts|saldo|parcelas?|presta[çc](?:[ãa]o|[õo]es)|[úu]ltima)(?!\\p{L})${ENTRE})${VALOR}(?:\\s*(?:a|e|ou|-)\\s*${VALOR})?`);
const ANTES = re(`${VALOR}(\\s+(?:de\\s+|por\\s+)?(?:brut[oa]s?|l[ií]quid[oa]s?|renda|sal[áa]rio|entrada|fgts)(?!\\p{L}))(?!\\s*m[ií]nim)`);
const IDADE = re(`((?<!\\p{L})(?:lead|idade|tem|tenho|jovem|cliente|senhora?|com)(?!\\p{L})[^.\\n;?!\\d]{0,15}?)(?<!\\d)(?:1[6-9]|[2-9]\\d)\\s*anos`
  + '(?!\\s*(?:de\\s+)?(?:prazo|uso|constru|garantia|mercado|experi|financ))');
const NASCIMENTO = re('((?<!\\p{L})(?:nasc\\p{L}*|dn|d\\.n\\.)(?!\\p{L})[^\\d\\n]{0,15})\\d{1,2}[\\s/.-]+\\d{1,2}[\\s/.-]+\\d{2,4}(?!\\d)');
const DATA_ANTIGA = /(?<!\d)\d{1,2}[\s/.-]+\d{1,2}[\s/.-]+(?:19\d{2}|200\d|2010)(?!\d)/g;

function cpfValido(s) {
  const d = s.replace(/\D/g, '');
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  const dv = (n) => { let t = 0; for (let i = 0; i < n; i++) t += Number(d[i]) * (n + 1 - i); return ((t * 10) % 11) % 10; };
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
}

/** O mínimo, para o que o próprio Mannuel mandou guardar: CPF e data de nascimento. */
function semDocumento(t) {
  return String(t || '')
    .replace(/(\bcpf\b[^\d\n]{0,12})\d(?:[\s.-]*\d){8,10}(?!\d)/gi, `$1${MARCA}`)
    .replace(/(?<!\d)\d{3}[.\s]?\d{3}[.\s]?\d{3}[-.\s]?\d{2}(?!\d)/g, (m) => (cpfValido(m) ? MARCA : m))
    .replace(NASCIMENTO, `$1${MARCA}`)
    .replace(DATA_ANTIGA, MARCA);
}

/** Texto do agente ou do Mannuel sobre um lead: tira renda, idade, entrada, FGTS e parcela; preço e regras gerais ficam. */
function semDadosDoLead(t) {
  let s = semDocumento(t);
  for (let i = 0; i < 4; i++) { // "primeira parcela X e última Y": um valor por passada
    const antes = s;
    s = s.replace(DEPOIS, `$1${MARCA}`).replace(ANTES, `${MARCA}$1`);
    if (s === antes) break;
  }
  return s.replace(IDADE, `$1${MARCA}`);
}

const temDadosDoLead = (t) => semDadosDoLead(t) !== String(t || '');

/** Fala do lead: não dá para saber o que é cada número solto ("3500", "02 09 70"), então sai todo número comprido. */
function falaDoLead(t) {
  return String(t || '').split('\n').map((linha) => {
    const [, cab, corpo] = linha.match(/^(📩 Lead \([^)]*\): )?([\s\S]*)$/u);
    if (!cab && /^\((conversa parada|sugestão refeita)/.test(corpo)) return linha;
    return (cab || '') + semDadosDoLead(corpo
      .replace(/https?:\/\/\S+/gi, MARCA)
      .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, MARCA)
      .replace(/(?<!\d)\d{1,2}[\s/.-]+\d{1,2}[\s/.-]+\d{2,4}(?!\d)/g, MARCA))
      .replace(re(VALOR), MARCA)
      .replace(re(`(?<!\\p{L})(?:\\d{1,3}|${POR_EXTENSO})\\s+anos(?!\\p{L})`), MARCA)
      .replace(/\d(?:[\s.,/-]?\d){2,}/g, (m) => (/^\d{1,2}\/\d{1,2}$/.test(m) ? m : MARCA)); // "dia 10/01" fica
  }).join('\n');
}

/** Um registro do cartão 🧠: a fala do lead passa pelo filtro forte; o resto, pelo do texto do agente. */
function aprendizado(t) {
  const s = String(t || '');
  if (s.startsWith('📌')) return semDocumento(s); // orientação do próprio Mannuel
  const m = s.match(/^([\s\S]*?\nLead disse: )([\s\S]*?)(\n(?:Sugestão do agente|Mannuel enviou|Resposta): [\s\S]*)?$/);
  return m ? m[1] + falaDoLead(m[2]) + semDadosDoLead(m[3] || '') : semDadosDoLead(s);
}

/** Um registro do cartão ❓: "#12 (Nome – telefone): pergunta". O cartão junta nome e telefone, então a restrição de crédito também sai. */
function pendente(t) {
  const s = String(t || '');
  const i = s.indexOf('): ');
  const corte = /^#\d+ \(/.test(s) && i > 0 ? i + 3 : 0;
  return s.slice(0, corte) + semDadosDoLead(s.slice(corte))
    .replace(/(?:est[áa]\s+)?negativad[oa]s?|nome sujo|(?:com\s+)?restri[çc][ãa]o no (?:seu |meu )?nome/gi, MARCA);
}

/** Um registro acrescentado à ficha: "pergunta → resposta" tem a pergunta filtrada; o resto pode ser regra do Mannuel. */
function daFicha(t) {
  const s = String(t || '');
  const i = s.indexOf(' → ');
  if (i < 0) return semDocumento(s);
  const pergunta = s.slice(0, i); // se ela traz dados de um lead, os valores da resposta também são dele
  return semDadosDoLead(pergunta) + (temDadosDoLead(pergunta) ? semDadosDoLead : semDocumento)(s.slice(i));
}

module.exports = { MARCA, semDocumento, semDadosDoLead, temDadosDoLead, falaDoLead, aprendizado, pendente, daFicha };
