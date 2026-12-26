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

    def test_runtime_install_is_atomic(self):
        import pack
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            deps = root / "dependencies"
            source = {"windows.lock.json": b"{}"}
            with patch.object(pack, "windows", side_effect=ValueError("download failed")):
                with self.assertRaises(ValueError):
                    pack.install_runtime(root, source, deps)
            self.assertFalse((root / "runtime").exists())
            payload = {"runtime/python.exe": b"sample", "unrelated": b"ignore"}
            with patch.object(pack, "windows", return_value=payload):
                pack.install_runtime(root, source, deps)
                self.assertEqual((root / "runtime/python.exe").read_bytes(), b"sample")
                self.assertFalse((root / "unrelated").exists())
                with self.assertRaises(ValueError):
                    pack.install_runtime(root, source, deps)

    def test_reject_bad_cache(self):
        import pack
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "python.zip").write_bytes(b"bad")
            with self.assertRaisesRegex(ValueError, "checksum"):
                pack.dependency(root, "python.zip", {"sha256": "0" * 64}, True)
