from html.parser import HTMLParser
from pathlib import Path
from fontTools.ttLib import TTFont
import re,json,hashlib
BASE=Path(__file__).resolve().parents[1]
class Audit(HTMLParser):
 def __init__(self):super().__init__();self.ids=[];self.links=[];self.images=[];self.external=[];self.text=[];self.skip=[]
 def handle_starttag(self,tag,attrs):
  a=dict(attrs)
  if 'id' in a:self.ids.append(a['id'])
  if tag=='a':self.links.append(a.get('href',''))
  if tag=='img':self.images.append(a)
  if tag in ['script','style']:self.skip.append(tag)
  for k in ['href','src']:
   if a.get(k,'').startswith(('http:','https:','//')):self.external.append(a[k])
 def handle_endtag(self,tag):
  if self.skip and tag==self.skip[-1]:self.skip.pop()
 def handle_data(self,data):
  if not self.skip:self.text.append(data)
a=Audit();s=(BASE/'index.html').read_text();a.feed(s)
cn=TTFont(BASE/'fonts'/'AnyviaCN-Regular.woff');latin=TTFont(BASE/'fonts'/'AnyviaLatin-Regular.woff');cmap={**cn.getBestCmap(),**latin.getBestCmap()}
text=''.join(a.text);missing=sorted(set(c for c in text if ord(c)>32 and ord(c) not in cmap))
report={'type':'Static artifact checks only; browser render blocked by environment','desktop_canvas_css_pixels':[1440,2000],'unique_ids':len(a.ids)==len(set(a.ids)),'all_anchor_targets_exist':all(not x.startswith('#') or x[1:] in a.ids for x in a.links),'anchors':a.links,'all_images_embedded':all(x.get('src','').startswith('data:') for x in a.images),'all_images_have_alt':all('alt' in x for x in a.images),'font_faces_embedded':s.count('src:url(\'data:font/woff;base64,')==4,'external_urls':a.external,'missing_visible_font_characters':missing,'script_external_requests':bool(re.search(r'\b(fetch|XMLHttpRequest|WebSocket)\s*\(',s)),'duplicate_ids':len(a.ids)-len(set(a.ids)),'browser_verification':'NOT COMPLETED: both normal and approved escalated Chromium launch failed with OS socket permission error. Cloud browser cannot open file URLs, and its host cannot reach the local HTTP preview. No HTML-render screenshot is included or claimed.','hash_sha256':hashlib.sha256((BASE/'index.html').read_bytes()).hexdigest()}
(BASE/'qa'/'static-qa-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2));(BASE/'qa'/'visible-copy.txt').write_text('\n'.join(t.strip() for t in a.text if t.strip()));print(json.dumps(report,ensure_ascii=False,indent=2))
assert report['unique_ids'] and report['all_anchor_targets_exist'] and report['all_images_embedded'] and report['all_images_have_alt'] and report['font_faces_embedded'] and not report['external_urls'] and not report['missing_visible_font_characters']
