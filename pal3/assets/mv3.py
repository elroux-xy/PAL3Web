"""Bounded mesh and vertex animation reader for GameBox MV3 v100."""
from base64 import b64encode
from math import isfinite
from struct import Struct

HEADER = Struct("<4s6I")
INT = Struct("<I")
VERT = Struct("<hhhH")
UV = Struct("<ff")
FACE = Struct("<6H")
TAG_FRAME = Struct("<I3f4f36x")  # tick, position, XYZW, unused scale matrix
BOUNDS = Struct("<6f")
EVENT = Struct("<I16s")  # GameBox tick, NUL-terminated animation message


class Reader:
    def __init__(self, data):
        self.data = memoryview(data)
        self.pos = 0

    def take(self, size):
        end = self.pos + size
        if end > len(self.data):
            raise ValueError("MV3 数据不完整")
        result = self.data[self.pos:end]
        self.pos = end
        return result

    def integer(self):
        return INT.unpack(self.take(4))[0]

    def text(self, length):
        if length > 4096:
            raise ValueError("MV3 名称过长")
        return bytes(self.take(length)).split(b"\0")[0].decode("gb18030", "replace")


def parse(data, animation=False, *, collision=False):
    r = Reader(data)
    magic, version, duration, nmat, ntags, nmesh, nevents = HEADER.unpack(r.take(HEADER.size))
    if magic != b"MV3\0" or version != 100:
        raise ValueError("仅支持 MV3 版本 100")
    if not (0 < nmat <= 1024 and 0 < nmesh <= 1024 and ntags <= 4096):
        raise ValueError("无效的 MV3 结构")
    event_data = r.take(nevents * EVENT.size)
    if animation:
        if nevents > 65536:
            raise ValueError("MV3 动作事件过多")
        events = [dict(tick=tick, name=name.split(b"\0", 1)[0].decode("gb18030", "replace").lower())
                  for tick, name in EVENT.iter_unpack(event_data)]
    sockets = {}
    for _ in range(ntags):
        name = r.text(64).casefold()
        r.take(4)  # flip scale
        count = r.integer()
        block = r.take(count * TAG_FRAME.size)
        if animation and count and name in ("tag_weapon1", "tag_weapon2"):
            if count > 65536:
                raise ValueError("武器挂点帧数过大")
            frames = []
            for tick, *values in TAG_FRAME.iter_unpack(block):
                if not all(map(isfinite, values)) or (frames and tick <= frames[-1][0]):
                    raise ValueError("武器挂点数据无效")
                frames.append([tick, *values])
            sockets[name] = frames

    materials = []
    for _ in range(nmat):
        r.take(68)  # four RGBA colors and specular power
        slots = [r.text(r.integer()) for _ in range(4)]
        materials.append(slots[0].replace("\\", "/").split("/")[-1])

    groups, tracks = [], []
    boxes = []
    near, far = float("inf"), -float("inf")
    vertices = faces = frames = 0
    for _ in range(nmesh):
        name = r.text(64)
        count = r.integer()
        # BattlePhysicalCatalog uses the original GameBox bounds, including
        # helper meshes, rather than the visible vertex samples of one pose.
        box = BOUNDS.unpack(r.take(BOUNDS.size))
        if collision:
            boxes.append(box)
        _, _, low, _, _, high = box
        if isfinite(low) and isfinite(high) and low <= high:
            near, far = min(near, low), max(far, high)
        nframes = r.integer()
        frames = max(frames, nframes)
        vertices += count
        if vertices > 250_000:
            raise ValueError("顶点数量过大")
        positions = []
        if nframes:
            stride = 4 + count * VERT.size
            block = r.take(nframes * stride)
            positions = [(x, y, z) for x, y, z, _ in VERT.iter_unpack(block[4:stride])]
            if animation:
                if nframes > 65536:
                    raise ValueError("MV3 关键帧数量过大")
                ticks = [INT.unpack_from(block, i * stride)[0] for i in range(nframes)]
                if any(a >= b for a, b in zip(ticks, ticks[1:])):
                    raise ValueError("MV3 时间刻度未递增")
                # Keep original little-endian records once per source mesh.
                tracks.append(dict(ticks=ticks, count=count, samples=b64encode(block).decode("ascii")))
        coord_count = r.integer()
        if coord_count > 250_000:
            raise ValueError("UV 数量过大")
        coords = list(UV.iter_unpack(r.take(coord_count * UV.size))) or [(0, 0)]
        if not all(isfinite(u) and isfinite(v) for u, v in coords):
            raise ValueError("无效的 UV 坐标")
        for _ in range(r.integer()):
            material = r.integer()
            triangles = r.integer()
            faces += triangles
            if material >= nmat or faces > 250_000:
                raise ValueError("材质编号或面数无效")
            # The source indexes XYZ and UV independently. Keep UV seams split.
            pairs = {}
            xyz, uv, indices = [], [], []
            for face in FACE.iter_unpack(r.take(triangles * FACE.size)):
                for key in zip(face[:3], face[3:]):
                    if key not in pairs:
                        vi, ti = key
                        if vi >= len(positions) or ti >= len(coords):
                            raise ValueError("MV3 顶点或贴图索引越界")
                        pairs[key] = len(pairs)
                        xyz.extend(positions[vi])
                        uv.extend(coords[ti])
                    indices.append(pairs[key])
            r.take(r.integer() * 4)  # draw commands
            if triangles:
                group = dict(name=name, material=material, xyz=xyz, uv=uv, indices=indices)
                if animation:
                    group.update(track=len(tracks)-1, source=[vi for vi, _ in pairs])
                groups.append(group)
    if not groups:
        raise ValueError("MV3 无可显示的三角面")
    result = dict(groups=groups, materials=materials, vertices=vertices, faces=faces,
                  frames=frames, durationTicks=duration)
    if collision:
        # GameBox stores a local box per mesh for the entire action.
        result["bounds"] = [min(b[i] for b in boxes) for i in range(3)] + [
            max(b[i] for b in boxes) for i in range(3, 6)]
    if animation:
        result["halfDepth"] = (far-near)/2 if far > near else 0
        result.update(tracks=tracks, ticksPerSecond=4800, sockets=sockets, events=events)
    return result
