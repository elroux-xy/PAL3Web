"""Offline source checks, including a machine without installed game data."""
import json
import unittest
from pathlib import Path

import server


class PreviewTests(unittest.TestCase):
    def test_local_only(self):
        self.assertEqual(server.HOST, "127.0.0.1")
        paths = {route.path for route in server.app.routes}
        self.assertEqual({path for path in paths if path.startswith("/api/arc/")},
                         {"/api/arc/layout/{room}"})
        self.assertFalse(any(path.startswith("/api/hd-") for path in paths))
        self.assertTrue(any(m.cls.__name__ == "TrustedHostMiddleware" for m in server.app.user_middleware))

    def test_static_inputs(self):
        home = server.frontend_index().body.decode()
        self.assertIn("PAL3Web", home)
        self.assertNotIn("bluePreview", home)
        self.assertNotIn("resourceSettings", home)
        root = Path(server.ROOT, "frontend")
        for icon in json.loads((root / "app.webmanifest").read_text("utf8"))["icons"]:
            self.assertTrue((root / icon["src"].lstrip("/")).is_file())
