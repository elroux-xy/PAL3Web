import {checkRevisionResponse} from "./network.js";
import {cacheShell,files} from "./shell-cache.js";
import {suspended} from "./activity.js";
import {showNotice} from "./app-notice.js";

let storyReady=()=>true;
export function updateGuard(check) {storyReady=check;}

const options=()=>({cache:"no-store",redirect:"error",signal:AbortSignal.timeout?.(10000)});
async function revision(path) {
  let response;
  try {
    response=await fetch(path,{...options(),redirect:"manual"});
    const value=await response.text();
    if (!response.ok || response.redirected || !/^[a-f0-9]{24}$/.test(value)) throw Error("版本不可用");
    return value;
  } catch (error) {
    checkRevisionResponse(response,false);
    throw error;
  }
}

// Keep the current document until the proposed HTML and changed scripts are
// actually available. Never accept a login page as a successful update.
async function preflight(app,resources) {
  const response=await fetch(location.pathname,options());
  if (!response.ok) throw Error("首页不可用");
  const next=new DOMParser().parseFromString(await response.text(),"text/html");
  const meta=name=>next.querySelector('meta[name="'+name+'"]')?.content;
  if (meta("pal3-app")!==app || meta("pal3-resources")!=="/r/"+resources) throw Error("版本变化");
  if (await cacheShell(next)) return;
  const current=files(document);
  await Promise.all([...files(next)].filter(path=>!current.has(path)).map(async path=>{
    const url=new URL(path,location.href);
    if (url.origin!==location.origin || !url.searchParams.has("v")) throw Error("静态地址无效");
    const asset=await fetch(url,{redirect:"error",signal:AbortSignal.timeout?.(15000)});
    if (!asset.ok || !asset.headers.get("Cache-Control")?.includes("immutable") ||
        !/javascript|text\/css|image\/(?:png|svg)|application\/(?:manifest\+json|json)/.test(asset.headers.get("Content-Type"))) throw Error("静态文件不可用");
    await asset.arrayBuffer();
  }));
}

export function watchUpdates(resources) {
  const app=document.querySelector('meta[name="pal3-app"]')?.content;
  let checking=false,updating=false,shown="",later="",until=0;
  const dismiss=()=>{
    later=shown;until=Date.now()+10*60*1000;shown="";
    showNotice("resource-update",null);
  };
  function offer(text,apply) {
    showNotice("resource-update",text,apply,["稍后提醒",dismiss]);
  }
  function safe() {
    return !suspended && !document.querySelector(
      "dialog[open]:not(.gTitle),#story.fighting,#simPlay:not([hidden]),#fieldPanel:not([hidden]),video:not([hidden])"
    ) && storyReady();
  }
  async function check() {
    if (suspended || checking || updating) return;
    checking=true;
    try {
      const [code,data]=await Promise.all([revision("/api/app-revision"),revision("/api/revision")]);
      if (suspended) return;
      checkRevisionResponse(null,true);
      const changed=code!==app,updated=data!==resources;
      if (!changed && !updated) {
        shown="";showNotice("resource-update",null);return;
      }
      const tag=code+data;
      if (shown===tag || (later===tag && Date.now()<until)) return;
      shown=tag;
      const label=changed?(updated?"应用和资源更新":"应用有新版本"):"资源已更新";
      async function apply() {
        if (updating || shown!==tag) return;
        if (!safe()) return offer(storyReady()?"操作结束后再点更新":"存档并返回标题后再点更新",apply);
        updating=true;
        showNotice("resource-update","正在核对版本…");
        try {
          await preflight(code,data);
          if (safe()) location.reload();
          else offer("操作结束后再点更新",apply);
        } catch {
          offer("更新未完成，重试",apply);
        } finally {updating=false;}
      }
      offer(label+"，存档后更新",apply);
    } catch { /* Keep the working page. Retry on the next visible check. */ }
    finally {checking=false;}
  }
  window.addEventListener("online",check);
  window.addEventListener("pageshow",check);
  document.addEventListener("visibilitychange",check);
  document.addEventListener("pal3activity",check);
  setInterval(check,60000);
}
