// Simulação rápida no site da CAIXA (calculadora "Valor do imóvel + renda", que não pede CPF).
// https://simuladorhabitacao.caixa.gov.br/calculadora
const URL_CALC = 'https://simuladorhabitacao.caixa.gov.br/calculadora';

const moeda = (s) => Number(String(s).replace(/\./g, '').replace(',', '.'));

/** Extrai os valores do texto da página de resultado. */
function lerResultado(texto) {
  const t = texto.replace(/ /g, ' ');
  const valor = (rotulo) => { const m = t.match(new RegExp(`${rotulo}\\s+R\\$\\s*([\\d.]+,\\d{2})`)); return m ? moeda(m[1]) : null; };
  const r = {
    valorImovel: valor('Valor do imóvel'),
    entradaMinima: valor('Valor mínimo de entrada'),
    financiamentoMaximo: valor('Valor máximo de financiamento'),
    primeiraParcela: valor('Primeira Parcela'),
    despesas: valor('ITBI e outras despesas'),
    taxa: (t.match(/Taxa efetiva\s+([\d.,]+%\s*a\.a\.)/) || [])[1] || '',
    sistema: (t.match(/Sistema de amortização\s+([A-Z]+)/) || [])[1] || '',
    prazoMeses: Number((t.match(/Prazo máximo\s+(\d+)\s*meses/) || [])[1]) || null,
  };
  if (r.entradaMinima == null || r.primeiraParcela == null) throw new Error('não encontrei os valores no resultado da CAIXA (o site pode ter mudado)');
  return r;
}

/**
 * @param dados { dataNascimento: 'DD/MM/AAAA', rendaBruta: number, valorImovel: number }
 * @param opts  { puppeteer, executablePath, timeoutMs }
 */
async function simularCaixa(dados, opts = {}) {
  const puppeteer = opts.puppeteer || require('puppeteer');
  const timeout = opts.timeoutMs || 45000;
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'], ...(opts.executablePath ? { executablePath: opts.executablePath } : {}) });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(timeout);
    await page.setViewport({ width: 1366, height: 900 });
    await page.goto(URL_CALC, { waitUntil: 'networkidle2', timeout });

    const clicarPorTexto = async (texto) => {
      await page.waitForFunction((tx) => [...document.querySelectorAll('button')].some((b) => b.innerText.includes(tx) && b.offsetParent), {}, texto);
      await page.evaluate((tx) => { [...document.querySelectorAll('button')].find((b) => b.innerText.includes(tx) && b.offsetParent).click(); }, texto);
    };
    await clicarPorTexto('Valor do imóvel + renda');
    await page.waitForSelector('input[placeholder="DD/MM/AAAA"]', { visible: true });

    // os campos têm máscara: digita só os números, na ordem data, renda, valor do imóvel
    const centavos = (n) => String(Math.round(Number(n) * 100));
    const campos = await page.$$('input[placeholder="DD/MM/AAAA"], input[placeholder="R$0,00"]');
    if (campos.length < 3) throw new Error('não encontrei os campos da calculadora da CAIXA (o site pode ter mudado)');
    const textos = [dados.dataNascimento.replace(/\D/g, ''), centavos(dados.rendaBruta), centavos(dados.valorImovel)];
    for (let i = 0; i < 3; i++) { await campos[i].click({ clickCount: 3 }); await campos[i].type(textos[i], { delay: 40 }); }

    await clicarPorTexto('Calcular');
    await page.waitForFunction(() => /Valor mínimo de entrada\s+R\$/.test(document.body.innerText), {});
    return lerResultado(await page.evaluate(() => document.body.innerText));
  } finally {
    await browser.close().catch(() => {});
  }
}

module.exports = { simularCaixa, lerResultado, URL_CALC };
