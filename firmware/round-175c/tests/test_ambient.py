import sys
import tempfile
import unittest
from copy import deepcopy
from datetime import datetime
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'host'))
from ambient import (
    DEFAULT, OBSIDIAN_COPPER_DOT, load, save, validate, palette, luma,
    lit_pixel_ratio, obsidian_shift, render, render_obsidian,
)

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
    def test_top_rim_status_reserved_while_upper_right_unobstructed(self):
        upper={'version':1,'celestial':False,'components':[{'type':'date','x':123,'y':70,'w':220,'h':36}]}
        self.assertEqual(validate(upper),upper)
        top_rim={'version':1,'celestial':False,'components':[{'type':'date','x':163,'y':33,'w':140,'h':32}]}
        with self.assertRaisesRegex(ValueError,'Device status area is reserved'):validate(top_rim)
    def test_render_different_phases(self):
        fonts=[Path('C:/Windows/Fonts/msyh.ttc'),Path('/System/Library/Fonts/Supplemental/Arial.ttf')]
        font=next((p for p in fonts if p.exists()),None)
        if not font:self.skipTest('No test font')
        frames=[render(font,now=datetime(2026,10,19,hour)).tobytes() for hour in (0,6,12,18)]
        self.assertEqual(len(set(frames)),4)

    def test_sundial_presence_pills_chord_bounds_and_unsynced_guard(self):
        fonts=[Path('C:/Windows/Fonts/msyh.ttc'),Path('/System/Library/Fonts/Supplemental/Arial.ttf')]
        font=next((p for p in fonts if p.exists()),None)
        if not font:self.skipTest('No test font')
        now=datetime(2026,11,16,12,30)
        clean=render(font,now=now,waiting_count=0,unread_count=0,gateway_ok=True)
        unread=render(font,now=now,waiting_count=0,unread_count=2,gateway_ok=True)
        waiting=render(font,now=now,waiting_count=1,unread_count=2,gateway_ok=True)
        revoked=render(font,now=now,waiting_count=3,unread_count=5,gateway_ok=False)
        self.assertEqual(clean.tobytes(),revoked.tobytes())
        self.assertNotEqual(clean.tobytes(),unread.tobytes())
        self.assertNotEqual(unread.tobytes(),waiting.tobytes())
        # Pill at y=352 stays strictly inside width <= 176px (x in 145..321)
        clean_px,waiting_px=clean.load(),waiting.load()
        for y in range(326,378):
            for x in range(466):
                if x<144 or x>322:
                    self.assertEqual(waiting_px[x,y],clean_px[x,y])
        unsynced=render(font,now=datetime(1970,1,1,8,0))
        synced_1970_like=render(font,now=datetime(2026,1,1,8,0))
        self.assertNotEqual(unsynced.tobytes(),synced_1970_like.tobytes())

    def test_obsidian_aod_lit_pixel_budget_dot_and_polar_shift(self):
        fonts=[Path('C:/Windows/Fonts/msyh.ttc'),Path('/System/Library/Fonts/Supplemental/Arial.ttf')]
        font=next((p for p in fonts if p.exists()),None)
        if not font:self.skipTest('No test font')
        self.assertEqual(obsidian_shift(0),(4,0))
        self.assertEqual(obsidian_shift(15),(0,4))
        self.assertEqual(obsidian_shift(30),(-4,0))
        self.assertEqual(obsidian_shift(45),(0,-4))
        for dt in (
            datetime(2026,11,16,0,0),
            datetime(2026,11,16,8,8),
            datetime(2026,11,16,12,34),
            datetime(2026,11,16,20,8),
            datetime(2026,11,16,23,59),
            datetime(1970,1,1,0,0),
        ):
            quiet_img=render(font,now=dt,obsidian=True)
            dot_img=render_obsidian(font,now=dt,waiting_count=1,unread_count=2,gateway_ok=True)
            revoked_img=render_obsidian(font,now=dt,waiting_count=2,unread_count=4,gateway_ok=False)
            self.assertLess(lit_pixel_ratio(quiet_img),0.09)
            self.assertLess(lit_pixel_ratio(dot_img),0.09)
            self.assertEqual(quiet_img.tobytes(),revoked_img.tobytes())
            # Pure #000000 background at corners and horizon area
            qpx,dpx=quiet_img.load(),dot_img.load()
            self.assertEqual(qpx[10,10],(0,0,0))
            self.assertEqual(qpx[233,430],(0,0,0))
            dx,dy=obsidian_shift(dt.minute if dt.year>=2025 else 0)
            self.assertEqual(qpx[233+dx,322+dy],(0,0,0))
            self.assertEqual(dpx[233+dx,322+dy],OBSIDIAN_COPPER_DOT)
        # Verify minute-to-minute burn-in shift moves rendered cluster
        m0=render(font,now=datetime(2026,11,16,10,0),waiting_count=1,obsidian=True)
        m30=render(font,now=datetime(2026,11,16,10,30),waiting_count=1,obsidian=True)
        self.assertEqual(m0.getpixel((233+4,322)),OBSIDIAN_COPPER_DOT)
        self.assertEqual(m30.getpixel((233-4,322)),OBSIDIAN_COPPER_DOT)

if __name__=='__main__':unittest.main()
