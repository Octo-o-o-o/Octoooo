from pathlib import Path
import json, urllib.request, concurrent.futures, datetime
BASE=Path(__file__).resolve().parent
packages=['pnpm','typescript','@typescript/typescript6','react','vite','fastify','better-sqlite3','vitest','playwright','@openai/codex','@anthropic-ai/claude-agent-sdk','@agentclientprotocol/sdk','@modelcontextprotocol/sdk','@opencode-ai/sdk','@openclaw/gateway-client','@openclaw/gateway-protocol']
def probe(name):
    url='https://registry.npmjs.org/'+name.replace('/','%2f')
    try:
        req=urllib.request.Request(url,headers={'Accept':'application/json'})
        with urllib.request.urlopen(req,timeout=20) as r: data=json.load(r)
        tag=data.get('dist-tags',{})
        v=data.get('versions',{}).get(tag.get('latest'),{})
        return {'package':name,'url':url,'tags':tag,'latest_engines':v.get('engines'), 'latest_time':data.get('time',{}).get(tag.get('latest'))}
    except Exception as e:return {'package':name,'url':url,'error':str(e)}
with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool: results=list(pool.map(probe,packages))
report={'checked_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'purpose':'registry observation, not compatibility certification','packages':results}
(BASE/'package-registry-snapshot.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
for r in results: print(r['package'], r.get('tags',{}).get('latest',r.get('error')), r.get('latest_engines'))
