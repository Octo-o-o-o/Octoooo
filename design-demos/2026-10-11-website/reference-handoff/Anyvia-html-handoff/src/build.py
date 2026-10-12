"""Build offline index.html using standard Python only. Run from any directory."""
from pathlib import Path
import re,base64,mimetypes,json
BASE=Path(__file__).resolve().parents[1]
source=(BASE/'source.html').read_text()
def embed(match):
 path=match.group(0)
 data=(BASE/path).read_bytes()
 mime='font/woff' if path.endswith('.woff') else mimetypes.guess_type(path)[0]
 return 'data:'+mime+';base64,'+base64.b64encode(data).decode()
standalone=re.sub(r'(?:assets|fonts)/[A-Za-z0-9_-]+\.(?:png|woff)',embed,source)
(BASE/'index.html').write_text(standalone)
print('Built',BASE/'index.html',len(standalone.encode()),'bytes')
