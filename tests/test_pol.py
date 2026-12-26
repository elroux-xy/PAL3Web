"""Exercise every installed PAL3 weapon and the two families of POL files."""
from array import array
from base64 import b64decode
from collections import Counter
from math import isfinite
import unittest

from fastapi import HTTPException

from pal3.assets import pol
import server


@unittest.skipIf(server.BASE is None, "Requires PAL3")
class PolTests(unittest.TestCase):
    def test_variants(self):
        weapons = server.models()["swords"]
        self.assertEqual(len(weapons), 67)
        owners = Counter()
        for item in weapons:
            owners.update(item["actors"])
            result = server.sword(item["key"])
            self.assertEqual(result["name"], item["name"])
            path = result["map"]["path"].lower().replace(" .", ".")
            self.assertTrue(path.endswith("/" + item["texture"].lower()))
            mesh = result["mesh"]
            if not item["code"].startswith(("JT", "WLA", "WLB", "WLC")):
                self.assertGreaterEqual(len(mesh["tags"]), 2)
            if item["code"] in ("WLD", "WLE", "WLF"):
                other = server.sword(item["key"], True)
                self.assertTrue(other["path"].lower().endswith(" z02.pol"))
                self.assertNotEqual(other["mesh"]["xyz"], mesh["xyz"])
        self.assertEqual(owners, {"101":3, "102":9, "104":20, "105":19, "106":19, "107":16})
        with self.assertRaises(HTTPException):
            server.sword("../")

    def test_weapon_attacks(self):
        expected = {
            "WCC": "z01", "WCD": "z01", "WCA": "z02", "WCB": "z02",
            "WLA": "z01", "WLB": "z01", "WLC": "z01", "WLD": "z02", "WLE": "z02", "WLF": "z02",
            "WZA": "z01", "WZB": "z01", "WZC": "z01", "WZD": "z02", "WZE": "z02", "WZF": "z02",
        }
        for item in server.models()["swords"]:
            self.assertEqual(item["attack"], expected.get(item["code"], "z01"), item["name"])
        # World Y component of local -Z after conjugating the socket rotation.
        idx = server.base_catalog()[0]["role/106/z02.mv3"]
        frames = server.model(server.BASE, idx, animation=True)["sockets"]["tag_weapon1"]
        heights = [-2*(y*z+x*w) for *_, x, y, z, w in frames]
        self.assertGreater(min(heights[0], heights[-1]), .99)
        self.assertTrue(all(abs(h)<.1 for h in heights[8:11]))

    def test_all_pol(self):
        versions = Counter()
        missing = 0
        for item in server.pol_catalog():
            data = server.pol_model(item["pack"], item["id"])
            versions[data["format"], data["version"]] += 1
            missing += any(m["id"] is None for m in data["materials"])
            faces = 0
            for group in data["groups"]:
                xyz, uv, indices = (array(kind, b64decode(group[field], validate=True))
                                    for field, kind in (("xyz","f"), ("uv","f"), ("indices","I")))
                self.assertTrue(all(map(isfinite, xyz)) and all(map(isfinite, uv)))
                self.assertEqual(len(xyz)*2, len(uv)*3)
                if "color" in group:
                    rgba = b64decode(group["color"], validate=True)
                    self.assertEqual(len(rgba), len(xyz)//3*4)
                    if not group["blend"]:
                        self.assertEqual(min(rgba[3::4]), 255)
                self.assertLess(max(indices), len(xyz)//3)
                self.assertLess(group["material"], len(data["materials"]))
                self.assertEqual(len(indices)%3, 0)
                faces += len(indices)//3
            self.assertGreater(faces, 0)
            self.assertEqual(faces, data["faces"])
        self.assertEqual(versions, {("POLY",100):774, ("POLY",200):221, ("R6HS",200):4,
                                    ("R6HS",300):2, ("R6HS",301):1})
        self.assertLessEqual(missing, 31)
        print(versions, missing, "models with a missing or unnamed material")

    def test_tint_and_corridor(self):
        mesh = pol.parse(server.named_pack("m22").read("3/_a.pol"))
        group = next(g for g in mesh["groups"] if "color" in g)
        self.assertEqual(list(group["color"][:4]), [147,158,160,255])
        raw = server.named_pack("m25").read("2/2.pol")
        old, new = pol.parse(raw), pol.parse(raw, align_roof=True)
        moved = 0
        for a,b in zip(old["groups"],new["groups"],strict=True):
            self.assertEqual(a["uv"], b["uv"])
            self.assertEqual(a["indices"], b["indices"])
            for i,(before,after) in enumerate(zip(a["xyz"],b["xyz"],strict=True)):
                if before == after:
                    continue
                self.assertEqual(i%3, 2)
                self.assertAlmostEqual(before, 299.477, places=2)
                self.assertAlmostEqual(after, 366.752, places=2)
                moved += 1
        self.assertGreater(moved, 0)

    def test_bounds(self):
        for path in ("object/jg13b.pol", "weapon/wca/wca.pol"):
            entry = server.get_entry(server.BASE, server.base_catalog()[0][path])
            raw = server.read_data(server.BASE, entry)
            for bad in (raw[:16], raw[:-1], b"xxxx"+raw[4:], raw[:8]+b"\xff"*4+raw[12:]):
                with self.assertRaises(ValueError):
                    pol.parse(bad)
        with self.assertRaises(HTTPException):
            server.pol_model(server.BASE, server.models()["items"][0]["id"])
