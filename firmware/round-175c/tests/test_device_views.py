import sys,time,uuid
from pathlib import Path
import unittest
from urllib.error import HTTPError
from PIL import ImageColor
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'host'))
from companion import PAPER
from device_views import TRIAD_CENTERS, content_pages, read_views, render_view, usage_triad_accounts

class Font:
    def getlength(self,text):return len(text)*20
class Views(unittest.TestCase):
    def test_summary_expiry_and_direct_reminder_mark_read(self):
        identity=str(uuid.uuid4());second=str(uuid.uuid4());font=Font()
        snapshot={
            'summary':[{'label':'测试共享','state':'open','revision':3,'expiresAt':(time.time()+60)*1000}],
            'attention':[
                {'id':identity,'title':'HITL 测试提醒标题需要完整清晰换行展示而不锁死在几十页末尾','body':'等待你核对'*40},
                {'id':second,'title':'下一条待办提醒预览','body':'补充说明'},
            ],
        }
        pages=content_pages(1,snapshot,font);self.assertIn('v3',pages[0]['caption']);self.assertIsNone(pages[0]['readId'])
        pages=content_pages(2,snapshot,font);self.assertEqual(len(pages),2)
        self.assertLessEqual(len(pages[0]['lines']),3)
        self.assertEqual(pages[0]['readId'],identity)
        self.assertEqual(pages[0]['preview'],'下一条待办提醒预览')
        self.assertEqual(pages[1]['readId'],second)
        snapshot['summary'][0]['expiresAt']=0
        with self.assertRaises(ValueError):content_pages(1,snapshot,font)
    def test_radial_triad_filters_opaque_hashes_and_renders_three_rings(self):
        sha='9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08'
        quota={'accounts':[
            {'provider':'','account':sha,'label':sha,'windows':[{'used_percent':99}]},
            {'provider':'claude','account':sha,'label':f'Claude · {sha}','windows':[{'used_percent':48}]},
            {'provider':'codex','account':'default','label':'default','windows':[{'used_percent':93}]},
            {'provider':'gemini','account':str(uuid.uuid4()),'label':'','windows':[{'used_percent':22}]},
            {'provider':'cursor','account':'extra','label':'Cursor','windows':[{'used_percent':10}]},
        ]}
        triad=usage_triad_accounts(quota)
        self.assertEqual([a['label'] for a in triad],['Codex','Claude','Gemini'])
        self.assertEqual([a['percent'] for a in triad],[93.0,48.0,22.0])
        for entry in triad:
            self.assertNotIn(sha[:8],entry['label'])
        font=Path('C:/Windows/Fonts/msyh.ttc')
        if not font.exists():self.skipTest('Chinese font unavailable')
        snapshot={'summary':[],'personal_locked':False,'attention':[],'quota':quota,'checked':time.monotonic()}
        image,flags,pages,page,read_id=render_view(font,3,snapshot,0)
        self.assertEqual((flags,pages,page,read_id),(0,1,0,None))
        paper_rgb=ImageColor.getrgb(PAPER);pixels=image.load()
        for cx,cy in TRIAD_CENTERS:
            self.assertNotEqual(pixels[cx,cy-41],paper_rgb)
        for y in range(400,466):
            for x in range(466):
                self.assertEqual(pixels[x,y],paper_rgb)
    def test_barrel_list_tonal_pill_and_chord_safety(self):
        font=Path('C:/Windows/Fonts/msyh.ttc')
        if not font.exists():self.skipTest('Chinese font unavailable')
        identity=str(uuid.uuid4())
        snapshot={'summary':[],'personal_locked':False,'attention':[{'id':identity,'title':'核对部署变更','body':'生产配置更新'}],'quota':{'accounts':[]},'checked':time.monotonic()}
        image,flags,pages,page,read_id=render_view(font,2,snapshot,0)
        self.assertEqual((flags,pages,page,read_id),(16,1,0,identity))
        paper_rgb=ImageColor.getrgb(PAPER);tonal_rgb=ImageColor.getrgb('#F4E8E1');pixels=image.load()
        self.assertEqual(pixels[160,346],tonal_rgb)
        for y in range(466):
            for x in range(466):
                if (x-233)**2+(y-233)**2>230**2 or y>=390 or (316<=y<=376 and (x<133 or x>333) and x<396):
                    self.assertEqual(pixels[x,y],paper_rgb)
    def test_projection_reads_never_dispatch_or_mark_read(self):
        class Gateway:
            calls=[]
            def pages(self):return []
            def request(self,path):
                self.calls.append(path)
                return {'activities':[]} if path=='/v1/activities' else {'quota':{'accounts':[]}}
        gateway=Gateway();snapshot=read_views(gateway)
        self.assertEqual(gateway.calls,['/v1/activities','/v1/quota']);self.assertEqual(snapshot['attention'],[])
    def test_locked_vault_preserves_independently_authorized_feeds(self):
        class Gateway:
            def pages(self):raise HTTPError('https://node/catalog',423,'Locked',None,None)
            def request(self,path):return {'activities':[]} if path=='/v1/activities' else {'quota':{'accounts':[{'provider':'test'}]}}
        snapshot=read_views(Gateway())
        self.assertTrue(snapshot['personal_locked']);self.assertEqual(snapshot['summary'],[])
        self.assertEqual(len(snapshot['quota']['accounts']),1)
    def test_device_authentication_failure_is_not_hidden(self):
        class Gateway:
            def pages(self):raise HTTPError('https://node/catalog',401,'Unauthorized',None,None)
        with self.assertRaises(HTTPError):read_views(Gateway())
if __name__=='__main__':unittest.main()
