"""Regressions for the installed PAL3 character table, weapons and socket tracks."""
import base64
from collections import Counter
import math
import struct
import unittest

from pal3.game import equipment
import server


@unittest.skipIf(server.BASE is None, "Requires basedata.cpk")
class EquipmentTests(unittest.TestCase):
    def test_names(self):
        catalog = server.models()
        folders = {item["path"].split("/")[-2].upper() for item in catalog["items"]}
        self.assertFalse(folders - catalog["names"].keys() - catalog["hints"].keys())
        self.assertEqual(catalog["names"]["101"], "景天")
        self.assertEqual(catalog["names"]["103"], "重楼")
        self.assertEqual(catalog["names"]["B38"], "重楼")
        self.assertEqual(catalog["names"]["301"], "千杯不醉")
        self.assertIn("何必平", catalog["hints"]["222"])
        print(len(folders), "directories,", len(folders & catalog["hints"].keys()), "scene hints")

    def test_pol(self):
        for code, name, vertices, faces in [
            ("JT11", "木剑", 91, 82), ("JT12", "镇妖剑", 128, 116), ("JT13", "魔剑", 145, 224)
        ]:
            item = server.sword(code)
            mesh = item["mesh"]
            self.assertEqual(item["name"], name)
            self.assertEqual(item["map"]["path"].lower(), f"weapon/{code}/{code}1.dds".lower())
            self.assertEqual(len(mesh["xyz"]), vertices * 3)
            self.assertEqual(len(mesh["uv"]), vertices * 2)
            self.assertEqual(len(mesh["indices"]), faces * 3)
            self.assertLess(max(mesh["indices"]), vertices)
            self.assertEqual(mesh["material"].lower(), code.lower()+"1.tga")
        self.assertEqual(server.sword("JT13")["number"], 6603)
        paths, _, _ = server.base_catalog()
        entry = server.get_entry(server.BASE, paths["weapon/jt13/jt13.pol"])
        raw = server.read_data(server.BASE, entry)
        for invalid in (raw[:-1], raw[:-2]+b"\xff\xff", b"xxxx"+raw[4:]):
            with self.assertRaises(ValueError):
                equipment.parse_sword(invalid)

    def test_jingtian_sockets(self):
        results = Counter()
        for item in server.models()["items"]:
            if not item["path"].lower().startswith("role/101/"):
                continue
            obj = server.model(server.BASE, item["id"], animation=True)
            sockets = obj["sockets"]
            results[tuple(sockets)] += 1
            if not sockets:
                continue
            frames = next(iter(sockets.values()))
            track = obj["tracks"][0]
            self.assertEqual([frame[0] for frame in frames], track["ticks"])
            raw = base64.b64decode(track["samples"])
            stride = 4 + track["count"]*8
            for j, frame in enumerate(frames):
                self.assertAlmostEqual(math.hypot(*frame[4:]), 1, places=4)
                if item["path"].lower().endswith(("z04.mv3", "z01.mv3", "z06.mv3", "z141.mv3")):
                    # Cross-check grip position against the actual body at each key.
                    grip = [v*63.5 for v in frame[1:4]]
                    coords = struct.iter_unpack("<hhh2x", raw[j*stride+4:(j+1)*stride])
                    self.assertLess(min(math.dist(grip,p) for p in coords), 2*63.5)
        self.assertEqual(results, {("tag_weapon1",):51, ("tag_weapon2",):2, ():39})
        print(results)
