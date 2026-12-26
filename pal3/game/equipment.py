"""Read PAL3 weapon variants and character metadata."""
import re

from pal3.assets import pol

# Player directory names, plus portrait IDs confirmed against dialogue speakers.
# Several scene NPCs share models, so a directory is not always a unique name.
STORY = {
    "101": "景天", "102": "徐长卿", "103": "重楼", "104": "唐雪见",
    "105": "龙葵 · 蓝", "106": "龙葵 · 红", "107": "紫萱", "108": "花楹",
    "109": "花楹 · 五毒兽", "110": "魔剑", "201": "蓝甲武将", "202": "龙葵 · 蓝衣",
    "203": "清微", "204": "幽玄", "205": "苍古", "206": "净明",
    "207": "和阳", "208": "邪剑仙 · 清微形态", "209": "商风子", "210": "高咏",
    "211": "赵文昌", "212": "丁时彦", "213": "唐益", "214": "云霆", "215": "云垂野",
    "216": "夕瑶", "217": "精精", "218": "翁和月", "219": "赵无延",
    "281": "狗", "285": "长枪天兵", "287": "粉衣女子", "289": "雷啸天",
    "294": "牛", "295": "圣姑", "296": "持剑男孩", "297": "大米", "298": "龙葵 · 红衣",
    "DXA": "蜂", "DXD": "鼠", "DXA1": "蜂 · 物件",
}

# Scene script labels associated with a directory, not canonical character IDs.
SCENE_HINTS = {
    "221": "禹振、李澜", "222": "何必平、周平宽", "223": "客栈老板、方驰海",
    "224": "韩用、姜俊极", "225": "玉司、玉萧", "226": "天玑、天门", "227": "紫虚上人、玄封子",
    "228": "唐泰", "229": "乔玄裳、钟寄蝶", "230": "唐大爷、房大爷", "231": "姚婆、闻婆婆",
    "232": "于婆、惠婆婆", "233": "孟蒿盛、周三哥", "234": "宋庭礼、陈禹", "235": "兰舟、田茹襄",
    "236": "唐芷芸", "237": "阿黍伯、魏庆东", "238": "娄婆婆、颜老太", "241": "郁伯宗、巫医",
    "242": "薛勾、卢丈林", "243": "楚秀珍、纪采芹", "245": "耿缘芬、胡薇儿", "246": "米广、成柏望",
    "247": "郭奎、米财", "248": "阿郁、颖勤", "249": "季市、崔大夫", "250": "董昕、桂咏",
    "251": "傅秋婶、甘蕊", "253": "小迟、桶儿", "254": "少年、罗玮", "255": "芳菲、朵儿",
    "256": "舞儿、银珠", "257": "江洛儿、池儿", "258": "万里、柏维韬", "259": "丁小侠、丸子",
    "260": "露儿、窝窝", "261": "丫丫、婷佳", "262": "康宜谷、柳扶风", "263": "崔向陇、裴万金",
    "264": "客栈掌柜、任群松", "265": "祈大妈、段时香", "266": "蒋蓓、陆采婶", "267": "大吉婶、巧娘",
    "268": "苏晴空、商明月", "269": "笑卿、舞蝶飞", "270": "范烨、曲乾灵", "271": "解淮波、虞天时",
    "272": "汪兴龙、追风刀易锋", "273": "任从容、韩青", "274": "保宁、空明", "275": "封大全、田冲",
    "276": "麻子亮、班岛", "277": "裴千生、衙役", "278": "戴龚、商天别", "279": "童蔼、琦儿",
    "286": "乞儿、闰康", "291": "葛于中、曹太",
}

OWNERS = {"JT": ["101"], "WC": ["102"], "WX": ["104"], "WL": ["105", "106"], "WZ": ["107"]}


def role_names(actor, monster):
    result = {}
    for raw in (actor, monster):
        text = raw.decode("gb18030", "replace")
        for name, number, model in re.findall(
            r"RoleName:\s*(\S+)\s+RoleID:\s*(\d+)\s+RoleModelID:\s*(\w+)", text
        ):
            key = number if model.lower() == "null" else model.upper()
            result[key] = name
    result.update(STORY)
    return result


WEAPON_TYPES = {
    1: ("长枪", "z01"), 2: ("剑", "z02"), 3: ("杖", "z01"),
    4: ("刀", "z02"), 5: ("弓", "z01"), 6: ("双持", "z01"), 7: ("镰刀", "z02"),
}


def swords(raw):
    text = raw.decode("gb18030", "replace")
    weapons = {}
    for name, number, code, image, kind in re.findall(
        r"Item_Name:\s*(\S+)\s+Item_ID:\s*(\d+)\s+Item_ModelID:\s*(JT1[123]|W[CLXZ][A-F])"
        r"\s+Item_ImageID:\s*(\d+)\s+Item_Type:\s*\d+\s+Item_TypeVal:\s*(\d+)",
        text, re.I
    ):
        code = code.upper()
        key = code if code.startswith("JT") else code + image
        label, attack = WEAPON_TYPES[int(kind)]
        if code.startswith("JT"):  # Jing Tian has only the first attack.
            attack = "z01"
        weapons[key] = dict(key=key, name=name, number=int(number), code=code,
                            kind=label, attack=attack,
                            actors=OWNERS[code[:2]], texture=f"{code}{image}.dds")
    return weapons


def parse_sword(raw):
    data = pol.parse(raw)
    if data["nodes"] != 1 or len(data["groups"]) != 1:
        raise ValueError("不支持的武器网格")
    group = data["groups"][0]
    return dict(material=group["material"], tags=data["tags"],
                **{field: list(group[field]) for field in ("xyz", "uv", "indices")})
