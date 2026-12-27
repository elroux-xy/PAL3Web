"""Original PAL3 combat arenas, camera, formation and presentation resources."""
import re
from configparser import ConfigParser
from struct import unpack_from

from pal3.assets import pol
from pal3.game import spell_effects
from pal3.world import scenes


# Weapon swings, ordinary/guard reactions and the PAL3 GDB monster cues.
SOUNDS = (frozenset(("wa003", "wa004", "wa006")) | frozenset(f"wd{i:03}" for i in range(1, 23)) |
          frozenset(f"wd{i:03}" for i in (*range(23, 31), *range(121, 135))) |
          frozenset(f"we{i:03}" for i in (*range(15, 21), *range(35, 44), 47, 49)))


def opening_shots(data, index):
    """Entry and formation tracks, including the camera following the ally center."""
    # flexcam.dat has 2000 tagCCT records, one use byte each and 100 lists.
    if len(data) != 430000 or index not in (0, 6, 7, 20):
        raise ValueError("Invalid PAL3 opening camera data")
    shots = []
    for task in unpack_from("<50i", data, 410000 + index * 200):
        if task == -1:
            break
        if not 0 <= task < 2000:
            raise ValueError("Invalid PAL3 camera task index")
        offset = task * 204
        flags = {i for i, value in enumerate(data[offset+88:offset+103]) if value}
        expected = {6: {1, 2, 6, 13}, 7: {1, 2, 4}}.get(index, {0, 1, 2, 4})
        if flags - {12} != expected:
            raise ValueError("Unsupported opening camera movement")
        seconds, *poses = unpack_from("<13f", data, offset + 28)
        # Each pose is x, y, z, yaw, pitch, roll. Bit 12 enables CTrail.
        shots.append(dict(ms=round(seconds * 1000), start=poses[:6], end=poses[6:], trail=12 in flags))
    if not shots:
        raise ValueError("Empty PAL3 opening camera list")
    return shots


def catalog(pack):
    def read(path):
        return pack.read("datascript/" + path).decode("gb18030")

    def section(path, key):
        ini = ConfigParser(interpolation=None, strict=False, inline_comment_prefixes=(";",))
        ini.read_string(read(path))
        return ini[key]

    levels = section("combat.ini", "Level")
    # PAL3 provides levels 1..99. BattleDefinitionCompiler reserves INT_MAX for 100.
    experience = [0] + [levels.getint(str(i)) for i in range(1, 100)] + [2**31 - 1]
    if any(x is None for x in experience) or experience != sorted(experience):
        raise ValueError("Invalid PAL3 level thresholds")
    roles = section("combat.ini", "RolePos")
    camera = section("cbcam.ini", "DefaultCam0")
    def formation(name):
        config = section("combat.ini", name)
        return {key: config.getfloat(key) for key in ("x", "z", "radius", "roll")}

    lineup = dict(ally=formation("FiveLineup"), enemy=formation("EnemyFiveLineup"),
                  ring=pack.ids["cbscene/fivelineup.tga"], center=pack.ids["cbscene/fivelineup_center.tga"])
    flex = pack.read("cbdata/flexcam.dat")
    language = dict(re.findall(r"(?m)^\s*(\w+)[ \t]*\$([^&\r\n]+)&", read("lang.txt")))
    opening = dict(shots={i: opening_shots(flex, i) for i in (0, 6, 7, 20)},
                   escape=[language["FleeFail"], language["FleeSuccess"]],
                   ally=dict(text=language["WeSneakAttackEnemy"], panel=pack.ids["ui/combat/tricknameback.tga"]),
                   enemy=dict(text=language["EnemySneakAttackUs"], panel=pack.ids["ui/combat/tricknameback2.tga"]))
    positions = [[roles.getfloat(f"Role{i}-{axis}") for axis in "xz"] for i in range(11)]
    arenas = []
    header = read("combatscn.txt").split("END", 1)[0]
    for code, element, name in re.findall(r"(?im)^(z\d+[a-z]?)\s+\$([1-5])&[ \t]*//([^\r\n]+)", header):
        code = code.lower()
        path = f"cbscene/{code}/{code}.pol"
        if path in pack.ids:
            arenas.append(dict(code=code, name=name.strip(), element=int(element), path=path))
    result = {}
    hud = {"state/swordstar": pack.ids[pack.texture("effect", "flareblue3.bmp")],
           "gameover": pack.ids["ui/gameover/di.tga"]}
    actions = {}
    icons = {}
    for path, idx in pack.ids.items():
        if path.startswith(("ui/combat/state/", "ui/combat/control/")) and path.endswith(".tga"):
            hud[path[10:-4]] = idx
        if path.startswith("ui/combat/result/") and path.endswith(".tga"):
            result[path[17:-4]] = idx
        if path.startswith("ui/combat/attacksequen/") and path.endswith(".tga"):
            icons[path.split("/")[-1][:-4]] = idx
        match = re.fullmatch(r"role/(\w+)/(z\d+|x[123]|g|b)\.mv3", path)
        if match:
            actions.setdefault(match[1], {})[match[2]] = idx
    return dict(experience=experience, arenas=sorted(arenas, key=lambda a: a["code"]), positions=positions,
                camera={key: camera.getfloat(key) for key in ("x", "y", "z", "yaw", "pitch")},
                victory=spell_effects.shots(flex, 3), swordPreview=spell_effects.shots(flex, 13)[:5],
                lineup=lineup, opening=opening, hud=hud, actions=actions, icons=icons, result=result, pack=pack.pack)


def water_animation(pack, folder, maps):
    # Only animate the sequence actually referenced by this POL. Z04/04A/07
    # start at frame 30. Keep the original slot for the initial still.
    for path, slot in maps.items():
        directory, name = path.rsplit("/", 1)
        if directory != folder or name.split(".")[0] not in ("w0001", "w0030"):
            continue
        config = f"{folder}/w00_cfg.txt"
        count, ms = scenes.water_timing(pack.read(config) if config in pack.ids else b"")
        frames = []
        for i in range(1, count + 1):
            frame = pack.texture(folder, f"w00{i:02}.tga")
            if frame and frame.startswith(folder + "/"):
                frames.append(pack.ids[frame])
        if len(frames) > 1 and pack.ids[path] in frames:
            return dict(slot=slot, frames=frames, first=frames.index(pack.ids[path]),
                        interval=ms, reverse=len(frames) < count)


def arena(pack, info):
    folder = info["path"].rsplit("/", 1)[0]
    data = pol.parse(pack.read(info["path"]), lighting=True)
    data["atlas"], webp = scenes.bake(data["groups"], pack, folder)
    maps = {}
    for part in data["groups"]:
        path = pack.texture(folder, part["material"])
        part["material"] = maps.setdefault(path, len(maps)) if path else -1
    data["maps"] = [pack.ids[path] for path in maps]
    water = water_animation(pack, folder, maps)
    if water:
        data["water"] = water
    elif folder == "cbscene/z28" and "cbscene/z28/shui.dds" in maps:
        # Still pond. The leaves have their own slot, not part of the ripple.
        data["pondSlot"] = maps["cbscene/z28/shui.dds"]
    return pol.encode(data), webp
