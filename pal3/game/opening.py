"""Original opening scripts and local-only conversion of original Bink movies."""
from contextlib import contextmanager
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from threading import Lock
from struct import unpack_from

from pal3.assets.resource_versions import film_version
from pal3.world import scene_scripts
from pal3.world.scenes import HEADER, ambient_sounds, text

MOVIES = {"pal3op":"movie_end", "1a":"movie", "1c":"movie"}
FILM_LOCK = Lock()
VP9_LOCK = Lock()
SOUNDS = {"wb012","wc013","wc026","wd133","wf009","wg005","wb004","wb009","wb011","wb014","wb017","wb018","wf004","wf005","wf006",
          "we046","wb001","we015","wa035","we031","wa008","wc023","we05","wa047","wc004",
          "wg011","wf001","wf002","wf003","wf008","wd128","wg007","wb002","wa021","we021a","wc009","wc019","we022b","we022c","we022d","we038","we022a"}


def build(base, city):
    system = base.read("init.sce")
    data = city.read("q01.sce")
    programs = {51:scene_scripts.program(system,51)}
    actors, triggers, emitters = {}, {}, {}
    ids = {1001}
    for code in ("yn09a","yn09","y"):
        raw = city.read(code+".scn")
        _, _, n, start, m, objects, *_ = HEADER.unpack_from(raw)
        triggers[code] = []
        for j in range(start,start+456*n,456):
            script, = unpack_from("<I",raw,j+92)
            if code=="y" and raw[j+84] and script:
                ids.add(script)
            if code!="y" and raw[j]==11:
                yaw,level,x,z = unpack_from("<fIff",raw,j+68)
                y, = unpack_from("<f",raw,j+96)
                actors[code] = dict(pos=[x,y,z],yaw=yaw,role=text(raw[j+2:j+34]),
                                    action=text(raw[j+100:j+116]))
        emitters[code] = list(ambient_sounds(raw))
        for j in range(objects,objects+620*m,620):
            if code=="y":
                continue
            script, = unpack_from("<I",raw,j+128)
            if not script:
                continue
            ids.add(script)
            triggers[code].append(dict(script=script,id=raw[j],kind=raw[j+72],active=bool(raw[j+1]),
                                       rect=unpack_from("<4i",raw,j+56),pos=unpack_from("<3f",raw,j+40),
                                       bounds=unpack_from("<6f",raw,j+364)))
    for key in sorted(ids):
        programs[key] = scene_scripts.program(data,key)
    avatars, actions, captions = {}, {}, {}
    for block in programs.values():
        for _,op,args in block["ops"]:
            if op==67:
                name = args[1].lower()
                avatars[name] = base.ids.get(f"role/{name[:3]}/{name}.tga")
            if op==86:
                captions[args[0]] = base.ids.get(f"caption/{args[0].lower()}.tga")
            if op==22:
                role = "104" if args[0]==1 else "101"
                actions.setdefault(role,{})[args[1].lower()] = None
    for role,clips in actions.items():
        for clip in [*clips,"c01","c02","c03"]:
            clips[clip] = base.ids[f"role/{role}/{clip}.mv3"]
    emotes = {n:base.ids[f"ui/emote/em_{n:02d}.tga"] for n in range(1,12)}
    state = base.read("init.scs")
    names = []
    if state[:4]==b"SCS\0":
        count, = unpack_from("<H",state,5)
        pos = 7
        for _ in range(count):
            names.append(text(state[pos:pos+16]))
            pos += 19+unpack_from("<H",state,pos+17)[0]
    return dict(pack=base.pack,programs=programs,actors=actors,triggers=triggers,emitters=emitters,actions=actions,
                avatars=avatars,captions=captions,emotes=emotes,globals=names)


@contextmanager
def encoder_lock(cache, crf):
    # A background refresh and prepare_movies.py may overlap on Linux.
    # Leave MP4 fallback available while VP9 is busy.
    with FILM_LOCK if crf is None else VP9_LOCK:
        if crf is not None and os.name == "posix":
            import fcntl
            fd = os.open(cache, os.O_RDONLY)
            try:
                fcntl.flock(fd, fcntl.LOCK_EX)
                yield
            finally:
                os.close(fd)
        else:
            yield


def webm_path(root, archive, name, crf):
    version = film_version(archive.path, "movie", name)
    return root/".cache"/"story"/f"{name}-{version}-vp9-crf{crf}.webm"


def film(root, archive, name, folder="movie", *, crf=None):
    """Publish a complete file atomically. Only local preparation jobs select a VP9 CRF."""
    import imageio_ffmpeg
    cache = root/".cache"/"story"
    cache.mkdir(parents=True, exist_ok=True)
    if crf is None:
        version = film_version(archive.path, folder, name)
        target = cache/f"{name}-{version}.mp4"
        options = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
                   "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart"]
    else:
        target = webm_path(root, archive, name, crf)
        options = ["-c:v", "libvpx-vp9", "-b:v", "0", "-crf", str(crf),
                   "-row-mt", "1", "-threads", "4", "-cpu-used", "3",
                   "-pix_fmt", "yuv420p", "-c:a", "libopus", "-b:a", "96k"]
    if target.is_file() and target.stat().st_size:
        return target
    with encoder_lock(cache, crf):
        if target.is_file() and target.stat().st_size:
            return target
        with TemporaryDirectory(dir=cache) as temp:
            src = Path(temp)/"input.bik"
            dst = Path(temp)/("output"+target.suffix)
            src.write_bytes(archive.read(f"{folder}/{name}.bik"))
            subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-nostdin", "-loglevel", "error",
                            "-i", str(src), "-map", "0:v:0", "-map", "0:a:0?", *options, str(dst)],
                           check=True, timeout=180 if crf is None else 1800,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            if not dst.stat().st_size or film_version(archive.path, folder, name) not in target.name:
                raise ValueError("Empty output or source changed during encoding")
            dst.replace(target)
            suffix = ".mp4" if crf is None else f"-vp9-crf{crf}.webm"
            for old in cache.glob(f"{name}-????????????????????????{suffix}"):
                if old != target:
                    old.unlink(missing_ok=True)
    return target
