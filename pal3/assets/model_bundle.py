"""The optional, server-wide PAL3 character bundle. No general archive extraction."""
import hashlib
import json
import os
from functools import lru_cache
from pathlib import Path
import re
import shutil
import stat
import struct
import tempfile
from zipfile import BadZipFile, ZipFile, ZIP_DEFLATED, ZIP_STORED
import zlib

from PIL import Image

from pal3.assets import resource_packs as packs, resource_versions as versions

LIMIT = 256 * 1024 * 1024
MANIFEST = "hd-characters/manifest.json"
MODELS = {role: f"hd-characters/{stem}.glb" for role, stem in packs.ROLES.items()}
ASSETS = {"character/"+role: Path(name).name for role, name in MODELS.items()}
# An outfit and the standard mesh for the same role have different vertex orders.
BASE_LAYOUT = {"101": (12915, 60288, 19), "102": (11840, 56640, 16), "104": (11128, 52800, 12),
               "105": (8141, 38928, 15), "106": (8167, 39072, 14), "107": (9600, 45936, 13)}
V2 = frozenset((role, "casual") for role in ("104", "105", "106"))
OUTFITS = {key: "casual-characters/"+packs.outfit_filename(*key) for key in packs.OUTFITS}


def outfit_manifest(keys):
    result = {}
    for role, style in sorted(keys):
        result.setdefault(role, {})[style] = OUTFITS[role, style]
    return result


def faces(keys):
    # Styles of the same role share the original facial UVs.
    return {(role, face): f"casual-characters/{role}-{face}.png" for role in sorted({r for r, _ in keys})
            for face in (("closed", "hurt") if role == "105" else ("closed",))}


def members(keys):
    return {*MODELS.values(), *(OUTFITS[key] for key in keys), *faces(keys).values()}


ERRORS = (*packs.ERRORS, BadZipFile, zlib.error, EOFError, RuntimeError)


@lru_cache(maxsize=64)
def file_hash(path, stamp):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def unique(pairs):
    obj = {}
    for key, value in pairs:
        packs.require(key not in obj)
        obj[key] = value
    return obj


def read_manifest(folder):
    path = folder / MANIFEST
    packs.require(path.stat().st_size <= 65536)
    data = json.loads(path.read_text("utf8"), object_pairs_hook=unique)
    version = data["bundleVersion"]
    packs.require(data["game"] == "PAL3" and data["id"] == "hd-characters" and
                  data["formatVersion"] == 1 and type(version) is int and version in (2, 3) and
                  re.fullmatch(r"[0-9]{1,5}[.][0-9]{1,5}[.][0-9]{1,5}", data["version"]) and
                  data["assets"] == ASSETS)
    if version == 2:
        packs.require("outfits" not in data)
        keys = V2
    else:
        # The manifest selects known adapters. It never supplies arbitrary paths.
        choices = data["outfits"]
        keys = frozenset((role, style) for role, styles in choices.items() for style in styles)
        packs.require(keys <= OUTFITS.keys() and choices == outfit_manifest(keys))
    expected = members(keys)
    packs.require(data["sha256"] == {name: file_hash(folder / name, versions.stamp(folder / name))
                                    for name in expected})
    return data, keys


def extract(stream, folder):
    # Bound the directory before ZipFile allocates entries. The portable format
    # has no comments, multipart disks, encryption, directory records or ZIP64.
    stream.seek(0, 2)
    size = stream.tell()
    packs.require(22 <= size <= LIMIT)
    stream.seek(-22, 2)
    sig, disk, start, n, total, length, offset, comment = struct.unpack("<4s4H2IH", stream.read(22))
    allowed = members(OUTFITS) | {MANIFEST}
    packs.require(sig == b"PK\x05\x06" and disk == start == comment == 0 and
                  len(MODELS)+1 <= n == total <= len(allowed) and length <= 16384 and offset+length == size-22)
    expected = {"resourcepacks/"+name: name for name in allowed}
    with ZipFile(stream) as archive:
        entries = archive.infolist()
        packs.require(len(entries) == total and sum(i.file_size for i in entries) <= LIMIT)
        for info in entries:
            packs.require(info.orig_filename == info.filename and info.filename in expected and
                          stat.S_IFMT(info.external_attr >> 16) in (0, stat.S_IFREG) and
                          info.compress_type in (ZIP_STORED, ZIP_DEFLATED) and not info.flag_bits & 1)
            name = expected.pop(info.filename)
            limit = 65536 if name == MANIFEST else (4 if name.endswith(".png") else 32) * 1024**2
            packs.require(0 < info.file_size <= limit)
            path = folder / name
            path.parent.mkdir(exist_ok=True)
            with archive.open(info) as src, path.open("xb") as dst:
                shutil.copyfileobj(src, dst, 256*1024)
                packs.require(dst.tell() == info.file_size)
    data, keys = read_manifest(folder)
    packs.require(allowed - set(expected.values()) == members(keys) | {MANIFEST})
    # Parse all models, textures and poses before the directory can be selected.
    inspect(folder, data, keys)


def inspect(folder, data, keys):
    files, tags, assets = {}, {}, {}
    size = 0
    for role, name in MODELS.items():
        path = folder / name
        stamp = versions.stamp(path)
        mime, spans, digest = packs.inspect_asset(path, stamp, role, BASE_LAYOUT[role])
        key = "character/"+role
        route = assets[key] = "hd-file/hd-characters/"+key
        for part, span in zip(("atlas", "surface"), spans):
            files[route+"/"+part] = packs.File(path, "image/png", stamp, span)
        files[route] = packs.File(path, mime, stamp)
        tags[route] = versions.tag("bundle-2", route, digest)
        size += stamp[2]
    for key in sorted(keys):
        path = folder / OUTFITS[key]
        stamp = versions.stamp(path)
        route = packs.outfit_route(*key)
        mime, _, digest = packs.inspect_asset(path, stamp, key[0], packs.OUTFITS[key])
        files[route] = packs.File(path, mime, stamp)
        tags[route] = versions.tag("bundle-2", route, digest)
        size += stamp[2]
    for (role, face), name in faces(keys).items():
        path = folder / name
        stamp = versions.stamp(path)
        route = f"hd-file/casual-characters/expression/{role}/{face}"
        tags[route] = versions.tag(route, expression(path, stamp))
        files[route] = packs.File(path, "image/png", stamp)
        size += stamp[2]
    row = dict(id="hd-characters", title="高清主角与外观", version=data["version"], assets=assets,
               builtin=True, installed=True, size=size, skipped=0)
    return row, files, tags


@lru_cache(maxsize=32)
def expression(path, stamp):
    with Image.open(path, formats=["PNG"]) as image:
        packs.require(image.size == (1024, 768) and not getattr(image, "is_animated", False))
        image.load()
    return versions.digest(path, stamp)


def active(root):
    marker = root / "current"
    if root.is_symlink() or not marker.is_file() or marker.is_symlink():
        return None
    name = marker.read_text("ascii")
    if re.fullmatch(r"bundle-[a-z0-9_]{8}", name) and not (root / name).is_symlink():
        return root / name
    return None


def overlay(folder, base):
    rows, files, tags = base
    if folder is None:
        return base
    try:
        row, added, revisions = inspect(folder, *read_manifest(folder))
    except ERRORS:
        # A damaged upload must never take the game or the manual packs down.
        return base
    rows = [p for p in rows if p["id"] != row["id"]] + [row]
    files.update(added)
    tags.update(revisions)
    tags["hd-catalog"] = versions.tag(json.dumps(rows, sort_keys=True), sorted(tags.items()))
    return rows, files, tags


def prepare(root, stream):
    folder = Path(tempfile.mkdtemp(prefix="bundle-", dir=root))
    try:
        extract(stream, folder)
        return folder
    except BaseException:
        shutil.rmtree(folder, ignore_errors=True)
        raise


def commit(root, folder):
    # The old selection survives a failure or exit before the atomic replace.
    current = root / "current"
    if folder is None:
        current.unlink(missing_ok=True)
    else:
        with tempfile.NamedTemporaryFile(dir=root, delete=False) as out:
            out.write(folder.name.encode("ascii"))
        try:
            os.replace(out.name, current)
        finally:
            Path(out.name).unlink(missing_ok=True)
