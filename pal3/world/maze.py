"""PAL3 SCN mechanisms. All coordinates remain in GameBox units."""
from struct import unpack_from

from pal3.world import scene_scripts

KINDS = frozenset({3, 4, 5, 6, 7, 11, 12, 13, 15, 19, 21, 22, 23, 26, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41})
SOUNDS = {"wc014", "we025", "wg006", "wg008", "wg010", "we026", "we027", "we028", "we029", "we030", "wc007", "wc009", "wc012",
          "wc011", "wb002", "wb003", "wb008", "wb011", "wb018", "wd128", "wg001", "wg002", "wg003", "wg004",
          "wg005", "wg007", "wg009", "wg011"}


def read(raw, j):
    count, = unpack_from("<I", raw, j+132)
    path = [unpack_from("<3f", raw, j+136+12*i) for i in range(min(count, 16))]
    sound = raw[j+392:j+400].split(b"\0", 1)[0].decode("ascii", "ignore").lower()
    return dict(trigger=raw[j+36], nonBlocking=bool(raw[j+37]), rect=unpack_from("<4i", raw, j+56), id=raw[j], kind=raw[j+72], active=bool(raw[j+1]), level=raw[j+74],
                element=raw[j+75], times=raw[j+2], switched=bool(raw[j+3]), sound=sound, path=path,
                pos=unpack_from("<3f", raw, j+40), params=unpack_from("<6i", raw, j+76),
                link=unpack_from("<H", raw, j+328)[0], script=unpack_from("<I", raw, j+128)[0])


def collect(raw, start, count, sce):
    objects = [read(raw, j) for j in range(start, start+620*count, 620) if raw[j+72] in KINDS]
    # Walk-on events that return the actor to another NAV layer in this room.
    # Keep inter-scene exits and story triggers in the normal journey handler.
    for j in range(start, start+620*count, 620):
        if raw[j+72] != 0 or not raw[j+1]:
            continue
        obj = read(raw, j)
        script = scene_scripts.scripts(sce).get(obj["script"])
        if not script:
            continue
        ops = [op for _, op, args in script[1]]
        # Local pressure zones (M22/4) activate pillars without a switch mesh.
        if ops == [2, 203, 23, 21, 37, 2] or (124 in ops and 85 in ops and set(ops) <= {2, 27, 32, 79, 85, 90, 118, 124}):
            objects.append(obj)
    programs = {}
    keys = {o["script"] for o in objects}
    for obj in objects:
        if obj["kind"] == 38:
            keys.update(obj["params"][:2])
    for key in sorted(keys):
        if key and key in scene_scripts.blocks(sce):
            programs[key] = scene_scripts.program(sce, key)
            exits = list(scene_scripts.destinations(scene_scripts.scripts(sce), key))
            if len(exits) == 1:
                # Calls following the transfer apply to the destination's props.
                arrival = exits[0]
                ops = programs[key]["ops"]
                split = next((i for i, (_, op, _) in enumerate(ops) if op == 63), len(ops))
                arrival["reset"] = [args[0] for _, op, args in ops[:split] if op == 158]
                arrival["resume"] = [args[0] for _, op, args in ops[split:] if op == 16]
                arrival["scripts"] = {i: scene_scripts.program(sce, i) for i in arrival["resume"]}
                programs[key]["exit"] = arrival
    # SCE also moves ordinary scenery, e.g. the 28 steps in M11/1.
    targets = {args[0] for program in programs.values() for _, op, args in program["ops"]
               if op in (85, 90, 124)}
    targets.update(o["link"] for o in objects if o["link"] != 65535)
    for j in range(start, start+620*count, 620):
        if raw[j] in targets and raw[j+72] in (17, 25):
            objects.append(read(raw, j))
    # PAL3 records a single owner per tile in SCN order. M06/2 jump areas
    # overwrite parts of four trap rectangles, including the takeoff edge.
    jump_areas = []
    for j in range(start, start+620*count, 620):
        if raw[j+72] == 44 and raw[j+1]:
            jump_areas.append(dict(level=raw[j+74], rect=unpack_from("<4i",raw,j+56)))
    return dict(objects=objects, programs=programs, jumpAreas=jump_areas)
