import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../../anyvia-site/',import.meta.url));
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.woff':'font/woff','.webp':'image/webp','.txt':'text/plain','.xml':'application/xml'};
http.createServer(async(req,res)=>{try{const name=decodeURIComponent(new URL(req.url,'http://localhost').pathname);const target=path.resolve(root,'.'+(name==='/'?'/index.html':name));const rel=path.relative(root,target);if(rel.startsWith('..')||path.isAbsolute(rel)||!types[path.extname(target)]){res.writeHead(404).end();return;}res.writeHead(200,{'Content-Type':types[path.extname(target)],'Cache-Control':'no-store'});res.end(await readFile(target));}catch{res.end('Unavailable');}}).listen(4320,'127.0.0.1',()=>console.log('http://127.0.0.1:4320'));
