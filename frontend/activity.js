import {showNotice} from "./app-notice.js";

// A page may be invisible, in the back/forward cache and missing its GL
// context at the same time. Only restart once all three conditions clear.
let away=false,offset=0,resumedAt=0;
const lost=new Set(),timers=new Set();
export let suspended=document.hidden;
let since=suspended?performance.now():0;
export function gameTime(now=performance.now()) {
  return (suspended?since:Math.max(resumedAt,now))-offset;
}

// Suspend pending one-shot deadlines without restarting their full duration.
export function afterPlay(fn,ms) {
  const deadline=gameTime()+ms;
  let timer;
  const job={
    pause(){clearTimeout(timer);},
    start(){timer=setTimeout(()=>{timers.delete(job);fn();},Math.max(0,deadline-gameTime()));}
  };
  timers.add(job);
  if (!suspended) job.start();
  return ()=>{job.pause();timers.delete(job);};
}

let waiting=false;
export function waitForResource(blocked) {
  if (waiting===blocked) return;
  waiting=blocked;
  document.documentElement.classList.toggle("waitingResource",waiting);
  sync();
}
function sync() {
  const off=waiting || away || document.hidden || lost.size>0;
  if (off===suspended) return;
  const now=performance.now();
  if (off) since=now;
  else {offset+=now-since;resumedAt=now;}
  suspended=off;
  for (const t of timers) off?t.pause():t.start();
  document.documentElement.classList.toggle("suspended",off);
  document.dispatchEvent(new Event("pal3activity"));
  if (off) pauseMedia();
  else resumeMedia();
}
window.addEventListener("pagehide",()=>{away=true;sync();});
window.addEventListener("pageshow",()=>{away=false;sync();});
document.addEventListener("visibilitychange",sync);

// Three.js installs its own restore handler first, so the scene graph can
// be reused. Do not mistake forceContextLoss during disposal for an outage.
let warning;
export function watchRenderer(renderer,redraw) {
  const canvas=renderer.domElement;
  function loss(event) {
    event.preventDefault();
    lost.add(canvas);
    sync();
    if (!warning) warning=setTimeout(()=>{
      showNotice("graphics","画面未恢复，重新加载可回到最近记录",()=>{
        showNotice("graphics","可能回退，点此确认重载",()=>location.reload());
      });
    },6000);
  }
  function clear() {
    lost.delete(canvas);
    if (!lost.size) {
      clearTimeout(warning);warning=null;
      showNotice("graphics",null);
    }
    sync();
  }
  function restore() {
    if (!lost.has(canvas)) return;
    try {redraw?.();clear();} catch { /* retain the recovery action */ }
  }
  canvas.addEventListener("webglcontextlost",loss);
  canvas.addEventListener("webglcontextrestored",restore);
  return ()=>{
    canvas.removeEventListener("webglcontextlost",loss);
    canvas.removeEventListener("webglcontextrestored",restore);
    if (lost.has(canvas)) clear();
  };
}

const playing=new Set(),pending=new Map(),contexts=new Set(),blocked=new Set();
// A late rejection of play() can arrive after a scene or battle has closed.
const resuming=new WeakMap();
function remember(el) {
  if (el.paused || el.ended) return;
  playing.add(el);
  if (suspended) hold(el);
}
function hold(el) {
  if (!el.paused && !el.ended) {
    pending.set(el,el.src);
    el.pause();
  }
}
function forget(el) {
  resuming.delete(el);
  playing.delete(el);
  pending.delete(el);
  if (blocked.delete(el)) prompt();
}
// A disabled source must not be revived by a pending gesture or page resume.
export function pauseEffect(el) {
  el.pause();
  forget(el);
}
export function awaitGesture(el) {
  pending.set(el,el.src);
  blocked.add(el);
  prompt();
}
// Detached audio elements do not dispatch events through document.
export function gameAudio(src) {
  const el=src==null?new Audio():new Audio(src);
  el.addEventListener("play",()=>remember(el));
  el.addEventListener("pause",()=>playing.delete(el));
  for (const type of ["ended","error"]) el.addEventListener(type,()=>forget(el));
  return el;
}
document.addEventListener("play",e=>remember(e.target),true);
document.addEventListener("pause",e=>playing.delete(e.target),true);
for (const type of ["ended","error"]) document.addEventListener(type,e=>{
  if (e.target instanceof HTMLMediaElement) forget(e.target);
},true);

export function watchAudioContext(ctx) {
  contexts.add(ctx);
  if (suspended) {pending.set(ctx,null);ctx.suspend().catch(()=>{});}
  return ()=>{contexts.delete(ctx);forget(ctx);};
}
function pauseMedia() {
  for (const el of playing) hold(el);
  for (const ctx of contexts) if (ctx.state==="running" || ctx.state==="interrupted") {
    pending.set(ctx,null);
    ctx.suspend().catch(()=>{});
  }
}
function prompt() {
  showNotice("media",blocked.size?"轻触继续播放":null,resumeMedia);
}
function resumeMedia() {
  if (suspended) return;
  for (const [el,src] of pending) {
    const context=src===null;
    if (context ? !contexts.has(el) : el.src!==src || !el.paused || el.ended ||
        (el instanceof HTMLVideoElement && (!el.isConnected || el.hidden))) {
      forget(el);continue;
    }
    pending.delete(el);
    const request=context?el.resume():el.play();
    resuming.set(el,request);
    request.then(()=>{
      if (resuming.get(el)!==request) return;
      resuming.delete(el);
      if (blocked.delete(el)) prompt();
    }).catch(error=>{
      if (resuming.get(el)!==request) return;
      resuming.delete(el);
      if (error.name==="NotAllowedError" || context && contexts.has(el)) {
        pending.set(el,src);
        blocked.add(el);prompt();
      } else if (blocked.delete(el)) prompt();
    });
  }
}
// A tap inside a modal also counts as the gesture required by the browser.
// A touchscreen grants activation on release, not necessarily on contact.
for (const type of ["pointerdown","touchend","keydown"]) document.addEventListener(type,e=>{
  if (e.pointerType!=="touch" && blocked.size) resumeMedia();
},true);
