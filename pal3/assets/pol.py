"""Read static GameBox POLY meshes and the older R6HS objects in PAL3."""
from array import array
from base64 import b64encode
from math import isfinite
from struct import Struct

from pal3.assets.mv3 import BOUNDS, Reader

OFFSETS = Struct("<48xI")
POINT = Struct("<3f")
LAYOUT = {21: Struct("<3f4x2f"), 19: Struct("<3f12x2f"), 51: Struct("<3f12x4f")}
LEGACY = Struct("<2f12x3f")
INDEX = Struct("<H")
QUAD = Struct("<6H")


def single_node_bounds(raw):
    """Root collision box for the single-node POLY props in Skee."""
    r = Reader(raw)
    if bytes(r.take(4)) != b"POLY" or r.integer() not in (100, 200) or r.integer() != 1:
        raise ValueError("滑雪碰撞模型必须是单节点 POLY")
    offset, = OFFSETS.unpack(r.take(OFFSETS.size))
    if not r.pos <= offset <= len(raw) - BOUNDS.size:
        raise ValueError("滑雪碰撞框偏移错误")
    return BOUNDS.unpack_from(raw, offset)


def white_diffuse(archive, path, name):
    """Known unshipped diffuse map. Only use after normal texture lookup fails."""
    return (archive.casefold(), path.casefold(), name.casefold()) == ("m17", "1/1.pol", "d.tga")


def blade_tags(r):
    count = r.integer()
    if count > 128:
        raise ValueError("POL 标记过多")
    tags = []
    for _ in range(count):
        name = r.text(32).lower()
        r.take(48)
        xyz = POINT.unpack(r.take(12))
        r.take(8)
        value = r.text(r.integer())
        if name.startswith("tag_blade"):
            rgb = list(map(int, value.split()))
            if len(rgb) != 3 or not all(0 <= c <= 255 for c in rgb) or not all(map(isfinite, xyz)):
                raise ValueError("POL 剑光标记无效")
            tags.append(dict(name=name, xyz=xyz, rgb=rgb))
    return sorted(tags, key=lambda t: t["name"])


def roof_edge(raw, offsets):
    panels = {}
    for i, start in enumerate(offsets):
        name = raw[12+52*i:44+52*i].split(b"\0", 1)[0]
        if name in (b"Box1541", b"Box1579"):
            end = offsets[i+1] if i+1 < len(offsets) else len(raw)
            if b"m25-2-05.tga" in raw[start:end].lower():
                panels[name] = (start, POINT.unpack_from(raw, start)[2], POINT.unpack_from(raw, start+12)[2])
    if len(panels) == 2:
        node, low, high = panels[b"Box1541"]
        seam = panels[b"Box1579"][2]
        if abs(low-299.48)<.01 and abs(high-543.49)<.01 and abs(seam-366.75)<.01:
            return node, low, high, seam


def paired_panels(points, indices):
    """True only for runs made entirely of front/back pairs of quads."""
    # Some POL roofs use opposite diagonals on the underside. Compare directed
    # outer edges in position space, ignoring the UV seams and the diagonal.
    if len(indices) % (2*QUAD.size):
        return False
    pending = set()
    for a,b,c,d,e,f in QUAD.iter_unpack(indices):
        if max(a,b,c,d,e,f) >= len(points):
            return False  # The regular index check below reports invalid POLs.
        corners = [points[i][:3] for i in (a,b,c,d,e,f)]
        if len(set(corners)) != 4:
            return False
        a,b,c,d,e,f = corners
        edges = {(a,b),(b,c),(c,a),(d,e),(e,f),(f,d)}
        outline = frozenset((u,v) for u,v in edges if (v,u) not in edges)
        if len(outline) != 4:
            return False
        reverse = frozenset((v,u) for u,v in outline)
        if reverse in pending:
            pending.remove(reverse)
        elif outline in pending:
            return False
        else:
            pending.add(outline)
    return not pending


def parse(raw, *, lighting=False, align_roof=False, split_panels=False, place=None, trees=None):
    r = Reader(raw)
    magic, version = bytes(r.take(4)), r.integer()
    legacy = magic == b"R6HS"
    tags = []
    if legacy and version in (200, 300, 301):
        if version == 301 and r.integer() != 1:
            raise ValueError("仅支持单节点 R6HS")
        r.take(116)  # name, transform and bounding sphere
        offsets = [r.pos]
    elif magic == b"POLY" and version in (100, 200):
        count = r.integer()
        if not 0 < count <= 16384:
            raise ValueError("POL 节点数无效")
        offsets = [o for o, in OFFSETS.iter_unpack(r.take(count * OFFSETS.size))]
        if version == 200:
            tags = blade_tags(r)
    else:
        raise ValueError("未知 POL 格式")

    # Share a draw call across nodes using the same diffuse map and blend mode.
    edge = roof_edge(raw, offsets) if align_roof and not legacy else None
    batches = {}
    vertices = faces = 0
    for node, offset in enumerate(offsets):
        if r.pos != offset:
            raise ValueError("POL 节点偏移错误")
        if not legacy:
            r.take(24)
        flags, n = r.integer(), r.integer()
        if flags not in LAYOUT or not 0 < n <= 65536 or (legacy and flags != 19):
            raise ValueError("无效的 POL 顶点布局")
        layout = LEGACY if legacy else LAYOUT[flags]
        buffer = r.take(layout.size * n)
        points = list(layout.iter_unpack(buffer))
        if edge and offset == edge[0]:
            _, low, high, seam = edge
            if all(min(abs(p[2]-low), abs(p[2]-high)) < .01 for p in points):
                points = [(x,y,seam if abs(z-low)<.01 else z,*uv) for x,y,z,*uv in points]
        # FVF 21 stores packed D3DCOLOR (little endian BGRA).
        colors = None
        if flags == 21:
            colors = [buffer[k:k+4] for k in range(12, len(buffer), layout.size)]
        if legacy:
            points = [(x, y, z, u, v) for u, v, x, y, z in points]
        if not all(all(map(isfinite, p[:3])) for p in points):
            raise ValueError("POL 顶点无效")
        vertices += n
        sections = r.integer()
        for _ in range(sections):
            blend = r.integer()
            r.take(20 if legacy else 68)
            layers = 1 if legacy else r.integer()
            if layers not in (1, 2):
                raise ValueError("未知 POL 材质层数")
            names = [r.text(64) for _ in range(layers)]
            # Dual-layer scene materials store baked lighting first.
            layer = 1 if layers == 2 and names[1] and flags == 51 else 0
            name = names[layer]
            if not legacy:
                r.take(12)
            nf = r.integer()
            if not nf:
                continue
            if place and not legacy and sections == 1:
                start = 12 + node * OFFSETS.size
                label = raw[start:start+48].split(b"\0", 1)[0].decode("ascii", "replace")
                points = place(label, name, nf, points)
            faces += nf
            indices = r.take(nf * 6)
            paired = split_panels and paired_panels(points, indices)
            key = (name.casefold(), blend, paired)
            if key not in batches:
                batches[key] = dict(material=name, blend=blend, xyz=array("f"),
                                    uv=array("f"), indices=array("I"))
                if paired:
                    batches[key]["frontOnly"] = True
            batch = batches[key]
            if trees and (kind := trees.get(key[0].rsplit(".", 1)[0])):
                # Keep section boundaries without undoing the material batch.
                batch.setdefault("wood", dict(kind=kind, faces=[]))["faces"].append(nf)
            if lighting:
                light = names[0].casefold() if layer else ""
                batch.setdefault("lights", []).append((len(batch["xyz"])//3, light))
                batch.setdefault("uvLight", array("f"))
            remap = {}
            for i, in INDEX.iter_unpack(indices):
                if i >= n:
                    raise ValueError("POL 顶点索引越界")
                if i not in remap:
                    remap[i] = len(batch["xyz"]) // 3
                    if colors:
                        b,g,red,a = colors[i]
                        rgba = (red,g,b,a if blend else 255)
                        if rgba != (255,255,255,255) and "color" not in batch:
                            batch["color"] = array("B", [255]) * (4*remap[i])
                        if rgba[3] < 255:
                            batch["vertexAlpha"] = True
                    if "color" in batch:
                        batch["color"].extend(rgba if colors else (255,)*4)
                    batch["xyz"].extend(points[i][:3])
                    uv = points[i][3+2*layer:5+2*layer]
                    # Some scene nodes and dummy meshes have NaN texture coordinates.
                    batch["uv"].extend(uv if all(map(isfinite, uv)) else (0, 0))
                    if lighting:
                        batch["uvLight"].extend(points[i][3:5])
                batch["indices"].append(remap[i])
    if legacy:
        r.take(52)
    if r.pos != len(raw) or not batches:
        raise ValueError("POL 文件长度或面数无效")
    return dict(format=magic.decode(), version=version, nodes=len(offsets), tags=tags,
                vertices=vertices, faces=faces, groups=list(batches.values()))


def encode(data):
    """Keep large scene meshes out of the JSON float decoder."""
    for group in data["groups"]:
        for field in ("xyz", "uv", "indices", "uvLight", "color"):
            if field not in group:
                continue
            group[field] = b64encode(group[field]).decode("ascii")
    return data
