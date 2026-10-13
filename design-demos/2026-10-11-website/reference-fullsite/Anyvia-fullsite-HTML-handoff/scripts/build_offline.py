#!/usr/bin/env python3
"""Rebuild standalone index.html from editable.html, styles.css, app.js and local assets. Standard library only."""
from pathlib import Path
import base64,mimetypes,re,json,hashlib
R=Path(__file__).resolve().parents[1]
page=(R/'editable.html').read_text();css=(R/'styles.css').read_text();js=(R/'app.js').read_text()
def dataurl(path):
 p=R/path
 if not p.is_file():raise FileNotFoundError(p)
 mime=mimetypes.guess_type(str(p))[0] or 'application/octet-stream'
 return 'data:'+mime+';base64,'+base64.b64encode(p.read_bytes()).decode()
css=re.sub(r'url\([\'\"]?([^\)\'\"]+)[\'\"]?\)',lambda m:'url("'+dataurl(m.group(1))+'")' if not m.group(1).startswith(('data:','#','http')) else m.group(0),css)
page=page.replace('<link rel="stylesheet" href="styles.css">','<style>\n'+css+'\n</style>')
page=page.replace('<script src="app.js"></script>','<script>\n'+js+'\n</script>')
page=re.sub(r'(<img\b[^>]*?\bsrc=")([^"]+)(")',lambda m:m.group(1)+dataurl(m.group(2))+m.group(3),page)
page=page.replace('href="assets/brand/anyvia-mark.svg"','href="'+dataurl('assets/brand/anyvia-mark.svg')+'"')
(R/'index.html').write_text(page)
print(json.dumps({'standalone_bytes':(R/'index.html').stat().st_size},ensure_ascii=False,indent=2))
