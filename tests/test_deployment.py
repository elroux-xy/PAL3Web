"""Public launcher checks. No game, Docker or Windows installation is required."""
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from deployment import endpoint, validate_game


class DeploymentTests(unittest.TestCase):
    def test_local_default(self):
        with patch.dict(os.environ, {"PAL3_HOST": "0.0.0.0"}, clear=True):
            self.assertEqual(endpoint(), ("127.0.0.1", 8313, ["localhost", "127.0.0.1"]))

    def test_lan_opt_in(self):
        with patch.dict(os.environ, {"PAL3_LAN_HOSTS": "play.example.test, 203.0.113.5",
                                     "PAL3_PORT": "18765"}, clear=True):
            self.assertEqual(endpoint(), ("0.0.0.0", 18765, ["localhost", "127.0.0.1",
                                                           "play.example.test", "203.0.113.5"]))

    def test_bad_hosts_and_ports(self):
        for name in ("*", "*.example.test", "play.example:11", "0.0.0.0", "300.1.2.3", "bad/name", "a.,"):
            with patch.dict(os.environ, {"PAL3_LAN_HOSTS": name}, clear=True), self.assertRaises(ValueError):
                endpoint()
        for port in ("80", "65536", "port"):
            with patch.dict(os.environ, {"PAL3_PORT": port}, clear=True), self.assertRaises(ValueError):
                endpoint()

    def test_bad_game(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            with self.assertRaisesRegex(ValueError, "basedata"):
                validate_game(root)
            (root / "BaseData").mkdir()
            (root / "BaseData" / "BASEDATA.CPK").write_bytes(b"invalid")
            with self.assertRaisesRegex(ValueError, "文件头"):
                validate_game(root)
