"""Run the unmodified b231ebc companion loop with an isolated clock/USB endpoint.
No network, credentials, board, or production checkout mutation is performed.
"""
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import types
from unittest.mock import patch

import unittest

class ExpiryTests(unittest.TestCase):
    def test_expired_render_is_not_written(self):
        source = Path(__file__).resolve().parents[1] / 'host/companion.py'
        spec = importlib.util.spec_from_file_location('review_companion', source)
        m = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(m)
        
        class StopLoop(BaseException):
            pass
        
        clock = [1000.0]
        expires = 1000100  # 100 ms from permission check; frame conversion below costs 500 ms.
        written = []
        page = {'caseId': '00000000-0000-4000-8000-000000000001', 'label': 'PRIVATE',
                'state': 'active', 'revision': 1, 'expiresAt': expires}
        
        class FakeGateway:
            def __init__(self, *_): pass
            def pages(self): return [page]
        
        class FakePort:
            def __init__(self, *_args, **_kwargs): pass
            def __enter__(self):
                assert self.dtr is False and self.rts is False, "USB/JTAG reset lines must be released before open"
                return self
            def __exit__(self, *_): pass
            def read(self, _): return b'ANYVIA {"type":"ready","firmware":"anyvia-round-175c-v2","epoch":7,"uptime_ms":1000}\n'
            def write(self, raw):
                written.append({'sentAt': clock[0] * 1000, 'expiresAt': expires,
                                'hasPrivatePage': rendered[-1], 'frameBytes': len(raw)})
                raise StopLoop()
        
        original_frame = m.frame
        rendered = []
        def render(_font, page=None, *_args):
            rendered.append(page is not None)
            return m.Image.new('RGB', (466, 466), m.INK)
        def frame(image, sequence, *metadata):
            clock[0] += .5
            return original_frame(image, sequence, *metadata)
        
        with tempfile.TemporaryDirectory() as temporary:
            identity = Path(temporary) / 'identity.json'
            identity.write_text('{}')
            argv = ['companion.py', '--identity', str(identity), '--port', 'mock-only',
                    '--font', 'C:/Windows/Fonts/msyh.ttc']
            with patch.object(sys, 'argv', argv), patch.dict(sys.modules, {'serial': types.SimpleNamespace(Serial=FakePort)}), \
                 patch.object(m.ImageFont, 'truetype', return_value=object()), \
                 patch.object(m, 'Gateway', FakeGateway), patch.object(m.time, 'time', lambda: clock[0]), \
                 patch.object(m.time, 'monotonic', lambda: clock[0]), patch.object(m, 'render', render), \
                 patch.object(m, 'frame', frame):
                try: m.main()
                except StopLoop: pass
        
        assert not written[0]['hasPrivatePage'] and written[0]['sentAt'] > expires
        print(json.dumps(written[0]))
        print('PASS: expired personal frame discarded before write; only anonymous frame sent.')
