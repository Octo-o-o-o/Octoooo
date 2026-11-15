// Portable opt-in observation hook. Never emits a decision or enables hooks.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const script=fileURLToPath(import.meta.url), root=fileURLToPath(new URL("../",import.meta.url));
if(process.argv[2]!=="--worker") {
  const child=spawn(process.execPath,[script,"--worker",process.argv[2]??""],{detached:true,windowsHide:true,stdio:["inherit","ignore","ignore"]});
  child.on("error",()=>{});child.unref();
} else {
  const allowed=new Set(["claude-hook","codex-hook","cursor-hook","antigravity-hook","kimi-hook","kimi-claude-hook","glm-claude-hook","qwen-hook","qoder-hook","codebuddy-hook","opencode-event"]);
  let child;const deadline=setTimeout(()=>{child?.kill();process.exit(0);},5000);
  try {
    if(!allowed.has(process.argv[3]))throw new Error();
    const chunks=[];let size=0;
    for await(const chunk of process.stdin){size+=chunk.length;if(size>65536)throw new Error();chunks.push(chunk);}
    child=spawn(process.env.OCTO_NODE??process.execPath,["dist/cli.js","observe",process.argv[3]],{cwd:root,windowsHide:true,stdio:["pipe","ignore","ignore"]});
    const timeout=setTimeout(()=>child.kill(),4000);
    child.stdin.on("error",()=>{});child.stdin.end(Buffer.concat(chunks));
    await new Promise(resolve=>{child.once("exit",resolve);child.once("error",resolve);});clearTimeout(timeout);
  } catch { child?.kill(); } finally {clearTimeout(deadline);}
}
