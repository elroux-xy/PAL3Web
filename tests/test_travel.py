"""Cross-check local world map and camp resources against native scripts and NAV."""
import unittest

from pal3.world import scenes
import server


@unittest.skipIf(server.BASE is None, "Requires PAL3")
class TravelTests(unittest.TestCase):
    def test_native_destinations(self):
        data = server.game_catalog()["flight"]
        self.assertEqual(len(data["tiles"]), 24)
        self.assertEqual(len(data["regions"]), 38)
        catalog = {(s["city"], s["code"]): s for s in server.scene_catalog()}
        arrivals = 0
        for i, region in enumerate(data["regions"]):
            level = 0
            for _, op, args in region["script"]["ops"]:
                if op == 63:
                    info = catalog[tuple(a.upper() for a in args)]
                    self.assertEqual(region["city"], info["city"])
                    pack = server.named_pack(info["city"].lower())
                    layers = scenes.navigation(pack.read(info["nav"]), True)
                elif op == 203:
                    level = args[1]
                elif op == 21:
                    _, x, z = args
                    layer = layers[level]
                    self.assertTrue(0 <= x < layer["w"] and 0 <= z < layer["h"])
                    self.assertNotEqual(layer["heights"][z*layer["w"]+x], -99999, i)
                    arrivals += 1
        self.assertEqual(arrivals, 37)  # two ships have no arrival, Shu has two

    def test_story_map_events(self):
        events = server.game_catalog()["flight"]["events"]
        self.assertEqual([e["stage"] for e in events], [
            111000, 120100, 120400, 120700, 121100, 130200,
            130400, 131100, 140200, 140600, 150900])
        self.assertEqual(events[0]["commands"][0], [138, [1]])
        modes = {a[0]: a[1] for op, a in events[0]["commands"] if op == 125}
        self.assertEqual(sum(mode == 2 for mode in modes.values()), 22)
        self.assertEqual({i for i, mode in modes.items() if mode == 1}, {6, 7, 21, 26, 27})
        self.assertEqual([e["commands"] for e in events[1:]], [
            [[125, [i, mode]]] for i, mode in [(10, 2), (13, 1), (25, 1), (15, 1), (35, 2),
                                               (4, 2), (1, 2), (14, 2), (16, 2), (33, 2)]])
        self.assertTrue(all("test" not in region for region in server.game_catalog()["flight"]["regions"]))

    def test_encamp_stage(self):
        camp = server.game_catalog()["camp"]
        self.assertEqual(len(camp["actions"]), 5)
        self.assertEqual(len(camp["flags"]), 4)
        self.assertEqual(len(camp["fire"]), 16)
        stage, webp = server.camp_stage()
        self.assertEqual(stage["atlas"]["count"], 38)
        self.assertFalse(stage["atlas"]["missing"])
        self.assertEqual(webp[8:12], b"WEBP")
        self.assertTrue(all(group["material"] >= 0 for group in stage["groups"]))
