import {showNotice} from "./app-notice.js";
import {waitForResource} from "./activity.js";

// Only idempotent reads can enter the queue. Callers retain the original
// continuation, including any script or transaction that requested the data.
const waiting=new Set(),retrying=new Set(),requests=new Map();
let state="",timer,probing,retries=0,lastNotice="",clearTimer;
const messages={offline:"网络已断开",service:"暂时连不上服务器",auth:"请重新登录",
  version:"资源版本已变化",file:"文件暂不可用",pending:"正在重新读取…"};
const alive=()=>true;
function current() {
  return [...waiting,...retrying].filter(w=>w.active() && !w.owner?.hidden);
}
function display() {
  const list=current(),blocked=list.some(w=>w.block);
  const reason=["auth","version","file"].find(k=>list.some(w=>w.reason===k)) || state || (list.length?"pending":"");
  waitForResource(blocked);
  const label=reason==="auth"?"登录":reason==="version"?"更新":blocked?"等待联网":reason?"断网":"";
  document.documentElement.dataset.connection=label;
  const launch=document.querySelector(".launching #gameLaunch");
  if (launch && blocked) {
    launch.querySelector("span").textContent="游戏加载失败，请重试";
    launch.querySelector("button").hidden=reason!=="service" && reason!=="offline";
    launch.querySelector("button").onclick=retry;
  } else if (launch && launch.querySelector("button").onclick===retry) {
    launch.querySelector("button").onclick=()=>location.reload();
    launch.querySelector("button").hidden=true;
    launch.querySelector("span").textContent="正在读取游戏资源…";
  }
  const tag=[reason,blocked,list.length>0].join("/");
  if (tag===lastNotice) return;
  lastNotice=tag;
  clearTimeout(clearTimer);
  if (!reason) {
    if (!list.length) {
      showNotice("network","已重新连接");
      clearTimer=setTimeout(()=>showNotice("network",null),2600);
    }
    return;
  }
  const text=messages[reason]+(blocked && reason!=="version"?" · 等待恢复":"");
  if (reason==="pending") showNotice("network",messages.pending);
  else if (reason==="auth") {
    showNotice("network",text,()=>window.open("/","_blank","noopener,noreferrer"),["重试",retry]);
  } else if (reason==="version" || reason==="file") {
    showNotice("network",text+"，重试",retry,["重新载入",()=>{
      showNotice("network","进度可能回退，确认重载",()=>location.reload(),["取消",()=>{lastNotice="";display();}]);
    }]);
  } else {
    showNotice("network",text+"，重试",retry);
  }
}
function schedule() {
  if (timer || document.hidden || !navigator.onLine || !["service","offline"].includes(state)) return;
  timer=setTimeout(()=>{timer=null;probe();},[4000,10000,20000,45000][Math.min(retries++,3)]);
}
function problem(reason) {
  if (!navigator.onLine) reason="offline";
  if (state!=="auth" || reason==="auth" || reason==="offline") state=reason;
  display();schedule();
}
export function classify(response) {
  if (!response) return navigator.onLine?"service":"offline";
  if (response.status>=500 || [408,429].includes(response.status)) return "service";
  if (response.redirected || response.type==="opaqueredirect" || [401,403].includes(response.status) ||
      /text\/html/i.test(response.headers.get("content-type"))) return "auth";
  if (response.status===409) return "version";
  return "file";
}
export function checkRevisionResponse(response,valid) {
  if (!valid) problem(classify(response));
  else if (state && !waiting.size && !retrying.size) {state="";retries=0;display();}
}
function discardStale() {
  for (const w of waiting) if (!w.active()) {
    waiting.delete(w);w.resolve(false);
  }
}
async function probe(manual=false) {
  if (probing) return probing;
  clearTimeout(timer);timer=null;
  probing=(async()=>{
    let response;
    try {
      response=await fetch("/api/app-revision",{redirect:"manual",cache:"no-store",signal:AbortSignal.timeout?.(8000)});
      if (!response.ok || response.redirected || !/^[a-f0-9]{24}$/.test(await response.text()))
        throw Error("服务未恢复");
    } catch {
      problem(classify(response));return;
    }
    discardStale();
    for (const w of waiting) {
      if (!manual && ["version","file"].includes(w.reason)) continue;
      waiting.delete(w);
      if (w.ticket) retrying.add(w.ticket);
      w.resolve(true);
    }
    state="";display();
  })().finally(()=>{probing=null;});
  return probing;
}
function retry() {return probe(true);}
function wake() {
  if (!document.hidden && (state || waiting.size)) probe();
}
window.addEventListener("offline",()=>problem("offline"));
window.addEventListener("online",wake);
window.addEventListener("pageshow",wake);
window.addEventListener("focus",wake);
document.addEventListener("visibilitychange",wake);
if (!navigator.onLine) problem("offline");

export function refreshReads() {
  if (!waiting.size && !retrying.size) return;
  discardStale();
  if (!waiting.size && navigator.onLine) state="";
  display();
}
function untilReady(reason,active,block,owner,ticket) {
  return new Promise(resolve=>{
    waiting.add({active,resolve,reason,block,owner,ticket});
    problem(reason);
  });
}

function shared(url,read) {
  if (!requests.has(url)) requests.set(url,read().finally(()=>requests.delete(url)));
  return requests.get(url);
}
async function bytes(url,kind) {
  const r=await fetch(url,{redirect:"manual",signal:AbortSignal.timeout?.(45000)});
  if (!r.ok || r.redirected || !r.headers.get("content-type")?.includes(kind)) throw r;
  return kind==="application/json"?r.text():r.blob();
}
async function read(url,kind,active,block) {
  const owner=block?document.querySelector("main > section:is(#story,#world,#stage,#simulator):not([hidden])"):null;
  const ticket={owner,block,active};
  while (active()) {
    try {
      const data=await shared(url,()=>bytes(url,kind));
      if (!active()) break;
      const result=kind==="application/json"?JSON.parse(data):data;
      if (retrying.delete(ticket)) display();
      return result;
    } catch (error) {
      if (!active()) break;
      retrying.delete(ticket);
      const reason=error instanceof SyntaxError?"file":classify(error instanceof Response?error:null);
      if (!block && reason==="file") {display();throw Error("文件不可用");}
      if (!await untilReady(reason,active,block,owner,ticket)) break;
    }
  }
  if (retrying.delete(ticket)) display();
  throw new DOMException("读取已取消","AbortError");
}

export function jsonAsset(url,active=alive,block=true) {
  return read(url,"application/json",active,block);
}

// Keep the image fast path. Only on failure use fetch to tell an access
// challenge from a missing asset and to wait for a validated retry.
export async function requiredTexture(loader,url,active=alive,block=true) {
  try {return await loader.loadAsync(url);}
  catch {
    if (!active()) throw new DOMException("场景已切换","AbortError");
    const data=await read(url,"image/",active,block);
    const local=URL.createObjectURL(data);
    try {return await loader.loadAsync(local);}
    finally {URL.revokeObjectURL(local);}
  }
}

export async function mediaRetry(el,active,restart) {
  const source=el.src,offset=el.currentTime;
  const valid=()=>active() && el.src===source;
  if (!source || !valid()) return;
  let response;
  try {
    response=await fetch(source,{headers:{Range:"bytes=0-0"},redirect:"manual",signal:AbortSignal.timeout?.(10000)});
    await response.body?.cancel();
  } catch {}
  if (!valid()) return;
  const reason=!navigator.onLine?"offline":response?.ok && /^(audio|video)\//.test(response.headers.get("Content-Type"))?
    "file":classify(response);
  el.addEventListener("emptied",refreshReads,{once:true});
  if (await untilReady(reason,valid,false,null) && valid()) restart(offset);
}
