"""Initial and looping scene motion from the installed GameBox resources."""
from array import array
from base64 import b64encode
from math import cos, isfinite, sin
from struct import Struct, unpack_from

from pal3.assets import mv3, pol


def packed(data):
    return b64encode(data).decode("ascii")


def surface_tracks(block, n):
    """Share identical scalar curves across the duplicated corners of a scene CVD."""
    frames = array("f")
    frames.frombytes(block)
    tracks = []
    # Convert to the same coordinates as the initial vertex buffer. The scene
    # shader samples diffuse color directly and never consumes CVD normals.
    for source, field, axis in ((0,"uv",0), (1,"uv",1), (5,"position",0),
                                (7,"position",1), (6,"position",2)):
        values = frames[source::8]
        if values[n:] == values[:-n]:
            continue
        if source == 6:
            values = array("f", (-v for v in values))
        curves = {}
        indices = array("I")
        for i in range(n):
            curve = values[i::n].tobytes()
            indices.append(curves.setdefault(curve, len(curves)))
        tracks.append(dict(field=field, axis=axis, indices=packed(indices),
                           values=packed(b"".join(curves))))
    return tracks


def cvd(raw, animate=False, *, environment=False):
    """CVD transforms, deforming vertices and UVs in POL coordinates."""
    r = mv3.Reader(raw)
    magic = bytes(r.take(4))
    if magic not in (b"cvdf", b"cvds"):
        raise ValueError("未知 CVD")
    groups = []

    def keys(stride, rotation=False):
        n, kind = r.integer(), r.take(1)[0]
        if not n or kind not in (1, 2, 3):
            raise ValueError("CVD 关键帧无效")
        data = r.take(n*stride)
        offset = 28 if kind == 1 else 8 if rotation or kind == 3 else 32
        size = 4 if rotation else 7 if stride == 60 else 3
        result = []
        for i in range(n if animate else 1):
            t = unpack_from("<f", data, i*stride)[0]
            values = unpack_from(f"<{size}f", data, i*stride+offset)
            if not all(map(isfinite, (t, *values))):
                raise ValueError("CVD 变换无效")
            x, y, z, *rest = values
            if rotation:
                w, = rest
                if kind == 1:
                    s = sin(w/2)
                    x, y, z, w = x*s, y*s, z*s, cos(w/2)
                result.append([t, -x, -z, y, w])
            elif stride == 60:
                a, b, c, w = rest
                result.append([t, x, z, y, -a, -c, b, w])
            else:
                result.append([t, x, z, -y])
        return result

    def node(parents, depth):
        if depth > 64:
            raise ValueError("CVD 层级过深")
        if r.take(1)[0]:
            pos, rot, size = keys(44), keys(44, True), keys(60)
            scale, count, n = unpack_from("<fII", r.take(12))
            if not count or not isfinite(scale):
                raise ValueError("CVD 网格无效")
            parents = parents + [dict(pos=pos, rot=rot, size=size, scale=scale)]
            block = r.take(count*n*32)
            xyz, uv = array("f"), array("f")
            for u, v, x, y, z in pol.LEGACY.iter_unpack(block[:n*32]):
                xyz.extend((x, z, -y))
                uv.extend((u, v))
            times = array("f", bytes(r.take(count*4)))
            motion = {}
            if animate and count > 1 and times[-1] > times[0]:
                motion = dict(times=[t-times[0] for t in times])
                if environment:
                    motion["surfaceTracks"] = surface_tracks(block, n)
                else:
                    motion["frames"] = packed(block)
            for _ in range(r.integer()):
                blend = r.take(1)[0]
                r.take(20)
                name = r.text(64)
                indices = array("I", (i for i, in pol.INDEX.iter_unpack(r.take(r.integer()*6))))
                if magic == b"cvds":
                    r.take(r.integer()*72)
                if indices and max(indices) >= n:
                    raise ValueError("CVD 索引越界")
                if indices:
                    groups.append(dict(xyz=xyz, uv=uv, indices=indices, blend=blend,
                                       material=name, transforms=parents, **motion))
            r.take(64)
        for _ in range(r.integer()):
            node(parents, depth+1)

    for _ in range(r.integer()):
        node([], 0)
    if r.pos != len(raw):
        raise ValueError("CVD 长度错误")
    return dict(groups=groups)


def mov(raw):
    """The header duration may contain garbage. Use channel timestamps."""
    r = mv3.Reader(raw)
    if bytes(r.take(4)) != b"anm\0" or r.integer() != 100:
        raise ValueError("未知 MOV")
    r.take(4)
    count = r.integer()
    r.take(4)
    r.take(20*r.integer())
    channels, duration = {}, 0
    for _ in range(count):
        bone = r.integer()
        r.take(r.integer())
        keys = r.integer()
        r.take(4)
        frames = array("f")
        for row in Struct("<8f36x").iter_unpack(r.take(68*keys)):
            if not all(map(isfinite, row)):
                raise ValueError("MOV 关键帧无效")
            frames.extend(row)
        if frames:
            duration = max(duration, frames[-8])
            channels[bone] = packed(frames)
    return dict(channels=channels, duration=duration)


def actor(raw, name, motion=None):
    if raw.startswith(b"MV3"):
        data = mv3.parse(raw, animation=True)
        clip = dict(tracks=data["tracks"], durationTicks=data["durationTicks"],
                    ticksPerSecond=data["ticksPerSecond"],
                    groups=[dict(track=g.pop("track"), source=g.pop("source")) for g in data["groups"]])
        for g in data["groups"]:
            g.update(material=data["materials"][g["material"]], blend=1,
                     xyz=array("f", (v/63.5 for v in g["xyz"])),
                     uv=array("f", (1-v if j%2 else v for j, v in enumerate(g["uv"]))),
                     indices=array("I", g["indices"]))
        return dict(groups=data["groups"], motion=clip)

    r = mv3.Reader(raw)
    if bytes(r.take(4)) != b"msh\0" or r.integer() != 100:
        raise ValueError("未知 MSH")
    bones = []
    r.take(4)
    mesh_offset = r.integer()

    def bone(depth):
        if depth > 128:
            raise ValueError("MSH 骨骼层级过深")
        r.take(4)
        r.take(r.integer())
        pose = unpack_from("<7f", r.take(28))
        r.take(104)
        index, parent, children = unpack_from("<IiI", r.take(12))
        bones.append(dict(id=index, parent=parent, pose=pose))
        for _ in range(children):
            bone(depth+1)

    for _ in range(r.integer()):
        bone(0)
    if r.pos != mesh_offset:
        raise ValueError("MSH 骨骼偏移错误")
    groups, skins = [], []
    for _ in range(r.integer()):
        _, n, faces, _, _, flags = unpack_from("<6I", r.take(24))
        if not flags & 1:
            raise ValueError("缺少 MSH 顶点")
        block = r.take(12*n)
        points = list(pol.POINT.iter_unpack(block))
        weights = []
        if flags & 2048:
            for _ in range(n):
                weights.append(list(r.take(2*r.take(1)[0])))
        xyz, uv, source = array("f"), array("f"), array("I")
        for face in Struct("<3I8x12f").iter_unpack(r.take(68*faces)):
            for j, idx in enumerate(face[:3]):
                if idx >= n:
                    raise ValueError("MSH 索引越界")
                source.append(idx)
                xyz.extend(points[idx])
                uv.extend((face[3+2*j], 1-face[9+2*j]))
        groups.append(dict(material=name+".tga", blend=1, xyz=xyz, uv=uv, indices=array("I", range(faces*3))))
        skins.append(dict(bind=packed(block), weights=weights, source=packed(source)))
    return dict(groups=groups, motion=dict(bones=bones, skins=skins, **motion) if motion else None)
