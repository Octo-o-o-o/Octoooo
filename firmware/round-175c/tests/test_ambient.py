import sys
import tempfile
import unittest
from copy import deepcopy
from datetime import datetime
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'host'))
from ambient import DEFAULT, load, save, validate, palette, luma, render

class AmbientTests(unittest.TestCase):
    def test_all_minutes_have_legible_text(self):
        for minute in range(1440):
            sky,ink,_=palette(minute);x,y=luma(sky),luma(ink)
            self.assertGreaterEqual((max(x,y)+.05)/(min(x,y)+.05),4.5)
    def test_layout_round_trip_and_invalid_fallback(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/'layout.json';value=deepcopy(DEFAULT);value['celestial']=False
            save(path,value);self.assertEqual(load(path),value)
            invalid=deepcopy(value);invalid['components'][0]['x']=-100
            with self.assertRaises(ValueError):save(path,invalid)
            self.assertEqual(load(path),value)
            path.write_text('{broken');self.assertEqual(load(path),DEFAULT)
    def test_round_safe_bounds_and_overlap(self):
        self.assertEqual(validate(DEFAULT),DEFAULT)
        for change in ({'x':0,'y':0},{'w':1000},{'h':float('nan')},{'type':'private-summary'}):
            value=deepcopy(DEFAULT);value['components'][0].update(change)
            with self.assertRaises(ValueError):validate(value)
        value=deepcopy(DEFAULT);value['components'][1]['y']=200
        with self.assertRaises(ValueError):validate(value)
    def test_render_different_phases(self):
        fonts=[Path('C:/Windows/Fonts/msyh.ttc'),Path('/System/Library/Fonts/Supplemental/Arial.ttf')]
        font=next((p for p in fonts if p.exists()),None)
        if not font:self.skipTest('No test font')
        frames=[render(font,now=datetime(2026,10,19,hour)).tobytes() for hour in (0,6,12,18)]
        self.assertEqual(len(set(frames)),4)

if __name__=='__main__':unittest.main()
