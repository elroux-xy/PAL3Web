import {jsonAsset,refreshReads,mediaRetry} from "./network.js";
import {originalURL as assetURL} from "./resources.js";
import "./viewport.js";
import {pauseEffect} from "./activity.js";
import {siteMenu} from "./site-menu.js";
import {fullscreenButton,exitFullscreen} from "./fullscreen.js";
const $ = id => document.getElementById(id);
const shapes = {
  list:"M3 5h18M3 12h18M3 19h18",
  settings:"M3 6h5m4 0h9M3 12h10m4 0h4M3 18h3m4 0h11M12 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M10 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  edit:"M15 5l4 4M4 20l5-1L21 7l-4-4L5 15zM13 20h8",
  swords:"M3 3l5 1 12 13-3 3L4 8zM14 20l6-6m-2 4 4 4M14 8l3-4 4-1-1 5-4 3M3 14l7 7m-8 1 8-8",
  map:"M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2ZM9 3v16m6-14v16",
  cube:"M12 2 3 7v10l9 5 9-5V7ZM3 7l9 5 9-5M12 12v10",
  grid:"M3 3h18v18H3ZM9 3v18M15 3v18M3 9h18M3 15h18",
  reset:"M3 4v6h6M3 10a9 9 0 1 1 2 8",
  rotate:"M15 8l4 4-4 4M19 12H8m12-5c-6-5-18-2-18 5s13 10 19 4",
  expand:"M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6",
  image:"M3 3h18v18H3ZM3 17l5-5 4 4 4-6 5 7M10 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0",
  music:"M8 18V5l12-3v13M8 9l12-3M8 18a3 2.5 0 1 1-6 0 3 2.5 0 1 1 6 0M20 15a3 2.5 0 1 1-6 0 3 2.5 0 1 1 6 0",
  folder:"M2 6q0-2 2-2h5l2 3h9q2 0 2 2v9q0 2-2 2H4q-2 0-2-2ZM2 10h20",
  heart:"M12 21 3 12C-2 5 7 0 12 6 17 0 26 5 21 12Z",
  search:"M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0M15 15l6 6",
  play:"M7 4v16l13-8Z", pause:"M6 4h4v16H6ZM14 4h4v16h-4Z",
  prev:"M5 5h1v14H5ZM19 5v14L8 12Z",next:"M18 5h1v14h-1ZM5 5v14l11-7Z",
  volume:"M3 9h4l5-4v14l-5-4H3ZM16 9q2 3 0 6M19 6q5 6 0 12",
  muted:"M3 9h4l5-4v14l-5-4H3ZM16 10l5 5m0-5-5 5",
  repeat:"M16 2l4 4-4 4M20 6H7q-4 0-4 5M8 22l-4-4 4-4M4 18h13q4 0 4-5",
  one:"M17 2l3 3-3 3M20 5H6Q3 5 3 10M7 22l-3-3 3-3M4 19h14q3 0 3-5M10 11l2-2v6",
  shuffle:"M3 6h3c4 0 8 12 12 12h3m-3-3 3 3-3 3M3 18h3q2 0 4-3m4-6q2-3 4-3h3m-3-3 3 3-3 3",
  bars:"M4 9v7M9 5v15M14 7v10M19 10v5", close:"M5 5l14 14M5 19 19 5"
};
function icon(key) {
  const fill = ["prev","play","pause","next"].includes(key) ? "currentColor" : "none";
  return `<svg viewBox="0 0 24 24" fill="${fill}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${shapes[key]}"/></svg>`;
}
function control(id, key, label) {
  $(id).innerHTML = icon(key);
  $(id).title = label;
  $(id).setAttribute("aria-label", label);
}
document.querySelectorAll("[data-icon]").forEach(el => {
  el.insertAdjacentHTML("afterbegin",icon(el.dataset.icon));
  if (el.title) el.setAttribute("aria-label", el.title);
});
for (const id of ["expand","storyFull","worldFull"]) fullscreenButton($(id));
$("graphicsSettings").onclick=async()=>{
  const {openGraphics}=await import("./graphics-panel.js");
  openGraphics(document.body);
};
$("resourceSettings").onclick=async()=>{
  const {manageResources}=await import("./resource-manager.js");
  manageResources($("resourcePacks"));
};
$("packSettings").onclick=async()=>{
  const {packControls}=await import("./scene-packs.js");
  packControls($("scenePacks"));
};
function api(path,active) {
  return jsonAsset(assetURL(path),typeof active==="function"?active:undefined,
    !/^(packs|tracks)(\/|$)/.test(path));

}
function formatTime(n) {
  if (!Number.isFinite(n)) return "--:--";
  return [Math.floor(n/60),Math.floor(n%60)].map(x=>String(x).padStart(2,"0")).join(":");
}
function size(n) {
  if (n < 1024) return n + " B";
  return n < 1048576 ? (n/1024).toFixed(1)+" KB" : (n/1048576).toFixed(1)+" MB";
}
function row(className, columns, action) {
  const button = document.createElement("button");
  button.className = className;
  for (const text of columns) {
    const span = document.createElement("span");
    span.textContent = text;
    button.append(span);
  }
  button.onclick = action;
  return button;
}
function empty(container, message) {
  const p = document.createElement("p");
  p.className = "empty";
  p.textContent = message;
  container.replaceChildren(p);
}

const audio = $("audio"), gameMusic = $("gameMusic"), seek = $("seek"), volume = $("volume");
function setting(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}
function remember(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch { /* Playback still works when storage is disabled. */ }
}
const badges = $("statusBadges");
badges.checked = setting("pal3.statusBadges", true) !== false;
badges.onchange = () => remember("pal3.statusBadges", badges.checked);
const liked = new Set(setting("pal3.likes", []));
let songs = [], current = 0, mode = 0, favorites = false;
const modes = [["repeat","列表循环"],["one","单曲循环"],["shuffle","随机播放"]];

function visibleSongs() {
  const term = $("search").value.trim().toLowerCase();
  return songs.filter(t => (!favorites || liked.has(t.name)) &&
    (t.title + t.name).toLowerCase().includes(term));
}
function renderSongs(reveal=false) {
  const filtered = visibleSongs();
  $("count").textContent = filtered.length + " 首";
  const list = $("list");
  const rows = filtered.map(t => {
    const selected = t === songs[current];
    const button = row("row", [String(t.index+1).padStart(2,"0"), t.title, t.name, formatTime(t.seconds)],
      () => selected ? toggle() : choose(t.index,true));
    if (liked.has(t.name)) button.children[1].insertAdjacentHTML("beforeend",icon("heart"));
    if (selected) {
      button.classList.add("active");
      button.setAttribute("aria-current","true");
      button.firstChild.innerHTML = icon(audio.paused ? "play" : "bars");
    }
    return button;
  });
  list.replaceChildren(...rows);
  if (!rows.length) empty(list, favorites && !liked.size ? "点击播放器的爱心收藏曲目" : "没有匹配的曲目");
  if (reveal) {
    const active = list.querySelector(".active");
    if (active && (active.offsetTop < list.scrollTop || active.offsetTop+active.offsetHeight > list.scrollTop+list.clientHeight))
      list.scrollTop = active.offsetTop - list.clientHeight/2;
  }
  const on = liked.has(songs[current]?.name);
  $("like").setAttribute("aria-pressed",String(on));
  control("like","heart",on ? "取消收藏" : "收藏");
}
function progress(input) {
  input.style.setProperty("--pct", 100 * input.value / input.max + "%");
}
function updateTime() {
  const duration = Number.isFinite(audio.duration) ? audio.duration : songs[current]?.seconds;
  seek.disabled = !duration;
  seek.max = duration || 1;
  seek.value = audio.currentTime;
  progress(seek);
  $("elapsed").textContent = formatTime(audio.currentTime);
  $("duration").textContent = formatTime(duration);
}
let blockedSceneTrack=null;
function resumeSceneMusic() {
  if (blockedSceneTrack===audio.src && audio.paused && (!$("world").hidden || !$("story").hidden)) {
    blockedSceneTrack=null;
    start();
  }
}
for (const event of ["pointerdown","keydown"])
  document.addEventListener(event,resumeSceneMusic,{capture:true});
async function start() {
  if ($("story").classList.contains("campaign")) return;
  $("problem").textContent = "";
  try { await audio.play();blockedSceneTrack=null; }
  catch (e) {
    if (e.name==="NotAllowedError" && audio.loop) {blockedSceneTrack=audio.src;return;}
    if (e.name !== "AbortError") $("problem").textContent = "无法播放，请检查音频文件或重新点击播放";
  }
}
function toggle() {
  if (songs.length) audio.paused ? start() : audio.pause();
}
function choose(i, play) {
  current = i;
  const t = songs[i];
  $("title").textContent = t.title;
  $("filename").textContent = t.name;
  document.title = t.title + " · 听剑阁";
  audio.src = assetURL("audio/" + t.id);
  updateTime();
  renderSongs(true);
  if (play) start();
}
function step(delta, automatic=false) {
  if (!songs.length) return;
  let queue = visibleSongs();
  if (!queue.length) queue = songs;
  const pos = queue.indexOf(songs[current]);
  if (automatic && mode === 1) return choose(current,true);
  if (mode === 2 && queue.length > 1) {
    const others = queue.filter(t=>t.index !== current);
    return choose(others[Math.floor(Math.random()*others.length)].index,true);
  }
  const next = pos < 0 ? (delta > 0 ? 0 : queue.length-1) : (pos + delta + queue.length) % queue.length;
  choose(queue[next].index,true);
}
$("play").onclick = toggle;
$("prev").onclick = () => step(-1);
$("next").onclick = () => step(1);
audio.onended = () => {if (!$("story").classList.contains("campaign")) step(1,true);};
audio.onplay = audio.onpause = () => {
  control("play",audio.paused ? "play" : "pause",audio.paused ? "播放" : "暂停");
  const active = $("list").querySelector(".active");
  if (active) active.firstChild.innerHTML = icon(audio.paused ? "play" : "bars");
};
audio.onloadedmetadata = audio.ontimeupdate = updateTime;
audio.onerror = () => {
  $("problem").textContent="当前曲目读取失败，可重新播放";
  if (audio.getAttribute("src") && audio.error) mediaRetry(audio,()=>!!audio.error,offset=>{
    audio.load();audio.currentTime=offset;start();
  });
};
seek.oninput = () => { audio.currentTime = Number(seek.value); updateTime(); };
function sound() {
  const quiet = audio.muted || !audio.volume;
  volume.value = quiet ? 0 : audio.volume;
  control("mute",quiet ? "muted" : "volume",quiet ? "取消静音" : "静音");
  progress(volume);
}
volume.oninput = () => {
  audio.volume = Number(volume.value);
  audio.muted = false;
  remember("pal3.volume",audio.volume);
  sound();
};
$("mute").onclick = () => {
  if (!audio.volume) { audio.volume = .5; audio.muted = false; }
  else audio.muted = !audio.muted;
  sound();
};
audio.volume = setting("pal3.volume", .5);
gameMusic.volume = setting("pal3.gameVolume", .5);
gameMusic.onvolumechange=()=>remember("pal3.gameVolume",gameMusic.volume);
sound();
$("mode").onclick = () => {
  mode = (mode+1)%modes.length;
  control("mode",...modes[mode]);
  $("modeLabel").textContent = modes[mode][1];
};
$("like").onclick = () => {
  if (!songs.length) return;
  const name = songs[current].name;
  if (liked.has(name)) liked.delete(name); else liked.add(name);
  remember("pal3.likes", [...liked]);
  renderSongs();
};
$("favorites").onclick = () => {
  favorites = !favorites;
  $("favorites").setAttribute("aria-pressed",String(favorites));
  renderSongs();
};
$("search").oninput = () => renderSongs();

let page=1, revision=0, timer, gallery=false, viewer, explorer, theater, theaterMenu;
function playSceneSong(song) {
  if ($("story").classList.contains("campaign")) return;
  blockedSceneTrack=null;
  const i=songs.findIndex(s=>s.name.toUpperCase()===song.toUpperCase()+".MP3");
  if (i<0) {audio.pause();return;}
  audio.loop=true;
  if (i!==current) choose(i,true);
  else if (audio.paused) start();
}
const trackList=api("tracks").then(data=>{
  if (!data.length) throw Error("音乐包中未找到 MP3");
  songs = data.map((t,index)=>({...t,index}));
  choose(0,false);
}).catch(e=>empty($("list"),e.message));
let simulator;
async function preloadApi(path,active) {
  if (path!=="game" && path!=="models" && path!=="combat" && path!=="tracks") return api(path,active);
  const response=await fetch(assetURL(path),{priority:"low",signal:AbortSignal.timeout?.(12000),redirect:"error"});
  if (!response.ok) throw Error("预加载未完成");
  return response.json();
}
function getSimulator(speculative=false) {
  return simulator??=import("./combat.js").then(m=>m.createSimulator(speculative?preloadApi:api)).catch(error=>{
    simulator=null;
    throw error;
  });
}
function getTheater() {
  theater??=Promise.all([import("./story.js"),trackList]).then(([m])=>m.createStory(api,playSceneSong,
    (name="PI01")=>songs.find(s=>s.name.toUpperCase()===name.toUpperCase()+".MP3")?.id,async (...args)=>{
    // If an in-flight speculative bootstrap failed, retry the data load once.
    // Never replay an encounter that has already started.
    const ready=simulator?await simulator.catch(()=>getSimulator()):await getSimulator();
    return ready.encounter(...args);
  },target=>tab("hero",target),()=>getSimulator(true)))
    .then(menu=>theaterMenu=menu)
    .catch(e=>{$("storyStatus").textContent=e.message;theater=null;});
  return theater;
}
const tabs=["music","model","scene","story","pack","game","menu","simulator","editor"];
let leaveEditor,editorRequest=0;
async function openEditor() {
  const root=$("editor"),request=++editorRequest;
  root.textContent="正在读取本地存档…";
  try {
    const [module,game,resources]=await Promise.all([import("./save-editor.js"),api("game"),api("campaign")]);
    if (request===editorRequest && !root.hidden) leaveEditor=module.saveEditor(root,game,resources);
  } catch (e) {
    if (request===editorRequest) root.textContent="无法打开存档修改页 · "+e.message;
  }
}
async function tab(name, item=null) {
  if ($("story").classList.contains("fighting")) return;
  // The campaign owns its title and the running session, including open menus.
  if (name==="game" && theater && $("gameTab").classList.contains("chosen") && !$("story").hidden) {
    if ($("gameDialog").open) $("gameDialog").focus({preventScroll:true});
    return;
  }
  if (leaveEditor && !leaveEditor()) {
    history.replaceState(null,"","#editor");
    return;
  }
  leaveEditor=null;
  $("editor").hidden=name!=="editor";
  document.querySelector("main").classList.toggle("editing",name==="editor");
  exitFullscreen();
  const overlay=name==="game" || name==="menu" ? name : null;
  const wasStory=!$("story").hidden;
  const campaign=overlay==="game";
  if (!campaign && $("gameTab").classList.contains("chosen")) theaterMenu?.suspend();
  // Story testing normally borrows this canvas and VM. It cannot take them
  // away from a parked game, even when its own scripts reset the scene.
  const separateTest=name==="story" && theaterMenu?.inCampaign();
  if (!separateTest) $("isolatedStory")?.remove();
  else if (!$("isolatedStory")) {
    pauseEffect(audio);
    const frame=document.createElement("iframe");
    frame.id="isolatedStory";
    frame.title="剧情测试";
    frame.allowFullscreen=true;
    frame.src=location.pathname+"#story";
    document.querySelector("main").append(frame);
  }
  $("story").classList.toggle("campaign",campaign);
  document.querySelector("main > .player").hidden=campaign || !!separateTest;
  if (campaign) {
    blockedSceneTrack=null;
    pauseEffect(audio);
  }
  if (overlay) name="story";
  if (!overlay && $("gameDialog").open) $("gameDialog").close();
  const battle=name==="battle";
  const pol=name==="pol";
  const bridge=name==="bridge";
  const hero=name==="hero" || bridge;
  if (hero) name="scene";
  if (battle || pol) name="model";
  for (const id of tabs) $(id+"Tab").classList.toggle("chosen",(overlay||name)===id);
  $("music").hidden = name!=="music";
  $("packs").hidden = name!=="pack";
  $("stage").hidden = $("inspector").hidden = name!=="model";
  $("world").hidden=name!=="scene";
  $("story").hidden=name!=="story" || !!separateTest;
  document.querySelector("main").classList.toggle("viewing",name==="model" || name==="scene" || name==="story");
  history.replaceState(null,"",name==="music" ? location.pathname : overlay ? "#"+overlay : battle ? "#battle" : pol ? "#pol" : bridge ? "#bridge" : hero ? "#hero" : "#"+name);
  // Both test menus share the game section, so its hidden attribute alone
  // cannot signal every pause. Hand over audio before starting the next page.
  if (wasStory || !$("story").hidden) theaterMenu?.visibility();
  $("simulator").hidden=name!=="simulator";
  refreshReads();
  document.querySelector("main").classList.toggle("simulating",name==="simulator");
  if (name==="simulator") {
    try {
      (await getSimulator()).open();
    } catch (e) {
      simulator=null;
      $("simulator").textContent="战斗数据加载失败 · "+e.message;
    }
  } else simulator?.then(s=>s.leave(),()=>{});
  if (overlay==="game" && document.documentElement.classList.contains("launching")) {
    $("gameLaunch").querySelector("span").textContent="正在读取游戏资源…";
  }
  if (name==="story") getTheater();
  if (overlay) {
    const menu=await theater;
    if (location.hash==="#"+overlay) {
      if (overlay==="menu") menu?.test();
      else if (menu) menu.enter();
      else return false;
    }
  }
  if (name==="editor") await openEditor();
  if (name==="music") audio.loop=false;
  if (name==="pack" && !revision) loadFiles(1);
  if (name==="scene") {
    try {
      explorer ??= import("./scene.js").then(m=>m.explore(api,getTheater,playSceneSong));
      const enter=await explorer;
      if (hero) enter(bridge,item);
      else if (!$("world").hidden) enter.music();
    } catch(e) {
      explorer=null;
      $("worldMessage").textContent="场景启动失败 · "+e.message;
    }
  }
  if (name==="model") {
    try {
      viewer ??= import("./viewer.js").then(m=>m.createViewer(api, showTexture, control));
      const view=await viewer;
      if (!$("stage").hidden) view.show(item,battle,pol);
    } catch(e) {
      $("modelMessage").textContent = "模型查看器启动失败 · "+e.message;
    }
  }
}
for (const name of tabs) $(name+"Tab").onclick = () => tab(name);
siteMenu($);
if (window.frameElement?.id==="isolatedStory") $("siteHeader").hidden=true;
$("actorsMode").onclick=()=>tab("model");
$("polMode").onclick=()=>tab("pol");
function route() {
  const name=location.hash.slice(1);
  tab(tabs.includes(name) || ["battle","pol","hero","bridge"].includes(name)?name:"music");
}
if (document.documentElement.classList.contains("launching")) {
  const finish=failed=>$("gameLaunch").dispatchEvent(new CustomEvent("finish",{detail:failed}));
  tab("game").then(ok=>finish(ok===false),()=>finish(true));
} else if (location.hash) route();
window.addEventListener("hashchange",route);

function showTexture(pack,item,preview) {
  const img = $("original");
  $("imagePath").textContent = item.path;
  $("resolution").textContent = "正在解码…";
  img.onload = ()=>{ $("resolution").textContent = img.naturalWidth+" × "+img.naturalHeight+" px"; };
  img.onerror = ()=>{ $("resolution").textContent = "无法解码该贴图"; };
  img.src = preview?.toDataURL?.() ?? preview ?? assetURL("texture/"+pack+"/"+item.id);
  $("picture").showModal();
}
$("gallery").onclick = () => {
  gallery = !gallery;
  $("gallery").setAttribute("aria-pressed",String(gallery));
  $("packs").classList.toggle("gallery",gallery);
  loadFiles(1);
};
function thumbnail(pack,item) {
  const b = row("thumb",[item.path],()=>showTexture(pack,item));
  const img = new Image();
  img.loading = "lazy";
  img.alt = "贴图";
  img.src = assetURL("texture/"+pack+"/"+item.id);
  b.prepend(img);
  b.title = item.path;
  return b;
}

async function details(pack, item) {
  const image = /\.(tga|dds|bmp)$/i.test(item.path);
  const model = /\.(mv3|pol)$/i.test(item.path);
  $("openAsset").hidden = !image && !model;
  $("openAsset").textContent = image ? "预览贴图" : "查看模型";
  $("openAsset").onclick = () => {
    $("details").close();
    if (image) showTexture(pack,item);
    else tab(/\.pol$/i.test(item.path) ? "pol" : "model",{...item,pack:Number(pack)});
  };
  $("path").textContent = item.path;
  $("sizes").textContent = "原始大小 " + size(item.size) + "　包内大小 " + size(item.packed);
  $("hex").textContent = "正在读取…";
  $("details").showModal();
  try {
    const data = await api("packs/"+pack+"/"+item.id);
    $("hex").textContent = data.hex.match(/.{1,24}/g)?.join("\n") || "空文件";
  } catch(e) { $("hex").textContent = e.message; }
}
async function loadFiles(num) {
  const pack = $("selectPack").value;
  if (!pack) return;
  const request = ++revision;
  const container = $("files");
  $("back").disabled = $("forward").disabled = true;
  $("page").textContent = $("total").textContent = "";
  empty(container,"正在读取索引…");
  try {
    const data = await api("packs/"+pack+"?page="+num+"&images="+gallery+"&q="+encodeURIComponent($("filter").value));
    if (request !== revision) return;
    const pages = Math.max(1,Math.ceil(data.total/100));
    page = num;
    $("total").textContent = data.total.toLocaleString()+" 个文件";
    $("page").textContent = page+" / "+pages;
    $("back").disabled = page<=1;
    $("forward").disabled = page>=pages;
    container.replaceChildren(...data.items.map(item=>gallery ? thumbnail(pack,item) : row("file",
      [item.path,item.compressed?"LZO":"原始",size(item.size)],()=>details(pack,item))));
    if (!data.total) empty(container,"没有匹配的文件");
    container.scrollTop = 0;
  } catch(e) { if (request===revision) empty(container,e.message); }
}
$("selectPack").onchange = ()=>loadFiles(1);
$("filter").oninput = ()=>{ clearTimeout(timer); timer = setTimeout(()=>loadFiles(1),180); };
$("back").onclick = ()=>loadFiles(page-1);
$("forward").onclick = ()=>loadFiles(page+1);

api("packs").then(packs=>{
  $("status").textContent = packs.length ? "本地资源已连接" : "未找到资源包";
  $("status").classList.toggle("ok",!!packs.length);
  $("packCount").textContent = packs.length+" 个资源包";
  for (const p of packs) $("selectPack").add(new Option(p.path+" · "+size(p.size),p.id));
  if (!packs.length) empty($("files"),"请检查游戏目录后重启服务");
  else if (!$("packs").hidden) loadFiles(1);
}).catch(e=>{ $("status").textContent = "资源连接失败"; empty($("files"),e.message); });
