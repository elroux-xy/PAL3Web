"""Offline source checks, including a machine without installed game data."""
import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from pal3.assets import resource_packs

import server


class PreviewTests(unittest.TestCase):
    def test_local_only(self):
        self.assertEqual(server.HOST, "127.0.0.1")
        paths = {route.path for route in server.app.routes}
        self.assertEqual({path for path in paths if path.startswith("/api/arc/")},
                         {"/api/arc/layout/{room}"})
        self.assertEqual({p for p in paths if p.startswith("/api/hd-")},
                         {"/api/hd-catalog", "/api/hd-file/{path:path}"})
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

    def test_models_are_optional(self):
        with patch.object(server, "HD_FILES", {}):
            with self.assertRaises(server.HTTPException) as error:
                server.hd_file("hd-characters/manifest.json")
            self.assertEqual(error.exception.status_code, 404)
