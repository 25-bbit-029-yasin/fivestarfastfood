// Supabase (Postgres + Storage) database. Server-side only: uses the service role key.

let client = null;
async function sb() {
  if (!client) {
    const { createClient } = await import('@supabase/supabase-js');
    const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
      throw new Error('Supabase is not configured. In Vercel > Settings > Environment Variables add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, then redeploy.');
    }
    client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  return client;
}
const BUCKET = () => process.env.SUPABASE_BUCKET || 'uploads';

function must(r) {
  if (r.error) {
    const e = new Error(r.error.message || 'Database error');
    e.code = r.error.code;
    throw e;
  }
  return r.data;
}

async function pagedSelect(build, limit) {
  // build(client) must return the query builder synchronously (a query builder is "thenable",
  // so it must never be returned from an async function).
  const c = await sb();
  const out = [];
  const page = 1000;
  for (let from = 0; from < limit; from += page) {
    const rows = must(await build(c).range(from, Math.min(from + page, limit) - 1));
    out.push(...rows);
    if (rows.length < page) break;
  }
  return out;
}

export function createSupabaseDb() {
  return {
    kind: 'supabase',
    async getKV(key, fallback = null) {
      const r = must(await (await sb()).from('app_settings').select('value').eq('key', key).maybeSingle());
      return r ? r.value : fallback;
    },
    async setKV(key, value) {
      must(await (await sb()).from('app_settings').upsert({ key, value, updated_at: new Date().toISOString() }));
    },
    async listItems(t) {
      const rows = await pagedSelect((c) => c.from(t).select('data').order('sort', { ascending: true }), 5000);
      return rows.map((r) => r.data);
    },
    async getItem(t, id) {
      const r = must(await (await sb()).from(t).select('data').eq('id', String(id)).maybeSingle());
      return r ? r.data : null;
    },
    async putItem(t, item, { front = false } = {}) {
      const ex = must(await (await sb()).from(t).select('sort').eq('id', item.id).maybeSingle());
      let sort;
      if (ex) sort = ex.sort;
      else {
        const e = must(await (await sb()).from(t).select('sort').order('sort', { ascending: front }).limit(1));
        const edge = e && e.length ? Number(e[0].sort) : 0;
        sort = front ? edge - 1 : edge + 1;
      }
      must(await (await sb()).from(t).upsert({ id: item.id, sort, data: item }));
    },
    async deleteItem(t, id) {
      must(await (await sb()).from(t).delete().eq('id', String(id)));
    },
    async replaceItems(t, items) {
      must(await (await sb()).from(t).delete().neq('id', ''));
      for (let i = 0; i < items.length; i += 200) {
        const rows = items.slice(i, i + 200).map((it, k) => ({ id: it.id, sort: i + k, data: it }));
        must(await (await sb()).from(t).insert(rows));
      }
    },
    async upsertItems(t, items) {
      for (let i = 0; i < items.length; i += 200) {
        const rows = items.slice(i, i + 200).map((it, k) => ({ id: it.id, sort: i + k, data: it }));
        must(await (await sb()).from(t).upsert(rows, { onConflict: 'id', ignoreDuplicates: true }));
      }
    },
    async countItems(t) {
      const r = await (await sb()).from(t).select('id', { count: 'exact', head: true });
      if (r.error) throw new Error(r.error.message);
      return r.count || 0;
    },
    async listOrders(limit = 2000) {
      const rows = await pagedSelect((c) => c.from('orders').select('data').order('created_at', { ascending: false }), limit);
      return rows.map((r) => r.data);
    },
    async getOrder(id) {
      const r = must(await (await sb()).from('orders').select('data').eq('id', String(id)).maybeSingle());
      return r ? r.data : null;
    },
    async insertOrder(o) {
      const r = await (await sb()).from('orders').insert({ id: o.id, created_at: o.createdAt, status: o.status, client_id: o.clientId || null, data: o });
      if (r.error) {
        const e = new Error(r.error.message);
        e.code = r.error.code === '23505' ? 'DUP' : r.error.code;
        throw e;
      }
    },
    async saveOrder(o) {
      must(await (await sb()).from('orders').update({ status: o.status, data: o }).eq('id', o.id));
    },
    async deleteOrder(id) {
      must(await (await sb()).from('orders').delete().eq('id', String(id)));
    },
    async replaceOrders(list) {
      must(await (await sb()).from('orders').delete().neq('id', ''));
      for (let i = 0; i < list.length; i += 200) {
        const rows = list.slice(i, i + 200).map((o) => ({ id: o.id, created_at: o.createdAt || new Date().toISOString(), status: o.status || 'received', client_id: o.clientId || null, data: o }));
        must(await (await sb()).from('orders').insert(rows));
      }
    },
    async findOrderByClientId(cid) {
      const r = must(await (await sb()).from('orders').select('data').eq('client_id', cid).limit(1));
      return r && r.length ? r[0].data : null;
    },
    async latestOrder() {
      const r = must(await (await sb()).from('orders').select('data').order('created_at', { ascending: false }).limit(1));
      return r && r.length ? r[0].data : null;
    },
    async lastOrderIdWithPrefix(prefix) {
      const r = must(await (await sb()).from('orders').select('id').like('id', prefix + '%').order('id', { ascending: false }).limit(1));
      return r && r.length ? r[0].id : null;
    },
    async getUser(role) {
      const r = must(await (await sb()).from('app_users').select('username,password_hash,recovery_code').eq('role', role).maybeSingle());
      return r ? { username: r.username, passwordHash: r.password_hash, recoveryCode: r.recovery_code || '' } : null;
    },
    async saveUser(role, u) {
      must(await (await sb()).from('app_users').upsert({ role, username: u.username, password_hash: u.passwordHash, recovery_code: u.recoveryCode || '', updated_at: new Date().toISOString() }));
    },
    async listBackups() {
      const r = must(await (await sb()).from('backups').select('id,description,created_at,size_bytes').order('created_at', { ascending: false }).limit(200));
      return r.map((x) => ({ id: x.id, description: x.description, createdAt: x.created_at, sizeBytes: x.size_bytes }));
    },
    async insertBackup(b) {
      must(await (await sb()).from('backups').insert({ id: b.id, description: b.description, size_bytes: JSON.stringify(b.data).length, data: b.data }));
    },
    async getBackup(id) {
      const r = must(await (await sb()).from('backups').select('id,description,created_at,data').eq('id', id).maybeSingle());
      return r ? { id: r.id, description: r.description, createdAt: r.created_at, data: r.data } : null;
    },
    async deleteBackup(id) {
      const r = must(await (await sb()).from('backups').delete().eq('id', id).select('id'));
      return !!(r && r.length);
    },
    async putFile(p, buf, contentType) {
      must(await (await sb()).storage.from(BUCKET()).upload(p, buf, { contentType, upsert: true }));
      return (await sb()).storage.from(BUCKET()).getPublicUrl(p).data.publicUrl;
    },
    async getFile(p) {
      const r = await (await sb()).storage.from(BUCKET()).download(p);
      if (r.error || !r.data) return null;
      return Buffer.from(await r.data.arrayBuffer());
    },
    async removeFiles(paths) {
      await (await sb()).storage.from(BUCKET()).remove(paths);
    },
  };
}
