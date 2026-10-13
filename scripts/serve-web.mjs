import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, extname, sep } from 'node:path';
const root = fileURLToPath(new URL('.', import.meta.url));
const gateway = process.env.ANYVIA_GATEWAY_ORIGIN || '';
if (gateway && (!/^https?:\/\//u.test(gateway) || new URL(gateway).origin !== gateway)) throw new Error('Exact gateway origin required');
const types = { '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json' };
const server=createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  const path=resolve(root, `.${url.pathname === '/' || url.pathname === '/owner' ? '/index.html' : url.pathname}`);
  if (!path.startsWith(root.endsWith(sep)?root:root+sep) || !types[extname(path)] || !existsSync(path)) {res.writeHead(404);res.end();return;}
  let body=readFileSync(path);
  if (extname(path)==='.html' && gateway) body=Buffer.from(body.toString().replace('<head>',`<head><meta name="anyvia-gateway" content="${gateway.replaceAll('&','&amp;').replaceAll('"','&quot;')}">`));
  res.writeHead(200,{'Content-Type':types[extname(path)],'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(body);
});
server.listen(Number(process.env.PORT || 0),'127.0.0.1',()=>console.log(JSON.stringify(server.address())));
for (const signal of ['SIGTERM','SIGINT']) process.once(signal,()=>server.close(()=>process.exit(0)));
