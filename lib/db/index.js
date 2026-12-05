import { createMemoryDb } from './memory.js';
import { createSupabaseDb } from './supabase.js';

let db = null;
export function getDb() {
  if (!db) {
    const mode = process.env.FSW_DB || (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL ? 'supabase' : 'none');
    if (mode === 'memory') db = createMemoryDb();
    else if (mode === 'file') db = createMemoryDb({ file: process.env.FSW_DB_FILE || '.data/db.json' });
    else if (mode === 'supabase') db = createSupabaseDb();
    else if (!process.env.VERCEL) {
      // Local development without Supabase: keep data in a local file (.data/db.json).
      console.log('[Five Star] Supabase env not set -> using local file database (.data/db.json). Set SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY to use Supabase.');
      db = createMemoryDb({ file: process.env.FSW_DB_FILE || '.data/db.json' });
    } else {
      throw new Error('Database is not configured. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel > Settings > Environment Variables, then redeploy.');
    }
  }
  return db;
}
// Test helper: use a fresh database.
export function setDbForTests(d) {
  db = d;
}
