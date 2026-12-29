"""Server-managed PAL3 render packs and explicitly listed viewer previews."""
from dataclasses import dataclass
from functools import lru_cache
from io import BytesIO
import json
from pathlib import Path
import re
import struct

from PIL import Image

from pal3.assets import resource_versions as versions

ROLES = {"101": "jingtian", "102": "changqing", "104": "xuejian",
         "105": "longkui-blue", "106": "longkui-red", "107": "zixuan"}
# Only roles and styles with a corresponding motion adapter can be loaded.
# Each layout specifies vertices, triangle indices and idle morph targets.
OUTFITS = {
    ("104", "casual"): (42933, 215700, 12),
    ("105", "casual"): (27198, 138744, 15),
    ("105", "swim"): (25639, 143232, 15),
    ("106", "casual"): (29510, 147318, 14),
    ("106", "swim"): (21356, 121896, 14),
    ("107", "casual"): (44332, 226848, 13),
}
ERRORS = (ValueError, TypeError, KeyError, AttributeError, IndexError, OverflowError, OSError,
          RecursionError, RuntimeError, struct.error, Image.DecompressionBombError, SyntaxError)


def require(valid):
    if not valid:
        raise ValueError("invalid resource pack")


def outfit_filename(role, style):
    return f"{ROLES[role]}-{style}.glb"


def outfit_route(role, style):
    # Preserve the v2 URL for existing casual outfits.
    group = "preview" if style == "casual" else style
    return f"hd-file/casual-characters/{group}/{role}"


def member(folder, name):
    require(isinstance(name, str) and "\\" not in name and ":" not in name)
    parts = name.split("/")
    require(all(part and not part.startswith(".") for part in parts))
    file = folder.joinpath(*parts)
    require(len(parts) == 1 and not file.is_symlink() and file.is_file() and file.stat().st_nlink == 1)
    return file


def check_image(stream, kind):
    with Image.open(stream, formats=[kind]) as image:
        require(max(image.size) <= 8192 and image.width*image.height <= 16777216 and
                not getattr(image, "is_animated", False))
        image.load()


@lru_cache(maxsize=65536)
def inspect_asset(path, stamp, role, layout=None):
    # Keep hashes of large optional packs out of the CPK digest working set.
    mime, spans = validate(path, stamp, role, layout)
    return mime, spans, versions.digest(path, stamp)


def validate(path, stamp, role, layout=None):
    # Only retain metadata. Model and image bytes are read on demand.
    size = stamp[2]
    require(0 < size <= 64*1024*1024)
    suffix = path.suffix.lower()
    require(suffix == ".glb")
    with path.open("rb") as stream:
        magic, version, total, length, tag = struct.unpack("<5I", stream.read(20))
        require((magic,version,total,tag) == (0x46546C67,2,size,0x4E4F534A) and length <= 1024*1024)
        doc = json.loads(stream.read(length))
        binary, chunk = struct.unpack("<2I", stream.read(8))
        start = stream.tell()
        require(chunk == 0x004E4942 and start+binary == size and doc["asset"]["version"] == "2.0")
        require(len(doc["buffers"]) == 1 and doc["buffers"][0]["byteLength"] == binary and
                "uri" not in doc["buffers"][0] and doc["nodes"][0]["name"] == ROLES[role])
        for view in doc["bufferViews"]:
            require(view["buffer"] == 0 and 0 <= view["byteOffset"] < binary and
                    0 < view["byteLength"] <= binary-view["byteOffset"])
        body = doc["meshes"][0]["primitives"][0]
        attrs = doc["accessors"]
        require(1 <= len(body["targets"]) <= 256 and len(doc["images"]) == 2)
        count = attrs[body["attributes"]["POSITION"]]["count"]
        require(0 < count <= 65535 and attrs[body["indices"]]["max"][0] < count)

        def attribute(index, width, expected=None, integer=False):
            attr = attrs[index]
            view = doc["bufferViews"][attr["bufferView"]]
            require(attr["componentType"] == (5123 if integer else 5126))
            require(attr["type"] == ("SCALAR" if width == 1 else f"VEC{width}"))
            require(attr["count"] > 0 and (expected is None or attr["count"] == expected))
            require(not attr.get("byteOffset") and not view.get("byteStride") and view["byteOffset"] % 4 == 0)
            require(attr["count"] * width * (2 if integer else 4) == view["byteLength"])
            return attr["count"]

        if layout:
            require((count, attrs[body["indices"]]["count"], len(body["targets"])) == layout)
        require(attribute(body["indices"],1,integer=True) % 3 == 0)
        attribute(body["attributes"]["TEXCOORD_0"],2,count)
        for target in [body["attributes"], *body["targets"]]:
            for field in ("POSITION","NORMAL"):
                attribute(target[field],3,count)
        track = doc["animations"][0]["samplers"][0]
        keys = attribute(track["input"],1,len(body["targets"])+1)
        attribute(track["output"],1,(keys-1)*keys)
        spans = []
        for image in doc["images"]:
            require(image["mimeType"] == "image/png" and "uri" not in image)
            view = doc["bufferViews"][image["bufferView"]]
            offset, n = start+view["byteOffset"], view["byteLength"]
            stream.seek(offset)
            check_image(BytesIO(stream.read(n)), "PNG")
            spans.append((offset,n))
    return "model/gltf-binary", spans


@dataclass(frozen=True)
class File:
    path: Path
    mime: str
    stamp: tuple
    span: tuple | None = None


def scan(root):
    rows, files, tags = [], {}, {}
    package = "hd-characters"
    folder = root / package
    try:
        if not root.is_symlink() and folder.exists():
            require(not folder.is_symlink() and folder.is_dir())
            manifest = member(folder, "manifest.json")
            require(manifest.stat().st_size <= 64 * 1024)
            data = json.loads(manifest.read_text(encoding="utf-8-sig"))
            require(data["formatVersion"] == 1 and data["game"] == "PAL3" and data["id"] == package)
            require(re.fullmatch(r"[0-9]+[.][0-9]+[.][0-9]+", data["version"]))
            require(isinstance(data["assets"], dict) and 0 < len(data["assets"]) <= len(ROLES))
            assets, size = {}, 0
            for role, stem in ROLES.items():
                key = "character/" + role
                filename = stem + ".glb"
                if data["assets"].get(key) != filename:
                    continue
                try:
                    path = member(folder, filename)
                    stamp = versions.stamp(path)
                    mime, spans, digest = inspect_asset(path, stamp, role)
                except ERRORS:
                    continue
                route = f"hd-file/{package}/{key}"
                files[route] = File(path, mime, stamp)
                tags[route] = versions.tag("render-pack-1", package, key, digest)
                for label, span in zip(("atlas", "surface"), spans):
                    files[route + "/" + label] = File(path, "image/png", stamp, span)
                assets[key] = route
                size += stamp[2]
            rows.append(dict(id=package, title="高清主角", version=data["version"], builtin=True,
                             assets=assets, size=size, skipped=len(data["assets"]) - len(assets)))
    except ERRORS:
        rows.append(dict(id=package, builtin=True, invalid=True))
    tags["hd-catalog"] = versions.tag(json.dumps(rows, sort_keys=True), sorted(tags.items()))
    return rows, files, tags
