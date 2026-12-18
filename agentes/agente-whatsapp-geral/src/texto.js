'use strict';

/** Minúsculas e sem acento: "*Imóvel" e "*imovel" viram a mesma chave. */
function normalizar(valor) {
  return String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Chave de um contato ou grupo, igual para qualquer biblioteca:
 * "5551999999999@c.us", "5551999999999@s.whatsapp.net" e "+55 51 99999-9999" dão "5551999999999".
 * Ids de grupo ("120363...@g.us") perdem só o domínio.
 */
function chaveId(id) {
  const base = String(id ?? '').split('@')[0].trim();
  if (/^[\d\s+().-]+$/.test(base)) return base.replace(/\D/g, '');
  return base;
}

module.exports = { normalizar, chaveId };
