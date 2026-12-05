// In-memory database (optionally saved to a JSON file). Used for local testing only: FSW_DB=memory or FSW_DB=file.
import fs from 'node:fs';
import path from 'node:path';

export function createMemoryDb({ file = null } = {}) {
  let S = { kv: {}, products: [], deals: [], orders: [], users: {}, backups: [], files: {} };
  if (file && fs.existsSync(file)) {
    try {
      const j = JSON.parse(fs.readFileSync(file, 'utf8'));
      S = { ...S, ...j, files: {} };
    } catch {}
  }
  const persist = () => {
    if (!file) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const { files, ...rest } = S;
    fs.writeFileSync(file, JSON.stringify(rest));
  };
  const clone = (x) => (x === undefined ? x : JSON.parse(JSON.stringify(x)));
  const bySort = (a, b) => a.sort - b.sort;

  return {
    kind: 'memory',
    async getKV(key, fallback = null) {
      return key in S.kv ? clone(S.kv[key]) : fallback;
    },
    async setKV(key, value) {
      S.kv[key] = clone(value);
      persist();
    },
    async listItems(t) {
      return [...S[t]].sort(bySort).map((r) => clone(r.data));
    },
    async getItem(t, id) {
      const r = S[t].find((x) => x.id === String(id));
      return r ? clone(r.data) : null;
    },
    async putItem(t, item, { front = false } = {}) {
      const ex = S[t].find((x) => x.id === item.id);
      if (ex) ex.data = clone(item);
      else {
        const sorts = S[t].map((x) => x.sort);
        const sort = front ? (sorts.length ? Math.min(...sorts) : 0) - 1 : (sorts.length ? Math.max(...sorts) : 0) + 1;
        S[t].push({ id: item.id, sort, data: clone(item) });
      }
      persist();
    },
    async deleteItem(t, id) {
      S[t] = S[t].filter((x) => x.id !== String(id));
      persist();
    },
    async replaceItems(t, items) {
      S[t] = items.map((it, i) => ({ id: it.id, sort: i, data: clone(it) }));
      persist();
    },
    async upsertItems(t, items) {
      items.forEach((it, i) => {
        const ex = S[t].find((x) => x.id === it.id);
        if (ex) ex.data = clone(it);
        else S[t].push({ id: it.id, sort: i, data: clone(it) });
      });
      persist();
    },
    async countItems(t) {
      return S[t].length;
    },
    async listOrders(limit = 2000) {
      return [...S.orders].sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).slice(0, limit).map((r) => clone(r.data));
    },
    async getOrder(id) {
      const r = S.orders.find((x) => x.id === String(id));
      return r ? clone(r.data) : null;
    },
    async insertOrder(o) {
      if (S.orders.some((x) => x.id === o.id)) {
        const e = new Error('duplicate');
        e.code = 'DUP';
        throw e;
      }
      S.orders.push({ id: o.id, created_at: o.createdAt, status: o.status, client_id: o.clientId || null, data: clone(o) });
      persist();
    },
    async saveOrder(o) {
      const r = S.orders.find((x) => x.id === o.id);
      if (!r) return;
      r.status = o.status;
      r.data = clone(o);
      persist();
    },
    async deleteOrder(id) {
      S.orders = S.orders.filter((x) => x.id !== String(id));
      persist();
    },
    async replaceOrders(list) {
      S.orders = list.map((o) => ({ id: o.id, created_at: o.createdAt || new Date().toISOString(), status: o.status || 'received', client_id: o.clientId || null, data: clone(o) }));
      persist();
    },
    async findOrderByClientId(cid) {
      const r = S.orders.find((x) => x.client_id === cid);
      return r ? clone(r.data) : null;
    },
    async latestOrder() {
      const l = await this.listOrders(1);
      return l[0] || null;
    },
    async lastOrderIdWithPrefix(prefix) {
      const ids = S.orders.map((x) => x.id).filter((id) => id.startsWith(prefix)).sort();
      return ids.length ? ids[ids.length - 1] : null;
    },
    async getUser(role) {
      return clone(S.users[role] || null);
    },
    async saveUser(role, u) {
      S.users[role] = clone(u);
      persist();
    },
    async listBackups() {
      return [...S.backups].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).map(({ data, ...m }) => clone(m));
    },
    async insertBackup(b) {
      S.backups.push({ id: b.id, description: b.description, createdAt: new Date().toISOString(), sizeBytes: JSON.stringify(b.data).length, data: clone(b.data) });
      persist();
    },
    async getBackup(id) {
      const r = S.backups.find((x) => x.id === id);
      return r ? clone(r) : null;
    },
    async deleteBackup(id) {
      const n = S.backups.length;
      S.backups = S.backups.filter((x) => x.id !== id);
      persist();
      return S.backups.length < n;
    },
    async putFile(p, buf, contentType) {
      S.files[p] = { buf: Buffer.from(buf), contentType };
      if (file) {
        const fp = path.join(path.resolve(path.dirname(file)), 'files', p);
        fs.mkdirSync(path.dirname(fp), { recursive: true });
        fs.writeFileSync(fp, buf);
      }
      return '/api/file/' + p;
    },
    async getFile(p) {
      const m = await this.getFileMeta(p);
      return m ? m.buf : null;
    },
    async getFileMeta(p) {
      if (S.files[p]) return S.files[p];
      if (file) {
        const fp = path.join(path.resolve(path.dirname(file)), 'files', p);
        if (fp.startsWith(path.join(path.dirname(file), 'files')) && fs.existsSync(fp)) {
          const ext = path.extname(fp).slice(1).toLowerCase();
          const T = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4' };
          return { buf: fs.readFileSync(fp), contentType: T[ext] || 'application/octet-stream' };
        }
      }
      return null;
    },
    async removeFiles(paths) {
      paths.forEach((p) => {
        delete S.files[p];
        if (file) {
          try { fs.unlinkSync(path.join(path.resolve(path.dirname(file)), 'files', p)); } catch {}
        }
      });
    },
  };
}
