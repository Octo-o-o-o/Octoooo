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
        self.assertEqual(flags,voice.SEND)

if __name__=='__main__': unittest.main()
