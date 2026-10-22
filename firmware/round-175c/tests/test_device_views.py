import sys,time,uuid
from pathlib import Path
import unittest
from urllib.error import HTTPError
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'host'))
from device_views import content_pages,read_views

class Font:
    def getlength(self,text):return len(text)*20
class Views(unittest.TestCase):
    def test_summary_expiry_and_reminder_read_only_on_last_page(self):
        identity=str(uuid.uuid4());font=Font()
        snapshot={'summary':[{'label':'测试共享','state':'open','revision':3,'expiresAt':(time.time()+60)*1000}],'attention':[{'id':identity,'title':'HITL 测试','body':'等待你核对'*40}]}
        pages=content_pages(1,snapshot,font);self.assertIn('v3',pages[0]['caption']);self.assertIsNone(pages[0]['readId'])
        pages=content_pages(2,snapshot,font);self.assertGreater(len(pages),1)
        self.assertTrue(all(p['readId'] is None for p in pages[:-1]));self.assertEqual(pages[-1]['readId'],identity)
        snapshot['summary'][0]['expiresAt']=0
        with self.assertRaises(ValueError):content_pages(1,snapshot,font)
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
