"""SCN actors, their authored travel and the assets used for each pose."""
from configparser import ConfigParser
from functools import lru_cache
from math import floor, isfinite
from struct import unpack_from

from pal3.game import game_data
from pal3.world import scene_motion, scene_scripts


@lru_cache(maxsize=2)
def fields(base):
    data = game_data.database(base.read("cbdata/pal3_softstar.gdb"))
    return {m["id"]: m["field"] for m in data["monsters"]}


@lru_cache(maxsize=512)
def action_files(base, role):
    """Role INI wins over legacy numbered sets. MOVs may switch meshes."""
    folder = f"role/{role}/"
    files = {}
    for name in (role, *(f"{i:02}" for i in range(10))):
        path = folder+name+".ini"
        if path not in base.ids:
            continue
        cfg = ConfigParser(interpolation=None, strict=False)
        cfg.read_string(base.read(path).decode("gb18030","replace").lower())
        mesh = cfg.get("actor","mesh",fallback="")
        for section in cfg.sections():
            if not section.startswith("action_"):
                continue
            entry = cfg[section]
            file = entry["file"]
            if file.endswith(".mv3"):
                files.setdefault(entry["name"],(folder+file,None))
            elif mesh and file.endswith(".mov"):
                files.setdefault(entry["name"],(folder+file,folder+mesh))
        if name==role and any(not mesh for _,mesh in files.values()):
            break
    return files


def actions(role, files):
    # ActorBase classifies by model, independently of whether this SCN is hostile.
    if role.startswith("1"):
        return "c01", "c02"
    monster = not role.startswith("2")
    idle = "z0" if monster and "z0" in files else "z1" if "z1" in files else "z2"
    return idle, "z4" if monster and "z4" in files else "z3"


# Pal3.Unity Direction enum order, starting south in GameBox coordinates.
SPAWN_STEPS = ((0,-1),(1,-1),(1,0),(1,1),(0,1),(-1,1),(-1,0),(-1,-1))


def cell(layer, x, z):
    return floor((x-layer["x"])/12), floor((z-layer["z"])/12)


def spawn_height(layer, u, v, *, monster=True):
    if 0 <= u < layer["w"] and 0 <= v < layer["h"]:
        index = u+v*layer["w"]
        y = layer["heights"][index]
        # NAV distance 1 supports a pose, but is reserved for the actor radius.
        # Apply this only at spawn, without changing the shared patrol grid.
        if y != -99999 and (not monster or layer["_tiles"][8*index+4] > 1):
            return y


def resolve_spawn(layers, level, pos, route, hostile, no_turn=False):
    x, _, z = pos
    if level >= len(layers):
        return level, pos
    layer = layers[level]
    u,v = cell(layer,x,z)
    if not (0 <= u < layer["w"] and 0 <= v < layer["h"]):
        return level, pos
    if hostile and no_turn:
        h = unpack_from("<f",layer["_tiles"],8*(u+v*layer["w"]))[0]
        return level, [x,h,z] if isfinite(h) else pos
    h = spawn_height(layer,u,v,monster=hostile)
    if h is not None:
        return level, [x, h, z]
    if hostile:
        for dx, dz in SPAWN_STEPS:
            h = spawn_height(layer,u+dx,v+dz)
            if h is not None:
                return level, [layer["x"]+12*(u+dx+.5), h, layer["z"]+12*(v+dz+.5)]
        if len(layers) == 2 and len(route) >= 2 and spawn_height(layer,u,v,monster=False) is None:
            other = layers[1-level]
            def matches(l, point):
                px, py, pz = point
                height = spawn_height(l,*cell(l,px,pz))
                return height is not None and abs(height-py) < .2
            h = spawn_height(other,*cell(other,x,z))
            if h is not None and all(matches(other,p) and not matches(layer,p) for p in route):
                return 1-level, [x, h, z]
    return level, pos


def stationary_height(layer, x, y, z):
    reference = y
    u,v = floor((x-layer["x"])/12),floor((z-layer["z"])/12)
    if not y and 0 <= u < layer["w"] and 0 <= v < layer["h"] and "_tiles" in layer:
        reference = unpack_from("<f", layer["_tiles"], (u+v*layer["w"])*8)[0]
    nearest = float("inf")
    vertices = layer.get("_vertices", [])
    for i,j,k in layer.get("_faces", ()):
        (ax,ay,az),(bx,by,bz),(cx,cy,cz) = vertices[i],vertices[j],vertices[k]
        area = (bx-ax)*(cz-az)-(cx-ax)*(bz-az)
        if abs(area)<.0001:
            continue
        u = ((x-ax)*(cz-az)-(z-az)*(cx-ax))/area
        v = ((bx-ax)*(z-az)-(bz-az)*(x-ax))/area
        if u>=0 and v>=0 and u+v<=1:
            h = ay+u*(by-ay)+v*(cy-ay)
            if abs(h-reference)<nearest:
                y,nearest = h,abs(h-reference)
    return y


def record(raw, j, base, layers):
    def text(offset, size):
        return raw[j+offset:j+offset+size].split(b"\0")[0].decode("gb18030", "replace").lower()
    role = text(2,32)
    yaw, level, x, z, active, behaviour, script, y = unpack_from("<fIffIIIf", raw, j+68)
    monster = next((m for m in unpack_from("<3I",raw,j+116) if m), 0)
    hostile = raw[j+1] == 2
    count = unpack_from("<i",raw,j+132)[0]
    route = []
    if behaviour == 2 and 0 < count <= 16:
        points = (unpack_from("<3f",raw,j+136+12*i) for i in range(count))
        route = [p for p in points if all(map(isfinite, p))]
    no_turn, loop, speed = unpack_from("<3I",raw,j+328)
    speed = speed or 80
    if hostile and (field := fields(base).get(monster)):
        speed = (0,30,50,100)[min(field["walkLevel"],3)] if field["rangeLevel"] else 0
    pos = [x,y,z]
    legacy = {}
    if behaviour != 3:
        level, pos = resolve_spawn(layers,level,pos,route,hostile,no_turn)
        if hostile and (pos[0],pos[2]) != (x,z):
            legacy["authoredSpawn"] = [x,y,z]
    if behaviour == 0 and not hostile and level < len(layers) and layers[level].get("_faces"):
        height = stationary_height(layers[level],x,y,z)
        if abs(height-pos[1])>.001:
            legacy = dict(oldHeight=pos[1])
        pos = [x,height,z]
    obj = dict(**legacy, actorId=raw[j], role=role, hostile=hostile, monster=monster, enemyCount=raw[j+128],
               behaviour=behaviour, speed=speed, route=route, level=level, pos=pos, yaw=yaw,
               npc=True, pitch=0, dormant=not active, script=script, initial=text(100,16))
    # Hold and NoTurn are independent. Q12/11 has only the former.
    if no_turn:
        obj["noTurn"] = True
    if behaviour == 3:
        obj["loopAction"] = bool(loop)
    return obj


def populate(scene, raw, start, count, layers, base, sce, info, journey,
             models, motions, bind, instances, missing):
    def model(role, action):
        folder = "role/"+role
        track, mesh = action_files(base,role).get(action,(f"{folder}/{action}.mv3",None))
        if track not in base.ids or mesh and mesh not in base.ids:
            return None
        key = mesh+"#"+action if mesh else track
        if key not in models:
            try:
                if mesh:
                    data = scene_motion.actor(base.read(mesh), role, scene_motion.mov(base.read(track)))
                else:
                    data = scene_motion.actor(base.read(key), role)
                models[key] = bind(data,base,folder)["groups"]
                if data.get("motion"):
                    motions[key] = data["motion"]
            except ValueError:
                missing.add(key)
                return None
        return key

    blocks = scene_scripts.scripts(sce)
    name = ("_"+info["city"]+"_"+info["code"]).lower()
    init = next((i for i,(title,_) in blocks.items() if title.lower()==name), None)
    ops = blocks[init][1] if init is not None else []
    preview = not journey and any(op in (21,28,29) for _,op,_ in ops)
    reserve = []
    if preview:
        scene["npcInit"] = dict(program=scene_scripts.program(sce,init), reserve=reserve, talks={
            a[1]:scene_scripts.dialogue(blocks,a[1],base) for _,op,a in ops if op==29})
    for j in range(start,start+456*count,456):
        obj = record(raw,j,base,layers)
        actor, role = obj["actorId"], obj["role"]
        if obj["dormant"] and not journey and not (preview and any(
                op == 28 and a == [actor,1] for _,op,a in ops)):
            continue
        idle, walk = actions(role, action_files(base,role))
        patrol = bool(obj["route"])
        initial = obj["initial"] if obj["behaviour"] == 3 else obj.pop("initial")
        key = next((key for code in dict.fromkeys((idle if patrol else initial,idle,"c01","z1","z2","b"))
                    if code and (key := model(role,code))), None)
        if not key:
            missing.add("role/"+role)
            continue
        obj["key"] = key
        if patrol or obj["hostile"]:
            obj.update(idle=key, idleAction=idle, walkAction=walk)
            if obj["speed"] or obj["hostile"]:
                obj["walk"] = model(role,walk)
            if patrol and obj["speed"] and obj.get("walk"):
                obj["key"] = obj["walk"]
        elif journey and obj["behaviour"] == 3:
            # Q06/1250 releases a scene-only actor without requesting a
            # replacement clip. Supply the idle for RoleEndAction (221).
            commands = blocks.get(obj["script"], ("", []))[1]
            if any(op in (71,221) and args[0]==actor for _,op,args in commands):
                obj["idle"] = model(role,idle)
        obj["talk"] = scene_scripts.dialogue(blocks,obj.pop("script"),base)
        if preview:
            obj["poses"] = {a[1].lower():model(role,a[1].lower()) for _,op,a in ops
                            if op==22 and a[0]==actor}
        (reserve if obj["dormant"] and not journey else instances).append(obj)
    if preview:
        # Non-controlled party members are virtual actors, absent from the SCN list.
        for actor,role in enumerate(("101","104","105","107","102")):
            if not any(op==28 and a==[actor,1] for _,op,a in ops):
                continue
            poses = {a[1].lower():model(role,a[1].lower()) for _,op,a in ops if op==22 and a[0]==actor}
            reserve.append(dict(actorId=actor, role=role, npc=True, key=model(role,"c01"), poses=poses,
                                dormant=True, pos=[0,0,0], level=0, yaw=0, pitch=0, route=[],
                                talk=scene_scripts.dialogue(blocks,0)))
            if actor==2 and any(op==42 and a[0] for _,op,a in ops):
                reserve[-1].update(blue=reserve[-1]["key"],red=model("106","c01"))
