"""Optional one-time font rebuild; requires fontTools with Brotli support."""
from fontTools import subset
from fontTools.ttLib import TTFont
from pathlib import Path
import re
BASE=Path(__file__).resolve().parents[1]
text=(BASE/'source.html').read_text()
text=''.join(sorted(set(text+''.join(chr(i) for i in range(32,127)))))
for name,path,index in [('AnyviaCN-Regular','/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',2),('AnyviaCN-Bold','/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc',2),('AnyviaLatin-Regular','/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',None),('AnyviaLatin-Bold','/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',None)]:
 font=TTFont(path,fontNumber=index) if index is not None else TTFont(path)
 options=subset.Options();options.flavor='woff';options.layout_features=['*'];options.name_IDs=['*'];options.name_legacy=True;options.name_languages=['*']
 s=subset.Subsetter(options=options);s.populate(text=text);s.subset(font);font.flavor='woff';font.save(BASE/'fonts'/(name+'.woff'))
 print(name,(BASE/'fonts'/(name+'.woff')).stat().st_size)
