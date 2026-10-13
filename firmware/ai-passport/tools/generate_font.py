#!/usr/bin/env python3
"""Generate a licensed GB2312 + application-text font, with reproducible inputs."""
from pathlib import Path
import argparse,hashlib,json,subprocess
p=argparse.ArgumentParser();p.add_argument('--font',type=Path,required=True);p.add_argument('--converter',type=Path,required=True);p.add_argument('--node',default='node');a=p.parse_args()
root=Path(__file__).resolve().parents[1]
chars=set(chr(i) for i in range(32,127))
for hi in range(0xA1,0xF8):
 for lo in range(0xA1,0xFF):
  try:chars.add(bytes((hi,lo)).decode('gb2312'))
  except UnicodeDecodeError:pass
for file in [root/'main/octo_ui.c',root/'main/app_main.c',root.parent/'tab5/main/octo_network.c']:
 chars.update(c for c in file.read_text() if ord(c)>=0xA0)
chars.update('·—…←→↑↓›％')
(root/'main/font-characters.txt').write_text(''.join(sorted(chars)))
subprocess.run([a.node,str(a.converter),'--font',str(a.font),'--size','16','--bpp','2','--format','lvgl','--lv-include','lvgl.h','--lv-font-name','lv_font_passport_16','--no-compress','--symbols',''.join(sorted(chars)),'-o',str(root/'main/lv_font_passport_16.c')],check=True)
# Generator comments can contain absolute local paths; retain reproducibility in a small manifest instead.
f=root/'main/lv_font_passport_16.c';s=f.read_text();s=s[s.index('#ifdef'):];f.write_text('/* Generated Noto Sans CJK SC subset; SIL OFL 1.1. See ../fonts/README.md. */\n'+s)
(root/'fonts').mkdir(exist_ok=True)
(root/'fonts/generation.json').write_text(json.dumps({'source':'https://github.com/notofonts/noto-cjk','font_sha256':hashlib.sha256(a.font.read_bytes()).hexdigest(),'characters':len(chars),'pixels':16,'bpp':2,'converter_version':'1.5.3'},indent=2)+'\n')
print('Generated',len(chars),'characters')

small = "".join(sorted(chars))
(root/"main/small-font-characters.txt").write_text(small)
subprocess.run([a.node,str(a.converter),'--font',str(a.font),'--size','12','--bpp','2','--format','lvgl','--lv-include','lvgl.h','--lv-font-name','lv_font_passport_small','--no-compress','--range','0x20-0x7e','--symbols',small,'-o',str(root/'main/lv_font_passport_small.c')],check=True)
f=root/'main/lv_font_passport_small.c';s=f.read_text();f.write_text('/* Noto Sans CJK SC, SIL OFL 1.1; compact instrument labels. */\n'+s[s.index('#ifdef'):])
