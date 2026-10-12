import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const root=new URL('./dist/',import.meta.url);
http.createServer(async(req,res)=>{
  const name=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  if(!['/','/index.html','/v1.html','/v2.html','/v3.html','/v4.html','/v5.html','/v6.html','/v6.css','/device-links.js','/assets/handoff/watch.png','/assets/handoff/speaker.png','/assets/handoff/car.png','/assets/handoff/folio-clean.png','/assets/handoff/phone.png','/assets/handoff/laptop.png','/assets/personal-node-v5.png','/assets/anyvia-mark.svg','/assets/chatgpt.svg','/assets/meta-muse.svg','/assets/claude-code.png','/assets/workbuddy.svg'].includes(name)){res.writeHead(404);res.end('Not found');return;}
  try {const file=new URL(name==='/'?'index.html':name.slice(1),root);const body=await readFile(file);res.writeHead(200,{'Content-Type':name.endsWith('.js')?'text/javascript; charset=utf-8':name.endsWith('.css')?'text/css; charset=utf-8':name.endsWith('.svg')?'image/svg+xml':name.endsWith('.png')?'image/png':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end(body);}catch{res.writeHead(500);res.end('Preview unavailable');}
}).listen(4318,'127.0.0.1',()=>console.log('Anyvia website demo: http://127.0.0.1:4318'));
