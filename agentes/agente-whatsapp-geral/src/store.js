// Estado local em arquivo JSON: mensagens já vistas, sugestões e dúvidas pendentes
const fs = require('fs');
const path = require('path');

class Store {
  constructor(file) {
    this.file = file;
    this.data = { next: 1, seen: [], pending: [] };
    if (file && fs.existsSync(file)) {
      try { this.data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* arquivo corrompido: recomeça */ }
    }
  }

  save() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.data, null, 1));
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
