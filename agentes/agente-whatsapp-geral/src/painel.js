// Painel de aprovação: http://localhost:PORTA. Escuta só neste computador. Pelo celular, chega pelo Tailscale Serve,
// que entrega o pedido aqui com o login de quem acessou (cabeçalho Tailscale-User-Login).
const http = require('http');
const fs = require('fs');
const path = require('path');

/**
 * Quem pode usar o painel. Pedido que passou por um proxy é sempre remoto, mesmo que diga "localhost": só entra com
 * o endereço configurado E o seu login do Tailscale. Pelo Funnel (internet aberta) o login não vem, então é negado.
 */
function autorizado(headers, remoto = {}) {
  const host = (headers.host || '').toLowerCase().replace(/:\d+$/, '');
  const veioDeProxy = Object.keys(headers).some((h) => /^(tailscale-|x-forwarded-|forwarded$|via$|cf-)/.test(h));
  if (!veioDeProxy && ['localhost', '127.0.0.1'].includes(host)) return true;
  if (!remoto.host || !remoto.usuario) return false;
  return host === remoto.host.replace(/:\d+$/, '') && (headers['tailscale-user-login'] || '').trim().toLowerCase() === remoto.usuario;
}

function iniciarPainel(agent, { porta, log, remoto }) {
  const html = () => fs.readFileSync(path.join(__dirname, 'painel.html'), 'utf8');
  const json = (res, code, obj) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(obj));
  };

  const server = http.createServer(async (req, res) => {
    try {
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Referrer-Policy', 'no-referrer');
      if (!autorizado(req.headers, remoto)) return json(res, 403, { ok: false, erro: 'Acesso negado.' });

      if (req.method === 'GET' && (req.url === '/' || req.url.startsWith('/?'))) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(html());
      }
      if (req.method === 'GET' && req.url === '/api/estado') return json(res, 200, agent.painelEstado());
      if (req.method === 'GET' && req.url === '/api/funil') return json(res, 200, await agent.painelFunil());
      if (req.method === 'GET' && req.url === '/api/pendencias') return json(res, 200, agent.painelPendencias());
      const foto = req.method === 'GET' && req.url.match(/^\/api\/foto\/([0-9a-f]{40})(?:\?|$)/); // foto do WhatsApp (dados/fotos)
      if (foto) {
        const arq = path.join(agent.fotosDir, `${foto[1]}.jpg`);
        if (!fs.existsSync(arq)) return json(res, 404, { ok: false });
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400' });
        return res.end(fs.readFileSync(arq));
      }

      if (req.method === 'POST' && req.url.startsWith('/api/')) {
        if (req.headers['x-painel'] !== '1') return json(res, 403, { ok: false }); // bloqueia páginas de terceiros
        let body = '';
        for await (const chunk of req) { body += chunk; if (body.length > 1e5) return json(res, 413, { ok: false }); }
        const dados = body ? JSON.parse(body) : {};
        const r = await agent.painelAcao(req.url.slice(5), dados);
        return json(res, 200, r);
      }
      return json(res, 404, { ok: false });
    } catch (e) {
      log.error('Erro no painel', e);
      return json(res, 500, { ok: false, erro: e.message });
    }
  });

  return new Promise((resolve) => {
    server.on('error', (e) => { log.error(`Painel não iniciou (porta ${porta}): ${e.message}`); resolve(null); });
    server.listen(porta, '127.0.0.1', () => resolve({ server, url: `http://localhost:${porta}` }));
  });
}

module.exports = { iniciarPainel, autorizado };
