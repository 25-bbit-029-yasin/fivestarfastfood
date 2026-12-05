import { panelResponse } from '../../lib/respond.js';
export const dynamic = 'force-dynamic';
export async function GET(req) {
  return panelResponse(req, 'staff');
}
