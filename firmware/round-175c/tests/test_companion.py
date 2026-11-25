import importlib.util
from pathlib import Path
import struct
import tempfile
import time
import unittest
import uuid
import zlib

source = Path(__file__).resolve().parents[1] / "host" / "companion.py"
spec = importlib.util.spec_from_file_location("companion", source)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class CompanionTests(unittest.TestCase):
    def setUp(self):
        self.gateway = module.Gateway({"gateway": "https://example.test", "deviceId": "synthetic", "token": "synthetic"}, None)
        self.grant = str(uuid.uuid4())
        self.summary = {"version": 1, "nodeId": "synthetic-node", "grantId": self.grant, "grantRevision": 1, "expiresAt": int(time.time() * 1000) + 60000,
                        "cases": [{"caseId": str(uuid.uuid4()), "label": "逐项核对真实事项", "state": "active", "revision": 3}], "actions": [],
                        "disclosure": "owner_shared_summary", "handoff": {"kind": "trusted_device_required", "credentialsIncluded": False}}
        self.gateway.read = lambda path: {"version": 1, "grants": [{"grantId": self.grant, "expiresAt": self.summary["expiresAt"]}]} if path.endswith("catalog") else self.summary

    def test_readonly_exact_summary_and_expiry(self):
        self.assertEqual(self.gateway.pages()[0]["revision"], 3)
        self.summary["actions"] = ["dispatch"]
        with self.assertRaises(ValueError): self.gateway.pages()
        self.summary["actions"] = []
        self.summary["expiresAt"] = 1
        with self.assertRaises(ValueError): self.gateway.pages()

    def test_reject_insecure_origin(self):
        for origin in ["http://192.168.31.1", "https://token@example.test", "https://example.test/other"]:
            with self.assertRaises(ValueError): module.Gateway({"gateway": origin, "deviceId": "x", "token": "x"}, None)

    def test_frame_crc_and_geometry(self):
        image = module.Image.new("RGB", (466, 466), module.INK)
        frame = module.frame(image, 42, 7, 123456)
        header = struct.unpack("<4sBBHIHHIIQ", frame[:32])
        self.assertEqual(header, (b"OX2F", 2, 0, 0, 42, 466, 466, 434312, 7, 123456))
        self.assertEqual(struct.unpack("<I", frame[-4:])[0], zlib.crc32(frame[:-4]) & 0xffffffff)

    def test_full_label_pagination_and_render(self):
        font_path = Path("C:/Windows/Fonts/msyh.ttc")
        if not font_path.exists(): self.skipTest("Chinese font not installed on this test host")
        font = module.ImageFont.truetype(str(font_path), 34)
        label = "当前事项需要完整核对每一个真实步骤，不能把分页当成处理完成。" * 6
        pages = module.pages_for([{**self.summary["cases"][0], "label": label, "expiresAt": self.summary["expiresAt"]}], font)
        self.assertGreater(len(pages), 1)
        self.assertEqual("".join(line for page in pages for line in page["lines"]), label)
        paper_rgb = module.ImageColor.getrgb(module.PAPER)
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp)
            for index, page in enumerate(pages):
                image = module.render(font_path, page, index, len(pages))
                image.save(output / f"page-{index + 1}.png")
                pixels = image.load()
                for y in range(466):
                    for x in range(466):
                        if (x - 233) ** 2 + (y - 233) ** 2 > 230 ** 2 or y >= 400:
                            self.assertEqual(pixels[x, y], paper_rgb)


if __name__ == "__main__": unittest.main()
