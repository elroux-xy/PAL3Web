"""Phase 13 reads the installed game in place. No binary fixtures required."""
import struct
import unittest

from pal3.game import game_data
import server


class ValidationTests(unittest.TestCase):
    def test_invalid_database(self):
        for raw in (b"", bytes(160), bytes(128) + struct.pack("<8I", 160, 5, 4420, 0, 4420, 1, 5220, 0)):
            with self.assertRaises(ValueError):
                game_data.database(raw)


@unittest.skipIf(server.BASE is None, "Requires PAL3")
class GameTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.game = server.game_catalog()

    def test_native_escape_and_defeat(self):
        chances={m["id"]:m["escapePercent"] for m in self.game["monsters"] if m["escapePercent"]}
        self.assertEqual(len(chances),12)
        self.assertEqual(chances[7302],20)
        self.assertEqual(chances[7394],30)
        self.assertNotIn(7301,chances)
        catalog=server.combat_catalog()
        for role in self.game["heroes"]:
            self.assertIn("z17",catalog["actions"][str(role["id"])])
        self.assertEqual(catalog["hud"]["gameover"],server.named_pack("basedata").ids["ui/gameover/di.tga"])

    def test_atlas(self):
        sprites = self.game["sprites"]
        self.assertEqual(len(sprites), 649)
        self.assertEqual(sprites["ui/menu/ditu"][3:5], (800, 600))
        self.assertFalse(sprites["ui/menu/ditu"][-1])
        self.assertTrue(sprites["ui/gamemainui/state/portrait0"][-1])
        self.assertEqual(len({rect[0] for rect in sprites.values()}), 11)

    def test_party(self):
        self.assertEqual([h["name"] for h in self.game["heroes"]], ["景天","雪见","龙葵","紫萱","长卿"])
        self.assertEqual(self.game["heroes"][0]["stats"], [80,8,25,26,14,3,2,3,3,6,1,2])
        self.assertEqual(len(self.game["skills"]), 187)
        wind = next(s for s in self.game["skills"] if s["id"] == 301)
        self.assertEqual((wind["name"], wind["shen"]), ("风咒", 4))

    def test_formation_actions(self):
        pack = server.named_pack("basedata")
        for hero, model in zip(self.game["heroes"], [101, 104, 105, 107, 102], strict=True):
            self.assertEqual(hero["mesh"], pack.ids[f"role/{model}/c01.mv3"])
            self.assertEqual(hero["signature"], pack.ids[f"role/{model}/j01.mv3"])
        self.assertEqual(self.game["heroes"][2]["id"], 106)

    def test_sword_tables(self):
        skills = {s["id"]: s for s in self.game["skills"] if 2201 <= s["id"] <= 2224}
        self.assertEqual(len({tuple(s["elements"]) for s in skills.values()}), 24)
        self.assertEqual(skills[2224]["name"], "残影剑")
        self.assertEqual(skills[2223]["name"], "天地元灵斩")
        self.assertEqual(self.game["items"][82007]["ancient"], 45)
        self.assertEqual(self.game["items"][6603]["ancient"], 0)

    def test_field_magic(self):
        spells = {s["id"]: s for s in self.game["skills"]}
        self.assertFalse(spells[301]["field"])
        self.assertTrue(spells[302]["field"])
        self.assertEqual((spells[302]["shen"], spells[302]["hp"], spells[302]["target"]), (6, 40, 1))
        self.assertTrue(spells[318]["revive"])
        self.assertEqual(spells[320]["target"], 2)
        self.assertTrue(spells[326]["percent"])

    def test_goods(self):
        items = self.game["items"]
        self.assertEqual(len(items), 408)
        self.assertEqual(items[6306]["name"], "海棠红紫砂壶")
        self.assertEqual(items[6306]["kind"], 6)
        self.assertEqual(items[6601]["roles"], [0])
        self.assertEqual(items[6601]["bonus"][3], 3)
        self.assertEqual(items[6201]["place"], 3)
        self.assertEqual(items[6204]["modes"][0], 1)
        self.assertEqual(items[6211]["removes"], [24])
        self.assertEqual(items[6420]["modes"][6], 3)
        self.assertEqual(items[6410]["special"], 8)

    def test_menu_models(self):
        self.assertTrue(all(item["mesh"] is not None for item in self.game["items"].values()))
        self.assertIsNotNone(self.game["items"][6201]["texture"])
        self.assertTrue(all(entry["mesh"] is not None for entry in self.game["monsters"]))
        self.assertEqual(len(self.game["monsters"]), 162)
        pack = server.named_pack("basedata")
        for m in self.game["monsters"]:
            self.assertEqual(m["mesh"], pack.ids[f"role/{m['model'].lower()}/z1.mv3"])
        self.assertEqual(len(self.game["combos"]), 10)
        thunder = next(m for m in self.game["monsters"] if m["id"] == 7361)
        self.assertEqual((thunder["name"], thunder["race"], thunder["experience"]), ("小雷公", 4, 410))
        self.assertEqual(thunder["skills"], [216, 217])
        self.assertEqual(self.game["combos"][0]["actors"], [101, 104])

    def test_menu_sounds(self):
        for name in game_data.SOUNDS:
            path = server.story_sound(name).path
            with open(path, "rb") as stream:
                self.assertEqual(stream.read(4), b"RIFF")
