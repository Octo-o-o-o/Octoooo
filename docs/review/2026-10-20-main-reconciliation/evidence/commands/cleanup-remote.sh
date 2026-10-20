set -eu
python3 - <<'PY'
import os,json,subprocess,shutil
from pathlib import Path
expected=Path('/Users/wangyixiao/WorkSpace/Anyvia-reconcile-native-20261020-c7f2')
assert Path.home()==Path('/Users/wangyixiao')
assert expected.exists() and not expected.is_symlink() and expected.resolve()==expected
marker=json.loads((expected/'evidence/native-source-status-after.json').read_text())
assert marker['candidate']=='0eb56420f9b3460c962daf035855165ebea84d18' and marker['failures']==[]
# Finished task only: a live build/test process must be inspected, never killed broadly.
ps=subprocess.check_output(['ps','-axo','pid=,command='],text=True)
live=[line for line in ps.splitlines() if str(expected) in line and int(line.strip().split(None,1)[0]) not in [os.getpid(),os.getppid()]]
assert not live, 'Task directory still in use: '+str(live)
docker='/Applications/Docker.app/Contents/Resources/bin/docker';network='anyvia-convergence-20261020-c7f2';tag='anyvia-linux-display-tests:convergence-20261020-c7f2'
result={}
r=subprocess.run([docker,'network','inspect',network],text=True,capture_output=True)
if r.returncode==0:
 n=json.loads(r.stdout)[0];assert not n['Containers'];assert n['Labels'].get('io.octoooo.project')=='Octoooo'
 subprocess.run([docker,'network','rm',network],check=True,capture_output=True);result['network']='removed'
else:result['network']='already absent'
r=subprocess.run([docker,'image','inspect',tag],text=True,capture_output=True)
if r.returncode==0:
 i=json.loads(r.stdout)[0];assert i['Config']['Labels']['io.octoooo.component']=='linux-display-tests'
 subprocess.run([docker,'image','rm',tag],check=True,capture_output=True);result['imageTag']='removed'
else:result['imageTag']='already absent'
shutil.rmtree(expected);assert not expected.exists();result['taskSourceAndBuilds']='removed';result['removedRoot']=str(expected)
print(json.dumps(result))
PY
