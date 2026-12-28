"""Build PAL3Web source distributions or install the pinned Windows runtime locally."""
import argparse
import gzip
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import re
import stat
import tarfile
import tempfile
from urllib.request import urlopen
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parent
VERSION = "v0.1.6"
WIN = f"PAL3Web-{VERSION}-Windows-x64.zip"
LINUX = f"PAL3Web-{VERSION}-Linux-Docker.tar.gz"
LIST = "SOURCES.sha256"


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def include(files, name, data):
    require(all(re.fullmatch(r"[a-zA-Z0-9_.+-]+", part) and part not in (".", "..", ".git")
                and not part.endswith(".") for part in name.split("/")), "unsafe member")
    require(name.lower() not in {key.lower() for key in files}, "duplicate member")
    files[name] = data


def sources(root):
    files = {}
    manifest = (root / LIST).read_bytes()
    for row in manifest.decode("ascii").splitlines():
        pin, name = row.split("  ")
        include(files, name, b"")
        path = root / name
        require(path.resolve() == path and path.is_file() and path.stat().st_nlink == 1,
                "invalid source path")
        files[name] = path.read_bytes()
        require(sha256(files[name]).hexdigest() == pin, "source changed")
    include(files, LIST, manifest)
    return files


def dependency(folder, name, spec, download):
    require(Path(name).name == name and name.endswith((".whl", ".zip")), "invalid dependency")
    path = folder / name
    if not path.exists() and download:
        print("Downloading", name, flush=True)
        url = spec["url"]
        require(url.startswith(("https://www.python.org/ftp/python/3.14.11/",
                                "https://files.pythonhosted.org/packages/")), "invalid source")
        with urlopen(url, timeout=90) as reply:
            data = reply.read(80 * 1024 * 1024)
        require(sha256(data).hexdigest() == spec["sha256"], "download checksum mismatch")
        with tempfile.TemporaryDirectory(dir=folder) as temp:
            pending = Path(temp) / name
            pending.write_bytes(data)
            pending.replace(path)
    require(path.is_file() and not path.is_symlink(), "missing download, see DEPLOY.md")
    data = path.read_bytes()
    require(sha256(data).hexdigest() == spec["sha256"], "dependency checksum mismatch")
    return data


def windows(source, folder, download=False):
    files = source.copy()
    lock = json.loads(source["windows.lock.json"])
    packages = {"python.zip": lock["python"], **lock["wheels"]}
    for name, spec in packages.items():
        data = dependency(folder, name, spec, download)
        embedded = name == "python.zip"
        prefix = "runtime/" if embedded else "runtime/packages/"
        with ZipFile(BytesIO(data)) as archive:
            for info in archive.infolist():
                member = info.filename
                require(not stat.S_ISLNK(info.external_attr >> 16), "link in dependency")
                if info.is_dir() or ".data/data/share/man/" in member:
                    continue
                require(".data/" not in member, "unsupported wheel layout")
                if not embedded and member.endswith(".exe"):
                    require(name == lock["ffmpeg"]["wheel"] and member == lock["ffmpeg"]["member"],
                            "unexpected executable in wheel")
                    continue
                payload = archive.read(info)
                if member == "python314._pth":
                    payload = b"python314.zip\r\n.\r\npackages\r\n..\r\n"
                include(files, prefix + member, payload)
    require({"runtime/python.exe", "runtime/python314._pth", "runtime/python314.zip",
             "runtime/LICENSE.txt"} <= files.keys(), "incomplete runtime")
    return files


def packaged(files):
    # Both platforms get the same readable copy, derived from the pinned guide.
    guide = files["DEPLOY.md"].decode("utf-8")
    guide = re.sub(r"^#{1,3} |^```(?:sh)?\n", "", guide, flags=re.MULTILINE)
    guide = re.sub(r"\[([^]]+)\]\(([^)]+)\)", r"\1（\2）", guide)
    guide = guide.replace("**", "").replace("`", "").replace("\n", "\r\n")
    return {**files, "游玩说明.txt": guide.encode("utf-8-sig")}


def write_windows(path, files):
    with ZipFile(path, "x") as archive:
        for name, data in sorted(packaged(files).items()):
            info = ZipInfo("PAL3Web/" + name, (2026, 1, 1, 0, 0, 0))
            info.create_system = 0
            info.external_attr = 32
            archive.writestr(info, data, ZIP_DEFLATED, compresslevel=6)


def write_linux(path, files):
    with path.open("xb") as target, gzip.GzipFile(filename="", mode="wb", fileobj=target, mtime=0) as gz:
        with tarfile.open(fileobj=gz, mode="w", format=tarfile.USTAR_FORMAT) as archive:
            for name, data in sorted(packaged(files).items()):
                info = tarfile.TarInfo("PAL3Web/" + name)
                info.size = len(data)
                info.mode = 0o755 if name == "start.sh" else 0o644
                archive.addfile(info, BytesIO(data))


def verify_archives(out, source, win):
    source, win = packaged(source), packaged(win)
    with ZipFile(out / WIN) as archive:
        require(archive.namelist() == ["PAL3Web/" + k for k in sorted(win)], "unexpected ZIP members")
        for info in archive.infolist():
            data = win[info.filename.removeprefix("PAL3Web/")]
            require(info.external_attr == 32 and info.file_size == len(data)
                    and archive.read(info) == data, "ZIP content mismatch")
    with tarfile.open(out / LINUX, "r:gz") as archive:
        require(archive.getnames() == ["PAL3Web/" + k for k in sorted(source)], "unexpected TAR members")
        for info in archive:
            name = info.name.removeprefix("PAL3Web/")
            require(info.isfile() and info.size == len(source[name])
                    and info.mode == (0o755 if name == "start.sh" else 0o644)
                    and archive.extractfile(info).read() == source[name], "TAR content mismatch")


def sums(out):
    return "".join(f"{sha256((out / name).read_bytes()).hexdigest()}  {name}\n" for name in (WIN, LINUX))


def install_runtime(root, source, folder):
    """Populate a new installation atomically. Never package the result for redistribution."""
    runtime = root / "runtime"
    require(not runtime.exists(), "runtime already exists, extract into an empty directory")
    folder.mkdir(exist_ok=True)
    # Only the pinned interpreter and packages belong under runtime/.
    files = windows({"windows.lock.json": source["windows.lock.json"]}, folder, download=True)
    with tempfile.TemporaryDirectory(dir=root) as work:
        for name, data in files.items():
            if name.startswith("runtime/"):
                path = Path(work) / name
                path.parent.mkdir(parents=True, exist_ok=True)
                with path.open("xb") as stream:
                    stream.write(data)
        (Path(work) / "runtime").rename(runtime)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    task = parser.add_mutually_exclusive_group(required=True)
    task.add_argument("--out", type=Path, help="new output directory for the two source packages")
    task.add_argument("--install-runtime", action="store_true", help="prepare this Windows installation")
    parser.add_argument("--deps", type=Path, help="include runtime for private local testing ONLY")
    parser.add_argument("--download", action="store_true", help="download missing pinned dependencies")
    args = parser.parse_args()
    source = sources(ROOT)
    if args.install_runtime:
        install_runtime(ROOT, source, ROOT / "dependencies")
        return
    out = args.out.resolve()
    require(not out.is_relative_to(ROOT) and not out.exists(), "use a new separate output directory")
    win = source
    if args.deps:
        deps = args.deps.resolve()
        require(not deps.is_relative_to(ROOT), "use a separate dependency folder")
        deps.mkdir(mode=0o700, parents=True, exist_ok=True)
        win = windows(source, deps, args.download)
    elif args.download:
        parser.error("--download requires --deps")
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as work:
        result = Path(work) / "verified"
        result.mkdir(mode=0o700)
        write_windows(result / WIN, win)
        write_linux(result / LINUX, source)
        verify_archives(result, source, win)
        (result / "SHA256SUMS.txt").write_bytes(sums(result).encode("ascii"))
        result.rename(out)
    print("Local test build only. Do not redistribute." if args.deps else "Source packages verified.")


if __name__ == "__main__":
    main()
