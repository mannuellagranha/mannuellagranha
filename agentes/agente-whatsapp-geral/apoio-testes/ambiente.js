// Ambiente dos testes (fica fora de test/ para o "node --test" não rodá-lo como teste). O ATUALIZAR.bat roda
// os testes no PC, onde existe o config.env de verdade: ele não é lido (AGENTE_TESTE=1), e as chaves do negócio recebem valores fictícios.
process.env.AGENTE_TESTE = '1';
const { DO_NEGOCIO } = require('../src/chaves');

for (const k of DO_NEGOCIO) {
  if (!process.env[k]) process.env[k] = k === 'VALOR_IMOVEL' ? '200000' : `teste-${k.toLowerCase()}`;
}
