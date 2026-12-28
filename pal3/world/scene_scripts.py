"""PAL3 SCE decoding. Script execution uses a separate, in-memory browser state."""
from functools import lru_cache
from struct import pack, unpack_from, error
import re

# Parameters on disk are reversed. i occupies a DWORD (includes floating-point
# operands), h a variable reference and s a length-prefixed GBK string.
_LAYOUTS = {
    "": (4,18,25,26,38,39,69,70,81,83,91,104,105,112,113,114,131,134,147,153,156,159,211,212),
    "i": (1,2,3,5,12,16,27,30,37,42,47,48,61,71,78,82,84,87,88,102,103,106,107,
          109,110,111,124,129,135,136,137,138,140,141,143,144,146,148,151,152,155,158,204,221,250,251),
    "ii": (145,23,24,28,29,43,44,46,51,54,60,72,74,85,118,125,127,178,202,203,205,206,207,208,209,210),
    "iii": (21,31,32,41,45,89,117,128,142,154),
    "iiii": (20,33,35,73,139,201,213,214),
    "iiiii": (34,90),
    "iiiiii": (36,80,174,175),
    "iiiiiii": (360,),
    "ih": (6,7,8,9,10,11,13,14,15,17,50),
    "hh": (130,), "iih": (19,40),
    "h": (49,52,53,66,77,101,108,120,121,122,123,132,149),
    "s": (62,68,76,100,115,157), "ss": (63,), "isi": (22,67), "si": (64,116,150),
    "is": (79,86,133), "iiis": (119,), "his": (126,)
}
FORMATS = {op: fmt for fmt, group in _LAYOUTS.items() for op in group}


def string(data, pos):
    n, = unpack_from("<H", data, pos)
    end = pos+2+n
    if end>len(data):
        raise ValueError("SCE 字符串越界")
    return data[pos+2:end].split(b"\0")[0].decode("gb18030", "replace"), end


# Floating operands are listed in logical (post-reversal) order.
FLOATS = {1:1, 31:3, 32:2, 33:3, 155:1, 142:3, 34:4, 35:3, 36:6, 89:3, 118:2}


def commands(data, strict=False):
    pos = 0
    while pos<len(data):
        start = pos
        op, flag = unpack_from("<HH", data, pos)
        pos += 4
        fmt = FORMATS.get(op)
        if op == 65:
            count, = unpack_from("<H", data, pos)
            pos += 2
            options = []
            for _ in range(count):
                if data[pos] != 3:
                    raise ValueError("非法的对话选项")
                option, pos = string(data, pos+1)
                options.append(option)
            yield start, op, options[::-1]
            continue
        # Two variable references in Q12/1003 and M24/1004. Older inn
        # scripts in T01 and T02 end after the sole deal-script string.
        variables = flag==3 and op in (10,130)
        if variables:
            fmt = "hh"
        if op==119 and pos+2+unpack_from("<H",data,pos)[0]==len(data):
            fmt = "s"
        if fmt is None or flag>1 and not (variables or op==126 and flag==4):
            if strict:
                raise ValueError(f"未知 SCE 指令 {op} @ {start}")
            break  # never search inside unknown commands for opcode bytes
        values = []
        for kind in fmt:
            if kind=="s":
                arg, pos = string(data, pos)
            else:
                arg, = unpack_from("<i" if kind=="i" else "<H", data, pos)
                pos += 4 if kind=="i" else 2
            values.append(arg)
        values.reverse()
        if variables and op==10:
            values[1] = {"variable":values[1]}
        for i in range(FLOATS.get(op,0)):
            values[i], = unpack_from("<f",pack("<i",values[i]))
        if op in (90,206,208,213):
            for i in range(1,len(values)):
                values[i], = unpack_from("<f",pack("<i",values[i]))
        yield start, op, values


@lru_cache(maxsize=5)
def blocks(data):
    if len(data)<15 or data[:5]!=b"SCE\0\1":
        return {}
    n, = unpack_from("<H", data, 5)
    stride = 8 if unpack_from("<I",data,11)[0]==7+8*n else 72
    result = {}
    for i in range(n):
        try:
            key, pos = unpack_from("<II", data, 7+i*stride)
            if unpack_from("<I", data, pos)[0]!=key:
                continue
            title, pos = string(data, pos+4)
            count, = unpack_from("<H", data, pos)
            pos += 2
            initial = []
            for _ in range(count):
                kind, length = unpack_from("<BH",data,pos)
                pos += 3
                initial.append(unpack_from("<i",data,pos)[0] if kind==1 and length==4 else 0)
                pos += length
            size, = unpack_from("<I",data,pos)
            pos += 4
            if pos+size<=len(data):
                result[key] = title, initial, data[pos:pos+size]
        except (ValueError, error):
            continue
    return result


@lru_cache(maxsize=5)
def scripts(data):
    result = {}
    for key,(title,_,code) in blocks(data).items():
        try:
            result[key] = title, list(commands(code))
        except (ValueError,error):
            continue
    return result


def program(data, key):
    title, initial, code = blocks(data)[key]
    ops = list(commands(code, strict=True))
    boundaries = {pos for pos,_,_ in ops} | {len(code)}
    if any(args[0] not in boundaries for _,op,args in ops if op in (3,12)):
        raise ValueError("无效的 SCE 跳转位置")
    return dict(title=title, initial=initial, ops=ops, size=len(code))


def dialogue(blocks, key, base=None):
    title, code = blocks.get(key, ("", [])) if key else ("", [])
    # Preserve consecutive speakers. Separate mutually exclusive story and
    # random branches, without simulating flags from a particular save.
    cuts = {args[0] for _,op,args in code if op in (3,12)}
    pages, lines = [], []
    for offset, op, args in code:
        if lines and (offset in cuts or op in (3,12)):
            pages.append(lines)
            lines = []
        if op==62:
            line = re.sub(r"\\[ir]", "", args[0].replace("\\n","\n")).strip()
            if line:
                lines.append(line)
    if lines:
        pages.append(lines)
    if not pages and base:
        for _,op,args in code:
            if op!=100:
                continue
            path = args[0].lower().replace("\\","/")
            if not path.startswith("dealscript/") or path not in base.ids:
                continue
            shop = base.read(path).decode("gb18030","replace")
            intro = re.search(r"(?im)^\s*BeginTalk\s*\$([^&]+)&",shop)
            if intro:
                line = intro[1].replace("\\n","\n").strip()
                title = line.split("：")[0] if "：" in line else title
                pages.append([line])
                break
    return dict(script=key, name=re.split("[－—、]",title)[0][:18], pages=pages)


def _music_branch(code, index):
    # A conditional scene track after LoadScene can precede the landing.
    # Follow it only when both arms rejoin immediately after the music.
    _, _, (target,) = code[index]
    if index + 2 >= len(code) or code[index + 1][1] != 134:
        return False
    offset, op, args = code[index + 2]
    return offset == target or (op == 3 and args[0] == target and
                                index + 3 < len(code) and code[index + 3][0] == target)


def destinations(blocks, key, seen=()):
    if not key or key in seen or len(seen)>=5:
        return
    _, code = blocks.get(key, ("", []))
    for i, (_, op, args) in enumerate(code):
        if op==16:
            yield from destinations(blocks,args[0],seen+(key,))
        if op!=63:
            continue
        city, name = (s.upper() for s in args)
        level = 0
        tile = None
        resume = 0
        for j, (offset, cmd, params) in enumerate(code[i+1:i+18], i+1):
            if offset < resume:
                continue
            if cmd == 12 and _music_branch(code, j):
                resume = params[0]
                continue
            if cmd in (3,12,63):
                break
            if cmd==203 and params[0]==-1:
                level = params[1]
            if cmd==21 and params[0]==-1:
                tile = params[1:]
            if cmd==68 or (cmd==2 and tile):
                break
        if tile and 0<=min(tile) and max(tile)<4096:
            target = dict(city=city,code=name,tile=tile,level=level,via=key)
            reset = [p[0] for _,cmd,p in code[:i] if cmd==158]
            if reset:
                target["reset"] = reset
            yield target


# These gates select a layout using only the main quest variable. Evaluate
# the prefix up to the first transfer, never the following cutscene or writes.
_STAGE_GATES = {("Q01",264), ("M06",2012), ("M06",2014), ("M09",2022), ("M10",2024),
                ("M11",2030), ("M18",2028), ("Q05",2054)}


def stage_routes(code, choices):
    offsets = {pos:i for i,(pos,_,_) in enumerate(code)}
    targets = {(d["city"],d["code"]):d for d in choices}
    boundaries = {0}
    for _,op,args in code:
        if 6<=op<=11 and args[0]==32768:
            boundaries.update([args[1],args[1]+1])

    def first(stage):
        ip = mode = 0
        flag = False
        for _ in range(len(code)):
            if ip >= len(code):
                return None
            _,op,args = code[ip]
            ip += 1
            if op == 63:
                return targets.get(tuple(s.upper() for s in args))
            if op == 5:
                mode = args[0]
            elif 6<=op<=11 and args[0]==32768:
                n = args[1]
                ok = (stage>n,stage<n,stage==n,stage!=n,stage>=n,stage<=n)[op-6]
                flag = (flag and ok) if mode==1 else (flag or ok) if mode==2 else ok
            elif op == 3 or op == 12 and not flag:
                ip = offsets.get(args[0],len(code))
            elif op not in (2,12,27,204,211):
                return None
        return None

    routes = []
    for stage in sorted(boundaries):
        target = first(stage)
        if not routes or routes[-1]["target"] != target:
            routes.append(dict(stage=stage, target=target))
    return routes


def exits(raw, start, count, blocks, info):
    result = []
    for offset in range(start,start+620*count,620):
        kind = raw[offset+72]
        if kind not in (0,9,14) or not raw[offset+1]:
            continue
        script, = unpack_from("<I", raw, offset+128)
        rect = unpack_from("<4i",raw,offset+56)
        if not any(rect) or rect[0]>rect[2] or rect[1]>rect[3]:
            continue
        # Avoid treating multi-scene cutscenes as entrances.
        choices = [d for d in destinations(blocks,script)
                   if (d["city"],d["code"])!=(info["city"],info["code"])]
        if choices and info["city"] == "Q01" and script in (241, 349, 350, 369):
            # SCE 101 selects a grade. Resolve the actual SCE 16 callees for
            # the rear exits. Grade E cannot enter the courtyard.
            grades = {241: range(5), 349: range(1, 5), 350: range(1, 5), 369: (4,)}[script]
            result.append(dict(id=raw[offset], door=kind==14, level=raw[offset+74], rect=rect,
                               script=script, target=choices[0], pawnTargets=dict(zip(grades, choices, strict=True))))
            continue
        if choices and (info["city"],script) in _STAGE_GATES:
            routes = stage_routes(blocks[script][1], choices)
            if any(r["target"] for r in routes):
                result.append(dict(id=raw[offset], door=kind==14, level=raw[offset+74], rect=rect,
                                   script=script, target=choices[0], routes=routes))
                continue
        # Some room entrances (Q09 / CN07A) also visit other maps during
        # a cutscene. Trust the matching first and final landing only when
        # the last else block is itself a plain transition.
        code = blocks.get(script, ("", []))[1]
        if len(choices)>2 and choices[0]==choices[-1] and choices[-1]["via"]==script:
            tail = [op for _,op,_ in code]
            if 3 in tail:
                default = tail[len(tail)-tail[::-1].index(3):]
                if default.count(63)==1 and set(default)<={2,21,23,37,63,68}:
                    choices = choices[-1:]
        if len({(d["city"],d["code"]) for d in choices})>1:
            # Day/night entrances may dispatch to two versions of one room.
            names = {d["code"] for d in choices}
            if len(names)!=2 or min(names,key=len)+"A" not in names or len({d["city"] for d in choices})!=1:
                continue
            choices.sort(key=lambda d:len(d["code"]), reverse=info["night"])
        if not choices:
            continue
        if kind!=14 and any(op==62 for _,op,_ in blocks[script][1]) and script>=1000:
            continue
        result.append(dict(id=raw[offset], door=kind==14, level=raw[offset+74], rect=rect,
                           script=script, target=choices[0]))
    # PAL3 shows the destination name with SCE 68 after loading the room.
    # Follow the actual transfer subroutine (e.g. the pawnshop doors) and
    # avoid picking up time captions or names from a cutscene's return leg.
    for gate in result:
        dest = gate["target"]
        code = blocks[dest["via"]][1]
        for i, (_, op, args) in enumerate(code):
            if op != 63 or tuple(s.upper() for s in args) != (dest["city"], dest["code"]):
                continue
            for _, cmd, params in code[i+1:i+18]:
                if cmd == 63:
                    break
                if cmd == 68:
                    gate["label"] = params[0].strip()
                    break
            if gate.get("label"):
                break
    return result
