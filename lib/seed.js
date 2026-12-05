import { hashPassword } from './auth.js';
import storeJson from '../data/store.js';

const env = (k, d) => (process.env[k] !== undefined && process.env[k] !== '' ? process.env[k] : d);

export function loadStore() {
  // data/store.json uses "@@/" as a placeholder for the assets folder.
  const s = JSON.stringify(storeJson).split('"@@/assets/').join('"/assets/').split('"@@/').join('"/assets/');
  return JSON.parse(s);
}

let seeded = false;
let inflight = null;
export function ensureSeed(db) {
  if (seeded) return Promise.resolve();
  if (!inflight) inflight = doSeed(db).finally(() => { inflight = null; });
  return inflight;
}
async function doSeed(db) {
  if (seeded) return;
  if (await db.getKV('seeded_v1')) {
    seeded = true;
    return;
  }
  const n = loadStore();
  const settings = n.settings || {};
  if (settings.shopClosed === undefined) settings.shopClosed = false;
  if (settings.shopReopenAt === undefined) settings.shopReopenAt = '';
  await db.setKV('settings', settings);
  if ((await db.countItems('products')) === 0) await db.upsertItems('products', n.products || []);
  if ((await db.countItems('deals')) === 0) await db.upsertItems('deals', n.deals || []);
  if (!(await db.getUser('admin'))) {
    await db.saveUser('admin', {
      username: env('FSW_ADMIN_USERNAME', 'admin'),
      passwordHash: hashPassword(env('FSW_ADMIN_PASSWORD', 'Admin@FiveStar2026!')),
      recoveryCode: env('FSW_ADMIN_RECOVERY_CODE', 'FiveStarRecovery2026!'),
    });
  }
  if (!(await db.getUser('staff'))) {
    await db.saveUser('staff', {
      username: env('FSW_STAFF_USERNAME', 'shop'),
      passwordHash: hashPassword(env('FSW_STAFF_PASSWORD', 'Staff@FiveStar2026!')),
      recoveryCode: env('FSW_STAFF_RECOVERY_CODE', 'FiveStarStaffRecovery2026!'),
    });
  }
  await db.setKV('seeded_v1', true);
  seeded = true;
}
export function resetSeedFlag() {
  seeded = false;
  inflight = null;
}
