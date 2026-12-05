import { storefrontResponse, posResponse } from '../lib/respond.js';
export const dynamic = 'force-dynamic';
export async function GET(req) {
  const pos = new URL(req.url).searchParams.get('fsw_pos');
  if (pos) return posResponse(req, pos);
  return storefrontResponse();
}
