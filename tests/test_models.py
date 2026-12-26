"""First-frame geometry and image checks against the locally installed game."""
from base64 import b64decode
from collections import Counter
from struct import unpack_from
from io import BytesIO
import os
import unittest

from PIL import Image

from pal3.assets import cpk, mv3
import server
from pal3.assets import textures


def check_geometry(test, model):
    faces = 0
    for part in model["groups"]:
        count = len(part["xyz"]) // 3
        test.assertEqual(len(part["uv"]), count * 2)
        test.assertLess(max(part["indices"]), count)
        test.assertLess(part["material"], len(model["materials"]))
        faces += len(part["indices"]) // 3
    test.assertEqual(faces, model["faces"])


class FormatTests(unittest.TestCase):
    def test_invalid_headers(self):
        for block in [b"", b"bad!" * 7, mv3.HEADER.pack(b"MV3\0", 101, 0, 1, 1, 1, 0)]:
            with self.assertRaises(ValueError):
                mv3.parse(block)


@unittest.skipIf(server.BASE is None, "Requires local basedata.cpk")
class ModelTests(unittest.TestCase):
    def test_jingtian(self):
        idx = next(m["id"] for m in server.models()["items"] if m["path"].lower()=="role/101/c01.mv3")
        obj = server.model(server.BASE, idx)
        check_geometry(self, obj)
        self.assertEqual((obj["vertices"], obj["faces"], obj["frames"]), (688, 1403, 20))
        self.assertEqual(len(obj["groups"][0]["xyz"]) // 3, 1549)
        mat = obj["materials"][0]
        self.assertEqual(mat["path"].lower(), "role/101/101.tga")
        with Image.open(BytesIO(server.texture(server.BASE, mat["id"]).body)) as img:
            self.assertEqual((img.format, img.size), ("WEBP", (256, 256)))
            entry = server.get_entry(server.BASE, mat["id"])
            with textures.decode(server.read_data(server.BASE, entry)) as original:
                self.assertEqual(img.convert("RGBA").tobytes(), original.tobytes())
        raw = server.read_data(server.BASE, server.get_entry(server.BASE, idx))
        with self.assertRaises(ValueError):
            mv3.parse(raw[:-1])

    def test_animation_timing(self):
        files = {m["path"].lower(): m["id"] for m in server.models()["items"]}
        for code, frames, duration in [("c01",20,8161), ("c02",9,4641), ("c03",8,2881), ("z01",30,4801)]:
            item = files[f"role/101/{code}.mv3"]
            obj = server.model(server.BASE, item, animation=True)
            self.assertEqual(obj["ticksPerSecond"], 4800)
            self.assertEqual((obj["frames"],obj["durationTicks"]), (frames,duration))
            track = obj["tracks"][0]
            self.assertEqual(track["ticks"][-1], duration-1)
            raw = b64decode(track["samples"])
            stride = 4 + track["count"]*8
            mid = stride*(frames//2)
            self.assertNotEqual(raw[4:stride], raw[mid+4:mid+stride])

    def test_all_tracks(self):
        items = server.models()["items"]
        count = 0
        for item in items:
            obj = server.model(server.BASE, item["id"], animation=True)
            check_geometry(self, obj)
            for track in obj["tracks"]:
                ticks = track["ticks"]
                self.assertEqual(ticks, sorted(set(ticks)))
                samples = b64decode(track["samples"], validate=True)
                stride = 4 + track["count"]*8
                self.assertEqual(len(samples), stride*len(ticks))
                self.assertEqual([unpack_from("<I",samples,i*stride)[0] for i in range(len(ticks))], ticks)
            for group in obj["groups"]:
                track = obj["tracks"][group["track"]]
                self.assertEqual(len(group["source"])*3, len(group["xyz"]))
                self.assertLess(max(group["source"]), track["count"])
                # A UV split must still track the same original position.
                raw = b64decode(track["samples"])
                xyz = [v for i in group["source"] for v in unpack_from("<hhh",raw,4+8*i)]
                self.assertEqual(xyz,group["xyz"])
            if item["path"].lower().startswith("role/101/"):
                count += 1
            for mat in obj["materials"]:
                if mat["name"]:
                    self.assertIsNotNone(mat["id"], (item, mat))
        print(len(items), "MV3 files,", count, "in ROLE/101")

    def test_textures(self):
        counts = Counter()
        for pack in server.PACKS if os.getenv("PAL3_FULL_TEST") else [server.PACKS[server.BASE]]:
            for entry in cpk.index(pack):
                ext = entry.path.lower()[-4:]
                if ext in textures.EXTENSIONS:
                    with textures.decode(cpk.read(pack, entry)) as image:
                        self.assertEqual(image.mode, "RGBA")
                        if not counts[ext]:
                            with Image.open(BytesIO(textures.webp(image))) as decoded:
                                self.assertEqual(decoded.format, "WEBP")
                                self.assertEqual(decoded.convert("RGBA").tobytes(), image.tobytes())
                        counts[ext] += 1
        self.assertTrue(all(counts[ext] for ext in textures.EXTENSIONS))
        print(counts, "textures")
