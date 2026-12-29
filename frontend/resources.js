import {mediaRetry} from "./network.js";
import {cacheShell} from "./shell-cache.js";
import {watchUpdates} from "./updates.js";
import {configure,replacement} from "./resource-profile.js";

// A document pins its snapshot until reload, including all lazy imports.
const prefix = document.querySelector('meta[name="pal3-resources"]')?.content ?? "";
export const apiRoot = prefix + "/api/";
let versions = {};

export function assetURL(path) {
  return originalURL(replacement(path)??path);
}

export function originalURL(path) {
  let route = path.split("?")[0];
  while (route) {
    if (Object.hasOwn(versions, route)) return "/r/" + versions[route] + "/api/" + path;
    const end = route.lastIndexOf("/");
    if (end < 0) break;
    route = route.slice(0, end);
  }
  return apiRoot + path;
}

async function enableStorage() {
  if (!isSecureContext || !navigator.serviceWorker) return;
  const sw = navigator.serviceWorker;
  const registration = await sw.register("/resource-worker.js", {updateViaCache:"none"});
  if (!registration) return;
  if (!sw.controller) {
    await new Promise(resolve => {
      sw.addEventListener("controllerchange", resolve, {once:true});
      if (sw.controller) resolve();
    });
  }
  const prepare=()=>cacheShell(document).catch(()=>{});
  setTimeout(prepare,750);
  sw.addEventListener("controllerchange",prepare);
  window.addEventListener("online",prepare);
  // The browser decides whether to grant storage protection.
  navigator.storage?.persist?.().catch(()=>{});
}

if (/^\/r\/[a-f0-9]{24}$/.test(prefix)) {
  await Promise.race([enableStorage().catch(()=>{}), new Promise(resolve=>setTimeout(resolve,2500))]);
  try {
    const r = await fetch(apiRoot+"manifest");
    if (r.ok) versions = await r.json();
  } catch { /* The document's snapshot URLs still work without the manifest. */ }
  watchUpdates(prefix.slice(3));
}

// A failed optional catalog never blocks the retail CPK routes.
try {
  const response=await fetch(originalURL("hd-catalog"),{signal:AbortSignal.timeout?.(8000)});
  if(response.ok) configure(await response.json());
} catch {}

export function characterURL(role,part="") {
  const route=replacement("character/"+role);
  return route && originalURL(route+part);
}

export function expressionURL(role,face) {
  return originalURL("hd-file/casual-characters/expression/"+role+"/"+face);
}

export function casualPreviewURL(role,style="casual") {
  const group=style==="casual"?"preview":style;
  const route="hd-file/casual-characters/"+group+"/"+role;
  return Object.hasOwn(versions,route) ? originalURL(route) : null;
}

const videoMode = new URLSearchParams(location.search).get("video");
function mp4URL(name) {
  return assetURL("story/movie/" + name);
}

export function movieURL(video, name) {
  const url = mp4URL(name);
  if (videoMode === "mp4" || !video.canPlayType('video/webm; codecs="vp9, opus"')) return url;
  return url + "?webm=" + (videoMode === "webm34" ? 34 : 30);
}

// Both players clear onerror when closing. Ignore late play() rejections from
// a previous source, including the WebM attempt that triggered a retry.
export function playMovie(video, name, {blocked, failed, paused=()=>false}) {
  const fallback = mp4URL(name);
  function start(url, offset=0) {
    function error() {
      if (video.onerror !== error) return;
      if (url !== fallback && navigator.onLine) return start(fallback, video.currentTime||offset);
      failed();
      mediaRetry(video,()=>video.onerror===error && video.isConnected && !video.hidden,
        at=>start(url,at||offset));
    }
    video.onerror = error;
    video.src = url;
    if (offset > 0) video.currentTime = offset;
    if (paused()) return;
    video.play().catch(e=>{
      if (video.onerror !== error || e.name === "AbortError") return;
      if (e.name === "NotAllowedError") blocked();
      else error();
    });
  }
  start(movieURL(video, name));
}
