import { handleApi } from '../../lib/api.js';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
async function run(req) {
  const sp = new URL(req.url).searchParams;
  return handleApi(req, sp.get('fsw_api') || '', sp);
}
export const GET = run, POST = run, PUT = run, DELETE = run, PATCH = run;
