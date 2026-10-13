#!/usr/bin/env python3
"""Regenerate CJK font subsets after changing copy. Requires fontTools and installed Noto CJK fonts."""
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools import subset
import json
R=Path(__file__).resolve().parents[1]
page=(R/'editable.html').read_text();js=(R/'app.js').read_text()
# Include every visible and dynamic string, plus Latin glyphs used by common copy edits.
chars=set(page+js+''.join(chr(i) for i in range(32,127)))
text=''.join(sorted(chars))
font_reports=[]
for weight in ['Regular','Bold']:
 src=Path('/usr/share/fonts/opentype/noto')/f'NotoSansCJK-{weight}.ttc'
 f=TTFont(src,fontNumber=2)
 cmap=f.getBestCmap(); visible_cps={ord(c) for c in chars if not c.isspace()}
 missing=sorted(visible_cps-set(cmap))
 opt=subset.Options();opt.flavor='woff';opt.name_IDs=['*'];opt.name_legacy=True;opt.name_languages=['*'];opt.layout_features=['*'];opt.notdef_glyph=True;opt.notdef_outline=True;opt.recommended_glyphs=True
 sub=subset.Subsetter(options=opt);sub.populate(text=text);sub.subset(f);f.flavor='woff';out=R/'fonts'/f'AnyviaCN-{weight}.woff';f.save(out)
 font_reports.append({'file':str(out.relative_to(R)),'source':'Noto Sans CJK SC '+weight,'requested_codepoints':len(visible_cps),'missing_codepoints':[f'U+{c:04X} {chr(c)}' for c in missing],'bytes':out.stat().st_size})
(R/'qa/font-report.json').write_text(json.dumps(font_reports,ensure_ascii=False,indent=2))
print(json.dumps(font_reports,ensure_ascii=False,indent=2))
