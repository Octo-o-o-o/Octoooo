"""Crop-only asset extraction. Excludes all editable reference text via rectangular slices.
Original source pixels are preserved; transparent cutouts contain no screenshot text.
"""
from PIL import Image
from pathlib import Path
import json, shutil
BASE=Path(__file__).resolve().parents[1]
SOURCES={1:BASE.parent/'Anyvia-screen-01-v7.png',2:BASE.parent/'Anyvia-screen-02-grid.png'}
IM={n:Image.open(p).convert('RGBA') for n,p in SOURCES.items()}
manifest={'coordinate_system':'Original 1440 × 1000 reference pixels; rectangles are [x,y,width,height]','operation':'Crop source pixels. Artwork cutouts are transparent; all visible copy is HTML. No generated replacement artwork.','assets':[]}
def crop(name,source,box,excluded=None):
 x,y,w,h=box
 # Composite only the retained rectangular strips; all text exclusions stay transparent.
 out=Image.new('RGBA',(w,h))
 holes=excluded or []
 ys=sorted(set([y,y+h]+[max(y,min(y+h,q)) for a,b,c,d in holes for q in (b,b+d)]))
 slices=[]
 for ya,yb in zip(ys,ys[1:]):
  occupied=sorted([(max(x,a),min(x+w,a+c)) for a,b,c,d in holes if b<yb and b+d>ya and a<x+w and a+c>x])
  start=x
  for a,b in occupied+[(x+w,x+w)]:
   if a>start:
    region=(start,ya,a,yb);out.paste(IM[source].crop(region),(start-x,ya-y));slices.append([start,ya,a-start,yb-ya])
   start=max(start,b)
 out.save(BASE/'assets'/name,optimize=True)
 manifest['assets'].append({'file':'assets/'+name,'source':SOURCES[source].name,'bounds':box,'excluded_text_regions':holes,'retained_slices':slices})
crop('paper-texture-hero.png',1,[574,556,128,128])
crop('paper-texture-agents.png',2,[594,79,128,128])
crop('anyvia-mark.png',1,[80,53,47,39])
crop('agent-and-scene-icons.png',1,[1157,191,107,59])
crop('phone.png',1,[78,774,36,66])
crop('watch.png',1,[158,775,42,66])
crop('laptop.png',1,[226,774,99,65])
crop('speaker.png',1,[350,782,47,59])
crop('car.png',1,[425,788,71,56])
# All textual labels and the decorative ellipsis are excluded from the folio.
crop('folio-artwork.png',1,[759,326,637,524],[
 [909,433,110,35],[909,469,128,30],[1278,455,39,27],
 [941,517,373,38],[942,568,339,36],[942,619,352,38],
 [948,691,52,37],[1106,691,54,37],[1270,690,52,38],[1080,743,100,36]
])
crop('chatgpt-grid-mark.png',2,[174,424,76,81])
crop('claude-grid-mark.png',2,[174,520,74,77])
for p in SOURCES.values():shutil.copyfile(p,BASE/'references'/p.name)
manifest['reference_library_ids']={'Anyvia-screen-01-v7.png':'libfile_7d31095f8f688191ae88f786fdf705d6','Anyvia-screen-02-grid.png':'libfile_4dbfff1923d88191bab98c79ccd23500'}
(BASE/'crop-manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2))
print('Prepared',len(manifest['assets']),'image assets')
# Additional reference-derived text-free crops supplied by the design pass.
clean_crops=[('folio-clean.png','clean-first-art.png',[759,326,637,524]),('dispatch-arrows-clean.png','clean-first-art.png',[1004,218,251,183]),('device-arrows-clean.png','clean-first-art.png',[477,740,369,76]),('paper-wave-grid-clean.png','clean-second-grid-art.png',[0,230,1440,390])]
for name,src,b in clean_crops:
 x,y,w,h=b
 Image.open(BASE.parent/src).crop((x,y,x+w,y+h)).save(BASE/'assets'/name,optimize=True)
 manifest['assets'].append({'file':'assets/'+name,'source':src,'bounds':b,'operation':'Direct crop from text-free reference-derived image edit; may contain small differences from approved reference geometry.'})
(BASE/'crop-manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2))

manifest['second_reference_version']=1
manifest['active_reference_note']='Second screen uses approved grid revision; first screen remains v7.'
(BASE/'crop-manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2))
