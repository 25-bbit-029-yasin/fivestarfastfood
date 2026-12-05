import { handleApi } from '../../../lib/api.js';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
async function run(req, ctx) {
  const params = await ctx.params; // Next 14: object, Next 15: promise
  const route = (params.path || []).join('/');
  return handleApi(req, route, new URL(req.url).searchParams);
}
export const GET = run, POST = run, PUT = run, DELETE = run, PATCH = run;
