"""Content versions shared by the read-only API, local encoders and web clients."""
from functools import lru_cache
import hashlib
from pathlib import Path
import re

from pal3.assets import cpk

# Bump only when the corresponding output format or interpretation changes.
DATA = "data-1"
TEXTURE = "lossless-webp-1"
MODEL = "mesh-1"
SCENE = "scene-2"
FILM = "h264-18-vp9-opus-1"


def tag(*parts):
    return hashlib.sha256("\0".join(map(str, parts)).encode()).hexdigest()[:24]


def stamp(path):
    s = path.stat()
    return s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns, s.st_ctime_ns


@lru_cache(maxsize=1024)
def digest(path, identity):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()[:24]


def fingerprint(path):
    return digest(path, stamp(path))


@lru_cache(maxsize=8)
def media_entries(path, identity):
    # One scan per changed archive. Offsets and unrelated entries aren't codec inputs.
    result = {}
    with path.open("rb") as f:
        for index, e in enumerate(cpk.index(path)):
            if not e.path.lower().endswith((".bik", ".mp3")):
                continue
            f.seek(e.offset)
            h = hashlib.sha256()
            left = e.packed
            while left:
                block = f.read(min(left, 1024*1024))
                if not block:
                    raise ValueError("Incomplete media entry")
                h.update(block)
                left -= len(block)
            result[e.path.casefold()] = (index, tag(e.compressed, e.size, h.hexdigest()))
    return result


def film_version(path, folder, name):
    _, source = media_entries(path, stamp(path))[f"{folder}/{name}.bik"]
    return tag(FILM, source)


def resolve(mapping, path):
    """Longest component prefix. Keep in sync with frontend/resources.js."""
    while path not in mapping:
        if "/" not in path:
            return None
        path = path.rsplit("/", 1)[0]
    return mapping[path]


def manifest(root, game, packs, sounds):
    layout = [p.relative_to(game).as_posix() for p in packs]
    sources = [fingerprint(p) for p in packs]
    by_name = {p.stem.lower(): (i, sources[i]) for i, p in enumerate(packs)}
    base = by_name.get("basedata")
    areas = [value for name, value in by_name.items() if re.fullmatch("[mqt][0-9]{2}", name)]
    world = tag(DATA, base, areas)
    result = {
        "packs": tag(DATA, layout, sources), "pol": tag(DATA, layout, sources),
        "models": tag(DATA, base), "swords": tag(DATA, base),
        "game": tag(world, "services-2"), "campaign": tag(world, "journey-7"), "scenes": tag(world, "pickup-labels-1", "scn-night-1"),
        "campaign/events": tag(world, "services-1"),
        "campaign/favor": tag(world, "favor-1"),
        "story": tag(DATA, base, by_name.get("q01"), "emitter-positions-1"),
        "title/menu": tag(DATA, base), "title/ski": tag(world, "ski-bounds-1"), "title/cave": tag(world, "story-callbacks-1"),
        "camp": tag(DATA, SCENE, base), "combat": tag(DATA, SCENE, base, "water-2"),
        "combat/spells": tag(world, "journey-3", "delayed-audio-1"),
        "tracks": tag(DATA, by_name.get("music"), fingerprint(root/"titles.json")),
    }
    for i, path in enumerate(packs):
        name = path.stem.lower()
        source = sources[i]
        result[f"packs/{i}"] = tag(DATA, source)
        if name in ("movie", "movie_end", "music"):
            for key, (item, content) in media_entries(path, stamp(path)).items():
                if key.endswith(".mp3"):
                    result[f"audio/{item}"] = content
                elif key.startswith("movie/"):
                    result[f"story/movie/{Path(key).stem}"] = tag(FILM, content)
            if name == "movie":
                effects = sorted((key, content) for key, (_, content) in media_entries(path, stamp(path)).items()
                                 if key.startswith("2deffect/"))
                result["combat/summon"] = tag(FILM, base, effects)
            continue
        result[f"texture/{i}"] = tag(TEXTURE, source)
        result[f"model/{i}"] = tag(MODEL, source, name)
        result[f"pol/{i}"] = tag(MODEL, "pol-2", source, name)
        if re.fullmatch("[mqt][0-9]{2}", name):
            version = tag(SCENE, "scn-audio-1", "placement-id-1", "actor-lights-1", "paired-panels-1", "yuzhou-shop-1" if name == "q01" else "scene-npc-patrol-3")
            if name in {"m02","q06","m15","m17","m19","m20","m23","q05","q11","q14"}:
                version = tag(version, "field-mechanisms-1")
            if name in {"m09", "m16", "m17", "m21"}:
                version = tag(version, "fog-space-1")
            if name == "m01":
                version = tag(version, "lotus-bank-1")
            if name in {"q04", "q10", "q17"}:
                version = tag(version, "explorer-recovery-1")
            if name == "m10":
                version = tag(version, "forest-ground-1")
            if name in {"m01", "m06", "m09", "m10", "m17", "m19", "m20", "m24", "q10", "q11", "q13", "q14"}:
                version = tag(version, "scene-surfaces-2")
            if name in {"m04", "m05"}:
                version = tag(version, "sailing-hull-3")
            if name in {"m16", "m23"}:
                version = tag(version, "monster-spawn-1")
            if name in {"q01","m01","m02","m03","m04","m05","m06","m08","m09","m10","m11",
                        "m15","m16","m17","m18","m19","m21","m22","m23","m24"}:
                version = tag(version, "small-chests-1")
            if name in {"m06", "m11", "m15", "m17", "m20", "m21", "m23", "m25", "q08", "q09", "q13"}:
                version = tag(version, "portal-flex-1")
            if name in {"m08", "m22", "q15"}:
                version = tag(version, "snow-field-1")
            if name in {"m01", "m02", "m03", "m10", "m11", "m18", "q08"}:
                version = tag(version, "plant-surfaces-1")
            if name in {"m01", "m02", "m03", "m04", "m06", "m08", "m10", "m18", "m22",
                        "q01", "q02", "q03", "q04", "q05", "q06", "q07", "q08", "q09",
                        "q11", "q12", "q13", "q15", "q16"}:
                version = tag(version, "woodland-1")
            if name == "m25":
                version = tag(version, "cage-1")
            if name == "m17":
                version = tag(version, "roof-diffuse-1")
                result[f"pol/{i}"] = tag(result[f"pol/{i}"], "roof-diffuse-1")
            if name in {"q01", "q05", "q07"}:
                version = tag(version, "conditional-music-exits-1")
            if name.startswith("q") or name in {"m01","m06","m09","m10","m17","m19","m20","m22"}:
                version = tag(version, "scn-talk-pose-1")
            if name == "q06":
                version = tag(version, "release-scene-pose-1")
            result[f"scene/{i}"] = tag(version, "atlas-gates-1", DATA, i, name, source, base)
    for key, path in sounds.items():
        result[f"story/sound/{Path(key).stem}"] = fingerprint(path)
    return result
