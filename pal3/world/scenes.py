"""PAL3 scene assembly. All references resolve inside indexed game archives."""
from array import array
from base64 import b64encode
from functools import partial
from math import ceil, isfinite, sqrt
from struct import Struct, unpack_from

from PIL import Image

from pal3.assets import cpk, mv3, pol, textures
from pal3.game import spell_effects
from pal3.world import forest, maze, scene_effects, scene_npcs, scene_scripts, vegetation
from pal3.world.scene_motion import cvd

HEADER = Struct("<4sHHIHI32s32s32siii")
LIGHT = Struct("<48x3f4xi3f4x16xi4x8x2f8xi12x")
GHOST_SOUNDS = {"wc014", "wc022"}
TILE = Struct("<fBB2x")
CITIES = dict(zip("Q01 Q02 Q03 Q04 Q05 Q06 Q07 Q08 Q09 Q10 Q11 Q12 Q13 Q14 Q15 Q16 Q17".split(),
                  "渝州 宾化 镇江 蓬莱御剑堂 唐家堡 德阳 安宁村 蜀山派 雷州 神界天门 蛮州 古城镇 酆都 鬼界外围 雪岭镇 安溪 船".split()))
CITIES.update(zip("M01 M02 M03 M04 M05 M06 M08 M09 M10 M11 M15 M16 M17 M18 M19 M20 M21 M22 M23 M24 M25 M26".split(),
                  "璧山 九龙坡 大渡口 船·长江 船·海 蓬莱 九顶山 霹雳堂总舵 古藤林 蜀山故道 神魔之井 神树 锁妖塔 草海 灵山仙人洞 熔岩地狱 黄泉路 冰风谷 海底城 剑冢 新仙界 星森".split()))
YUZHOU = {"b":"北部", "ba":"北部", "x":"西南", "xa":"西南", "s":"上层", "sa":"上层",
          "d":"东部", "y":"永安当", "ya":"永安当", **{str(i):"新安当" for i in range(1,5)},
          "bn07":"豪华民居一楼", "bn08":"豪华民居二楼", "yn07":"永安当厨房地下室",
          "yn11":"大仓库一层", "yn12":"大仓库二层", "yn13":"大仓库三层",
          "yn14":"小仓库一层", "yn15":"小仓库二层"}


def water_timing(config):
    fields = config.split()
    if len(fields) == 2 and all(value.isdigit() and len(value) <= 5 for value in fields):
        frames, ms = map(int, fields)
        if 1 <= frames <= 99 and 1 <= ms <= 60000:
            return frames, ms
    return 30, 50


def text(raw):
    return raw.split(b"\0")[0].decode("gb18030", "replace").casefold()


def ambient_sounds(raw):
    """Each PAL3 type-43 object has its own script id and post-play gap."""
    count, start = HEADER.unpack_from(raw)[4:6]
    if start + 620 * count > len(raw):
        raise ValueError("SCN 条目越界")
    for j in range(start, start + 620 * count, 620):
        if raw[j + 72] == 43:
            yield dict(id=raw[j], name=text(raw[j+4:j+36]), active=bool(raw[j+1]),
                       pos=unpack_from("<3f", raw, j+40),
                       gap=max(0, unpack_from("<i", raw, j+76)[0]) / 1000)


class Archive:
    def __init__(self, pack, path, entries):
        self.pack, self.path, self.entries = pack, path, entries
        self.ids = {entry.path.casefold(): i for i, entry in enumerate(entries)}

    def read(self, key):
        return cpk.read(self.path, self.entries[self.ids[key]])

    def texture(self, directory, name):
        key = name.casefold()
        stem = key.rsplit(".", 1)[0]
        for folder in dict.fromkeys([directory, directory.split("/")[0]]):
            for filename in [key, *(s + ext for s in (stem, stem.rstrip()) for ext in textures.EXTENSIONS)]:
                path = f"{folder}/{filename}"
                if path in self.ids:
                    return path

    def catalog(self):
        city = self.path.stem.upper()
        for key, idx in self.ids.items():
            if not key.endswith(".scn"):
                continue
            raw = cpk.read(self.path, self.entries[idx], 0, min(HEADER.size, self.entries[idx].size))
            if len(raw)<HEADER.size or raw[:4]!=b"SCN\0":
                continue
            *_, owner, _, model, kind, light, sky = HEADER.unpack(raw)
            if text(owner).upper()!=city:
                continue
            code, model = key[:-4], text(model)
            main = f"{model}/{model}.pol"
            night = f"{model}/1/{model}.pol"
            path = night if light == 1 and night in self.ids else main
            if path not in self.ids:
                continue
            area = YUZHOU.get(code, YUZHOU.get(model)) if city=="Q01" else None
            if city=="Q01" and not area:
                area = {"yn":"永安当内景", "bn":"北部内景", "xn":"西南内景", "1n":"新安当内景",
                        "dn":"东部内景", "sn":"上层内景"}.get(model[:2])
            label = area or {0:"外景", 1:"室内", 2:"迷宫"}.get(kind, "场景")
            if city=="Q01" and model=="yn01":
                label = "永安当当铺大厅"
            if city=="Q04":
                label = {"q04":"御剑堂 · 事变前或后期重返", "q04p":"御剑堂 · 事变后",
                         "n01":"大殿 · 事变前", "n03":"大殿 · 事变后",
                         "n02":"丹室", "n02a":"丹室 · 事变前", "n02b":"丹室 · 事变后"}.get(code,label)
            if city=="Q08":
                label = {"q08f":"初入蜀山 · 敌对弟子","q08p":"无极阁后 · 友善弟子",
                         "q08":"蜀山外景 · 友善弟子","qn03":"凝气 · 知月商店（前期）",
                         "qn03a":"凝气 · 知月商店（后期）","hn01":"无极阁","hn01a":"无极阁"}.get(code,label)
            layout = "shushan" if city=="Q08" and code in ("q08","q08f","q08p") else model
            yield dict(layout=layout,pack=self.pack, id=idx, city=city, title=CITIES.get(city,city),
                       # Q01/SA uses the daytime POL even though its SCN requests night.
                       code=code.upper(), label=label, path=path, night=path==night, scnNight=light==1,
                       nav=f"{model}/{model}.nav", sky=sky, indoor=kind==1, maze=kind==2)


def actor_lights(archive, path):
    """Read the selected POL's LGT, keeping global fill separate from local lamps."""
    key = path[:-3]+"lgt"
    if key not in archive.ids:
        return None
    data = archive.read(key)
    if len(data)<4 or len(data)!=4+unpack_from("<I",data)[0]*LIGHT.size:
        return None
    global_lights, lamps = [], []
    for x,y,z,kind,r,g,b,diffuse,start,end,shape in LIGHT.iter_unpack(data[4:]):
        if not diffuse or kind not in (0,1,2) or shape not in (0,1):
            continue
        if not all(map(isfinite,(x,y,z,r,g,b,start,end))) or min(r,g,b)<0 or not r+g+b:
            continue
        # Unbounded records use FLT_MAX**.5. Finite spot cones are for the
        # baked scenery, not omnidirectional fill (notably under Q14).
        if kind==2 or end>=1e18:
            global_lights.append((r,g,b))
        elif kind==0 and 0<=start<end:
            lamps.append(dict(pos=[x,y,z],rgb=[r,g,b],start=start,end=end))
    primary = sorted(global_lights,key=sum,reverse=True)[:2]
    return dict(primary=primary,lamps=lamps)


def bake(groups, archive, directory):
    """Pack the original UV0 maps into shelves. No mipmaps across tile edges."""
    names = {name for g in groups for _, name in g["lights"] if name}
    tiles = {}
    missing = []
    for name in sorted(names):
        path = archive.texture(directory, name)
        if not path:
            missing.append(name)
            continue
        tile = textures.decode(archive.read(path)).convert("RGB")
        tiles[name] = tile
    pixels = sum(t.width*t.height for t in tiles.values())
    width = max(256, max((t.width for t in tiles.values()), default=0),
                1 << (ceil(sqrt(pixels)) - 1).bit_length())
    locations = {}
    x, y, row = 0, 0, 0
    for name, tile in sorted(tiles.items(), key=lambda t: -t[1].height):
        if x+tile.width>width:
            x, y, row = 0, y+row, 0
        locations[name] = (x, y, tile.width, tile.height)
        row = max(row, tile.height)
        x += tile.width
    height = y+row+1
    if max(width,height)>8192:
        raise ValueError("光照图集过大")
    image = Image.new("RGB", (width, height), (128,128,128))
    for name, tile in tiles.items():
        image.paste(tile, locations[name][:2])
    for group in groups:
        uv = group["uvLight"]
        runs = group.pop("lights")
        runs.append((len(uv)//2, ""))
        for (start, name), (end, _) in zip(runs, runs[1:]):
            x, y, w, h = locations.get(name, (0,height-1,1,1))
            for j in range(2*start,2*end,2):
                # Clamp to texel centres to prevent linear filtering from leaking.
                uv[j] = (x + min(w-.5,max(.5,uv[j]*w))) / width
                uv[j+1] = (y + min(h-.5,max(.5,uv[j+1]*h))) / height
    return dict(count=len(tiles), width=width, height=height, missing=missing), textures.webp(image)


def navigation(raw, journey=False, bee=None, *, npc_mesh=False, poses=(), surface=False, lotus_bank=False):
    if len(raw)<14 or raw[:4]!=b"NAV\0" or raw[4] not in (1,2):
        raise ValueError("无效 NAV")
    r = mv3.Reader(raw)
    r.take(unpack_from("<I",raw,6)[0])
    layers = []
    for _ in range(raw[5]):
        if raw[4]==2:
            portals = list(Struct("<4i").iter_unpack(r.take(128)))
        x,y,z,w,h = unpack_from("<3fII", r.take(32), 12)
        if not w or not h or w*h>4000000:
            raise ValueError("无效 NAV 范围")
        tiles = r.take(w*h*TILE.size)
        # PAL3 M01/1 only. These unsupported jump markers cut the level
        # lotus path in two. Keep the original heights and obstacle margins.
        if lotus_bank and not layers and w > 226 and h > 238:
            tiles = bytearray(tiles)
            for row in range(235, 239):
                for col in range(223, 227):
                    offset = (row*w+col)*TILE.size
                    if tiles[offset+5] == 1 and tiles[offset+4] > 1:
                        tiles[offset+5] = 7  # grass
        # Fixed 12-unit grid. A sentinel separates obstacles from negative ground.
        heights = array("f", (v if distance and floor!=1 and isfinite(v) else -99999
                              for v, distance, floor in TILE.iter_unpack(tiles)))
        layers.append(dict(x=x,z=z,w=w,h=h,heights=heights))
        if npc_mesh:
            layers[-1]["_tiles"] = tiles
        if len(layers)==1:
            # Preserve scripted placements on obstacles without opening a walkable path.
            for u,v in poses:
                if 0 <= u < w and 0 <= v < h:
                    index = v*w+u
                    height = TILE.unpack_from(tiles,index*TILE.size)[0]
                    if isfinite(height):
                        layers[0].setdefault("poseHeights", {})[index] = height
        if bee and bee[0]==len(layers)-1 and 0<=bee[1]<w and 0<=bee[2]<h:
            # M10/2 sends the bee over a blocked tile. Read its real altitude
            # without adding it to the walkable grid.
            altitude = TILE.unpack_from(tiles,(bee[2]*w+bee[1])*TILE.size)[0]
            if isfinite(altitude):
                layers[-1]["beeHeight"] = altitude
        if journey:
            layers[-1]["portals"] = [rect for rect in portals if any(rect)] if raw[4]==2 else []
        elif raw[4]==2 and any(any(rect) for rect in portals):
            # Preserve the explorer's movement rules. Atlas-only stair
            # markers must not change the collision radius in towns.
            layers[-1]["mapPortals"] = [rect for rect in portals if any(rect)]
        if journey or surface:
            layers[-1]["floor"] = b64encode(bytes(tiles[5::8])).decode("ascii")
        if journey:
            layers[-1]["distance"] = b64encode(bytes(tiles[4::8])).decode("ascii")
    # NAV faces include floor triangles beneath counters and other blocked tiles.
    faces = unpack_from("<I", raw, 10)[0]
    if npc_mesh and faces and faces < len(raw):
        r.take(faces-r.pos)
        for layer in layers:
            nv, nf = unpack_from("<HH", r.take(4))
            layer["_vertices"] = list(Struct("<3f").iter_unpack(r.take(12*nv)))
            layer["_faces"] = list(Struct("<3H").iter_unpack(r.take(6*nf)))
    return layers


def encode_layers(layers):
    for layer in layers:
        for key in ("_tiles","_faces","_vertices"):
            layer.pop(key, None)
        layer["heights"] = b64encode(layer["heights"]).decode("ascii")


def build(info, archive, base, journey=False):
    raw = archive.read(info["code"].casefold()+".scn")
    _, _, npc_count, npc_start, count, start, *_ = HEADER.unpack_from(raw)
    if start+count*620>len(raw) or npc_start+npc_count*456>len(raw):
        raise ValueError("SCN 条目越界")
    script_path = info["city"].lower()+".sce"
    sce = archive.read(script_path) if script_path in archive.ids else b""
    blocks = scene_scripts.scripts(sce)
    exits = scene_scripts.exits(raw,start,count,blocks,info)
    doors = {e["id"] for e in exits if e["door"]}
    path = info["path"]
    directory = path.rsplit("/",1)[0]
    place = None
    if info["city"] == "M10" and path.lower() == f"{directory}/{directory}.pol":
        place = partial(forest.ground, directory)
    scene = pol.parse(archive.read(path), lighting=True, split_panels=True, place=place,
                      trees=vegetation.tree_atlases(info["city"], directory) if not info["indoor"] else None,
                      align_roof=info["city"]=="M25" and path.lower()=="2/2.pol")
    scene["actorLights"] = actor_lights(archive,path)
    if not journey:
        scene["ambientSounds"] = list(ambient_sounds(raw))
    scene["atlas"], webp = bake(scene["groups"], archive, directory)
    title = f"_ylf_{info['city']}_{info['code']}".lower()
    bee = next((args for name,ops in blocks.values() if name.lower()==title
                for _,op,args in ops if op==154), None)
    poses = set()
    if info["city"]=="M25" and info["code"]=="1":
        for _, op, args in blocks.get(1501, ("", []))[1]:
            if op==21 and args[0] in (1,2):
                poses.add((args[1],args[2]))
    # PAL3 only. 140 controls the native weather independently of snow on the ground.
    snow = info["code"] in {"Q15": ("Q15",), "M08": ("1A", "1B"),
                            "M22": ("1", "2", "3", "4", "5")}.get(info["city"], ())
    if snow:
        scene["winter"] = dict(pack=base.pack, texture=base.ids.get("effect/snow.dds"))
    region = info["city"]+"_"+info["code"]
    ground = vegetation.GROUND.get(region)
    scatter = vegetation.SCATTER.get(region)
    layers = navigation(archive.read(info["nav"]), journey or info["maze"], bee,
                        lotus_bank=region=="M01_1", npc_mesh=bool(npc_count), poses=poses,
                        surface=snow or bool(ground or scatter)) if info["nav"] in archive.ids else []
    if (ground or scatter) and layers:
        clear = vegetation.clearings(raw, start, count, blocks, layers, npc_start, npc_count)
        if ground:
            scene["plants"] = dict(ground=ground.split(), clear=clear)
        if scatter:
            scene["scatter"] = {key: value.split() for key, value in scatter.items()}
            if not ground:
                scene["scatter"]["clear"] = clear
    materials, ids, missing = [], {}, set()

    water = []

    def material(source, image):
        key = (source.pack, image)
        if key not in ids:
            ids[key] = len(materials)
            materials.append(dict(pack=source.pack,id=source.ids[image],path=image))
        return ids[key]

    def bind(data, source, folder):
        first = None
        for group in data["groups"]:
            name = group["material"]
            image = source.texture(folder,name)
            if not image:
                # Keep the roof's original lightmap and UVs with the default
                # opaque white diffuse, just as in Pal3.Unity's POL shader.
                if data is scene and pol.white_diffuse(info["city"], path, name):
                    group["material"] = len(materials)
                    materials.append(dict(pack=source.pack, id=None, path=folder+"/"+name, whiteDiffuse=True))
                    continue
                if name:
                    missing.add(folder+"/"+name)
                group["material"] = -1
                continue
            group["material"] = material(source, image)
            if source is archive and image.endswith("/w0001.dds"):
                first = image
        # Keep the original terrain slots stable. Drainable pools (e.g. M09)
        # first bind the same room-local sequence on an SCN prop instead.
        if first and not water:
            config = first[:-6]+"_cfg.txt"
            count_frames, interval = water_timing(archive.read(config) if config in archive.ids else b"")
            # Default duration is implicit to keep existing retail scene URLs byte-stable.
            if interval != 50:
                scene["waterInterval"] = interval
            for j in range(1, count_frames+1):
                frame = first[:-6]+f"{j:02d}.dds"
                if frame not in archive.ids:
                    break
                water.append(material(archive, frame))
        return pol.encode(data)

    bind(scene,archive,directory)
    # A companion to the terrain, independent of SCN object placements.
    companion = path[:-4]+".cvd"
    if companion in archive.ids:
        environment = cvd(archive.read(companion), True, environment=True)
        scene["environment"] = bind(environment, archive, directory)["groups"]
    # The sailing hull is an independent subgame asset, not Q17's deck.
    hull = "subgame/row/q17/q17/q17.pol"
    if info["city"] in ("M04", "M05") and hull in base.ids:
        scene["hull"] = bind(pol.parse(base.read(hull)),base,hull.rsplit("/",1)[0])["groups"]
        bar = "subgame/row/bar_2.tga"
        if bar in base.ids:
            scene["hullBar"] = dict(pack=base.pack, id=base.ids[bar])
    models, motions = {}, {}
    instances = []
    # Object numbers belong to an SCN, even when rooms share POL and NAV.
    scene["pickups"] = [dict(id=raw[j], active=bool(raw[j+1]), level=raw[j+74],
                             pos=unpack_from("<3f",raw,j+40), params=unpack_from("<3i",raw,j+76))
                        for j in range(start,start+620*count,620) if raw[j+72]==24 and raw[j+2]]
    if (info["city"], info["code"]) == ("M22", "3"):
        # The crystal appears at the end of the awakening scene. Only the
        # explorer previews this milestone. Live story uses opcode 85 itself.
        ops = blocks[1005][1]
        for i, (_,op,args) in enumerate(ops):
            if op == 85 and args[1]:
                stage = next((a[1] for _,cmd,a in ops[i+1:] if cmd==13 and a[0]==32768), None)
                for obj in scene["pickups"]:
                    if obj["id"] == args[0] and not obj["active"] and stage is not None:
                        obj["after"] = stage
    scene["treasures"] = [dict(id=raw[j], item=unpack_from("<i",raw,j+76)[0],
                               pos=unpack_from("<3f",raw,j+40), level=raw[j+74])
                          for j in range(start,start+620*count,620)
                          if raw[j+1] and raw[j+72]==24 and unpack_from("<i",raw,j+80)[0]==1]
    # A scene's category controls saving and field items. A cabin and
    # Deyang's outdoor map also have physical SCN push triggers.
    if info["maze"] or any(raw[j+72] == 11 for j in range(start,start+620*count,620)):
        scene["mechanisms"] = maze.collect(raw, start, count, sce)
    # Journey owns the full SCE. In the explorer expose only self-contained
    # recovery triggers, not unrelated switches such as the cabin shop.
    if not journey and region in {"Q04_Q04", "Q04_Q04P", "Q10_Q10", "Q17_N02"}:
        for j in range(start, start+620*count, 620):
            if raw[j+72] != 0 or not raw[j+1]:
                continue
            obj = maze.read(raw, j)
            key = obj["script"]
            if key not in blocks:
                continue
            ops = blocks[key][1]
            if ({op for _, op, _ in ops} <= {1, 20, 23, 27, 54, 68, 71, 142, 143, 144}
                    and [tuple(a) for _, op, a in ops if op == 54] == [(6, 0), (6, 2)]
                    and any(op == 143 and a[0] == 457 for _, op, a in ops)):
                events = scene.setdefault("mechanisms", dict(objects=[], programs={}, jumpAreas=[]))
                events["objects"].append(dict(obj, recovery=True))
                events["programs"][key] = scene_scripts.program(sce, key)
    if info["maze"]:
        scene["bee"] = bee
        if info["city"] != "M22" and 2101 in blocks:
            scene["earthOrb"] = scene_scripts.program(sce, 2101)
        # The upstream room reads the downstream lever on every entry.
        if info["city"] == "M09" and info["code"] == "1":
            for key, (name, _) in blocks.items():
                if name.lower() == "_m09_1":
                    scene["mechanisms"]["programs"][key] = scene_scripts.program(sce, key)
                    scene["mechanisms"]["init"] = key
                    break
        marker = "object/g03.cvd"
        if marker in base.ids and any(o["kind"] == 23 and o["params"][1] == 0 for o in scene["mechanisms"]["objects"]):
            models[marker] = bind(cvd(base.read(marker), True), base, "object")["groups"]
        if any(o["kind"] == 12 and o["params"][0] == 1 for o in scene["mechanisms"]["objects"]):
            fog, = spell_effects.particle(base, "effect/gbparticle/poisonfog.par")
            fog["material"] = len(materials)
            materials.append(dict(pack=base.pack, id=fog["map"], path="partexture/smoke.jpg"))
            scene["poisonFog"] = fog
    scene["camps"] = []
    for offset in range(start,start+620*count,620):
        if raw[offset+72] == 16 and raw[offset+1]:
            item = maze.read(raw, offset)
            for _, op, args in blocks.get(item["script"], ("", []))[1]:
                if op == 106:
                    scene["camps"].append(dict(pos=item["pos"], level=item["level"],
                                               id=item["id"], direction=args[0]))
        name = text(raw[offset+4:offset+36])
        dormant = not raw[offset+1]
        if dormant and not journey and not info["maze"] and not (info["city"]=="Q01" and info["code"] in ("YN09","YN09A","1N07A")):
            continue
        if raw[offset+72]==24 and unpack_from("<i",raw,offset+80)[0]==1:
            continue
        if not name or name.startswith("+") or raw[offset+72]==43:
            continue  # inactive, logical trigger or sound emitter
        if name.startswith("_"):
            source = archive
            local = directory+"/"+name
            key = local if local in source.ids else directory.split("/")[0]+"/"+name
        elif name.endswith((".pol",".cvd")):
            source, key = base, "object/"+name
        else:
            source, key = base, f"item/{name}/{name}.pol"
        if key not in source.ids or not key.endswith((".pol",".cvd")):
            missing.add(key)
            continue
        # The same CVD may also be used by a triggered object in this scene.
        kind = raw[offset+72]
        door = raw[offset] in doors and kind==14
        # SCN parameter 1 separates triggered animations from occasional
        # environmental motion even when the CVD file is identical.
        motion = "rest"
        if door:
            motion = "door"
        elif kind in (1, 2) and raw[offset+2]:
            motion = "shake" if kind==1 else "fall"
        elif (journey and kind==41) or (info['maze'] and kind in maze.KINDS):
            motion = "door"
        elif kind==17:
            motion = "script" if unpack_from("<i",raw,offset+80)[0] else "ambient"
        elif kind==25:
            motion = "loop"
        animated = motion!="rest"
        model_key = key+"#rest" if key.endswith(".cvd") and not animated else key
        if door:
            model_key += "#door"
        if model_key not in models:
            try:
                model = cvd(source.read(key), animated) if key.endswith(".cvd") else pol.parse(source.read(key))
                models[model_key] = bind(model,source,key.rsplit("/",1)[0])["groups"]
            except ValueError:
                missing.add(key)
                continue
        x,y,z,yaw = unpack_from("<4f",raw,offset+40)
        pitch = unpack_from("<f",raw,offset+388)[0]
        if all(map(isfinite,(x,y,z,yaw,pitch))):
            if kind in (3, 13):
                head = key[:-4]+"a.pol"
                if head in source.ids and head not in models:
                    models[head] = bind(pol.parse(source.read(head)), source, head.rsplit("/",1)[0])["groups"]
                if kind == 13:
                    pitch = 0
            if kind == 26:
                # The mesh suffix is not always the SCN element (two original exceptions).
                broken = key.replace("wz02_", "wz20_")
                if broken != key and broken in base.ids and broken not in models:
                    models[broken] = bind(cvd(base.read(broken), True), base, "object")["groups"]
            if kind == 37:
                closed = key.replace("1.pol", "2.pol")
                if closed in source.ids:
                    if closed not in models:
                        models[closed] = bind(pol.parse(source.read(closed)), source, closed.rsplit("/",1)[0])["groups"]
                    instances.append(dict(key=closed, pos=[x,y,z], yaw=yaw, pitch=pitch, closedFlower=raw[offset],
                                          dormant=True, playback="rest"))
            instance = dict(key=model_key,pos=[x,y,z],yaw=yaw,pitch=pitch,objectId=raw[offset],door=door,dormant=dormant,
                            playback=motion if key.endswith(".cvd") else "rest")
            if kind == 25 and key.endswith(".pol") and not unpack_from("<i",raw,offset+76)[0]:
                instance.update(general=True,level=raw[offset+74])
            if motion in ("shake", "fall"):
                instance.update(level=raw[offset+74], times=raw[offset+2], solid=not raw[offset+37])
            instances.append(instance)

    scene_npcs.populate(scene, raw, npc_start, npc_count, layers, base, sce, info, journey,
                        models, motions, bind, instances, missing)
    if info["sky"]:
        sky = f'{info["sky"]:02d}'
        files = [f"effectscn/skybox/{sky}/{sky}_{side}.dds" for side in ("lf","rt","up","dn","bk","fr")]
        if all(f in base.ids for f in files):
            scene["skybox"] = dict(pack=base.pack, faces=[base.ids[f] for f in files])
    encode_layers(layers)
    effects = scene_effects.collect(raw,start,count,base,materials)
    attached = None
    for effect in effects:
        # +4 placements are owned by the SCN object (SCE 85), independently
        # of one-shot SCE 143 casts. Keep initially invisible ones addressable.
        if effect["kind"] == 4 and "quads" not in effect and effect["group"] != 275:
            if attached is None:
                table = scene_effects.flex_table(base.read("cbdata/flexeff.data"))
                attached = spell_effects.group_reader(base, table, b"", set())
            program = effect["program"] = attached(effect["group"], "source")
            for node in program["nodes"]:
                node["map"] = material(base, base.entries[node["map"]].path.casefold())
        if effect["kind"] == 4 and effect["group"] == 275:
            cage = effect["cage"] = spell_effects.cage(base)
            for node in (cage, *cage["discs"]):
                node["material"] = material(base, base.entries[node.pop("map")].path.casefold())
        key = effect.get("model")
        if not key or key in models:
            continue
        if key not in base.ids:
            missing.add(key)
            continue
        models[key] = bind(pol.parse(base.read(key)),base,key.rsplit("/",1)[0])["groups"]
    scene.update(exits=exits,effects=effects,materials=materials, models=models, motions=motions, water=water,
                 instances=instances,layers=layers,missing=sorted(missing))
    return scene,webp
