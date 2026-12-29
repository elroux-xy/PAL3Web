"""PAL3 resource browser for a trusted local network."""
import asyncio
import hashlib
import json
import logging
import os
import re
import shutil
import socket
import tempfile
import sys
import webbrowser
from functools import lru_cache
from io import BytesIO
from pathlib import Path
from threading import Timer, Thread
from urllib.request import ProxyHandler, build_opener

import uvicorn
from deployment import endpoint
from fastapi import FastAPI, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.concurrency import run_in_threadpool
from lzokay import LzokayError
from mutagen import MutagenError
from mutagen.mp3 import MP3

from pal3.assets import asset_cache, cpk, model_bundle, mv3, pol, resource_packs, resource_versions, textures
from pal3.game import campaign, combat, equipment, game_data, opening, spell_effects, title_games
from pal3.world import maze, scene_effects, scene_scripts, scenes

ROOT = Path(__file__).resolve().parent
GAME = Path(os.getenv("PAL3_DIR", ROOT / "game")).resolve()
DATA = Path(os.getenv("PAL3_DATA_DIR", ROOT)).resolve()
HOST, PORT, ALLOWED = endpoint()
INSTALLED = DATA / "installed-packs"
URL = f"http://{'127.0.0.1' if HOST == '0.0.0.0' else HOST}:{PORT}/"


def resource_files(root):
    # Keep actual spellings for file I/O and Windows-style ordering for pack IDs.
    packs, sounds = [], {}
    for path in root.rglob("*"):
        if path.suffix.casefold() not in (".cpk", ".wav"):
            continue
        key = path.relative_to(root).as_posix().casefold()
        if not path.is_file() or not path.resolve().is_relative_to(root):
            continue
        if key.endswith(".cpk"):
            packs.append(path)
        elif key.startswith("snd/") and key.endswith(".wav"):
            sounds[key] = path
    return sorted(packs, key=lambda p: p.as_posix().casefold()), sounds


def snapshot(*, uploaded=True):
    packs, sounds = resource_files(GAME)
    # PAL3 stealth floors YN14/15 use WC20 for WC020. Follow Pal3.Unity's
    # exact-file precedence before assigning per-sound cache fingerprints.
    if "snd/wc020.wav" in sounds:
        sounds.setdefault("snd/wc20.wav", sounds["snd/wc020.wav"])
    titles = json.loads((ROOT / "titles.json").read_text(encoding="utf8"))
    versions = resource_versions.manifest(ROOT, GAME, packs, sounds)
    catalog, files, tags = resource_packs.scan(ROOT / "resourcepacks")
    folder = model_bundle.active(INSTALLED) if uploaded is True else uploaded
    catalog, files, tags = model_bundle.overlay(folder, (catalog, files, tags))
    versions.update(tags)
    cache = asset_cache.Derivatives(DATA / ".cache" / "derived", versions)
    return packs, sounds, titles, cache, catalog, files


def install(state):
    global PACKS, SOUND_FILES, TITLES, CACHE, MUSIC, BASE
    global HD_CATALOG, HD_FILES
    PACKS, SOUND_FILES, TITLES, CACHE, HD_CATALOG, HD_FILES = state
    paths = {p.relative_to(GAME).as_posix().lower(): i for i, p in enumerate(PACKS)}
    MUSIC = paths.get("music/music.cpk")
    BASE = paths.get("basedata/basedata.cpk")


def refresh():
    # Called on navigation and version checks, never on individual texture loads.
    state = snapshot()
    if state[3].version == CACHE.version and state[:2] == (PACKS, SOUND_FILES) and state[5] == HD_FILES:
        return None

    changed_movies = [name for name in title_games.MOVIES
                      if state[3].versions.get("story/movie/"+name) != CACHE.versions.get("story/movie/"+name)]

    def publish():
        install(state)
        for module in (sys.modules[__name__], scene_scripts, scene_effects):
            for obj in vars(module).values():
                if hasattr(obj, "cache_clear"):
                    obj.cache_clear()
        if changed_movies:
            Thread(target=warm_changes, args=(changed_movies,), daemon=True).start()

    return publish


def warm_changes(names):
    for name in names:
        try:
            opening.film(DATA, named_pack(title_games.MOVIES[name]), name, crf=30)
        except Exception:
            logging.exception("Unable to update VP9 file %s", name)


install(snapshot())
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(asset_cache.Delivery, current=lambda: CACHE, refresh=refresh)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=ALLOWED)


@app.get("/api/revision")
def revision():
    return Response(CACHE.version, media_type="text/plain", headers={"Cache-Control": "no-store"})


@lru_cache(maxsize=1024)
def _program_digest(path, stamp, size):
    return hashlib.sha256(path.read_bytes()).digest()


def application_version(root=ROOT):
    # Deployment identity is independent of the retail/HD resource manifest.
    digest = hashlib.sha256()
    files = [root / name for name in ("server.py", "prepare_movies.py", "requirements.txt", "titles.json")]
    files.extend((root / "pal3").rglob("*.py"))
    files.extend(p for p in (root / "frontend").rglob("*") if p.is_file())
    for path in sorted(files):
        info = path.stat()
        digest.update(path.relative_to(root).as_posix().encode() + b"\0")
        digest.update(_program_digest(path, info.st_mtime_ns, info.st_size))
    return digest.hexdigest()[:24]


@app.get("/api/app-revision")
def app_revision():
    return Response(application_version(), media_type="text/plain", headers={"Cache-Control": "no-store"})


@app.get("/api/manifest")
def manifest():
    return CACHE.versions


@app.get("/api/hd-catalog")
def hd_catalog():
    return HD_CATALOG


model_change = asyncio.Lock()


async def receive_models(request):
    if request.headers.get("content-type") != "application/zip":
        raise HTTPException(415, "请选择模型整合包 ZIP")
    length = request.headers.get("content-length", "0")
    if not length.isdecimal() or len(length) > 10 or int(length) > model_bundle.LIMIT:
        raise HTTPException(413, "模型包不能超过 256 MiB")
    with tempfile.TemporaryFile(dir=INSTALLED) as stream:
        size = 0
        async for chunk in request.stream():
            size += len(chunk)
            if size > model_bundle.LIMIT:
                raise HTTPException(413, "模型包不能超过 256 MiB")
            if chunk:
                await run_in_threadpool(stream.write, chunk)
        try:
            return await run_in_threadpool(model_bundle.prepare, INSTALLED, stream)
        except model_bundle.ERRORS as error:
            raise HTTPException(400, "整合包不完整、损坏或格式不兼容，请使用原始 ZIP") from error


@app.post("/api/hd-install")
@app.delete("/api/hd-install")
async def change_models(request: Request):
    delivery = request.scope.get("model_delivery")
    if not delivery or request.headers.get("x-pal3-import") != "1":
        raise HTTPException(400, "请从高清资源包页面操作")
    if model_change.locked():
        raise HTTPException(409, "另一项模型操作正在进行，请稍后重试")
    async with model_change:
        pending = None
        try:
            if INSTALLED.is_symlink():
                raise OSError
            INSTALLED.mkdir(exist_ok=True)
            old = model_bundle.active(INSTALLED)
            if request.method == "POST":
                pending = await receive_models(request)
            elif old is None:
                raise HTTPException(404, "没有通过网页安装的整合包")
            async with delivery.check:
                state = await run_in_threadpool(snapshot, uploaded=pending)
                if pending and not any(p.get("installed") for p in state[4]):
                    raise HTTPException(400, "模型包读取失败")
                def publish():
                    model_bundle.commit(INSTALLED, pending)
                    install(state)
                await delivery.publish(publish)
                pending = None
            if old:
                await run_in_threadpool(shutil.rmtree, old, ignore_errors=True)
            # Report the merged selection before the browser refreshes its manifest.
            styles = {}
            for role, style in resource_packs.OUTFITS:
                if resource_packs.outfit_route(role, style) in state[5]:
                    styles.setdefault(role, []).append(style)
            return {"packages": state[4], "styles": styles,
                    "outfits": [r for r in styles if "casual" in styles[r]]}
        except OSError as error:
            raise HTTPException(503, "无法写入资源包目录，请检查可用空间和目录权限") from error
        finally:
            if pending:
                shutil.rmtree(pending, ignore_errors=True)


@app.get("/api/hd-file/{path:path}")
def hd_file(path: str):
    entry = HD_FILES.get("hd-file/"+path)
    if entry:
        try:
            if (any(entry.path.resolve().is_relative_to(root.resolve()) for root in (ROOT/"resourcepacks", INSTALLED))
                    and resource_versions.stamp(entry.path) == entry.stamp):
                if entry.span:
                    offset, length = entry.span
                    with entry.path.open("rb") as stream:
                        stream.seek(offset)
                        payload = stream.read(length)
                    if len(payload) == length:
                        return Response(payload,media_type=entry.mime)
                else:
                    return FileResponse(entry.path,media_type=entry.mime)
        except OSError:
            pass
    raise HTTPException(404, "该高清资源不可用")


@app.get("/healthz")
def health():
    if BASE is None or MUSIC is None or not PACKS[BASE].is_file() or not PACKS[MUSIC].is_file():
        raise HTTPException(503, "请检查游戏资源挂载")
    return {"packs": len(PACKS)}


@lru_cache(maxsize=8)
def entries(pack: int):
    if not 0 <= pack < len(PACKS):
        raise HTTPException(404, "资源包不存在")
    try:
        return cpk.index(PACKS[pack])
    except (OSError, ValueError) as exc:
        raise HTTPException(422, "无法读取 CPK 索引，请检查原版文件") from exc


@app.get("/api/packs")
def packs():
    return [{"id": i, "path": p.relative_to(GAME).as_posix(), "size": p.stat().st_size}
            for i, p in enumerate(PACKS)]


@app.get("/api/packs/{pack}")
def files(pack: int, q: str = Query("", max_length=160), page: int = Query(1, ge=1),
          images: bool = False):
    rows = entries(pack)
    term = q.strip().casefold()
    matches = [(i, e) for i, e in enumerate(rows) if term in e.path.casefold()
               and (not images or e.path.lower().endswith(textures.EXTENSIONS))]
    return {"count": len(rows), "total": len(matches), "items": [
        {"id": i, "path": e.path, "size": e.size, "packed": e.packed, "compressed": e.compressed}
        for i, e in matches[(page-1)*100:page*100]
    ]}


def get_entry(pack, item):
    rows = entries(pack)
    if not 0 <= item < len(rows):
        raise HTTPException(404, "条目不存在")
    return rows[item]


def read_data(pack, entry, start=0, end=None):
    try:
        return cpk.read(PACKS[pack], entry, start, end)
    except (OSError, ValueError, LzokayError) as exc:
        raise HTTPException(422, "无法读取该条目，可能损坏或超过解压限制") from exc


@app.get("/api/packs/{pack}/{item}")
def preview(pack: int, item: int):
    entry = get_entry(pack, item)
    return {"offset": entry.offset,
            "hex": read_data(pack, entry, 0, min(entry.size, 64)).hex(" ")}


@app.get("/api/texture/{pack}/{item}")
def texture(pack: int, item: int):
    entry = get_entry(pack, item)
    if not entry.path.lower().endswith(textures.EXTENSIONS):
        raise HTTPException(404, "该条目不是贴图")
    try:
        webp = CACHE.texture(pack, item, lambda: textures.convert(read_data(pack, entry)))
    except (OSError, ValueError, SyntaxError, NotImplementedError) as exc:
        raise HTTPException(422, "贴图解码失败") from exc
    return Response(webp, media_type="image/webp")


@lru_cache(maxsize=1)
def base_catalog():
    paths = {entry.path.casefold(): i for i, entry in enumerate(entries(BASE))}

    def attrib(name):
        idx = paths.get(f"cbdata/{name}.attrib")
        return b"" if idx is None else read_data(BASE, get_entry(BASE, idx))

    names = equipment.role_names(attrib("actor"), attrib("monster"))
    swords = equipment.swords(attrib("weapon"))
    return paths, names, swords


@app.get("/api/swords/{code}")
@lru_cache(maxsize=80)
def sword(code: str, z02: bool = False):
    if BASE is None:
        raise HTTPException(404)
    paths, _, swords = base_catalog()
    if code not in swords:
        raise HTTPException(404, "武器编号不存在")
    info = swords[code]
    model = info["code"].lower()
    folder = f"weapon/{model}/"
    suffix = " z02" if z02 and model in ("wld", "wle", "wlf") else ""
    model_id = paths.get(folder + model + suffix + ".pol")
    texture_id = paths.get(folder + info["texture"].lower())
    if texture_id is None and code == "WCC2":
        texture_id = paths.get(folder + "wcc2 .dds")
    if model_id is None or texture_id is None:
        raise HTTPException(404, "武器模型或贴图缺失")
    entry = get_entry(BASE, model_id)
    try:
        mesh = equipment.parse_sword(read_data(BASE, entry))
    except ValueError as exc:
        raise HTTPException(422, "武器 POL 解析失败") from exc
    return dict(**info, path=entry.path, mesh=mesh, pack=BASE,
                map={"id": texture_id, "path": get_entry(BASE, texture_id).path})


@app.get("/api/models")
def models():
    if BASE is None:
        raise HTTPException(404, "未找到 basedata/basedata.cpk")
    _, names, swords = base_catalog()
    return {"pack": BASE, "names": names, "hints": equipment.SCENE_HINTS,
            "swords": list(swords.values()), "items": [
        {"id": i, "path": e.path} for i, e in enumerate(entries(BASE))
        if e.path.lower().endswith(".mv3")
    ]}


@lru_cache(maxsize=2)
def texture_index(pack):
    return {e.path.casefold(): i for i, e in enumerate(entries(pack))
            if e.path.lower().endswith(textures.EXTENSIONS)}


@lru_cache(maxsize=4)
def archive(pack):
    rows = entries(pack)
    return scenes.Archive(pack, PACKS[pack], rows)


@app.get("/api/scenes")
@lru_cache(maxsize=1)
def scene_catalog():
    music = campaign.music_table(named_pack("basedata"))["scene"]
    catalog = [info for i, path in enumerate(PACKS) if re.fullmatch("[MQT][0-9]{2}", path.stem.upper())
            for info in archive(i).catalog()]
    for info in catalog:
        city = info["city"].lower()
        info["song"] = music.get(city+"_"+info["code"].lower(), music.get(city, "NONE"))
    return catalog


@lru_cache(maxsize=2)
def scene_data(pack, item, journey=False):
    info = next((s for s in scene_catalog() if s["pack"]==pack and s["id"]==item), None)
    if info is None or BASE is None:
        raise HTTPException(404, "未找到该场景")
    try:
        data, image = scenes.build(info, archive(pack), archive(BASE), journey)
        return json.dumps(data, separators=(",", ":"), allow_nan=False).encode(), image
    except (ValueError, OSError, LzokayError) as exc:
        raise HTTPException(422, "场景加载失败 · "+str(exc)) from exc


@app.get("/api/scene/{pack}/{item}")
def scene_model(request: Request, pack: int, item: int, journey: bool=False):
    return CACHE.document(f"scenes/{pack}-{item}-{int(journey)}",
                          lambda: scene_data(pack, item, journey), request)


@app.get("/api/scene/{pack}/{item}/light.webp")
def scene_light(pack: int, item: int, journey: bool=False):
    return CACHE.document(f"scenes/{pack}-{item}-{int(journey)}",
                          lambda: scene_data(pack, item, journey))


@app.get("/api/pol")
@lru_cache(maxsize=1)
def pol_catalog():
    items = []
    for i, pack in enumerate(PACKS):
        for j, entry in enumerate(entries(i)):
            if entry.path.lower().endswith(".pol"):
                items.append(dict(pack=i, archive=pack.stem, id=j, path=entry.path))
    return items


@app.get("/api/pol/{pack}/{item}")
def pol_response(request: Request, pack: int, item: int):
    return CACHE.document(f"models/pol-{pack}-{item}", lambda: (pol_model(pack, item), None), request)


def pol_model(pack: int, item: int):
    entry = get_entry(pack, item)
    if not entry.path.lower().endswith(".pol"):
        raise HTTPException(404, "该条目不是 POL")
    try:
        roof = PACKS[pack].stem.lower()=="m25" and entry.path.lower()=="2/2.pol"
        data = pol.encode(pol.parse(read_data(pack, entry), align_roof=roof))
    except ValueError as exc:
        raise HTTPException(422, "POL 解析失败 · " + str(exc)) from exc
    folder = entry.path.rpartition("/")[0].casefold()
    lookup = texture_index(pack)
    indices = {}
    data["materials"] = []
    for group in data["groups"]:
        name = group["material"]
        key = name.casefold()
        if key not in indices:
            stem = key.rsplit(".", 1)[0]
            candidates = [key, *(base + ext for base in (stem, stem.rstrip()) for ext in textures.EXTENSIONS)]
            # Q01/2, /3 and /4 also reference the town textures from /1.
            folders = [folder]
            if PACKS[pack].stem.lower() == "q01" and folder in ("2", "3", "4"):
                folders.append("1")
            idx = next((lookup[path] for root in folders for filename in candidates
                        if (path := f"{root}/{filename}".lstrip("/")) in lookup), None)
            indices[key] = len(data["materials"])
            mat = dict(name=name, id=idx, path=get_entry(pack, idx).path if idx is not None else "")
            if idx is None and pol.white_diffuse(PACKS[pack].stem, entry.path, name):
                mat["whiteDiffuse"] = True
            data["materials"].append(mat)
        group["material"] = indices[key]
    return data


@app.get("/api/model/{pack}/{item}")
def model_response(request: Request, pack: int, item: int, animation: bool = False):
    return CACHE.document(f"models/mv3-{pack}-{item}-{int(animation)}",
                          lambda: (model(pack, item, animation), None), request)


def model(pack: int, item: int, animation: bool = False):
    entry = get_entry(pack, item)
    if not entry.path.lower().endswith(".mv3"):
        raise HTTPException(404, "该条目不是 MV3")
    try:
        data = mv3.parse(read_data(pack, entry), animation=animation)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    rows = entries(pack)
    lookup = texture_index(pack)
    folder = entry.path.rpartition("/")[0]

    def resolve(name):
        if not name:
            return {"name": "", "id": None}
        stem = name.rsplit(".", 1)[0]
        candidates = [f"{folder}/{name}", *(f"{folder}/{stem}{ext}" for ext in textures.EXTENSIONS)]
        # Two B07 actions explicitly name B06's texture, absent in B07.
        if folder.casefold().startswith("role/"):
            candidates.append(f"ROLE/{stem}/{name}")
        for candidate in candidates:
            key = candidate.lstrip("/").casefold()
            if key in lookup:
                idx = lookup[key]
                return {"name": name, "id": idx, "path": rows[idx].path}
        return {"name": name, "id": None}

    data["materials"] = [resolve(name) for name in data["materials"]]
    return data


def title(stem):
    if stem.endswith("A") and stem not in TITLES and stem[:-1] in TITLES:
        return TITLES[stem[:-1]] + " · 变奏"
    return TITLES.get(stem, stem)


def is_music(entry):
    return entry.path.lower().endswith(".mp3") and 0 < entry.size <= cpk.MAX_DECODED


@app.get("/api/tracks")
@lru_cache(maxsize=1)
def tracks():
    if MUSIC is None:
        raise HTTPException(404, "未找到 music/music.cpk，请检查游戏目录后重启服务")
    result = []
    for i, e in enumerate(entries(MUSIC)):
        if not is_music(e):
            continue
        name = Path(e.path)
        try:
            info = MP3(BytesIO(read_data(MUSIC, e))).info
            seconds = info.length
        except (MutagenError, HTTPException):
            seconds = None
        result.append({"id": i, "name": name.name, "title": title(name.stem.upper()),
                       "seconds": seconds, "size": e.size})
    return result


def byte_range(value, size):
    """Single HTTP byte range, returned with an exclusive end."""
    if not value:
        return 0, size
    match = re.fullmatch(r"bytes=([0-9]{0,16})-([0-9]{0,16})", value.strip())
    if match and any(match.groups()):
        a, b = match.groups()
        start = int(a) if a else max(0, size - int(b))
        end = min(size, int(b) + 1) if a and b else size
        if start < end:
            return start, end
    raise HTTPException(416, headers={"Content-Range": f"bytes */{size}"})


@app.api_route("/api/audio/{item}", methods=["GET", "HEAD"])
def audio(item: int, request: Request):
    if MUSIC is None:
        raise HTTPException(404)
    e = get_entry(MUSIC, item)
    if not is_music(e):
        raise HTTPException(404)
    value = request.headers.get("range")
    start, end = byte_range(value, e.size)
    version = CACHE.versions[f"audio/{item}"]
    headers = {"Accept-Ranges": "bytes", "Content-Length": str(end - start), "ETag": f'"{version}"'}
    if value:
        headers["Content-Range"] = f"bytes {start}-{end-1}/{e.size}"
    body = b"" if request.method == "HEAD" else read_data(MUSIC, e, start, end)
    return Response(body, 206 if value else 200, media_type="audio/mpeg", headers=headers)


def named_pack(stem):
    for i,path in enumerate(PACKS):
        if path.stem.casefold()==stem:
            return archive(i)
    raise HTTPException(404,"未找到资源包")


@app.get("/api/game")
@lru_cache(maxsize=1)
def game_catalog():
    pack = named_pack("basedata")
    game = game_data.build(pack, named_pack)
    return dict(game, attackModes=spell_effects.attack_modes(pack, game["skills"]),
                experience=combat_catalog()["experience"])


@app.get("/api/combat")
@lru_cache(maxsize=1)
def combat_catalog():
    return combat.catalog(named_pack("basedata"))


@lru_cache(maxsize=1)
def spell_programs():
    return spell_effects.programs(named_pack("basedata"), game_catalog())


@app.get("/api/combat/spells/{skill}")
def combat_spell(skill: int):
    groups = spell_programs()[0].get(skill)
    if not groups:
        raise HTTPException(404, "未找到该法术的特效")
    return spell_effects.payload(named_pack("basedata"), groups)


@app.get("/api/combat/summon/{item}")
def combat_summon(item: int):
    groups = spell_programs()[0].get(item, [])
    name = next((c["name"] for g in groups for c in g["controls"] if c["kind"] == "movie"), None)
    if not name or not 6119 <= item <= 6125:
        raise HTTPException(404)
    path = opening.film(DATA, named_pack("movie"), name, "2deffect")
    return FileResponse(path, media_type="video/mp4")


@lru_cache(maxsize=2)
def combat_arena(code):
    info = next((a for a in combat_catalog()["arenas"] if a["code"] == code), None)
    if not info:
        raise HTTPException(404, "未找到该战场")
    data, webp = combat.arena(named_pack("basedata"), info)
    return json.dumps(data, separators=(",", ":"), allow_nan=False).encode(), webp


@app.get("/api/combat/{code}")
def combat_mesh(request: Request, code: str):
    return combat_resource(code, request)


def combat_resource(code, request=None):
    if not any(arena["code"] == code for arena in combat_catalog()["arenas"]):
        raise HTTPException(404)
    return CACHE.document(f"combat/{code}", lambda: combat_arena(code), request)


@app.get("/api/combat/{code}/light.webp")
def combat_light(code: str):
    return combat_resource(code)


@lru_cache(maxsize=1)
def camp_stage():
    path = "subgame/encampment/encamp_scene/encamp_scene.pol"
    return combat.arena(named_pack("basedata"), {"path": path})


@app.get("/api/camp")
def camp_model(request: Request):
    return CACHE.document("combat/camp", camp_stage, request)


@app.get("/api/camp/light.webp")
def camp_light():
    return CACHE.document("combat/camp", camp_stage)


@app.get("/api/arc/layout/{room}")
def arc_layout(room: str):
    # Original NPC poses are indexed by SCN order, including actors with no renderable model.
    row = next((r for r in scene_catalog() if (r["city"]+"_"+r["code"]).lower() == room), None)
    if not row:
        raise HTTPException(404)
    pack = archive(row["pack"])
    raw = pack.read(row["code"].lower()+".scn")
    _, _, count, start, *_ = scenes.HEADER.unpack_from(raw)
    npcs = [[raw[j], raw[j+88] == 3] for j in range(start, start+456*count, 456)]
    nav = scenes.navigation(pack.read(row["nav"])) if row["nav"] in pack.ids else []
    return {"npcs": npcs, "layers": [[l[k] for k in ("x", "z", "w", "h")] for l in nav]}


@app.get("/api/campaign")
@lru_cache(maxsize=1)
def journey_data():
    return campaign.build(named_pack("basedata"), named_pack, scene_catalog(), game_catalog()["items"])


@app.get("/api/campaign/favor")
@lru_cache(maxsize=1)
def favor_data():
    cities = {p.stem.lower() for p in PACKS if re.fullmatch("[MQ][0-9]{2}", p.stem.upper())}
    return campaign.favor_programs(named_pack, cities)


@app.get("/api/campaign/events")
@lru_cache(maxsize=1)
def event_data():
    cities = {p.stem.lower() for p in PACKS if re.fullmatch("[MQ][0-9]{2}", p.stem.upper())}
    return campaign.event_programs(named_pack("basedata"), named_pack, cities, scene_catalog())


@app.get("/api/story")
@lru_cache(maxsize=1)
def opening_story():
    return opening.build(named_pack("basedata"),named_pack("q01"))


@app.get("/api/story/sound/{name}")
def story_sound(name: str):
    if (name not in ("wa036", "wa037") and name not in scenes.GHOST_SOUNDS and name not in campaign.SAILING_SOUNDS
            and name not in campaign.JOURNEY_SOUNDS and name not in maze.SOUNDS and name not in opening.SOUNDS and name not in game_data.SOUNDS and name not in combat.SOUNDS
            and not (re.fullmatch(r"wd[0-9]{3}", name) and name in spell_programs()[1])):
        raise HTTPException(404)
    path = SOUND_FILES.get(f"snd/{name}.wav".casefold())
    if path is None or not path.is_file() or not path.resolve().is_relative_to(GAME):
        raise HTTPException(404)
    return FileResponse(path,media_type="audio/wav")


@app.get("/api/title/{section}")
@lru_cache(maxsize=3)
def title_data(section: str):
    base = named_pack("basedata")
    if section == "menu":
        return title_games.catalog(base)
    if section == "cave":
        return title_games.cave(base, named_pack, scene_catalog())
    if section == "ski":
        return title_games.ski(base, game_catalog()["items"])
    raise HTTPException(404)


@app.get("/api/story/movie/{name}")
def story_movie(name: str, webm: int | None = None):
    if name not in title_games.MOVIES:
        raise HTTPException(404)
    archive = named_pack(title_games.MOVIES[name])
    if webm is not None:
        if not 0 <= webm <= 63:
            raise HTTPException(400, "无效的 VP9 CRF")
        path = opening.webm_path(DATA, archive, name, webm)
        if path.is_file() and path.stat().st_size:
            return FileResponse(path, media_type="video/webm")
    # Only the offline tool encodes VP9. Never pin a fallback MP4 to a WebM URL.
    headers = {"Cache-Control": "private, no-store"} if webm is not None else None
    return FileResponse(opening.film(DATA, archive, name), media_type="video/mp4", headers=headers)


@app.api_route("/", methods=["GET", "HEAD"])
@app.api_route("/index.html", methods=["GET", "HEAD"])
def frontend_index():
    # A reload of the document may still reuse a cached dynamic import.
    # Version the entire local module graph, including relative imports.
    directory = ROOT / "frontend"
    html = (directory / "index.html").read_text(encoding="utf8")
    imports = {}
    for base, prefix in [(directory, "/")]:
        for path in sorted(base.rglob("*")):
            if path.suffix not in (".js", ".css", ".svg"):
                continue
            name = prefix + path.relative_to(base).as_posix()
            digest, _, _ = asset_cache.script(path)
            url = f"{name}?v={digest}"
            if path.suffix == ".js":
                imports[name] = url
            html = html.replace(f'"{name[1:]}"', f'"{url}"')
    icons = []
    for name in ("app.webmanifest", "icon-180.png", "icon-192.png", "icon-512.png"):
        url = f"/{name}?v={asset_cache.script(directory / name)[0]}"
        icons.append(url)
        html = html.replace(f'href="/{name}"', f'href="{url}"')
    imports["three"] = imports["/vendor/three/three.module.min.js"]
    html = html.replace("<!-- module imports -->",
                        f'<meta name="pal3-icons" content="{" ".join(icons)}">'
                        f'<meta name="pal3-app" content="{application_version()}">'
                        f'<meta name="pal3-resources" content="/r/{CACHE.version}"><!-- module imports -->')
    mapping = json.dumps({"imports": imports}, separators=(",", ":"))
    html = html.replace("<!-- module imports -->", f'<script type="importmap">{mapping}</script>')
    return Response(html, media_type="text/html", headers={"Cache-Control": "no-store"})


app.mount("/", asset_cache.Assets(directory=ROOT / "frontend", html=True), name="frontend")


def running():
    try:
        with build_opener(ProxyHandler({})).open(URL, timeout=2) as response:
            return b'id="musicTab"' in response.read(8192)
    except OSError:
        return False


def main(open_browser=False):
    try:
        listener = socket.create_server((HOST, PORT))
    except OSError:
        if open_browser and running():
            webbrowser.open(URL)
            return
        raise
    with listener:
        # A plain container restart can also follow an offline archive change.
        # Only refresh previously prepared titles.
        directory = DATA/".cache"/"story"
        prepared = [name for name in title_games.MOVIES
                    if any(directory.glob(f"{name}-*-vp9-crf30.webm"))]
        if prepared:
            Thread(target=warm_changes, args=(prepared,), daemon=True).start()
        print(f"PAL3: {URL} (bind {HOST}:{PORT})", flush=True)
        if open_browser:
            Timer(0.5, webbrowser.open, args=[URL]).start()
        # On Windows a browser cancelling thumbnail/audio reads can reset a
        # Proactor socket during shutdown. This local server only needs sockets.
        loop = "asyncio:SelectorEventLoop" if sys.platform == "win32" else "auto"
        uvicorn.Server(uvicorn.Config(app, loop=loop, proxy_headers=False)).run(sockets=[listener])


if __name__ == "__main__":
    main("--open" in sys.argv)
