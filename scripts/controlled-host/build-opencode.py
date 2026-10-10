"""Build the fixed Linux OpenCode ingress and existing safe cleanup, never install system files."""
import argparse,hashlib,json,os,platform,subprocess,tempfile
from pathlib import Path
parser=argparse.ArgumentParser();parser.add_argument('--output-parent',required=True);args=parser.parse_args()
if platform.system()!='Linux' or platform.machine()!='x86_64':raise SystemExit('Linux x86_64 required')
source=Path(__file__).resolve().parent;parent=Path(args.output_parent)
if not parent.is_absolute() or parent.is_symlink() or parent.resolve()!=parent or not parent.is_dir():raise SystemExit('Canonical existing private output parent required')
stat=parent.stat()
if stat.st_uid!=os.getuid() or stat.st_mode&0o077:raise SystemExit('Output parent must belong to current user and deny group/other access')
if str(source).startswith('/mnt/') or str(parent).startswith('/mnt/'):raise SystemExit('Build from an independent Linux filesystem checkout')
root=Path(tempfile.mkdtemp(prefix='opencode-fixed-build-',dir=parent));root.chmod(0o700)
expected={'opencode_ingress.c':('opencode-ingress','5bbabcc9b05652dff7c0e833ad3254fd874c9e4a2b241d889c02fd7bdb89eee2'),'owned-cleanup.c':('owned-cleanup','d235fcaac4268ceaf8bbc5a0e878942ef4c0d0838c953a6c856aa19d0ee34d7a')};results=[]
for name,(output,want) in expected.items():
 body=(source/name).read_bytes();local=root/name;local.write_bytes(body);local.chmod(0o400)
 subprocess.run(['/usr/bin/gcc','-static','-O2','-Wall','-Wextra','-Werror',str(local),'-o',str(root/output)],check=True)
 digest=hashlib.sha256((root/output).read_bytes()).hexdigest();(root/output).chmod(0o500)
 results.append({'source':name,'sourceSHA256':hashlib.sha256(body).hexdigest(),'output':str(root/output),'sha256':digest,'pinned':digest==want})
report={'compiler':subprocess.check_output(['/usr/bin/gcc','--version'],text=True).splitlines()[0],'files':results};(root/'build.json').write_text(json.dumps(report,indent=2));print(json.dumps(report,indent=2))
if not all(r['pinned'] for r in results):raise SystemExit('Build differs from reviewed artifact; retained for review, never auto-update runtime pins')
