"""PAL3 efflinker.dat bindings and flexeff.data programs for the battle simulator."""
from math import isfinite
from struct import unpack_from

from pal3.assets import pol
from pal3.world.scene_effects import flex_table
from pal3.world.scene_motion import cvd

# EffectClass CRCs. A callback packs up to four subgroups in the same fields
# used for velocity and orbit by ordinary visual tasks.
CLASSES = {
    0x71756164: "quad", 0x725E9CDA: "cylinder", 0x346F181E: "shock",
    0x4CDDA041: "meteor", 0x43FB6563: "model", 0xF3669C0C: "particle",
    0x7AD15DE0: "callback", 0x6CF7F204: "audio", 0x67726964: "grid",
    0x993B8F14: "action", 0x2947377A: "camera", 0x20E32B7E: "quake",
    0x74696D65: "time", 0xF8038D1F: "explosive",
    0x62696E6B: "movie",
}


def shots(camera, index):
    """Decode the line, cut, trace, counter-yaw and orbit lists used by PAL3 abilities."""
    if len(camera) != 430000 or not 0 < index < 100:
        raise ValueError("Invalid spell camera")
    result = []
    for task in unpack_from("<50i", camera, 410000+index*200):
        if task == -1:
            break
        if not 0 <= task < 2000:
            raise ValueError("Invalid spell shot")
        k = task*204
        seconds, *poses = unpack_from("<13f", camera, k+28)
        flags = sum(1 << n for n in range(15) if camera[k+88+n])
        trace, *params = unpack_from("<i14f", camera, k+104)
        if flags & 32 and params[7]:
            seconds = abs(params[6]/params[7])
        result.append(dict(ms=round(seconds*1000), start=poses[:6], end=poses[6:],
                           flags=flags, trace=trace, params=params))
    return result


def text(data, start, size):
    return data[start:start+size].split(b"\0")[0].decode("gb18030", "replace").lower().replace("\\", "/")


def texture(pack, path):
    folder, name = path.rsplit("/", 1)
    return pack.ids[pack.texture(folder, name)]


def particle(pack, path):
    """Resolve each sgpar 1.1 controller's particle and emitter independently."""
    data = pack.read(path)
    if len(data) < 38 or data[:6] != b"sgpar\0" or unpack_from("<I", data, 6)[0] != 65537:
        raise ValueError("Unsupported battle particle layout")
    np, ne, nc = unpack_from("<3i", data, 26)
    first_emitter = 38 + np * 21560
    controllers = first_emitter + ne * 32008
    if not all(1 <= n <= 64 for n in (np, ne, nc)) or len(data) != controllers + nc * 76:
        raise ValueError("Invalid particle counts")
    result = []
    for i in range(nc):
        pi, ei = unpack_from("<ii", data, controllers + 76*i + 64)
        if not (0 <= pi < np and 0 <= ei < ne):
            raise ValueError("Invalid particle controller")
        result.append(particle_layer(pack, path, data, pi * 21560, first_emitter + ei * 32008))
    return result


def particle_layer(pack, path, data, offset, emitter):

    def curve(offset):
        # Pre-sample the stored curves in their native order. The editor
        # control points are not used at runtime and X need not be monotone.
        channels, = unpack_from("<I", data, offset)
        if channels > 3:
            raise ValueError("Bad particle curve")
        result = []
        for c in range(channels):
            samples = [unpack_from("<ff", data, offset+1664+1212*c+12*j) for j in range(101)]
            values = []
            for j in range(33):
                t = j/32
                k = next((i for i, (x, _) in enumerate(samples) if x >= t), 100)
                x, y = samples[k]
                a, b = samples[max(0, k-1)]
                values.append(round(b+(y-b)*min(1, max(0, (t-a)/(x-a))) if x > a else y, 5))
            result.append(values)
        return result

    base = path.rsplit("/", 1)[0] + "/"
    atlas = texture(pack, base+text(data, offset+94, 256))
    rows, cols, blend = unpack_from("<3i", data, offset+386)
    position = unpack_from("<3f", data, emitter+64)
    scope = unpack_from("<3f", data, emitter+76)
    shape, = unpack_from("<i", data, emitter+88)
    speed, cycle_min, cycle_max = unpack_from("<3f", data, emitter+156)
    points = []
    if shape == 2:
        csf = pack.read(base+text(data, emitter+92, 64))
        n, = unpack_from("<i", csf, 8)
        if csf[:4] != b"csf\0" or not 2 <= n <= 100000 or len(csf) < 12+12*n:
            raise ValueError("Invalid CSF path")
        points = [unpack_from("<3f", csf, 12+12*j) for j in range(0, n, max(1, n//128))]
    capacity, space, overflow = unpack_from("<iii", data, 10)
    if not 1 <= capacity <= 65536 or space not in (0, 1) or overflow not in (0, 1, 2) or not 0 < cycle_min-cycle_max <= 600:
        raise ValueError("Invalid particle emitter")
    return dict(map=atlas, rows=rows, cols=cols, blend=blend, capacity=capacity, space=space, overflow=overflow,
                drag=unpack_from("<fiif", data, offset+78), spin=unpack_from("<3i", data, offset+366),
                gravity=unpack_from("<f", data, offset+74)[0], box=unpack_from("<6f", data, emitter+184),
                position=position, scope=scope, points=points, speed=speed, cycle=cycle_min-cycle_max,
                curves=[curve(offset+398+5300*j) for j in range(4)] +
                       [curve(emitter+208+5300*j) for j in range(4)])


def model(pack, path):
    raw = pack.read(path)
    result = cvd(raw, True) if path.endswith(".cvd") else pol.parse(raw)
    maps = {}
    for group in result["groups"]:
        key = pack.texture(path.rsplit("/", 1)[0], group["material"])
        group["material"] = maps.setdefault(key, len(maps)) if key else -1
    result["maps"] = [pack.ids[k] for k in maps]
    return pol.encode(result)


def attack_modes(pack, skills):
    """The attack-mode number is a GDB skill ID, not a FlexEffect group."""
    links = pack.read("cbdata/efflinker.dat")
    if len(links) != 384 * 60:
        raise ValueError("Invalid PAL3 effect linker")
    linked = {unpack_from("<I", links, off)[0] for off in range(0, len(links), 60)
              if any(group >= 0 for group in unpack_from("<i24xi", links, off + 4))}
    return {s["id"]: dict(adds=s["adds"], randomPoison=s["special"] == 1, linked=s["id"] in linked)
            for s in skills if 901 <= s["id"] <= 933 and (s["adds"] or s["special"] == 1)}


def audio_cues(tasks, duration):
    """Keep authored layers, filling gaps only within this node's own group."""
    slots = []
    covered = set()
    for _, t in tasks:
        for slot, delay in ((0, 1), (2, 3), (8, 10), (11, 12)):
            number = round(t[slot])
            if not 0 < number < 1000:
                continue
            key = (t[18], number, t[delay])
            late = t[delay] > t[19]
            slots.append((key, late))
            if not late:
                covered.add(key)
    # A longer task later in the file may already play the cue (group 437).
    # Match the raw start and delay before rounding to presentation time.
    for key, late in slots:
        start, number, delay = key
        at = max(0, start) + max(0, delay)
        if late:
            if at > duration or key in covered:
                continue
            covered.add(key)
        yield at, f"wd{number:03}"


def group_reader(pack, data, camera, sounds):
    """Expand the native callback tree for both attached and one-shot effects."""
    types = {data[i+36:i+40]: i for i in range(0, 1324*280, 280) if data[i+212] == 1}
    def group(index, start, offset, stack):
        nonlocal remaining, task_end
        if not 0 <= index < 560 or index in stack or len(stack) >= 12:
            raise ValueError("Invalid nested effect group")
        base = 1324*280+15940*index
        count, = unpack_from("<I", data, base)
        remaining -= count+1
        if count > 16 or remaining < 0:
            raise ValueError("Too many effect nodes")
        # Each callback opens its own clock. Collect valid tasks first so
        # even the first audio node can see the group's last local frame.
        entries = []
        duration = 0
        for n in range(count):
            key = data[base+4+4*n:base+8+4*n]
            i = types[key]
            kind = CLASSES.get(unpack_from("<I", data, i)[0])
            if not kind:
                continue
            timeline = []
            for j in range(8):
                k = base+68+(n*8+j)*124
                if data[k+88] != 1:
                    continue
                t = unpack_from("<20fif", data, k)
                if not all(map(isfinite, t)) or not 0 <= t[19] <= 600:
                    raise ValueError("Invalid effect task")
                timeline.append((k, t))
                duration = max(duration, max(0, t[18])+t[19])
            if timeline:
                entries.append((i, kind, timeline))

        if entries:
            task_end = max(task_end, start+duration)
        for i, kind, timeline in entries:
            path = text(data, i+40, 128)
            if kind == "audio":
                if path == "wd":
                    for at, sound in audio_cues(timeline, duration):
                        sounds.add(sound)
                        cues.append(dict(at=round(1000*(start+at)), sound=sound))
                continue
            pos = [a+b for a, b in zip(offset, unpack_from("<3f", data, i+184))]
            tasks = []
            for k, t in timeline:
                at = start+max(0, t[18])
                if kind == "callback":
                    for slot, axes in ((0, (1, 2, 3)), (8, (10, 11, 12)), (5, (6, 7, 9)), (14, (15, 16, 17))):
                        if t[slot]:
                            group(round(t[slot]), at, [a+t[b] for a, b in zip(pos, axes)], stack+(index,))
                elif kind == "movie":
                    number = round(t[0])
                    if path != "2deffect/t" or not 102 <= number <= 108:
                        raise ValueError("Unrecognized treasure movie")
                    controls.append(dict(kind=kind, at=round((at+t[1])*1000), duration=round(t[19]*1000),
                                         name=f"t{number:03}"))
                elif kind in ("action", "camera", "quake", "time"):
                    cue = dict(kind=kind, at=round(at*1000), duration=round(t[19]*1000))
                    if kind == "camera":
                        cue.update(index=round(t[0]), shots=shots(camera, round(t[0])))
                    elif kind == "quake":
                        cue.update(amplitude=t[0], decay=t[1], frequency=t[2])
                    elif kind == "time":
                        cue.update(rate=t[0])
                    else:
                        cue.update(slot=round(t[21]), action=f"z{round(t[0]):02}" if t[0] > 0 else None,
                                   move=t[1:4], target=t[10:13] if t[17] > 0 else None,
                                   opacity=t[14], weapons=t[15:17], face=bool(data[k+89]),
                                   yaw=unpack_from("<f", data, k+92)[0], blade=t[20] > 0)
                    controls.append(cue)
                else:
                    tasks.append(dict(at=round(at, 5), duration=t[19], move=t[1:4], spin=[t[10], t[11]+
                                      (t[4] if kind == "quad" else 0), t[12]], orbit=t[5:10], color=t[14:18],
                                      stretch=[t[0], unpack_from("<f", data, k+92)[0], t[21]],
                                      loops=t[20], emit=bool(data[k+89]), last=bool(data[k+90])))
            if not tasks:
                continue
            y, size, color, maximum = unpack_from("<ffIi", data, i+196)
            x, z = unpack_from("<ff", data, i+216)
            node = dict(kind=kind, pos=pos, angles=[x, y, z], size=size, color=color, tasks=tasks,
                        additive=bool(data[i+213]), billboard=bool(data[i+214]), overlay=bool(data[i+215]))
            if kind in ("model", "particle"):
                node["asset"] = path
            else:
                node.update(map=texture(pack, path), atlas=unpack_from("<3if", data, i+168))
                if kind == "quad":
                    node["maximum"] = max(1, min(128, maximum))
                else:
                    node["shape"] = unpack_from("<12f", data, i+224)
            nodes.append(node)

    def read_group(index, origin, x=0, y=0, z=0, wait=0, work=0):
        nonlocal nodes, cues, controls, remaining, task_end
        nodes, cues, controls, remaining = [], [], [], 1024
        task_end = 0
        group(index, wait, (0, 0, 0), ())
        return dict(id=index, origin=origin, taskEnd=round(task_end*1000), position=[x, y, z], work=work, nodes=nodes,
                    controls=sorted(controls, key=lambda entry: entry["at"]),
                    sounds=sorted(cues, key=lambda entry: entry["at"]))

    nodes, cues, controls, remaining, task_end = [], [], [], 0, 0
    return read_group


def cage(pack):
    """Fold group 275's repeated waves into paths and launch times."""
    data = flex_table(pack.read("cbdata/flexeff.data"))
    read = group_reader(pack, data, b"", set())
    group = read(275, "source")
    waves, discs, trail = {}, [], None
    for node in group["nodes"]:
        if node["kind"] == "quad":
            discs.append(node)
        elif node["kind"] == "meteor":
            task, = node["tasks"]
            trail = trail or node
            waves.setdefault(tuple(node["pos"]), []).append(task["at"])
    if not trail or not discs:
        raise ValueError("Incomplete PAL3 cage effect")
    starts = next(iter(waves.values()))
    if not all(times == starts for times in waves.values()):
        raise ValueError("Inconsistent PAL3 cage launch times")
    return dict(starts=starts, origins=list(waves), shape=trail["shape"], size=trail["size"],
                color=trail["color"], duration=trail["tasks"][0]["duration"], map=trail["map"],
                discs=discs, lifetime=group["taskEnd"]/1000)


def programs(pack, game):
    data = flex_table(pack.read("cbdata/flexeff.data"))
    links = pack.read("cbdata/efflinker.dat")
    if not data or len(links) != 384*60:
        raise ValueError("Invalid PAL3 battle effect tables")
    enemy = {c["id"] for m in game["monsters"] for c in m["casts"]}
    allowed = {s["id"] for s in game["skills"] if 301 <= s["id"] <= 333 or 2201 <= s["id"] <= 2224 or
               4100 < s["id"] < 4600 or s["id"] in enemy}
    allowed.update(c["id"] for c in game["combos"])
    allowed.update(mode for mode, spec in game["attackModes"].items() if spec["linked"])
    allowed.update(item["id"] for item in game["items"].values()
                   if item["kind"] in (1, 2) and item["place"] in (1, 3))
    camera = pack.read("cbdata/flexcam.dat")
    results, sounds = {}, set()

    read_group = group_reader(pack, data, camera, sounds)
    for off in range(0, len(links), 60):
        skill, = unpack_from("<I", links, off)
        if skill not in allowed:
            continue
        groups = []
        for k in (off+4, off+32):
            index, sc, tc, src, dst, x, y, z, wait, work = unpack_from("<i4B5f", links, k)
            if index < 0:
                continue
            origin = "target" if dst else "source" if src else "targetCenter" if tc else "sourceCenter" if sc else "world"
            groups.append(read_group(index, origin, x, y, z, wait, work))
        if groups:
            results[skill] = groups
    # Direct BattleSession requests, not spell IDs. Negative lookup keys
    # keep group 321 (entry) separate from skill 321 (thunder).
    for index in (2, 6, 12, 14, 15, 25, 83, 98, 175, 224, 240, 251, 252, 254, 255, 256, 257, 259, 260, 261, 262, 263, 264, 265, 266, 270, 276, 277, 278, 290, 295, 297, 314, 321, 324, 325, 331, 337, 339, 341, 368, 369, 376, 389, 400, 450, 451, 452, 453, 454, 455, 456, 457, 458, 467, 468, 470, 515):
        results[-index] = [read_group(index, "source")]
    return results, sounds


def payload(pack, groups):
    assets, layers, expanded = {}, {}, []
    for entry in groups:
        nodes = []
        for node in entry["nodes"]:
            path = node.get("asset")
            if node["kind"] == "particle":
                if path not in layers:
                    layers[path] = []
                    for j, layer in enumerate(particle(pack, path)):
                        key = f"{path}#{j}" if j else path
                        assets[key] = layer
                        layers[path].append(key)
                nodes.extend(dict(node, asset=key) for key in layers[path])
            else:
                if path and path not in assets:
                    assets[path] = model(pack, path)
                nodes.append(node)
        expanded.append(dict(entry, nodes=nodes))
    return dict(groups=expanded, assets=assets)
