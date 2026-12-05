// Tiny local server (no Next.js needed) that serves the same handlers + /public assets. For quick browser checks only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createMemoryDb } from '../lib/db/memory.js';
import { setDbForTests } from '../lib/db/index.js';
import { handleApi } from '../lib/api.js';
import { storefrontResponse, panelResponse, posResponse } from '../lib/respond.js';
setDbForTests(createMemoryDb());
const types = { '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.json': 'application/json' };
const pub = path.resolve('public');
http.createServer(async (rq, rs) => {
  const url = new URL(rq.url, 'http://localhost:' + process.env.PORT);
  const chunks = [];
  for await (const c of rq) chunks.push(c);
  const req = new Request(url, { method: rq.method, headers: rq.headers, body: ['GET', 'HEAD'].includes(rq.method) ? undefined : Buffer.concat(chunks) });
  let res;
  if (url.pathname.startsWith('/api/')) res = await handleApi(req, url.pathname.slice(5), url.searchParams);
  else if (url.pathname === '/api-fallback') res = await handleApi(req, url.searchParams.get('fsw_api') || '', url.searchParams);
  else if (url.pathname === '/') res = url.searchParams.get('fsw_pos') ? posResponse(req, url.searchParams.get('fsw_pos')) : storefrontResponse();
  else if (url.pathname === '/fivestar-kashmiri-secure') res = panelResponse(req, 'admin');
  else if (url.pathname === '/staff-fivestar-kashmir-secure') res = panelResponse(req, 'staff');
  else {
    const f = path.join(pub, decodeURIComponent(url.pathname));
    if (f.startsWith(pub) && fs.existsSync(f) && fs.statSync(f).isFile()) res = new Response(fs.readFileSync(f), { headers: { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' } });
    else res = new Response('Not found', { status: 404 });
  }
  const h = {};
  res.headers.forEach((v, k) => (h[k] = v));
  const sc = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  if (sc.length) h['set-cookie'] = sc;
  rs.writeHead(res.status, h);
  rs.end(Buffer.from(await res.arrayBuffer()));
}).listen(process.env.PORT || 3100, () => console.log('dev server on', process.env.PORT || 3100));
