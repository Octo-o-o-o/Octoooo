from pathlib import Path
import json, urllib.request, concurrent.futures
p=Path(__file__).with_name('package-registry-snapshot.json')
data=json.loads(p.read_text(encoding='utf-8'))
def retry(row):
    if 'error' not in row:return row
    url=row['url']+'/latest'
    try:
        with urllib.request.urlopen(url,timeout=15) as response: v=json.load(response)
        return {'package':row['package'],'url':url,'initial_error':row['error'],'tags':{'latest':v['version']},'latest_engines':v.get('engines'),'note':'retry /latest; other tags not fetched'}
    except Exception as e:return {**row,'retry_error':str(e)}
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:data['packages']=list(pool.map(retry,data['packages']))
p.write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf-8')
for r in data['packages']:print(r['package'],r.get('tags',{}).get('latest',r.get('retry_error')))
