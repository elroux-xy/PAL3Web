"""Local world map coordinates (Pal3.Unity WorldMapDefinition) and original SCE data."""
import re

from pal3.world import scene_scripts


# SCN city, image, source rectangle on the 1536 x 1024 map, hover RGB.
REGIONS = (
    ("Q07", "anningchun", 122, 472, 116, 73, 115, 81, 53),
    ("Q16", "anxi", 1230, 566, 128, 113, 52, 97, 69),
    ("Q02", "binhua", 852, 569, 174, 126, 144, 90, 47),
    ("M01", "bishan", 671, 419, 142, 106, 74, 99, 53),
    ("M22", "bingfenggu", 6, 214, 112, 113, 52, 87, 102),
    ("M18", "chaohai", 440, 675, 110, 103, 52, 97, 65),
    ("M04", "chuanchangjiang", 1113, 195, 97, 85, 48, 94, 95),
    ("M05", "chuanhai", 1405, 138, 113, 83, 48, 72, 94),
    ("M03", "dadukou", 923, 417, 214, 149, 47, 73, 44),
    ("Q06", "deyang", 204, 173, 104, 80, 113, 80, 58),
    ("Q13", "fengdu", 1006, 155, 139, 101, 55, 91, 50),
    ("Q12", "guchengzhen", 81, 832, 134, 108, 52, 52, 91),
    ("M10", "gutenglin", 94, 590, 182, 136, 62, 87, 50),
    ("Q14", "guijiewaiwei", 1089, 18, 112, 107, 50, 78, 101),
    ("M23", "haidicheng", 1386, 625, 85, 155, 52, 101, 74),
    ("M21", "huangquanlu", 1007, 100, 209, 61, 154, 79, 61),
    ("M24", "jianzhong", 1121, 329, 90, 140, 53, 78, 130),
    ("M08", "jiudingshan", 357, 47, 143, 117, 60, 93, 51),
    ("M02", "jiulongpo", 728, 555, 120, 111, 75, 87, 45),
    ("Q09", "leizhou", 907, 784, 155, 139, 113, 85, 51),
    ("Q11", "manzhou", 311, 778, 174, 132, 76, 95, 46),
    ("M15", "mohuankongjian", 226, 880, 141, 145, 119, 108, 55),
    ("Q04", "penglai", 1336, 20, 100, 94, 56, 116, 106),
    ("M06", "penglaimigong", 1426, 40, 65, 112, 57, 128, 105),
    ("M09", "pilitang", 170, 243, 75, 69, 49, 83, 97),
    ("M20", "rongyandiyu", 903, 0, 120, 110, 133, 90, 61),
    ("Q10", "shenjietianmen", 438, 858, 232, 166, 87, 77, 44),
    ("M16", "shenshu", 748, 918, 100, 96, 80, 93, 46),
    ("Q08", "shushan", 406, 170, 142, 189, 93, 76, 40),
    ("M11", "shushangudao", 304, 273, 204, 256, 92, 70, 45),
    ("M17", "suoyaota", 518, 151, 135, 176, 100, 79, 46),
    ("Q05", "tangjiabao", 588, 504, 124, 96, 100, 81, 55),
    ("M19", "xianrendong", 164, 716, 161, 92, 73, 88, 48),
    ("M25", "xinxianjie", 656, 46, 141, 144, 49, 95, 90),
    ("M26", "xingsen", 585, 409, 41, 35, 81, 110, 58),
    ("Q15", "xuelingzhen", 18, 125, 146, 105, 51, 71, 95),
    ("Q01", "yuzhou", 771, 298, 188, 120, 48, 85, 91),
    ("Q03", "zhenjiang", 1248, 200, 138, 113, 51, 97, 82),
)


# Production SCN scripts containing WorldMapEnableRegion, grouped by archive.
# The test program in bigmap.sce does not describe story progression.
FLIGHT_SCRIPTS = {
    "q11": (1001,), "q08": (123, 1023, 1029, 1045), "q13": (1002,),
    "q14": (1003,), "m20": (1002,), "m22": (1001,), "q16": (1001, 1003),
}


def flight_events(archive):
    events = []
    for city, scripts in FLIGHT_SCRIPTS.items():
        raw = archive(city).read(city+".sce")
        for script in scripts:
            program = scene_scripts.program(raw, script)
            ops = program["ops"]
            # Q08/123 has four mutually exclusive branches. Only the last
            # writes the map. In Q08/1045 the region precedes the stage write.
            changes = [(off, op, args) for off, op, args in ops if op in (125, 138)]
            stages = [(off, a[1]) for off, op, a in ops if op == 13 and a[0] == 0x8000]
            if not changes or not stages:
                raise ValueError(f"无法读取御剑事件 {city}/{script}")
            first = changes[0][0]
            stage = min(stages, key=lambda item: abs(item[0]-first))[1]
            events.append(dict(city=city, script=script, title=program["title"], stage=stage,
                               commands=[[op, args] for _, op, args in changes]))
    return sorted(events, key=lambda event: event["stage"])


def world_map(pack, archive):
    root = "ui/bigmap/"
    raw = pack.read(root+"bigmap.sce")
    regions = []
    for i, (city, stem, x, y, w, h, *rgb) in enumerate(REGIONS):
        script = scene_scripts.program(raw, 100+i)
        regions.append(dict(city=city, name=script["title"].removeprefix("从大地图进入"),
                            image=pack.ids[root+"element/"+stem+".tga"], x=x, y=y, w=w, h=h,
                            rgb=rgb, script=script))
    return dict(regions=regions, events=flight_events(archive),
                tiles=[pack.ids[root+f"map/bigmap{i}.tga"] for i in range(24)],
                spirit={d: [pack.ids[root+f"spirit_{d}{i}.tga"] for i in (0, 1)]
                        for d in ("lu", "ld", "ru", "rd")})


def encampment(pack):
    root = "subgame/encampment/"
    roles = ["101", "104", "105", "107", "102"]
    lang = {int(key): value for key, value in re.findall(
        r"Lang(\d+)\s+\$([^&]+)&", pack.read("assislang.lang").decode("gb18030"))}
    remark = pack.read(root+"encamp.rmk").decode("gb18030")
    return dict(roles=roles, actions={r: {"c01": pack.ids[f"role/{r}/c09.mv3"]} for r in roles},
                flags=[pack.ids[root+f"encampflag/wz{i:02}/wz{i:02}.pol"] for i in range(7, 11)],
                fire=[pack.ids[f"effectscn/fire4/{i:02}.dds"] for i in range(1, 17)],
                images={k[len(root):-4]: i for k, i in pack.ids.items()
                        if k.startswith(root) and k.endswith(".tga") and k.count("/") == 2},
                intro=re.search(r"EncampRemark\s+\$([^&]+)&", remark)[1],
                text={k: lang[k] for k in (14, 64, 65, 66, 67, 68, 154, 155, 156, 185, 380)})
