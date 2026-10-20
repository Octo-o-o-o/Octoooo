from pathlib import Path
import subprocess,tarfile,json,hashlib,io
root=Path.cwd(); out=root/'artifacts/convergence-20261020'; roots=['surfaces/mobile','surfaces/linux/display','firmware/tab5','firmware/shared','docs/contracts']
files=subprocess.check_output(['git','ls-files','-s','-z','--',*roots]).decode().split('\0'); records=[]
with tarfile.open(out/'native-source.tar.gz','w:gz') as archive:
 for entry in filter(None,files):
  header,path=entry.split('\t',1); mode,oid,stage=header.split(); p=root/path
  if mode=='120000':
   link=subprocess.check_output(['git','cat-file','blob',oid]).decode().strip(); info=tarfile.TarInfo(path);info.type=tarfile.SYMTYPE;info.linkname=link;archive.addfile(info);records.append({'path':path,'symlink':link});continue
  if not p.is_file(): continue
  data=subprocess.check_output(['git','cat-file','blob',oid])
  if p.suffix in ['.sh']:data=data.replace(b'\r\n',b'\n')
  info=tarfile.TarInfo(path);info.size=len(data);info.mode=0o755 if p.suffix=='.sh' or p.name=='gradlew' else 0o644;archive.addfile(info,io.BytesIO(data));records.append({'path':path,'gitBlob':oid,'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()})
(out/'native-source-files.json').write_text(json.dumps(records,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'files':len(records),'bytes':(out/'native-source.tar.gz').stat().st_size,'sha256':hashlib.sha256((out/'native-source.tar.gz').read_bytes()).hexdigest()}))
