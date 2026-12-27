"""Scene effect placements, texture sequences and the Shushan flexeff quads."""
from functools import lru_cache
import re
from struct import unpack_from

import lzokay

TABLE_SIZE = 1324*280+560*15940


@lru_cache(maxsize=1)
def flex_table(raw):
    if len(raw)!=TABLE_SIZE:
        return b""
    # Retail flexeff.data contains a complete LZO stream followed by padding.
    if raw[212]>1 or any(raw[i*280+212]>1 for i in range(1324)):
        for end in re.finditer(b"\x11\x00\x00",raw):
            try:
                decoded = lzokay.decompress(raw[:end.end()],TABLE_SIZE)
            except lzokay.LzokayError:
                continue
            if len(decoded)==TABLE_SIZE:
                raw = decoded
                break
        else:
            return b""
    return raw


@lru_cache(maxsize=1)
def bridge(raw):
    raw = flex_table(raw)
    if not raw:
        return []
    definitions = {raw[i+36:i+40]:i for i in range(0,1324*280,280)
                   if raw[i+212]==1 and raw[i:i+4]==b"dauq"}
    offset = 1324*280+465*15940
    count, = unpack_from("<I",raw,offset)
    result = []
    for n in range(min(count,16)):
        key = raw[offset+4+4*n:offset+8+4*n]
        if key not in definitions:
            continue
        i = definitions[key]
        path = raw[i+40:i+168].split(b"\0")[0].decode("gb18030","replace").lower().replace("\\","/")
        x,y,z,angle,size,color = unpack_from("<5fI",raw,i+184)
        tasks = []
        for j in range(8):
            k = offset+68+(n*8+j)*124
            if raw[k+88]!=1:
                continue
            values = unpack_from("<20f",raw,k)
            tasks.append([values[18],values[19],values[0],values[11]+values[4]])
        if tasks:
            result.append(dict(path=path.rsplit(".",1)[0]+".dds",pos=[x,y,z],angle=angle,
                               size=size,color=color,tasks=tasks))
    return result


def collect(raw, start, count, base, materials):
    indices = {m["path"]:i for i,m in enumerate(materials) if m["pack"]==base.pack}

    def material(path):
        if path not in base.ids:
            return None
        if path not in indices:
            indices[path] = len(materials)
            materials.append(dict(path=path,id=base.ids[path],pack=base.pack))
        return indices[path]

    effects = []
    for k in range(start,start+620*count,620):
        if raw[k+4]!=43 or raw[k+72]==12:  # Poison fog belongs to the mechanism.
            continue
        kind = raw[k+5]-48
        if not raw[k+1] and kind not in (1, 4):
            continue
        subtype, = unpack_from("<I",raw,k+400)
        pos = unpack_from("<3f",raw,k+40)
        obj = dict(objectId=raw[k],kind=kind,group=subtype,pos=pos,level=raw[k+74])
        if not raw[k+1]:
            obj["dormant"] = True
        if kind==4 and subtype in (257, 268, 272, 275, 459, 461, 463):
            effects.append(obj)
        elif kind==4 and subtype==465 and "cbdata/flexeff.data" in base.ids:
            layers = bridge(base.read("cbdata/flexeff.data"))
            obj["quads"] = [dict(q,material=material(q["path"])) for q in layers if q["path"] in base.ids]
            if obj["quads"]:
                effects.append(obj)
        elif kind==3 and subtype<=4:
            fmt,w,h = (("fire1/torch%02d",40,50),("fire2/%02d",12,14),
                       ("candle/%03d",12,20),("fire4/%02d",70,80),
                       ("candle/%03d",8,8))[subtype]
            frames = [material("effectscn/"+fmt%i+".dds") for i in range(1,17)]
            if None not in frames:
                # Both use the candle sequence. The oil lamp wick is off-centre
                # in lamp.pol, at the rim rather than the origin of the bowl.
                if subtype==2:
                    obj.update(model="effectscn/candle/candle.pol",wick=[0,30,0])
                elif subtype==4:
                    obj.update(model="effectscn/lamp/lamp.pol",wick=[2.63,10,3.71])
                effects.append(dict(obj,frames=frames,width=w,height=h))
        elif kind==2:
            disc, ray = material("effect/save.dds"), material("effect/ray.dds")
            if disc is not None and ray is not None:
                effects.append(dict(obj,material=disc,ray=ray,model="effect/stone.pol"))
        elif kind==1:
            disc, ray = material("effect/trans.dds"), material("effect/ray.dds")
            if disc is not None and ray is not None:
                effects.append(dict(obj,material=disc,ray=ray))
            else:
                fallback = material("effect/guangquan002.dds")
                if fallback is not None:
                    effects.append(dict(obj,material=fallback))
        elif kind==0:
            texture = material("effect/yanwu4.dds")
            if texture is not None:
                effects.append(dict(obj,material=texture))
    return effects
