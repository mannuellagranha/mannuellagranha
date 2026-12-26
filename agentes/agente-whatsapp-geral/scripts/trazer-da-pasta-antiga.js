// Traz para esta pasta o que a instalação antiga do agente tem e o repositório não guarda:
// config.env, dados/ (estado, log e sessão do WhatsApp) e os arquivos de orientacoes/imovel e orientacoes/mml.
// Também completa o config.env com os IDs do Trello e o valor do imóvel, que antes ficavam no src/config.js antigo.
//
// Só copia: nunca apaga nem altera a pasta antiga, e não sobrescreve nada que já exista nesta pasta.
// Mostra só os NOMES das chaves que trouxe, nunca os valores.
//
// --outro-computador: a origem é a cópia da pasta do agente que rodava em outro computador. A sessão do WhatsApp não
// vem (cada computador lê o seu QR code), e o CHROME_PATH que não existe aqui é esvaziado.
//
// Uso: node scripts/trazer-da-pasta-antiga.js "E:\IA\Claude\agente-whatsapp-imovel\agente-whatsapp"
'use strict';

const fs = require('fs');
const path = require('path');
const net = require('net');
const { DO_NEGOCIO } = require('../src/chaves');

const PASTA_ANTIGA_PADRAO = 'E:\\IA\\Claude\\agente-whatsapp-imovel\\agente-whatsapp';
const NEGOCIOS_ORIENTACOES = ['imovel', 'mml'];

/** Valores padrão (não vazios) do src/config.js antigo: env('CHAVE', 'valor'). */
function padroesDoConfigAntigo(texto) {
  const padroes = {};
  for (const [, chave, valor] of texto.matchAll(/env\('([A-Z0-9_]+)',\s*'([^']*)'\)/g)) {
    if (valor) padroes[chave] = valor;
  }
  return padroes;
}

/** Chaves preenchidas num texto de config.env (como no dotenv, a última linha de cada chave vale). */
function valoresDoEnv(texto) {
  const valores = {};
  for (const linha of texto.split(/\r?\n/)) {
    const m = linha.match(/^\s*([A-Z0-9_]+)\s*=(.*)$/);
    if (m) valores[m[1]] = m[2].trim();
  }
  for (const k of Object.keys(valores)) if (!valores[k]) delete valores[k];
  return valores;
}

/** Valor de uma chave num texto de config.env ('' se não tem ou está vazia). */
function valorNoEnv(texto, chave) {
  return valoresDoEnv(texto)[chave] || '';
}

/**
 * Preenche no texto do config.env as chaves que estão vazias ou faltando, com os valores dados.
 * Linha "CHAVE=" vazia é preenchida no lugar; chave que não existe vai para o fim, num bloco comentado.
 */
function completarConfig(textoEnv, padroes, chaves = Object.keys(padroes), hoje = new Date()) {
  const quebra = textoEnv.includes('\r\n') ? '\r\n' : '\n';
  const trazidas = [];
  const linhas = textoEnv.split(/\r?\n/);
  const precisa = chaves.filter((k) => padroes[k] && !valorNoEnv(textoEnv, k));
  for (const k of precisa) {
    const i = linhas.findIndex((l) => new RegExp(`^\\s*${k}\\s*=\\s*$`).test(l));
    if (i >= 0) { linhas[i] = `${k}=${padroes[k]}`; trazidas.push(k); }
  }
  const novas = precisa.filter((k) => !trazidas.includes(k));
  if (novas.length) {
    while (linhas.length && linhas[linhas.length - 1] === '') linhas.pop();
    linhas.push('', `# Trazido da instalação antiga em ${hoje.toLocaleDateString('pt-BR')}`);
    for (const k of novas) { linhas.push(`${k}=${padroes[k]}`); trazidas.push(k); }
    linhas.push('');
  }
  return { texto: linhas.join(quebra), trazidas };
}

/** true se a porta está em uso (o painel do agente antigo ainda aberto, por exemplo). */
function portaEmUso(porta) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', (e) => resolve(e.code === 'EADDRINUSE'));
    s.once('listening', () => s.close(() => resolve(false)));
    s.listen(porta);
  });
}

async function trazer({ antiga, nova, verificarPorta = true, outroComputador = false }) {
  antiga = path.resolve(antiga);
  nova = path.resolve(nova);
  const rel = { copiados: [], mantidos: [], chaves: [] };
  if (antiga === nova) throw new Error('A pasta antiga e a nova são a mesma.');
  const configAntigoJs = path.join(antiga, 'src', 'config.js');
  if (!fs.existsSync(configAntigoJs)) throw new Error(`Não achei o agente antigo em ${antiga} (falta src\\config.js).`);
  if (outroComputador) {
    if (!fs.existsSync(path.join(antiga, 'config.env'))) throw new Error(`Falta o config.env em ${antiga}. Copie a pasta de novo, inteira.`);
    if (!fs.existsSync(path.join(antiga, 'dados', 'estado.json'))) throw new Error(`Falta dados\\estado.json em ${antiga}. Copie a pasta de novo, inteira.`);
    if (['estado.json', 'observador.json'].some((f) => fs.existsSync(path.join(nova, 'dados', f)))) {
      throw new Error('Esta pasta já tem dados do agente (dados\\estado.json ou observador.json). Para não misturar, nada foi copiado.');
    }
  } else if (fs.existsSync(path.join(nova, 'dados', 'sessao'))) {
    throw new Error('Esta pasta já tem dados\\sessao. Para não misturar duas sessões do WhatsApp, nada foi copiado.');
  }

  const envAntigo = path.join(antiga, 'config.env');
  const textoEnvAntigo = fs.existsSync(envAntigo) ? fs.readFileSync(envAntigo, 'utf8') : '';
  if (verificarPorta) {
    const porta = Number(valorNoEnv(textoEnvAntigo, 'PAINEL_PORTA') || 3789);
    if (await portaEmUso(porta)) {
      throw new Error(`A porta ${porta} está em uso: o agente antigo parece aberto. Feche a janela dele e rode de novo.`);
    }
  }

  // 1. config.env
  const envNovo = path.join(nova, 'config.env');
  // config.env criado pelo INICIAR.bat e nunca preenchido é igual ao exemplo: vale o do outro computador
  const exemplo = path.join(nova, 'config.exemplo.env');
  const soExemplo = outroComputador && fs.existsSync(envNovo) && fs.existsSync(exemplo)
    && fs.readFileSync(envNovo, 'utf8') === fs.readFileSync(exemplo, 'utf8');
  if (fs.existsSync(envNovo) && !soExemplo) rel.mantidos.push('config.env');
  else if (textoEnvAntigo) { fs.copyFileSync(envAntigo, envNovo); rel.copiados.push('config.env'); }

  // 2. completa o config.env com o que o agente antigo usava de fato: o valor do config.env antigo ou,
  //    para as chaves do negócio (src/chaves.js), o valor padrão que ficava no src/config.js antigo
  if (fs.existsSync(envNovo)) {
    const padroes = padroesDoConfigAntigo(fs.readFileSync(configAntigoJs, 'utf8'));
    const doNegocio = Object.fromEntries(DO_NEGOCIO.filter((k) => padroes[k]).map((k) => [k, padroes[k]]));
    const efetivo = { ...doNegocio, ...valoresDoEnv(textoEnvAntigo) };
    const { texto, trazidas } = completarConfig(fs.readFileSync(envNovo, 'utf8'), efetivo);
    if (trazidas.length) fs.writeFileSync(envNovo, texto);
    rel.chaves = trazidas;
    const chrome = valorNoEnv(texto, 'CHROME_PATH');
    if (outroComputador && chrome && !fs.existsSync(chrome)) {
      fs.writeFileSync(envNovo, texto.replace(/^([ \t]*CHROME_PATH[ \t]*=)[^\r\n]*/gm, '$1'));
      rel.chromeEsvaziado = true;
    }
  }

  // 3. dados/ e 4. orientações (cópia sem sobrescrever)
  const pares = [['dados', 'dados'], ...NEGOCIOS_ORIENTACOES.map((n) => [`orientacoes/${n}`, `orientacoes/${n}`])];
  for (const [de, para] of pares) {
    const origem = path.join(antiga, de);
    if (!fs.existsSync(origem)) continue;
    const sessao = path.join(antiga, 'dados', 'sessao');
    fs.cpSync(origem, path.join(nova, para), { recursive: true, force: false, errorOnExist: false,
      filter: (arquivo) => !(outroComputador && path.resolve(arquivo) === sessao) });
    rel.copiados.push(de);
  }
  return rel;
}

async function main() {
  const outroComputador = process.argv.includes('--outro-computador');
  const antiga = process.argv.slice(2).find((a) => !a.startsWith('--')) || PASTA_ANTIGA_PADRAO;
  const nova = path.join(__dirname, '..');
  console.log(`Pasta antiga: ${antiga}`);
  console.log(`Pasta nova:   ${path.resolve(nova)}`);
  const rel = await trazer({ antiga, nova, outroComputador });
  console.log(`[OK] Copiado: ${rel.copiados.join(', ') || 'nada'}`);
  if (rel.mantidos.length) console.log(`Já existia aqui e foi mantido: ${rel.mantidos.join(', ')}`);
  console.log(`Chaves completadas no config.env: ${rel.chaves.join(', ') || 'nenhuma (já estavam preenchidas)'}`);
  if (outroComputador) {
    const ultima = fs.statSync(path.join(antiga, 'dados', 'estado.json')).mtime;
    console.log('A sessão do WhatsApp NÃO foi copiada: o INICIAR.bat vai mostrar um QR code novo.');
    if (rel.chromeEsvaziado) console.log('CHROME_PATH apontava para um Chrome que não existe aqui e foi esvaziado.');
    console.log(`Última gravação do agente nesta cópia: ${ultima.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}.`);
    console.log('Se o agente rodou no outro computador depois disso, a cópia está desatualizada.');
    require('../src/config').validate(); // confere se falta alguma chave (mostra só os nomes)
    console.log('[OK] O config.env está completo.');
  }
  console.log('A pasta de origem não foi alterada. Agora rode o INICIAR.bat desta pasta.');
}

if (require.main === module) {
  main().catch((e) => { console.error(`[ERRO] ${e.message}`); process.exit(1); });
}

module.exports = { padroesDoConfigAntigo, valoresDoEnv, valorNoEnv, completarConfig, trazer, PASTA_ANTIGA_PADRAO };
