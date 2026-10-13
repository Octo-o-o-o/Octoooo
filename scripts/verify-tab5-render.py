#!/usr/bin/env python3
"""Compile/render the actual LVGL UI. Never loads Wi-Fi or touches a device."""
import json,os,subprocess,shutil
from pathlib import Path
from PIL import Image
root=Path(__file__).resolve().parents[1]
out=root/'artifacts/r6/tab5-render';out.mkdir(parents=True,exist_ok=True)
build=root/'artifacts/r6/tab5-render-build'
cmake=os.environ.get('OCTOOOO_CMAKE') or shutil.which('cmake')
ninja=os.environ.get('OCTOOOO_NINJA') or shutil.which('ninja')
if not cmake or not ninja:raise SystemExit('Set OCTOOOO_CMAKE and OCTOOOO_NINJA to installed tool paths')
commands=[[cmake,'-S',str(root/'tests/firmware/tab5-render'),'-B',str(build),'-G','Ninja','-DCMAKE_MAKE_PROGRAM='+ninja],[cmake,'--build',str(build),'-j','8'],[str(build/'tab5-render'),str(out)]]
results=[]
for index,command in enumerate(commands):
 with (out/f'command-{index}.log').open('w') as log:r=subprocess.run(command,cwd=root,stdin=subprocess.DEVNULL,stdout=log,stderr=subprocess.STDOUT)
 results.append({'command':command,'exit_code':r.returncode});(out/'results.json').write_text(json.dumps(results,indent=2))
 if r.returncode:raise SystemExit(r.returncode)
for ppm in out.glob('*.ppm'):Image.open(ppm).save(ppm.with_suffix('.png'))
print(json.dumps({'status':'PASS','evidence':'real LVGL with hardware stubs','results':str(out/'results.json')}))
