// The worker never stores a navigation response. Even on a cold start the
// server (including its identity gateway) always decides access to the game.
const PREFIX="pal3-shell-v1-",READY="/.pal3-shell-ready";
const pins=new Map(),jobs=new Map();
const ours=name=>name.startsWith(PREFIX) && /^[a-f0-9]{24}$/.test(name.slice(PREFIX.length));
const staticTypes={
  js:/^(?:text|application)\/javascript\b/i,css:/^text\/css\b/i,
  svg:/^image\/svg\+xml\b/i,png:/^image\/png\b/i,
  webmanifest:/^application\/(?:manifest\+json|json)\b/i
};
function staticFile(path) {
  return /^\/(?!api\/|r\/)(?:[\w.-]+\/)*[\w.-]+\.(js|css|svg|png|webmanifest)\?v=([a-f0-9]{12})$/.exec(path);
}
async function navigate(request) {
  try {return await fetch(request);}
  catch {
    return new Response(`<!doctype html><html lang="zh-CN"><meta charset=utf-8>
      <meta name=viewport content="width=device-width,initial-scale=1">
      <title>PAL3Web · 等待联网</title><style>
      body{margin:0;background:#113b40;color:#ffe7b7;display:grid;min-height:100vh;place-items:center}
      main{padding:2rem;text-align:center;line-height:1.65}a{display:inline-block;padding:.55rem 1.35rem;
      background:#ffe7b7;color:#113b40;text-decoration:none;border-radius:2rem}
      </style><main><h1>PAL3Web</h1><p>暂时无法连接，启动游戏需要联网。<br>请检查网络和服务器后重试。</p>
      <a href="#" onclick="location.reload();return false">重新连接</a></main></html>`,{status:503,
      headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"}});
  }
}

async function completeCaches() {
  const names=(await caches.keys()).filter(ours);
  const result=[];
  for (const name of names.reverse()) {
    const cache=await caches.open(name);
    if (await cache.match(READY)) result.push(cache);
  }
  return result;
}
async function lookup(stores,path) {
  for (const cache of stores) {
    const hit=await cache.match(path,{ignoreVary:true});
    if (hit) return hit;
  }
}
async function script(request,path) {
  const hit=await completeCaches().then(stores=>lookup(stores,path)).catch(()=>null);
  if (hit) return hit;
  const response=await fetch(request);
  // The server revalidates stale ?v URLs with current bytes. Never import
  // those into an older document when its exact asset has gone missing.
  if (response.ok && !response.redirected && response.headers.get("Cache-Control")?.includes("no-cache"))
    return new Response(null,{status:409});
  return response;
}
async function verified(path) {
  const [,ext,digest]=staticFile(path);
  const response=await fetch(path,{redirect:"error",signal:AbortSignal.timeout?.(20000)});
  const policy=response.headers.get("Cache-Control")||"";
  if (response.status!==200 || response.redirected || !/immutable/i.test(policy) ||
      /no-store|no-cache/i.test(policy) || !staticTypes[ext].test(response.headers.get("Content-Type"))) {
    throw Error("Invalid static response");
  }
  const hash=new Uint8Array(await crypto.subtle.digest("SHA-256",await response.clone().arrayBuffer()));
  if (Array.from(hash.slice(0,6),n=>n.toString(16).padStart(2,"0")).join("")!==digest)
    throw Error("Wrong static revision");
  return response;
}

async function stage(version,paths) {
  let cache,stores;
  try {
    stores=await completeCaches();
    cache=await caches.open(PREFIX+version);
    if (await cache.match(READY)) {
      const keys=new Set((await cache.keys()).map(k=>k.url));
      if (paths.every(p=>keys.has(new URL(p,location.origin).href))) return "ready";
      await cache.delete(READY);
    }
  } catch {return "unavailable";}
  let failure;
  async function fill() {
    while (!failure && paths.length) {
      const path=paths.pop();
      try {
        const file=await lookup(stores,path) || await verified(path);
        try {await cache.put(path,file);} catch {failure="unavailable";}
      } catch {failure="incomplete";}
    }
  }
  await Promise.all(Array.from({length:4},fill));
  if (failure) {
    await caches.delete(PREFIX+version).catch(()=>{});
    return failure;
  }
  try {await cache.put(READY,new Response(version));} catch {return "unavailable";}
  return "ready";
}

async function collect(version) {
  const clients=await self.clients.matchAll({type:"window",includeUncontrolled:true});
  const ids=new Set(clients.map(c=>c.id));
  for (const id of pins.keys()) if (!ids.has(id)) pins.delete(id);
  // Unknown clients may be pre-upgrade pages or clients of a restarted worker.
  if (!clients.length || clients.some(c=>pins.get(c.id)!==version)) return;
  for (const name of await caches.keys()) {
    if (!ours(name) || name===PREFIX+version || jobs.has(name.slice(PREFIX.length))) continue;
    await caches.delete(name);
  }
}
self.addEventListener("message",event=>{
  const {type,version,files,current}=event.data??{};
  if (type!=="pal3-shell" || !event.source?.id || !event.ports[0]) return;
  event.waitUntil((async()=>{
    if (!/^[a-f0-9]{24}$/.test(version) || !Array.isArray(files) || !files.length ||
        !files.every(path=>staticFile(path) && new URL(path,location.origin).pathname===path.split("?")[0]))
      return event.ports[0].postMessage("incomplete");
    if (current) pins.set(event.source.id,version);
    if (!jobs.has(version)) jobs.set(version,stage(version,files).finally(()=>jobs.delete(version)));
    const status=await jobs.get(version);
    event.ports[0].postMessage(status);
    if (status==="ready" && current) await collect(version).catch(()=>{});
  })());
});

const STORE = "pal3-resources-v1";
const BLOCK = 1024 * 1024;
const pending = new Map();
self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== location.origin || request.method !== "GET"
      || request.headers.has("if-range") || request.headers.has("authorization")) return;
  if (request.mode==="navigate") {
    if (url.pathname==="/" || url.pathname==="/index.html") event.respondWith(navigate(request));
    return;
  }
  const pin=pins.get(event.clientId);
  if (pin && !url.search && /^\/icon-(192|512)\.png$/.test(url.pathname)) {
    event.respondWith((async()=>{
      try {
        const cache=await caches.open(PREFIX+pin);
        if (await cache.match(READY)) {
          const hit=await cache.match(request,{ignoreSearch:true,ignoreVary:true});
          if (hit) return hit;
        }
      } catch { /* Private storage may be disabled. */ }
      return fetch(request);
    })());
    return;
  }
  const pathKey=url.pathname+url.search;
  if (staticFile(pathKey)) {
    event.respondWith(script(request,pathKey));
    return;
  }
  const match = /^\/r\/([a-f0-9]{24})\/api\/(.+)$/.exec(url.pathname);
  if (!match) return;
  const [, version, path] = match;
  const key = "/api/" + path + url.search;
  if (/^(audio|story\/(movie|sound)|combat\/summon)\//.test(path)) {
    event.respondWith(stream(request, key, version).catch(()=>fetch(request)));
  } else if (!request.headers.has("range")) {
    event.respondWith(resource(request, key, version));
  }
});

function valid(response, version) {
  return !response.redirected && response.headers.get("X-Pal3-Version") === version &&
    !/no-store/i.test(response.headers.get("Cache-Control") || "");
}

async function resource(request, key, version) {
  const cache = await caches.open(STORE).catch(()=>null);
  const cached = await cache?.match(key, {ignoreVary:true}).catch(()=>null);
  if (cached && valid(cached, version)) return cached;
  const response = await fetch(request);
  if (cache && response.status === 200 && valid(response, version) &&
      /^(application\/json|image\/(webp|png)|model\/gltf-binary)\b/.test(response.headers.get("Content-Type"))) {
    // put replaces the logical key only once the new body has finished.
    await cache.put(key, response.clone()).catch(()=>{});
  }
  return response;
}

// IndexedDB stores only complete blocks. Replacing the first block of a new
// version and removing all superseded ranges form a single transaction.
let database;
function openMedia() {
  return database ??= new Promise((resolve, reject) => {
    const op = indexedDB.open("pal3-media-v1", 1);
    op.onupgradeneeded = () => op.result.createObjectStore("blocks");
    op.onsuccess = () => {
      op.result.onversionchange = () => { op.result.close(); database = null; };
      resolve(op.result);
    };
    op.onerror = () => reject(op.error);
    op.onblocked = () => reject(Error("Storage blocked"));
  });
}

function readBlock(db, key, index) {
  return new Promise((resolve, reject) => {
    const op = db.transaction("blocks").objectStore("blocks").get([key, index]);
    op.onsuccess = () => resolve(op.result);
    op.onerror = () => reject(op.error);
  });
}

function writeBlock(db, key, index, block) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("blocks", "readwrite");
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
    const store = tx.objectStore("blocks");
    const old = store.get([key, -1]);
    old.onsuccess = () => {
      if (old.result !== block.version) {
        store.delete(IDBKeyRange.bound([key,-1], [key,Infinity]));
        store.put(block.version, [key,-1]);
      }
      store.put(block, [key,index]);
    };
  });
}

async function loadBlock(url, key, version, index) {
  const db = await openMedia();
  const cached = await readBlock(db, key, index);
  if (cached?.version === version) return cached;
  const start = index * BLOCK;
  const response = await fetch(url, {headers:{Range:"bytes="+start+"-"+(start+BLOCK-1)}});
  const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get("Content-Range"));
  const type = response.headers.get("Content-Type");
  if (response.status !== 206 || !valid(response, version) || !range || +range[1] !== start ||
      +range[2] !== Math.min(start+BLOCK, +range[3])-1 || !/^(video|audio)\//.test(type)) {
    await response.body?.cancel();
    throw Error("Non-cacheable range");
  }
  const data = await response.arrayBuffer();
  if (data.byteLength !== +range[2]-start+1) throw Error("Incomplete range");
  const block = {data, type, size:+range[3], version};
  await writeBlock(db, key, index, block).catch(()=>{});
  return block;
}

function blockAt(url, key, version, index) {
  const id = url+"#"+index;
  if (!pending.has(id)) {
    pending.set(id, loadBlock(url,key,version,index).finally(()=>pending.delete(id)));
  }
  return pending.get(id);
}

async function stream(request, key, version) {
  const range = request.headers.get("Range");
  const match = range && /^bytes=(\d*)-(\d*)$/i.exec(range);
  if (range && (!match || !(match[1] || match[2]))) return fetch(request);
  let start = Number(match?.[1] || 0);
  const get = index => blockAt(request.url, key, version, index);
  let index = Math.floor(start/BLOCK);
  let first = await get(index);
  const {size, type} = first;
  let end = size;
  if (match && !match[1]) start = Math.max(0, size-Number(match[2]));
  else if (match?.[2]) end = Math.min(size, Number(match[2])+1);
  if (!(start < end)) return new Response(null, {status:416, headers:{"Content-Range":"bytes */"+size}});
  const headers = {"Content-Type":type, "Accept-Ranges":"bytes", "Content-Length":String(end-start),
                   "Cache-Control":"private, no-store"};
  if (range) headers["Content-Range"] = "bytes "+start+"-"+(end-1)+"/"+size;
  let cursor = start;
  const body = new ReadableStream({
    async pull(controller) {
      const current = Math.floor(cursor/BLOCK);
      const block = first && current === index ? first : await get(current);
      first = null;
      if (block.size !== size || block.type !== type) throw Error("Media changed");
      const length = Math.min(end-cursor, BLOCK-cursor%BLOCK);
      controller.enqueue(new Uint8Array(block.data, cursor%BLOCK, length));
      cursor += length;
      if (cursor === end) controller.close();
    }
  });
  return new Response(body, {status:range ? 206 : 200, headers});
}
