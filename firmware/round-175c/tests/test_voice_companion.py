import base64
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import unittest
import zlib

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'host'))
import voice_companion as voice

class VoiceTests(unittest.TestCase):
    def event(self,kind,**args): return {'type':kind,'id':7,'epoch':3,**args}
    def test_real_pcm_reassembly_and_integrity_boundaries(self):
        pcm=bytes(range(256))*32
        recording=voice.Recording(self.event('voice_start'),3)
        recording.feed(self.event('voice_pcm_begin',bytes=len(pcm),sample_rate=16000,channels=1))
        for seq,offset in enumerate(range(0,len(pcm),1024)):
            recording.feed(self.event('voice_pcm_chunk',seq=seq,data=base64.b64encode(pcm[offset:offset+1024]).decode()))
        self.assertEqual(recording.feed(self.event('voice_pcm_end',bytes=len(pcm),crc32=zlib.crc32(pcm))),pcm)
        with self.assertRaises(ValueError): recording.feed(self.event('voice_pcm_end',bytes=len(pcm),crc32=0))
        recording.clear();self.assertEqual(recording.data,b'')

    def test_stale_missing_duplicate_and_excess_audio_are_rejected(self):
        with self.assertRaises(ValueError): voice.Recording(self.event('voice_start'),4)
        for event in [self.event('voice_pcm_chunk',seq=1,data='AAAA'),self.event('voice_pcm_chunk',seq=0,data='!invalid'),self.event('voice_pcm_chunk',seq=0,data=base64.b64encode(b'x'*1025).decode()),self.event('voice_pcm_end',bytes=8192,crc32=0)]:
            recording=voice.Recording(self.event('voice_start'),3)
            recording.feed(self.event('voice_pcm_begin',bytes=8192,sample_rate=16000,channels=1))
            with self.assertRaises(ValueError):recording.feed(event)
        recording=voice.Recording(self.event('voice_start'),3)
        with self.assertRaises(ValueError):recording.feed(self.event('voice_pcm_begin',bytes=5760002,sample_rate=16000,channels=1))

    def test_streaming_three_minutes_is_bounded_and_crc_verified(self):
        pcm=bytes(range(256))*22500
        self.assertEqual(len(pcm),5760000)
        recording=voice.Recording(self.event('voice_start'),3)
        recording.feed(self.event('voice_pcm_begin',streaming=True,max_bytes=5760000,sample_rate=16000,channels=1))
        for seq,offset in enumerate(range(0,len(pcm),1024)):
            recording.feed(self.event('voice_pcm_chunk',seq=seq,data=base64.b64encode(pcm[offset:offset+1024]).decode()))
        with self.assertRaises(ValueError):recording.feed(self.event('voice_pcm_chunk',seq=recording.sequence,data='AAA='))
        self.assertEqual(recording.feed(self.event('voice_pcm_end',bytes=len(pcm),crc32=zlib.crc32(pcm))),pcm)
        recording.clear()

    def test_lost_submission_receipt_never_reposts(self):
        calls=[]
        class Gateway:
            def project(self,_): return {'workspace_revision':'captured'}
            def request(self,path,body=None):
                calls.append((path,body))
                if body:raise TimeoutError('POST receipt lost')
                return {'state':'completed','result':'已收到','native_turn':'synthetic-turn'}
        with tempfile.TemporaryDirectory() as directory:
            journal=Path(directory)/'request.json'
            body={'request_id':'00000000-0000-4000-8000-000000000001','project_id':'project','text':'用户确认的文字'}
            result=voice.submit(Gateway(),body,{'id':'project','workspace_revision':'captured'},journal,'device')
            self.assertEqual(result['state'],'completed')
            self.assertEqual(sum(b is not None for _,b in calls),1)
            self.assertEqual(json.loads(journal.read_text())['request'],body)

    def test_changed_workspace_is_rejected_before_any_send(self):
        class Gateway:
            def project(self,_): return {'workspace_revision':'changed'}
            def request(self,*_): self.fail('No request permitted')
        with tempfile.TemporaryDirectory() as directory:
            journal=Path(directory)/'request.json'
            with self.assertRaises(ValueError):voice.submit(Gateway(),{}, {'id':'project','workspace_revision':'captured'},journal,'device')
            self.assertFalse(journal.exists())

    def test_long_transcript_requires_review_of_all_pages(self):
        font=Path('C:/Windows/Fonts/msyh.ttc')
        if not font.exists():self.skipTest('Chinese font unavailable')
        _,flags,pages,_=voice.render_voice(font,'当前项目','draft','待核对的长段文字。'*15,0)
        self.assertGreater(pages,1);self.assertEqual(flags,0)
        _,flags,_,_=voice.render_voice(font,'当前项目','draft','待核对的长段文字。'*15,pages-1)
        self.assertEqual(flags,voice.RECORD|voice.SEND)

    def test_reply_truncates_to_two_screens_and_controls_fit_arc_bounds(self):
        source_text=(Path(__file__).resolve().parents[1]/'host'/'voice_companion.py').read_text(encoding='utf8')
        self.assertNotIn('问 Anyvia',source_text)
        self.assertNotIn('问Anyvia',source_text)
        font=Path('C:/Windows/Fonts/msyh.ttc')
        if not font.exists():self.skipTest('Chinese font unavailable')
        long_reply='\n'.join(f'第 {i} 段详细分析结论与建议步骤说明。'*3 for i in range(30))
        image,flags,pages,page=voice.render_voice(font,'Anyvia','reply',long_reply,0)
        self.assertEqual(flags,voice.RECORD)
        self.assertLessEqual(pages,2)
        self.assertEqual(page,0)
        from PIL import ImageColor
        paper_rgb=ImageColor.getrgb(voice.PAPER)
        for ph in ('ready','recording','draft','reply','unknown','checking'):
            img,_,pgs,_=voice.render_voice(font,'Anyvia',ph,'测试内容',max(0,pgs-1) if ph=='draft' and (pgs:=1) else 0)
            px=img.load()
            for y in range(308,377):
                for x in range(395):
                    if x<105 or x>361:
                        self.assertEqual(px[x,y],paper_rgb)
            for y in range(382,466):
                for x in range(466):
                    self.assertEqual(px[x,y],paper_rgb)

    def test_active_cycle_three_core_screens(self):
        self.assertEqual(voice.active_cycle({},100.0,4),(4,3,0))
        fresh={'attention':[{'id':'1'}],'checked':95.0}
        self.assertEqual(voice.active_cycle(fresh,100.0,4),(4,3,2))
        self.assertEqual(voice.active_cycle(fresh,120.0,4),(4,3,0))
        self.assertEqual(voice.active_cycle({},100.0,1),(4,3,0,1))

    def test_standby_two_stage_wake_e1_e2_e5_and_active_work_hold(self):
        from datetime import datetime
        font=Path('C:/Windows/Fonts/msyh.ttc')
        if not font.exists():self.skipTest('Chinese font unavailable')
        ctrl=voice.StandbyController(now=100.0)
        # Stage 1 Sundial for 0..299s, Stage 2 Obsidian at >=300s
        self.assertFalse(ctrl.is_obsidian(399.9,4))
        self.assertTrue(ctrl.is_obsidian(400.0,4))
        # E1 unread arrival in Obsidian does NOT wake out of Obsidian, only lights 6px dot
        e1_views={'attention':[{'id':'00000000-0000-4000-8000-000000000010','title':'普通完成通知','body':'正文'}],'waiting_ids':[],'checked':400.0}
        self.assertFalse(ctrl.on_views_updated(e1_views,400.0,datetime(2026,11,16,14,0)))
        self.assertTrue(ctrl.is_obsidian(401.0,4))
        obs_img,obs_flags,is_obs=ctrl.render_standby(font,None,e1_views,401.0,datetime(2026,11,16,14,0),0,3)
        self.assertTrue(is_obs)
        self.assertEqual(obs_flags,0)
        self.assertEqual(obs_img.getpixel((233+4,322)),(229,173,145))
        # E2 HITL waiting arrival during quiet hours (22:30-07:00) stays in Obsidian
        e2_views={
            'attention':[{'id':'00000000-0000-4000-8000-000000000011','title':'私密审批','body':'正文'}],
            'waiting_ids':['00000000-0000-4000-8000-000000000011'],
            'checked':402.0,
        }
        self.assertFalse(ctrl.on_views_updated(e2_views,402.0,datetime(2026,11,16,23,15)))
        self.assertTrue(ctrl.is_obsidian(403.0,4))
        # E2 new HITL waiting arrival outside quiet hours wakes Sundial for 15s then settles back
        e2_day={
            'attention':[{'id':'00000000-0000-4000-8000-000000000012','title':'日间待确认','body':'正文'}],
            'waiting_ids':['00000000-0000-4000-8000-000000000012'],
            'checked':410.0,
        }
        self.assertTrue(ctrl.on_views_updated(e2_day,410.0,datetime(2026,11,16,14,5)))
        self.assertFalse(ctrl.is_obsidian(420.0,4))
        self.assertTrue(ctrl.is_obsidian(425.1,4))
        # Two-stage wake: 1st touch in Obsidian wakes to Stage 1 Sundial and consumes the gesture
        outcome,next_view=ctrl.handle_touch({'type':'next','epoch':3,'seq':50},4,e2_day,426.0)
        self.assertEqual((outcome,next_view),('wake_only',4))
        self.assertFalse(ctrl.is_obsidian(426.0,4))
        # Stage 1 Sundial sets SEND flag when presence pill is visible, and tapping pill jumps to view=2 (BarrelList)
        e2_day['checked']=426.0
        sun_img,sun_flags,is_obs=ctrl.render_standby(font,None,e2_day,426.0,datetime(2026,11,16,14,5),0,3)
        self.assertFalse(is_obs)
        self.assertEqual(sun_flags,voice.SEND)
        ctrl.register_frame_seq(99,4,sun_flags|0x60,False)
        outcome,next_view=ctrl.handle_touch({'type':'voice_send','epoch':3,'seq':99},4,e2_day,427.0)
        self.assertEqual((outcome,next_view),('jump_attention',2))
        # E5 revocation immediately clears cached waiting/pill state
        ctrl.on_revoked()
        rev_img,rev_flags,_=ctrl.render_standby(font,None,{},428.0,datetime(2026,11,16,14,5),0,3)
        self.assertEqual(rev_flags,0)
        # Active-Work Hold: never auto-return to standby during recording, transcribing, draft, or pending work
        self.assertFalse(ctrl.can_auto_standby(0,'recording',object(),None,False,600.0))
        self.assertFalse(ctrl.can_auto_standby(0,'transcribing',None,object(),False,700.0))
        self.assertFalse(ctrl.can_auto_standby(0,'draft',None,None,False,800.0))
        self.assertFalse(ctrl.can_auto_standby(0,'ready',None,None,True,900.0))
        self.assertFalse(ctrl.can_auto_standby(0,'ready',None,None,False,959.0))
        self.assertTrue(ctrl.can_auto_standby(0,'ready',None,None,False,960.0))

    def test_octodesk_light_and_dark_theme_tokens(self):
        import time
        font = Path('C:/Windows/Fonts/msyh.ttc')
        if not font.exists(): self.skipTest('Chinese font unavailable')
        from device_views import render_view
        light_voice, _, _, _ = voice.render_voice(font, 'Anyvia', 'ready', '请说', theme='light')
        dark_voice, _, _, _ = voice.render_voice(font, 'Anyvia', 'ready', '请说', theme='dark')
        self.assertEqual(light_voice.getpixel((20, 20)), (250, 249, 246))
        self.assertEqual(dark_voice.getpixel((20, 20)), (38, 35, 33))
        light_view, _, _, _, _ = render_view(font, 3, {'quota': {'accounts': []}, 'checked': time.monotonic()}, theme='light')
        dark_view, _, _, _, _ = render_view(font, 3, {'quota': {'accounts': []}, 'checked': time.monotonic()}, theme='dark')
        self.assertEqual(light_view.getpixel((20, 20)), (250, 249, 246))
        self.assertEqual(dark_view.getpixel((20, 20)), (38, 35, 33))

if __name__=='__main__': unittest.main()
