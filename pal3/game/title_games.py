"""Title replays read the player's local archives. Nothing here changes game progress."""
from math import isfinite
import re

from pal3.assets import mv3, pol
from pal3.world import scene_scripts


# QCYM A0..F7, J0..J3. Each part, including the credits, has its own BIK.
ORDER = """pal3op 1a 1c 1k 1n 2e 2m1 2m2
3f 3h 3l 4g 4o1 4o2 5f 6g1
6g2 6g3 7c 7l 9e 9i 10a 10f
11g 11j 12e 12f 13d 13i1 13i2 13i3
13j 14d 14i1 14i2 14k 14l 15b1 15b2
15c1 15c2 15f 15g 15h1 15h2 end1 end2
end3 end4 end5 end""".split()
MOVIES = {key: "movie_end" if key.startswith("end") or key == "pal3op" else "movie" for key in ORDER}
# The publisher logo is in movie_end but has no replay tile or caption.
MOVIES["logo"] = "movie_end"


def catalog(base):
    text = base.read("assislang.lang").decode("gb18030")
    # Lang340 occurs twice (perfect ending, credits). Keep file order.
    lines = [(int(i), s.replace("\\n", "\n")) for i, s in
             re.findall(r"(?im)^\s*Lang(\d+)\s+\$([^&]*)&", text)]
    captions = [s for i, s in lines if 290 <= i <= 340]
    movies = [dict(key=key, caption=caption, thumbnail="abcdefj"[i//8]+str(i%8))
              for i, (key, caption) in enumerate(zip(ORDER, captions, strict=True))]
    hints = ["\n".join(s for i, s in lines if a <= i <= b) for a, b in ((247, 249), (250, 252), (254, 257))]
    return dict(movies=movies, hints=hints)


def cave(base, archive, scenes):
    init = base.read("init.sce")

    def extract(program, code):
        return [args for _, op, args in program["ops"] if op == code]

    start = scene_scripts.program(init, 99)
    city, layout = extract(start, 63)[0]
    room = next(row for row in scenes if row["city"].lower() == city and row["layout"] == layout)
    script = archive(city).read(city+".sce")
    roles = {-1: "101", 1: "104", 2: "105"}
    actions = {role: ["c01", "c02", "c03"] for role in roles.values()}
    endings = {}
    for result, entry in (("win", 96), ("lose", 95)):
        target = extract(scene_scripts.program(init, entry), 16)[0][0]
        program = scene_scripts.program(script, target)
        clips = {}
        for actor, clip, _ in extract(program, 22):
            actions[roles[actor]].append(clip)
            clips[actor] = clip
        endings[result] = dict(positions=extract(program, 21), clips=clips, camera=extract(program, 36)[0],
                               pan=extract(program, 33)[0], sound=extract(program, 79)[0][0],
                               message=extract(program, 68)[0][0], hold=extract(program, 1)[0][0])
    # Story callbacks return to the field. Title callbacks above end in the replay.
    callbacks = {result: extract(scene_scripts.program(init, entry), 16)[0][0]
                 for result, entry in (("win", 98), ("lose", 97))}
    return dict(room=room, roles=roles, start=extract(start, 21), endings=endings, storyCallbacks=callbacks,
                actions={r: {k: base.ids[f"role/{r}/{k}.mv3"] for k in keys} for r, keys in actions.items()})


def ski(base, items):
    # ASE is Z-up. Match the unscaled, right-handed POL coordinates in the web renderer.
    path = base.read("skee_path.ase")
    points = []
    for index, x, y, z in re.findall(rb"\*MESH_VERTEX\s+(\d+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)", path):
        if int(index) != len(points):
            raise ValueError("Unordered ski route")
        points.append((float(x), float(z), -float(y)))
    if len(points) < 1560:
        raise ValueError("Incomplete ski route")
    folder = "subgame/skee/"
    prizes = [int(s) for s in base.read(folder+"skee_sav.sv").split()]
    models = dict(course="scene/m22-6", ball="ball/ball")
    models.update({f"rock{i}": f"obstruct/obstruct{i}" for i in range(6)})
    meshes = {k: base.ids[folder+"skeescene/"+v+".pol"] for k, v in models.items()}
    meshes["board"] = base.ids[folder+"weapon/j13.pol"]
    meshes.update({str(i): items[i]["mesh"] for i in prizes})
    clips = ["c01"]+[f"h0{i}" for i in range(1, 7)]
    # Native LoadSlider measures 101's initial Z01 action, before switching
    # to H02. Use whole-action GameBox bounds, not a rendered animation frame.
    bounds = {k: mv3.parse(base.read(f"role/101/{k}.mv3"), collision=True)["bounds"]
              for k in ["z01", *clips[1:]]}
    for key, index in meshes.items():
        if key not in ("course", "board"):
            bounds[key] = pol.single_node_bounds(base.read(base.entries[index].path.casefold()))
    for key, box in bounds.items():
        if not all(map(isfinite, box)) or any(box[i] > box[i+3] for i in range(3)):
            raise ValueError(f"无效的滑雪碰撞框 {key}")
    return dict(points=points, prizes=prizes, meshes=meshes, bounds=bounds,
                actions={"101": {k: base.ids[f"role/101/{k}.mv3"] for k in clips}})
