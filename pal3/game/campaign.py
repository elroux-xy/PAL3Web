"""Local SCE programs and SCN interactions for the first journey."""
import re
from struct import unpack_from

from pal3.game.spell_effects import particle
from pal3.world import maze, scene_scripts
from pal3.world.scenes import HEADER, ambient_sounds

# Ship and the two sailing courses. The landing areas use ordinary field scripts.
SAILING = {
    "q17": (("q17","n01","n02","n03","n04"),
            (*range(401,411),1001,1002,1003,1004,1005,1006,1401,1402,1403,1501,1502,1503)),
    "m04": (("1", "2"), (101, 1001)),
    "m05": (("1", "2", "3"), (101, 102, 1001)),
}
SAILING_SOUNDS = {"wc002","wc003","wc005","wc006","wc011","wc017","wc024"}
JOURNEY_SOUNDS = {"wc013","wc014","wc020","wc20","wc022","wa023","we050","wa047","wb006","wb007","wb013","wb016","wc008","wc028","wf007","wc001","wc002","wc004","wc009","wc010","wc011","wc012","wc015","wc016","wc018","wc021","wc023","wc025","wc027","wc030","wd015","we024","wb010","wb019","we045","wc029","wb020","we036","wg010","we020"}


def trade(base, filename):
    key = filename.lower().replace("\\", "/")
    if not key.startswith("dealscript/") or key not in base.ids:
        return None
    source = base.read(key).decode("gb18030", "replace")
    fields = re.findall(r"(?m)^[ \t]*(\w+)[ \t]*\$([^&]+)&", source)
    discounts = []
    for name in ("FIVE","SIX","SEVEN","EIGHT","NINE"):
        offer = re.search(r"(?ms)^"+name+r"\s+(.*?)^#",source)
        if offer:
            discounts.append(dict(re.findall(r"(?m)^[ \t]*(\w+)[ \t]*\$([^&]*)&",offer[1])))
    return dict(discounts=discounts,fields={k:v.replace("\\n", "\n") for k,v in fields},
                stock=[int(v) for k,v in fields if k.lower()=="item_id" and v.isdigit()])


def scene(raw, *, blockers=(), pressure=()):
    _, _, n, start, m, objects, *_ = HEADER.unpack_from(raw)
    entries, monsters, jumps, jump_layers, guards = [], {}, [], {}, []
    for j in range(start,start+456*n,456):
        if raw[j+1] == 4:  # SCN Soldier, independent of model and route
            guards.append(raw[j])
        if raw[j+1] == 2:
            a,b,c,count,respawn = unpack_from("<3IBB",raw,j+116)
            role = raw[j+2:j+34].split(b"\0",1)[0].decode("gb18030").lower()
            monsters[raw[j]] = dict(role=role, ids=[i for i in (a,b,c) if i],
                                    count=count,respawn=bool(respawn))
    for j in range(objects,objects+620*m,620):
        kind = raw[j+72]
        script, = unpack_from("<I",raw,j+128)
        if kind==44 and raw[j+1]:
            rect = unpack_from("<4i",raw,j+56)
            jump_layers.setdefault(raw[j+74], []).append(rect)
            jumps.append(rect)
        # Scripted ladders also need the SCN use count. The mechanism
        # controller delegates the transfer to SCE (YN12/155).
        if kind in maze.KINDS or kind == 25 and raw[j] in blockers or kind == 0 and script in pressure:
            entries.append(maze.read(raw, j))
            continue
        if not script and kind not in (24,42):
            continue
        entries.append(dict(id=raw[j], kind=kind, active=bool(raw[j+1]), level=raw[j+74],
                            mode=raw[j+36], script=script, element=raw[j+75],
                            rect=unpack_from("<4i",raw,j+56), pos=unpack_from("<3f",raw,j+40),
                            params=unpack_from("<6i",raw,j+76), bounds=unpack_from("<6f",raw,j+364),
                            link=unpack_from("<H",raw,j+328)[0]))
        if kind == 14 and raw[j+392]:
            entries[-1]["sound"] = raw[j+392:j+400].split(b"\0", 1)[0].decode("ascii", "ignore").lower()
    return dict(objects=entries, monsters=monsters, jumps=jumps, jumpLayers=jump_layers, guards=guards)


def music_table(base):
    music = base.read("datascript/music.txt").decode("gb18030","replace")
    tracks = {kind:dict(re.findall(r"(?m)^(\w+)\s+\$(\w+)&",section))
              for kind,section in re.findall(r"(?is)BEGIN,(\w+)(.*?)\bEND\b",music)}
    return tracks


def build(base, archive, catalog, items):
    regions, avatars, shops, maps, actions = {}, {}, {}, {}, {}
    # SCE 67 names a portrait, not necessarily the directory containing it.
    # Do not guess between different roles using the same basename.
    portraits = {}
    for path, index in base.ids.items():
        if path.startswith("role/") and path.endswith(".tga"):
            stem = path.rsplit("/",1)[-1][:-4]
            portraits[stem] = None if stem in portraits else index
    tracks = music_table(base)
    captions = {"xuejian":base.ids["effectscn/104s.dds"]}
    skins = {key:base.ids[f"role/109/{key}.tga"] for key in ("109","109_b","109_k","109_w","109_y","109_f","109_j","109_t")}
    arenas = base.read("datascript/combatscn.txt").decode("gb18030","replace")
    for city in ("q01","q05","m01","m02","q02","m03","q03","m06","q04","m08","q06","m09","q07","m10","m11","q08","t02","q09","m15","q10","m16","m17","m18","m26","q11","m19","q12","m24","q13","q14","m20","m21","q15","m22","q16","m23","m25","t01",*SAILING):
        pack = archive(city)
        raw = pack.read(city+".sce")
        ids = (0,) if city in ("t01","t02") else scene_scripts.blocks(raw)  # cutaways use Q16 and Q07 scripts
        if city == "q09":
            ids = [i for i in ids if i != 1303]  # unused double-headed bird fragment
        if city == "q10":
            ids = [i for i in ids if i != 1302]  # unused continuation of Q09/1303
        if city in SAILING:
            ids = SAILING[city][1]
        programs = {i:scene_scripts.program(raw,i) for i in ids}
        if city == "q17":
            # Rehearse from Changqing leaving the party, after the tower dialogue.
            # Keep the original byte offsets and the full script intact.
            programs[1006]["departure"] = next(pos for pos,op,a in programs[1006]["ops"]
                                                if op==202 and a==[4,0])
            programs[1004]["deckMusic"] = next(a[0] for _,op,a in programs[1005]["ops"]
                                                if op==133)
        regions[city] = programs
        init = {block["title"].lower():i for i,block in programs.items()}
        for info in catalog:
            if info["city"].lower()!=city:
                continue
            code = info["code"].lower()
            # PAL3 has no story transfer to the unused fourth M25 map.
            if city=="m25" and code=="4":
                continue
            if city in SAILING and code not in SAILING[city][0]:
                continue
            key = city+"_"+code
            scn = pack.read(code+".scn")
            blockers = {"m15_2":(15,), "m22_3":(25,26,27), "m22_4":(16,28)}
            data = maps[key] = scene(scn, blockers=blockers.get(key, ()),
                                     pressure=(500,501) if key=="m22_4" else ())
            # The opening controls each positional source separately via SCE 85.
            if key not in ("q01_yn09a","q01_yn09","q01_y"):
                data["ambient"] = list(ambient_sounds(scn))
            data["init"] = init.get("_"+key)
            for obj in data["objects"]:
                if obj["kind"] in (0, 14):
                    ops = programs.get(obj["script"], {}).get("ops", ())
                    # A gate may have both a transfer and a refusal branch.
                    obj["transfer"] = any(op == 63 for _, op, _ in ops)
            # Scripted encounters also occur outside mazes (e.g. Q01_X).
            section = re.search(r"(?is)BEGIN,"+re.escape(key)+r"\s+(.*?)END", arenas)
            if section:
                data["arenas"] = dict(re.findall(r"(\w+)\s+\$(\w+)&",section[1]))
        for i,block in programs.items():
            for pos,op,args in block["ops"]:
                if op==67:
                    name = args[1].lower()
                    avatars[name] = base.ids.get(f"role/{name[:3]}/{name}.tga", portraits.get(name))
                if op==86:
                    key = f"caption/{args[0].lower()}.tga"
                    if key in base.ids:
                        captions[args[0]] = base.ids[key]
                if op in (100,119):
                    shops[args[0]] = trade(base,args[0])
                if op==22 and ((city=="q01" and i in (1003,1005,1006,1013,1014,1807)) or
                               (city=="q05" and i in (1001,1002,1003))):
                    role = {-1:"101",0:"101",1:"104",5:"109"}.get(args[0])
                    clip = args[1].lower()
                    path = f"role/{role}/{clip}.mv3"
                    if path in base.ids:
                        actions.setdefault(role,{})[clip] = base.ids[path]
    actions["109"]["c01"] = base.ids["role/109/c01.mv3"]
    clips = ["c01","c02","c03","c04","c05","c052","c06","c07","c10"]
    # The campaign eagerly downloads every listed action, including unused ones.
    if any(obj["kind"] in (3, 4, 13) for area in maps.values() for obj in area["objects"]):
        clips.append("z05")
    for role in ("101","104","105","107","102"):
        for clip in clips:
            actions.setdefault(role,{})[clip] = base.ids[f"role/{role}/{clip}.mv3"]
    # SCE 20 mode 2 names a movement mode, not an explicit SCE 22 clip.
    # Q01/1001, Q08/1004 and M15/1001+1003 use both Longkui forms.
    for role in ("101","104","105","106"):
        actions.setdefault(role,{})["c15"] = base.ids[f"role/{role}/c15.mv3"]
    # The sailing maps already supply their own idle and movement meshes.
    # Avoid preloading their combat actors for everyone on the title screen.
    field_roles = {monster["role"] for key,area in maps.items() if key.split("_")[0] not in SAILING
                   for monster in area["monsters"].values()}
    for role in field_roles:
        actions[role] = {clip:base.ids[path] for clip in ("z0","z1","z3","z4")
                         if (path := f"role/{role}/{clip}.mv3") in base.ids}
    for role,special in (("211","13"),("227","01"),("230",None),("234",None),("b06","10")):
        paths = {clip:base.ids[f"role/{role}/{clip}.mv3"] for clip in ("z0","z1","z2","z3","z4",special)
                 if clip and f"role/{role}/{clip}.mv3" in base.ids}
        actions[role] = paths
    exhibit = "subgame/appraise/exhibit/"
    hints = base.read(exhibit+"appraise.dft").decode("gb18030")
    appraisal = []
    for index, original in enumerate((6025, 6021, 6023, 6010, 6001)):
        reward = 6301 + index
        models = [base.ids[exhibit+"data/"+items[i]["model"].lower()+".pol"] for i in (original, reward)]
        hint = re.search(rf"Diffent{index}\s*\$([^&]+)&", hints)
        appraisal.append(dict(original=original, reward=reward, models=models, hint=hint[1] if hint else ""))
    # Scene-local actor IDs 11+ are reused for different NPCs. Collect clips
    # from the relevant room only, without mixing the NPC into the party.
    side_rooms = {"q01":{1802:"xn01",1803:"d",1804:"b",1805:"b",1806:"b",
                         1807:"x",1808:"b",237:"bn01c",1902:"ba",301:"ya",1008:"yn09a",1009:"ba",
                         1010:"b",309:"ba",1015:"bn06a",1512:"x",1005:"x",1012:"x"},
                  "q05":{509:"n05",511:"n06",515:"n08",519:"n10",1004:"q05",1005:"q05",
                         1006:"n06",1007:"q05",1009:"q05",1010:"q05",1011:"q05",1301:"q05",
                         1302:"q05",1501:"q05",1508:"n06",1509:"n10",1510:"n08"},
                  "q09":{111:"c",117:"cn07",120:"cn09",123:"cn10",206:"cn06a",
                         209:"cn07a",211:"cn07a",212:"cn08ba",1001:"ca",1002:"fa",
                         1003:"fn11a",1004:"fa",1005:"fa",1006:"f",1301:"c",1302:"c",
                         1501:"cn08ba",1502:"cn07a",1503:"cn08aa",1504:"cn11",1506:"ca"},
                  "m15":{1001:"1",1003:"c",1004:"a",1502:"c",1503:"a"},
                  "q10":{i:"q10" for i in (1001,1002,1003,1004,1005,1301,2037)},
                  "m16":{1001:"6",1501:"6"},
                  "m18":{1001:"1",1002:"_b",1003:"_b"},
                  "m19":{1001:"4",1501:"4"},
                  "m24":{500:"1",1001:"4",1002:"4",1003:"6",1004:"6",1005:"6",1006:"6",1007:"6",1008:"6",1501:"6"},
                  "q14":{103:"q14",1001:"q14",1002:"q14",1003:"q14",1301:"q14",1302:"q14",1501:"q14",1502:"n03"},
                  "m20":{1001:"1",1002:"5"},
                  "m21":{1201:"1",1202:"3",1203:"4",1204:"6"},
                  "q16":{101:"q16",105:"q16",123:"n07",124:"n08b",139:"q16",1001:"q16",
                         1002:"q16",1003:"q16",1242:"n09",1301:"q16",1302:"q16",
                         1303:"n08a",1501:"q16",1502:"n02a"},
                  "m25":{1001:"1",1002:"1",1003:"1",1501:"1",1004:"3",1005:"3",1006:"3"},
                  "m23":{1001:"1",1002:"5",1501:"5"},
                  "q15":{109:"q15",113:"q15",1301:"q15",1302:"n04"},
                  "m22":{1001:"1",1003:"2",1004:"3",1005:"3",1006:"3",1007:"3",1008:"5",1009:"5",1501:"3",1502:"5",1503:"2"},
                  "q13":{103:"q13",117:"q13",127:"q13",1001:"q13",1002:"n06",1003:"n06",1005:"q13",1301:"q13",1501:"q13",1502:"n06",1503:"n03",1504:"n01b",1505:"n09"},
                  "q12":{1001:"q12",1002:"q12",1003:"q12",119:"q12",107:"q12",1301:"q12",1302:"q12",1502:"q12",1503:"n02b"},
                  "q11":{1001:"q11",133:"q11",1501:"n10",2041:"q11",1301:"n07a",1302:"q11",1303:"q11",1304:"q11",1503:"q11"},
                  "m17":{1001:"10",1002:"1",1201:"4",196:"10",500:"3",501:"3"},
                  "m01":{1001:"1",2002:"1"},
                  "m02":{1001:"1"}, "q02":{1005:"n14",1006:"q02",1002:"n07",1003:"q02",1004:"q02"},
                  "m03":{1001:"1",1002:"1"},
                  "q17":{1001:"n04",1002:"n01",1003:"q17",1004:"q17",1005:"q17",1006:"n03"},
                  "q03":{441:"n03",1001:"q03",1002:"q03",1102:"q03"},
                  "m06":{1201:"1",1202:"3"}, "q04":{431:"q04",1002:"n03"},
                  "m08":{1001:"1a",1002:"1b"},
                  "q06":{1001:"q06",1002:"q06",1201:"n09a",1202:"q06",1204:"q06",1208:"q06"},
                  "m09":{1001:"3",1002:"3",1201:"3"},
                  "q07":{1001:"q07a",113:"q07a",105:"n01a",104:"n04a",1004:"q07a",
                         1002:"n04a",1003:"n11a",655:"n01",1302:"q07",1504:"n02a",1505:"n02"},
                  "m10":{1501:"1",1001:"1",1002:"2",1003:"4",1004:"5",1005:"5"},
                  "m11":{2030:"2"},
                  "q08":{1045:"hn01",1001:"q08f",1002:"q08f",1003:"q08p",1004:"q08p",1005:"qn08",1006:"hn01",
                         1012:"q08p",1024:"q08p",1025:"q08p",1027:"q08p",1028:"q08p",1029:"q08p",
                         1021:"q08p",1022:"q08p",1023:"q08p",115:"q08p",
                         1007:"q08p",1008:"q08p",1009:"q08p",1010:"q08p",1011:"hn01",121:"q08p",113:"q08p",123:"q08p",
                         117:"q08p",1601:"q08p",1602:"q08p",1603:"q08p"}}
    actors_by_room = {}
    initial_actions = {}
    for city, scripts in side_rooms.items():
        for script, code in scripts.items():
            # Q14/1501 places red Longkui before the two ghost scenes.
            longkui = "106" if city=="q14" and script in (1001,1002) else "105"
            location = city
            for _, op, args in regions[city][script]["ops"]:
                if city=="q08" and script in (1001,121,123) and op==8 and args[0]==32768 and args[1]>(100400 if script==1001 else 121201):
                    break  # later visits use a different cast
                if op == 42:
                    longkui = "106" if args[0] else "105"
                # 1008 visits the bedroom, courtyard and north district. Never
                # carry an NPC number from one room's cast into the next.
                if op == 63 and (city in ("m02","q02","q04","q06","q07","q08","q09","m16","m17","m18","q11","m19","q12","m24","q13","q14","m20","m21","q15","m22","q16","m23","m25") or city == "q01" and script in (1902,301,1008,1009,1010,309,1015,1012)):
                    location, code = (v.lower() for v in args)
                    if location!=city and (city,location) not in (("q07","t02"),("q16","t01")):
                        break  # the destination has its own program table
                moves = (op==20 and (city in ("m02","q02") or city=="q01" and script in (1008,309))
                         or op in (20,201,214) and city in ("q05","q07","m10","m11","q08","q09","m15","q10","m16","m17","m18","q11","m19","q12","m24","q13","q14","m20","m21","q15","m22","q16","m23","m25"))
                if op not in (22,150) and not moves:
                    continue
                key = location+"_"+code
                if key not in actors_by_room:
                    raw = archive(location).read(code+".scn")
                    _, _, count, start, *_ = HEADER.unpack_from(raw)
                    actors_by_room[key] = {raw[j]:raw[j+2:j+34].split(b"\0",1)[0].decode("gb18030").lower()
                                           for j in range(start,start+456*count,456)}
                    initial_actions[key] = {raw[j]:raw[j+100:j+116].split(b"\0",1)[0].decode("gb18030").lower()
                                            for j in range(start,start+456*count,456)}
                    actors_by_room[key].update({-1:"101",0:"101",1:"104",2:"105",3:"107",4:"102",5:"109"})
                role = longkui if args[0]==2 else actors_by_room[key].get(args[0])
                if role is None:
                    continue
                clips = ["c01","c02","c03","z0","z1","z2","z3","z4"]
                initial = initial_actions[key].get(args[0])
                if initial and args[0] >= 11:
                    clips.append(initial)
                if op in (22,150):
                    clips.append(args[1].lower())
                for clip in clips:
                    path = f"role/{role}/{clip}.mv3"
                    if path in base.ids:
                        actions.setdefault(role,{})[clip] = base.ids[path]
                # Leave MSH/MOV actors (e.g. Q12's farmer 292) on the scene
                # renderer. The story actor factory requires an MV3 idle.
                if args[0] >= 11 and not any(clip in actions.get(role,{}) for clip in ("c01","z0","z1")):
                    continue
                if args[0] >= 11 and not (key == "q01_yn09a" and args[0] == 11):
                    maps[key].setdefault("sideActors",{})[args[0]] = role
    water_magic, = particle(base, "effect/gbparticle/slht.par")
    return dict(snow=base.ids["effect/snow.dds"], waterMagic=water_magic, regions=regions, maps=maps, tracks=tracks, skins=skins, avatars=avatars, actions=actions,
                captions=captions, shops=shops, appraisal=appraisal)


# The optional dialogue rehearsal runs the same bytecode interpreter as the
# campaign. Retain real branch targets, including those on omitted animations.
# These callees do not themselves read or write favor (including ending movies).
_FAVOR_CALLS = {
    "m08": {1001}, "m22": {1501}, "m24": {1005, 1006}, "m25": {1005, 1006},
    "q05": {1501}, "q07": {1004}, "q08": {1021, 1027, 1029, 1501},
}
_FAVOR_OPS = set(range(3, 20)) | {43, 46, 47, 48, 49, 50, 52, 53, 63, 65, 66, 76,
                                  77, 78, 80, 82, 83, 115, 130, 131, 132, 137, 149}


def favor_programs(archive, cities):
    regions = {}
    for city in sorted(cities):
        raw = archive(city).read(city+".sce")
        scripts = {}
        for key in scene_scripts.blocks(raw):
            block = scene_scripts.program(raw, key)
            ops = block["ops"]
            if key not in _FAVOR_CALLS.get(city, ()) and not any(op in (43, 50, 52, 53) for _, op, _ in ops):
                continue
            keep = {args[0] for _, op, args in ops if op in (3, 12)}
            # Only send a short lead-in for each choice. Dialogue text stays in the local CPK.
            last = None
            for offset, op, _ in ops:
                if op == 62:
                    last = offset
                if op in (65, 76) and last is not None:
                    keep.add(last)
                    last = None
            block["ops"] = [row for row in ops if row[1] in _FAVOR_OPS or row[0] in keep]
            scripts[key] = block
        if scripts:
            regions[city] = scripts
    return regions


def event_flags(base):
    """PAL3 init.scs has a 7-byte header, then named global declarations."""
    raw = base.read("init.scs")
    if raw[:4] != b"SCS\0":
        raise ValueError("Invalid init.scs")
    result = {}
    pos = 7
    for i in range(unpack_from("<H", raw, 5)[0]):
        name, kind, length = unpack_from("<16sBH", raw, pos)
        pos += 19 + length
        result[32768+i] = name.rstrip(b"\0").decode("ascii")
    return result


def event_programs(base, archive, cities, catalog):
    """Find event writers even on door scripts, then resolve their actual entries."""
    flags = event_flags(base)
    first, last = (next(k for k in flags if flags[k] == name) for name in ("g_zhaixing", "g_suoyao"))
    writers = {key: [] for key in range(first, last+1)}
    regions, entries, dialogues = {}, {}, {}
    extras = {"q01": {1901, 1326, 1297, 1291, 1292, 1293, 1294, 1295, 1306}, "q06": {1001, 1002}, "q07": {655, 681}, "q10": {1002},
              "q13": {1001, 1005, 117, 1409, 1410}, "m17": {1003}}
    count = 0
    for city in sorted(cities):
        pack = archive(city)
        raw = pack.read(city+".sce")
        blocks = scene_scripts.scripts(raw)
        count += len(blocks)
        selected = set(extras.get(city, ()))
        for key, (title, ops) in blocks.items():
            reads = {a[0] for _, op, a in ops if op in (6, 7, 8, 9, 10, 11, 19) and a[0] in writers}
            # Only dialogue-only readers may run automatically. M17/500 is
            # a door and the unattached M17/1202 gives an unrelated item.
            if reads and not title.startswith("_") and any(op == 62 for _, op, _ in ops) and all(
                    op in {2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 17, 18, 19, 27, 62, 67, 72, 204, 209}
                    for _, op, _ in ops):
                dialogues.setdefault(city, {})[key] = scene_scripts.program(raw, key)
            for flag in {args[0] for _, op, args in ops if op in (13, 14, 15) and args[0] in writers}:
                writers[flag].append(f"{city}/{key}")
                selected.add(key)
        if not selected:
            continue
        roots = set(selected)
        pending = list(roots)
        while pending:
            for _, op, args in blocks[pending.pop()][1]:
                if op == 16 and args[0] not in selected:
                    pending.append(args[0])
                    selected.add(args[0])
        programs = regions[city] = {}
        for key in sorted(selected):
            block = scene_scripts.program(raw, key)
            targets = {a[0] for _, op, a in block["ops"] if op in (3, 12)}
            # Keep jump destinations and all spoken lines. No model or camera playback.
            keep = _FAVOR_OPS | {41, 51, 54, 62, 68, 101, 103, 105, 110, 111, 120, 121, 122, 123, 146, 157}
            block["ops"] = [r for r in block["ops"] if r[0] in targets or r[1] in keep]
            programs[key] = block

        for info in catalog:
            if info["city"].lower() != city:
                continue
            code = info["code"].lower()
            scn = pack.read(code+".scn")
            _, _, n, start, m, objects, *_ = HEADER.unpack_from(scn)
            found = []
            for offset, size, total, field, typ in ((start, 456, n, 92, "NPC"), (objects, 620, m, 128, "物件")):
                for j in range(offset, offset+size*total, size):
                    key, = unpack_from("<I", scn, j+field)
                    if key in blocks:
                        for _, op, args in blocks[key][1]:
                            if op == 119:
                                chat = int(trade(base, args[0])["fields"].get("M_ID", 0))
                                if chat in roots:
                                    found.append([chat, f"掌柜 {scn[j]} · 聊天"])
                    if key in roots:
                        found.append([key, f"{typ} {scn[j]}"])
            # SCE 29 can assign talk to an off-duty party member at scene init.
            scene = city+"_"+code
            for title, ops in blocks.values():
                if title.lower() == "_"+scene:
                    found.extend([a[1], f"队员 {a[0]}"] for _, op, a in ops if op == 29 and a[1] in roots)
            if found:
                entries[scene] = found
    return dict(regions=regions, entries=entries, count=count, writers=writers, dialogues=dialogues,
                flags={k: flags[k] for k in writers})
