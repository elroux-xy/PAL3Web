"""Offline source checks, including a machine without installed game data."""
import json
import struct
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from pal3.assets import model_bundle, resource_packs
from pal3.game import spell_effects
from pal3.world import scene_npcs

import server


class PreviewTests(unittest.TestCase):
    def test_pose_flags_are_independent(self):
        raw = bytearray(340)
        struct.pack_into("<I", raw, 88, 3)
        raw[100:104] = b"POSE"
        for locked, loop in [(0, 1), (1, 0), (1, 1)]:
            struct.pack_into("<II", raw, 328, locked, loop)
            actor = scene_npcs.record(raw, 0, None, [])
            self.assertEqual(actor["initial"], "pose")
            self.assertEqual(actor["loopAction"], bool(loop))
            self.assertEqual(actor.get("noTurn", False), bool(locked))

    def test_delayed_sound_within_group(self):
        def task(number, delay, length):
            data = [0] * 20
            data[0], data[1], data[19] = number, delay, length
            return None, data

        late = task(5, 2, 1)
        on_time = task(5, 2, 3)
        cues = spell_effects.audio_cues
        self.assertEqual(list(cues([late, late, task(6, 4, 1)], 2)), [(2, "wd005")])
        self.assertEqual(list(cues([late, on_time, on_time], 3)), [(2, "wd005")] * 2)

    def test_local_only(self):
        self.assertEqual(server.HOST, "127.0.0.1")
        paths = {route.path for route in server.app.routes}
        self.assertEqual({path for path in paths if path.startswith("/api/arc/")},
                         {"/api/arc/layout/{room}"})
        self.assertEqual({p for p in paths if p.startswith("/api/hd-")},
                         {"/api/hd-catalog", "/api/hd-file/{path:path}", "/api/hd-install"})
        self.assertTrue(any(m.cls.__name__ == "TrustedHostMiddleware" for m in server.app.user_middleware))

    def test_static_inputs(self):
        home = server.frontend_index().body.decode()
        self.assertIn("PAL3Web", home)
        self.assertNotIn("bluePreview", home)
        self.assertIn('id="resourceSettings"', home)
        self.assertIn('id="resourcePacks"', home)
        root = Path(server.ROOT, "frontend")
        for icon in json.loads((root / "app.webmanifest").read_text("utf8"))["icons"]:
            self.assertTrue((root / icon["src"].lstrip("/")).is_file())

    def test_guide(self):
        import pack
        guide = pack.packaged({"DEPLOY.md": (Path(server.ROOT) / "DEPLOY.md").read_bytes()})
        text = guide["游玩说明.txt"].decode("utf-8-sig")
        self.assertLess(text.index("全新部署"), text.index("导入高精度模型包"))
        self.assertLess(text.index("导入高精度模型包"), text.index("旧版更新"))
        self.assertIn("设置 → 高清资源包", text)
        self.assertIn("全部导出", text)
        self.assertNotIn("`", text)

    def test_missing_or_invalid_pack(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            self.assertEqual(resource_packs.scan(root)[:2], ([], {}))
            (root / "local").mkdir()
            self.assertEqual(resource_packs.scan(root)[:2], ([], {}))
            folder = root / "hd-characters"
            folder.mkdir()
            for raw in ("{", '{"game":"PAL3A"}', "null"):
                (folder / "manifest.json").write_text(raw)
                rows, files, _ = resource_packs.scan(root)
                self.assertTrue(rows[0]["invalid"])
                self.assertFalse(files)

    def test_only_declared_models(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            folder = root / "hd-characters"
            folder.mkdir()
            # Neither a renamed file nor an unrelated entry should be inspected.
            for name in ("other.glb", "changqing.glb", "xuejian.glb"):
                (folder / name).write_bytes(b"invalid")
            manifest = dict(game="PAL3", id=folder.name, version="1.0.0", formatVersion=1,
                            assets={"character/101": "other.glb", "character/102": "changqing.glb",
                                    "character/104": "../other.glb", "character/105": "missing.glb"})
            (folder / "manifest.json").write_text(json.dumps(manifest))
            rows, files, _ = resource_packs.scan(root)
            self.assertFalse(files)
            self.assertEqual(rows[0]["skipped"], 4)
            with patch.object(resource_packs, "inspect_asset",
                              return_value=("model/gltf-binary", [(1, 2), (3, 4)], "test")) as check:
                rows, files, _ = resource_packs.scan(root)
                check.assert_called_once()
                self.assertEqual(check.call_args.args[0], folder / "changqing.glb")
                route = "hd-file/hd-characters/character/102"
                self.assertEqual(rows[0]["assets"], {"character/102": route})
                self.assertEqual(set(files), {route, route + "/atlas", route + "/surface"})

    def test_outfit_versions(self):
        # Exercise manifest selection without distributing any model data.
        legacy = {("104", "casual"), ("105", "casual"), ("106", "casual")}
        red, blue = ("106", "swim"), ("105", "swim")
        self.assertEqual(model_bundle.V2, legacy)
        self.assertEqual(model_bundle.OUTFITS[red], "casual-characters/longkui-red-swim.glb")
        with TemporaryDirectory() as tmp, patch.object(model_bundle.versions, "stamp", return_value=()), \
                patch.object(model_bundle, "file_hash", return_value="0" * 64):
            root = Path(tmp)
            path = root / model_bundle.MANIFEST
            path.parent.mkdir()
            for version, keys in ((2, legacy), (3, {red}), (3, {blue}), (3, legacy | {red, blue})):
                with self.subTest(version=version, keys=keys):
                    data = dict(id="hd-characters", game="PAL3", formatVersion=1, bundleVersion=version,
                                version=f"{version}.0.0", assets=model_bundle.ASSETS,
                                sha256=dict.fromkeys(model_bundle.members(keys), "0" * 64))
                    if version == 3:
                        data["outfits"] = model_bundle.outfit_manifest(keys)
                    path.write_text(json.dumps(data))
                    self.assertEqual(model_bundle.read_manifest(root)[1], keys)
            data["outfits"]["106"]["swim"] = model_bundle.OUTFITS[blue]
            path.write_text(json.dumps(data))
            with self.assertRaises(ValueError):
                model_bundle.read_manifest(root)

    def test_models_are_optional(self):
        with patch.object(server, "HD_FILES", {}):
            with self.assertRaises(server.HTTPException) as error:
                server.hd_file("hd-characters/manifest.json")
            self.assertEqual(error.exception.status_code, 404)


@unittest.skipIf(server.BASE is None, "Requires local PAL3")
class GraphicsTests(unittest.TestCase):
    def test_battle_water(self):
        from pal3.game.combat import water_animation

        pack = server.named_pack("basedata")
        for code, first, count in (("z04", 30, 19), ("z04a", 30, 30), ("z05", 1, 30),
                                   ("z07", 30, 30), ("z21", 1, 30), ("z34", 1, 30),
                                   ("z41", 1, 30)):
            with self.subTest(code=code):
                directory = f"cbscene/{code}"
                path = f"{directory}/w00{first:02}.dds"
                water = water_animation(pack, directory, {path: 3})
                self.assertEqual(len(water["frames"]), count)
                self.assertEqual(water["frames"][water["first"]], pack.ids[path])
                self.assertEqual(water["reverse"], code == "z04")
                self.assertEqual((water["interval"], water["slot"]), (50, 3))
        self.assertIsNone(water_animation(pack, "cbscene/z28", {"cbscene/z28/shui.dds": 0}))

    def test_field_emitters(self):
        from pal3.game.spell_effects import particle

        for filename, space in (("slht", 0), ("poisonfog", 1)):
            layer, = particle(server.named_pack("basedata"), f"effect/gbparticle/{filename}.par")
            self.assertEqual(layer["space"], space)

    def test_forest_geometry(self):
        from pal3.assets import pol
        from pal3.world.forest import ground

        archive = server.named_pack("m10")
        for room, expected in zip("12345", (100, 77, 30, 0, 68)):
            moved = set()

            def place(name, texture, faces, points):
                adjusted = ground(room, name, texture, faces, points)
                if adjusted is not points:
                    self.assertNotIn(len(points), (135, 136))
                    moved.add(name)
                return adjusted

            pol.parse(archive.read(f"{room}/{room}.pol"), lighting=True, place=place)
            self.assertEqual(len(moved), expected)
