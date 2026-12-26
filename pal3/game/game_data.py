"""Read the menu atlas and the PAL3 fields required by the party UI."""
import re
from struct import unpack_from

from pal3.world import travel


# Local snd/ files used for native menu feedback. Keep the HTTP route allow-listed.
SOUNDS = frozenset(("wa039", "wa040", "wb021", "wa004", "we015", "we016", "we017", "we018", "we019",
                    "wa008", "wa009", "wa010", "wa048", "wd218",
                    "wa001", "wa002", "wa003", "wa005", "wa007", "wa025", "wa026", "wa034", "wa036",
                    "wa012", "wa013", "wa014", "wa015",
                    "wa016", "wa024", "wa027", "wa028", "wa029", "wa032", "wa033", "wd001", "wd003"))


def atlas(pack):
    text = pack.read("ui/uilib/ui_opt.tli").decode("gb18030")
    sprites = {}
    for block in text.split("#End"):
        fields = dict(line.split(None, 1) for line in block.splitlines() if line.startswith("t_"))
        if not fields:
            continue
        key = fields["t_name"].replace("\\", "/").lower().removesuffix(".tga")
        base = "ui/uilib/" + fields["t_lib"].lower().removesuffix(".tga")
        path = next((base + ext for ext in (".tga", ".dds") if base + ext in pack.ids), None)
        x, y, w, h, width, height, mode = (
            int(fields["t_" + k]) for k in ("orix", "oriy", "w", "h", "libw", "libh", "m"))
        if (not path or mode or x < 0 or y < 0 or w <= 0 or h <= 0
                or x + w > width or y + h > height):
            raise ValueError(f"无效的 UI 图集记录 {key}")
        # The installed DDS libraries store rows bottom-up, unlike the TGA libraries.
        sprites.setdefault(key, (pack.ids[path], x, y, w, h, width, height, path.endswith(".dds")))
    return sprites


def database(data):
    if len(data) < 160:
        raise ValueError("GDB 文件头不完整")
    actors, na, skills, ns, items, ni, combos, nc = unpack_from("<8I", data, 128)
    if not (160 <= actors and na >= 5 and actors + na * 852 <= skills
            and skills + ns * 760 <= items and items + ni * 800 <= combos
            and combos + nc * 632 <= len(data)):
        raise ValueError("不支持的 PAL3 GDB 表结构")

    def text(offset, size=32):
        raw = data[offset:offset + size].split(b"\0", 1)[0]
        return raw.decode("gb18030", "replace").replace("$", "\n").strip()

    def roles(offset):
        return [i for i, flag in enumerate(data[offset:offset + 5]) if flag]

    heroes = []
    for i in range(5):
        p = actors + i * 852
        identity, kind = unpack_from("<IH", data, p)
        if kind != 0:
            raise ValueError("GDB 主角记录不匹配")
        level, *stats = unpack_from("<13i", data, p + 632)
        heroes.append(dict(id=identity, name=text(p + 600), level=level, stats=stats))

    monsters = []
    for p in range(actors + 5 * 852, actors + na * 852, 852):
        identity, race = unpack_from("<IH", data, p)
        spell_slots = unpack_from("<4I", data, p + 760)
        # CombatActor.Properties[0:2] are sound numbers encoded as floats.
        attack, hurt = unpack_from("<2f", data, p + 784)
        loot, quantity, corpse, trigger, chance = unpack_from("<Ih2xIIh", data, p + 824)
        # The theft pool follows corpse drops and is independent of victory loot.
        money, item, count = unpack_from("<hIh", data, p + 842)
        monsters.append(dict(id=identity, race=race, name=text(p + 600), model=text(p + 518, 30),
                             elements=unpack_from("<5i", data, p+580),
                             attackSound=f"wd{int(attack):03}" if attack else None,
                             hurtSound=f"we{int(hurt):03}" if hurt else None,
                             level=unpack_from("<i", data, p + 632)[0],
                             money=unpack_from("<h", data, p + 850)[0],
                             loot=dict(item=loot, count=quantity),
                             corpse=dict(item=corpse, skill=trigger, chance=chance) if corpse else None,
                             steal=dict(money=max(0, money), item=item, count=max(0, count)),
                             initial=[j for j in (*range(23), 25) if data[p + 684 + j]],
                             spImpact=unpack_from("<i", data, p + 780)[0],
                             attackMode=unpack_from("<I", data, p + 748)[0],
                             escapePercent=int(unpack_from("<f",data,p+724)[0]),
                             field=dict(rangeLevel=data[p+753], walkLevel=data[p+755], chaseLevel=data[p+756]),
                             description=text(p + 6, 512), stats=unpack_from("<12i", data, p + 636),
                             experience=unpack_from("<i", data, p + 740)[0],
                             skills=[v for v in spell_slots if v],
                             # Slots can have gaps. The last slot has no proficiency byte.
                             casts=[dict(id=v, slot=i+1, rank=4 if i == 3 else max(1, data[p+776+i]))
                                    for i, v in enumerate(spell_slots) if v]))
    spells = []
    for p in range(skills, skills + ns * 760, 760):
        identity, kind = unpack_from("<IB", data, p)
        qi, shen = unpack_from("<2i", data, p + 688)
        # Three parallel arrays of composite IDs, partners and requirements.
        unlocks = [dict(skill=result, other=partner, otherRank=data[p+748+i],
                        rank=data[p+751+i], level=data[p+754+i])
                   for i, (result, partner) in enumerate(zip(unpack_from("<3I", data, p + 724),
                                                            unpack_from("<3I", data, p + 736))) if result]
        spells.append(dict(id=identity, kind=kind, elements=unpack_from("<5i", data, p + 8),
                           name=text(p + 28), description=text(p + 60, 512), roles=roles(p + 572),
                           special=data[p + 578], success=data[p + 616], extra=unpack_from("<i", data, p + 696)[0],
                           extraCost=unpack_from("<i", data, p + 704)[0],
                           qi=qi, shen=shen, spellRank=data[p + 708], level=data[p + 713],
                           thresholds=list(data[p+709:p+713]), nextRank=data[p+714],
                           nextSkill=unpack_from("<I", data, p + 716)[0], unlocks=unlocks,
                           field=bool(data[p + 720]), target=data[p + 577],
                           hp=unpack_from("<h", data, p + 592)[0], mp=unpack_from("<h", data, p + 596)[0],
                           percent=data[p + 579] == 1,
                           adds=[j for j, v in enumerate(unpack_from("<31h", data, p+618)) if v == 1],
                           removes=[j for j, v in enumerate(unpack_from("<31h", data, p+618)) if v == 2],
                           # GDB status pairs use 武、防、运、速. Stats use 武、防、速、运.
                           increases=[stat for stat, state in ((3, 5), (4, 7), (5, 11), (6, 9))
                                      if unpack_from("<h", data, p + 618 + state * 2)[0] == 1],
                           revive=unpack_from("<h", data, p + 618 + 24 * 2)[0] == 2))

    goods = {}
    # PAL3 GDB stores reciprocal medicine rows and one ore/product pair per corpse.
    medicine, smelting = {}, {}
    for p in range(items, items + ni * 800, 800):
        identity, = unpack_from("<I", data, p)
        ore, product, _, second, third, drug = unpack_from("<6i", data, p + 776)
        if data[p + 612] == 12 and ore and product:
            smelting[product] = [identity, ore]
        if drug and second:
            medicine[drug] = sorted(i for i in (identity, second, third) if i)
        goods[identity] = dict(id=identity, name=text(p + 4), model=text(p + 36, 30),
                               image=text(p + 66, 30), description=text(p + 96, 512),
                               price=unpack_from("<i", data, p + 608)[0],
                               kind=data[p + 612], weaponType=data[p + 613], roles=roles(p + 614),
                               spSaving=unpack_from("<h", data, p + 768)[0],
                               mpSaving=unpack_from("<h", data, p + 770)[0],
                               criticalBonus=unpack_from("<h", data, p + 772)[0],
                               techniqueBonus=unpack_from("<h", data, p + 774)[0],
                               attackCount=unpack_from("<i", data, p + 764)[0],
                               ancient=unpack_from("<i", data, p + 624)[0],
                               special=data[p + 628], target=data[p + 629], place=data[p + 630],
                               elements=list(data[p+619:p+624]),
                               # Weapons use separate enable bytes and signed chance words.
                               onHit=[(j, chance) for j, chance in enumerate(unpack_from("<23h", data, p + 700))
                                      if data[p + 613] and data[p + 612] == 11 and data[p + 668 + j] and chance > 0],
                               poisonResist=bool(unpack_from("<h", data, p + 750)[0]),
                               adds=[j for j, v in enumerate(unpack_from("<31h", data, p+700)) if v == 1],
                               modes=list(data[p + 631:p + 643]),
                               removes=[i for i, value in enumerate(unpack_from("<31h", data, p + 700))
                                        if value == 2],
                               bonus=unpack_from("<12h", data, p + 644))
    joint = [dict(name=text(p), id=unpack_from("<I", data, p + 32)[0],
                  actors=[v for v in unpack_from("<4I", data, p + 36) if v],
                  positions=list(data[p+52:p+56]), trigger=unpack_from("<I", data, p+56)[0],
                  weapons=list(data[p+60:p+64]), required=unpack_from("<3i", data, p+68),
                  range=data[p+592], values=unpack_from("<12h", data, p+606),
                  description=text(p + 80, 512))
             for p in range(combos, combos + nc * 632, 632)]
    # Two formulas have no complete GDB rows. Pal3.Unity CraftingRules.MedicineMaterials.
    medicine.setdefault(6202, [6201, 6201])
    medicine.setdefault(6208, [6206, 6206, 6206])
    return dict(heroes=heroes, skills=spells, items=goods, monsters=monsters, combos=joint,
                medicine=medicine, smelting=smelting)


def pawn_levels(pack):
    """HSL keeps shop permissions, stock odds and dividend weights per grade."""
    rows = {}
    modes = ("ANY", "CATHOLICON", "CHANDLERY", "JEWELLERY")
    text = pack.read("subgame/hockshop/data/hockshoplevel.hsl").decode("gb18030")
    for raw in text.splitlines():
        line = raw.split(";", 1)[0].strip()
        if re.fullmatch("HL_[EDCBA]", line):
            level = section = rows[line[-1]] = {}
        elif line in modes or line.removeprefix("DIVIDEND_") in modes:
            section = level[line] = {}
        elif line in ("&", "*"):
            section = level
        elif match := re.match(r"(\w+)\s+\$([^&]+)&", line):
            section[match[1]] = float(match[2])
    return [rows[key] for key in "EDCBA"]


def fly_game(labels, archive):
    from pal3.world.scenes import HEADER
    room = archive("q07").read("n10.scn")
    count, start = HEADER.unpack_from(room)[4:6]
    j = next(i for i in range(start, start+count*620, 620) if unpack_from("<I", room, i+128)[0] == 681)
    return dict(killed=labels[258], money=labels[259], rect=unpack_from("<4i", room, j+56),
                level=room[j+74], id=room[j])


def build(pack, archive):
    data = database(pack.read("cbdata/pal3_softstar.gdb"))
    for item in data["items"].values():
        key = item["model"].lower()
        item["mesh"] = pack.ids.get(f"item/{key}/{key}.pol")
        stem = f"item/{key}/{key}{item['image'].lower()}"
        item["texture"] = next((pack.ids[stem + ext] for ext in (".dds", ".tga")
                                if stem + ext in pack.ids), None)
    for hero in data["heroes"]:
        # Keep the GDB identity for skill/equipment masks, use blue Longkui on the wheel.
        model = 105 if hero["id"] == 106 else hero["id"]
        hero["mesh"] = pack.ids[f"role/{model}/c01.mv3"]
        hero["signature"] = pack.ids[f"role/{model}/j01.mv3"]
    for entry in data["monsters"]:
        entry["mesh"] = pack.ids.get(f"role/{entry['model'].lower()}/z1.mv3")
    root = "ui/gamemainui/"
    assets = {key: pack.ids.get(root + key) for key in (
        "lineup/wl.tga", "sword/data/sword.pol", "sword/data/ljs.pol", "sword/data/j131dst.tga",
        "justicebook/cvd/a.tga", "justicebook/cvd/b.tga", "justicebook/cvd/c.tga",
        "justicebook/cvd/d.tga", "justicebook/cvd/e.tga")}
    # Standalone, bottom-aligned textures outside the main menu atlas.
    field = {path[3:-4]: index for path, index in pack.ids.items()
             if path.endswith(".tga") and path.startswith(("ui/cursor/", "ui/scene/tiao",
                                                         "ui/scene/time", "ui/scene/face/", "ui/scene/map/",
                                                         "ui/scene/role.", "ui/flex/map", "ui/scene/page",
                                                         "ui/loading/", "ui/flex/dlg", "ui/flex/note"))}
    guides = {role:pack.ids[f"role/{role}/{role}.mv3"] for role in ("dxa", "dxd")}
    text = pack.read("assislang.lang").decode("gb18030")
    labels = {int(key): value.replace(r"\n", "\n") for key, value in re.findall(r"Lang(\d+)\s+\$([^&]+)&", text)}
    crafting = {key: labels[key] for key in (4, 52, 53, 87, 88, 89, 90, 127, 128, 129, 130, 157, 158,
                                             348, 350, *range(356, 363))}
    return dict(pawnLevels=pawn_levels(pack), fly=fly_game(labels, archive), craftText=crafting,
                pack=pack.pack, sprites=atlas(pack), assets=assets, field=field, guides=guides,
                flight=travel.world_map(pack, archive), camp=travel.encampment(pack), **data)
