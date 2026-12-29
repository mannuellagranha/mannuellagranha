// Estado local em arquivo JSON: mensagens já vistas, sugestões e dúvidas pendentes
const { ler, gravar } = require('./arquivo');

class Store {
  constructor(file) {
    this.file = file;
    this.data = { next: 1, seen: [], pending: [] };
    this.situacao = 'novo'; // 'copia': voltou da reserva; 'perdido': corrompido e sem reserva (quem usa avisa você)
    if (file) {
      const { dados, situacao } = ler(file);
      this.situacao = situacao;
      if (dados) this.data = { ...this.data, ...dados };
      if (situacao === 'perdido') this.data.pausaGeral = true; // não sabe mais quem ignorar ou pausar: nada sai sozinho
    }
  }

  save() {
    if (!this.file) return;
    gravar(this.file, this.data);
  }

  /** Já vista? Só consulta. Compara também o código final do id: a mesma mensagem pode vir com outro id de conversa. */
  viu(id) {
    const fim = (id || '').split('_')[2];
    return this.data.seen.includes(id) || Boolean(fim && fim.length >= 12 && this.data.seen.some((s) => s.split('_')[2] === fim));
  }

  alreadySeen(id) {
    if (!id) return false;
    if (this.data.seen.includes(id)) return true;
    this.data.seen.push(id);
    if (this.data.seen.length > 5000) this.data.seen = this.data.seen.slice(-3000);
    this.save();
    return false;
  }

  add(kind, lead, payload) {
    const item = { code: this.data.next++, kind, status: 'open', ts: (this.now ? this.now() : Date.now()), ...lead, payload };
    this.data.pending.push(item);
    this.save();
    return item.code;
  }

  get(code) { return this.data.pending.find((p) => p.code === code && p.status === 'open') || null; }

  latestOpen(kind) {
    const open = this.data.pending.filter((p) => p.status === 'open' && (!kind || p.kind === kind));
    return open[open.length - 1] || null;
  }

  openItems() { return this.data.pending.filter((p) => p.status === 'open'); }

  openFor(chatId, kind) { return this.openItems().filter((p) => p.chatId === chatId && (!kind || p.kind === kind)); }

  close(code, status = 'done') {
    const p = this.data.pending.find((x) => x.code === code);
    if (p) p.status = status;
    // mantém o arquivo enxuto
    if (this.data.pending.length > 2000) this.data.pending = this.data.pending.filter((x) => x.status === 'open' || Date.now() - x.ts < 30 * 864e5);
    this.save();
  }
}

module.exports = { Store };
