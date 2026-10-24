import {createServer} from 'node:http';
import {readFileSync,existsSync,statSync,writeFileSync} from 'node:fs';
import {resolve,extname,sep} from 'node:path';
const root=resolve(import.meta.dirname,'..'),artifact=resolve(root,'artifacts/brand01-ui-20261022');
const port=Number(process.env.ANYVIA_BRAND_DEMO_PORT??0);
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.json':'application/json','.ico':'image/x-icon'};
const server=createServer((request,response)=>{
 let path;try{path=decodeURIComponent(new URL(request.url,'http://127.0.0.1').pathname);}catch{response.writeHead(400);response.end();return;}
 if(path==='/'){response.writeHead(302,{Location:'/demo/demo.html'});response.end();return;}
 const [prefix,folder]=path.startsWith('/site/')?['/site/',resolve(root,'anyvia-site')]:['/demo/',resolve(artifact,'demo')];
 const name=resolve(folder,path.slice(prefix.length)||'index.html');
 if(!path.startsWith(prefix)||!name.startsWith(folder+sep)||!existsSync(name)||!statSync(name).isFile()){response.writeHead(404);response.end();return;}
 response.writeHead(200,{'Content-Type':mime[extname(name)]??'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});response.end(readFileSync(name));
});
server.listen(port,'127.0.0.1',()=>{const url=`http://127.0.0.1:${server.address().port}/demo/demo.html`;writeFileSync(resolve(artifact,'demo-server.json'),JSON.stringify({pid:process.pid,url,host:'127.0.0.1',scope:'local review only'},null,2));console.log(url);});
