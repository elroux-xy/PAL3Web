"""Private, versioned derivatives of the read-only PAL3 installation."""
import asyncio
import gzip
import hashlib
import json
import logging
import os
import re
from functools import lru_cache
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import Lock

from pal3.assets.resource_versions import resolve, tag

from fastapi import Response
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import Headers, MutableHeaders, QueryParams
from starlette.middleware.gzip import GZipMiddleware

IMMUTABLE = "private, max-age=31536000, immutable"
REVALIDATE = "private, no-cache"


def compress(data):
    return gzip.compress(data, compresslevel=5, mtime=0)


def json_bytes(obj):
    if isinstance(obj, bytes):
        return obj
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()


class Derivatives:
    def __init__(self, directory, version):
        self.versions = version if isinstance(version, dict) else {}
        self.version = tag(sorted(version.items())) if self.versions else version
        self.root = directory / "current"
        self.locks = [Lock() for _ in range(128)]

    def read(self, key, suffix, build, route):
        # Keys come from typed IDs or a hash, never from a raw URL or query.
        version = resolve(self.versions, route) or self.version
        target = self.root / (key + "." + version + suffix)
        with self.locks[hash(key) % len(self.locks)]:
            try:
                return target.read_bytes()
            except FileNotFoundError:
                pass
            except OSError:
                logging.warning("Cannot read cache %s", target, exc_info=True)
            outputs = build()
            for ext, data in outputs.items():
                path = target.with_name(target.name.removesuffix(suffix) + ext)
                try:
                    path.parent.mkdir(parents=True, exist_ok=True)
                    tmp = NamedTemporaryFile(dir=path.parent, delete=False)
                    try:
                        with tmp:
                            tmp.write(data)
                        os.replace(tmp.name, path)
                        # Retire just the previous version of this successful output.
                        for old in path.parent.glob(Path(key).name + ".*" + ext):
                            if old != path:
                                old.unlink(missing_ok=True)
                    finally:
                        Path(tmp.name).unlink(missing_ok=True)
                except OSError:
                    logging.warning("Cannot persist %s, serving in memory", path, exc_info=True)
            return outputs[suffix]

    def texture(self, pack, item, build):
        return self.read(f"textures/{pack}/{item}", ".webp", lambda: {".webp": build()}, f"texture/{pack}")

    def document(self, key, build, request=None):
        """Build JSON and its optional light atlas together, read either independently."""
        def encode():
            obj, light = build()
            result = {".json.gz": compress(json_bytes(obj))}
            if light is not None:
                result[".webp"] = light
            return result

        if key.startswith("scenes/"):
            route = "scene/" + key.split("/")[1].split("-")[0]
        elif key.startswith("models/"):
            kind, pack, *_ = key.split("/")[1].split("-")
            route = ("model" if kind == "mv3" else "pol") + "/" + pack
        else:
            route = "camp" if key == "combat/camp" else key
        if request is None:
            return Response(self.read(key, ".webp", encode, route), media_type="image/webp")
        data = self.read(key, ".json.gz", encode, route)
        headers = {"Vary": "Accept-Encoding"}
        if accepts_gzip(request.headers):
            headers["Content-Encoding"] = "gzip"
        else:
            data = gzip.decompress(data)
        return Response(data, media_type="application/json", headers=headers)


def accepts_gzip(headers):
    for part in headers.get("accept-encoding", "").lower().split(","):
        name, _, params = part.partition(";")
        if name.strip() == "gzip":
            return not re.search(r"\bq\s*=\s*0(?:\.0*)?\s*$", params)
    return False


class Delivery:
    """Keep canonical API routes. Only a matching resource revision gets a long TTL."""
    def __init__(self, app, current, refresh):
        self.app = app
        self.gzip = GZipMiddleware(app, minimum_size=512, compresslevel=5)
        self.current = current
        self.refresh = refresh
        self.check = asyncio.Lock()
        self.gate = asyncio.Condition()
        self.active = 0
        self.updating = False

    async def publish(self, change):
        # A model replacement and a navigation refresh share one publication
        # barrier. No in-flight FileResponse may outlive its old directory.
        async with self.gate:
            self.updating = True
            try:
                await self.gate.wait_for(lambda: not self.active)
                change()
            finally:
                self.updating = False
                self.gate.notify_all()

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        path = scope["path"]
        if path == "/api/hd-install" and scope["method"] in ("POST", "DELETE"):
            # Uploads do not hold the reader barrier during transfer/validation.
            return await self.app(dict(scope, model_delivery=self), receive, send)
        if path in ("/", "/index.html", "/api/revision", "/api/manifest", "/healthz", "/api/hd-catalog"):
            async with self.check:
                publish = await run_in_threadpool(self.refresh)
                if publish:
                    await self.publish(publish)
        async with self.gate:
            await self.gate.wait_for(lambda: not self.updating)
            self.active += 1
        try:
            await self.serve(scope, receive, send)
        finally:
            async with self.gate:
                self.active -= 1
                if not self.active:
                    self.gate.notify_all()

    async def serve(self, scope, receive, send):
        path = scope["path"]
        match = re.fullmatch(r"/r/([a-f0-9]{24})/api/(.+)", path)
        versioned = False
        if match:
            cache = self.current()
            version, route = match.groups()
            versioned = version in (cache.version, resolve(cache.versions, route))
            if not versioned:
                return await Response(status_code=409, headers={"Cache-Control": "no-store"})(scope, receive, send)
            path = "/api/" + route
            scope = dict(scope, path=path, raw_path=path.encode())
        headers = Headers(scope=scope)
        # Range and encoded media must retain their original byte offsets.
        text = path in ("/", "/index.html") or (path.startswith("/api/") and
            not path.startswith(("/api/audio/", "/api/texture/", "/api/hd-file/", "/api/story/movie/",
                                 "/api/story/sound/", "/api/combat/summon/"))
            and not path.endswith(".webp"))
        app = self.gzip if text and accepts_gzip(headers) and "range" not in headers else self.app

        async def deliver(message):
            if message["type"] == "http.response.start":
                out = MutableHeaders(scope=message)
                if path.startswith("/api/") and "no-store" not in out.get("cache-control", ""):
                    out["Cache-Control"] = (IMMUTABLE if versioned else REVALIDATE) if message["status"] in (200, 206) else "no-store"
                    if versioned and message["status"] in (200, 206):
                        out["X-Pal3-Version"] = version
                if text and "Accept-Encoding" not in out.get("vary", ""):
                    out.add_vary_header("Accept-Encoding")
            await send(message)

        await app(scope, receive, deliver)


@lru_cache(maxsize=256)
def static_data(path, stamp, size):
    data = path.read_bytes()
    return hashlib.sha256(data).hexdigest()[:12], data, compress(data)


def script(path):
    stat = path.stat()
    return static_data(path, stat.st_mtime_ns, stat.st_size)


class Assets(StaticFiles):
    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        headers = Headers(scope=scope)
        if (isinstance(response, FileResponse) and path.endswith((".js", ".css", ".svg", ".png", ".webmanifest"))
                and "range" not in headers and scope["method"] == "GET"):
            digest, plain, encoded = await run_in_threadpool(script, Path(response.path))
            current = QueryParams(scope["query_string"]).get("v") == digest
            extra = {"Cache-Control": IMMUTABLE if current else REVALIDATE, "Vary": "Accept-Encoding"}
            if accepts_gzip(headers):
                extra["Content-Encoding"] = "gzip"
                plain = encoded
            return Response(plain, media_type=response.media_type, headers=extra)
        return response
