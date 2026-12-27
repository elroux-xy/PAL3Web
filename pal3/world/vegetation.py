"""PAL3 only. A texture name has meaning only inside its own POL scene."""
from math import floor, isfinite
from struct import unpack_from


# Conservative intersection of the base meadow pack's fallback surfaces
# with NAV and POL. No generic grass on every grass-sounding footstep.
GROUND = {
    "M01_1": "m02_1_22 m02_1_47 m02_1_52", "M02_1": "m02_1_20 m02_1_22",
    "M03_1": "m03-06", "M10_1": "dimian-01 dimian-12",
    "M10_2": "dimian-01", "M10_3": "dimian-01", "M10_5": "dimian-01 dimian-16",
    "M11_1": "m11-1-09 m11-1-10 m11-1-11", "M18_1": "m18-01 m18-10 m18-14",
    "Q08_Q08": "m02_1_19", "Q08_Q08P": "m02_1_19",
}


def clearings(raw, start, count, blocks, layers, npc_start, npc_count):
    """Leave space even for objects activated later. Rectangles use NAV cells."""
    result = []
    for level, layer in enumerate(layers):
        zones = set(map(tuple, layer.get("portals", ())))

        def protect(x, z):
            if isfinite(x) and isfinite(z) and (x or z):
                u, v = floor((x-layer["x"])/12), floor((z-layer["z"])/12)
                zones.add((u, v, u, v))

        for j in range(npc_start, npc_start + 456*npc_count, 456):
            actor_level, x, z, _, behaviour, script = unpack_from("<IffIII", raw, j+72)
            if actor_level == level and raw[j+1] != 2 and (script or behaviour == 3):
                protect(x, z)

        for j in range(start, start + 620*count, 620):
            if raw[j+74] != level or raw[j+72] == 43:  # ambient sound emitter
                continue
            x, _, z = unpack_from("<3f", raw, j+40)
            protect(x, z)
            rect = unpack_from("<4i", raw, j+56)
            if any(rect) and rect[0] <= rect[2] and rect[1] <= rect[3]:
                zones.add(rect)
            script, = unpack_from("<I", raw, j+128)
            for _, op, args in blocks.get(script, ("", []))[1]:
                if op == 3:  # subsequent positions belong to another scene
                    break
                if op == 21:
                    _, u, v = args
                    zones.add((u, v, u, v))
        result.append(sorted(z for z in zones if z[0] < layer["w"] and z[1] < layer["h"]
                             and z[2] >= 0 and z[3] >= 0))
    return result


# POL atlas families, only for surveyed PAL3 outdoor maps. Use the POL
# directory so alternate lighting copies retain the same layout.
BROAD = {"s1": "broad", "s2": "broad"}
SNOW_PINES = {"m02_1_02xue": "pine"}
FOREST = {"kuoyeshu-2": "forest", "kuoyeshu-3": "forest"}
WOODS = {
    "M01": {**BROAD, "m02_1_02": "pine", "m02_1_07": "leaf"},
    "M02": {"m02_1_02": "pine", "m02_1_03": "oak", "m02_1_03_2": "oak",
            "m02_1_07": "leaf", "m02_1_07 _2": "leaf"},
    "M03": {"m03-47": "leaf", "m03-48": "leaf", "m03-50": "leaf"},
    "M04": BROAD,
    "M06": {"m06_2-28": "leaf"},
    "M08": {"m08_1-08": "pine", "m08_1-10": "pine"},
    "M10": {"kuoyeshu-1": "forest", "m02_1_07 _2": "leaf", "yezi": "vine", "yezi2": "vine"},
    "M18": {"m18-36": "leaf"},
    "M22": SNOW_PINES,
    "Q01": {"zhuzi": "bamboo", "s1": "broad", "shu-1": "grove", "yinkesong": "cedar"},
    "Q02": BROAD,
    "Q03": {"zhuzi1": "bamboo", "kuoyeshu-1": "forest", "kuoyeshu-4": "forest"},
    "Q04": {"zhuzi": "bamboo", "sshu": "cedar"},
    "Q05": {"zhuzi": "bamboo", "s1": "broad", "yinkesong": "cedar"},
    "Q06": {**BROAD, "fengshu": "forest", "haitang-1": "forest"},
    "Q07": {**BROAD, "gutengyezi": "leaf"},
    "Q08": {"s1": "broad", "yinkesong": "cedar"},
    "Q09": {"zhuzi": "bamboo"},
    "Q11": {**FOREST, "zhuzi": "bamboo"},
    "Q12": {**FOREST, "taoshu": "forest"},
    "Q13": {"kuoyeshu-2": "forest", "zhuzi": "bamboo"},
    "Q15": SNOW_PINES,
    "Q16": {"kuoyeshu-2": "forest"},
}


def tree_atlases(city, directory):
    room = directory.split("/")[0]
    if city == "Q01":
        if room in ("1", "2", "3", "4", "b", "d", "s", "x", "y"):
            return WOODS[city]
    elif city == "Q09":
        if room == "f":
            return WOODS[city]
    elif city.startswith("M") or room in (city.lower(), "q04p", "q08p"):
        return WOODS.get(city, {})
    return {}


# Restrict stones to turf/earth, exposed bedrock and the low sand of
# Dadukou. No scatter on M10 bridges, M10/4's stage or Q08 paving.
SCATTER = {
    "M01_1": {"soil": "m02_1_25 m02_1_27 m02_1_35 m02_1_38 m02_1_40"},
    "M02_1": {"soil": "m02_1_17 m02_1_19 m02_1_27 m02_1_28 m02_1_29 m02_1_33 m02_1_34"},
    "M03_1": {"shore": "m03-01 m03-03 m03-16 m03-17 m03-18 m03-20 m03-32 m03-41",
              "rock": "m03-08 m03-10 m03-19 m03-27 m03-28 m03-29 m03-35 m03-42"},
    "Q01_B": {"grove": "di-1 di-2 di-3"}, "Q01_BA": {"grove": "di-1 di-2 di-3"},
}
