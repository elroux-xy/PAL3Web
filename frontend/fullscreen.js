import {fullscreenBars} from "./fullscreen-bars.js";

// Match the battle HUD on large canvases, keeping small text at its readable size.
export const overlayScale=(width,height)=>Math.max(1,Math.min(width/846,height/600));

// Keep the outer section active as title, story and field battles replace their UI.
let active=null;
const native=()=>document.fullscreenElement || document.webkitFullscreenElement;
function update(button) {
  const label=active?"退出全屏":"全屏";
  button.title=label;
  button.setAttribute("aria-label",label);
  button.setAttribute("aria-pressed",String(!!active));
  const path=button.querySelector("svg path");
  if (path) {
    path.dataset.expand??=path.getAttribute("d");
    path.setAttribute("d",active?"M9 3v6H3m12-6v6h6M9 21v-6H3m12 6v-6h6":path.dataset.expand);
  } else button.textContent=label;
}
export function setActive(section) {
  active?.classList.remove("expanded");
  active=section;
  active?.classList.add("expanded");
  fullscreenBars(active);
  document.documentElement.classList.toggle("immersive",!!active);
  document.querySelectorAll(".fullToggle").forEach(update);
}
export function exitFullscreen() {
  if (!active) return;
  setActive(null);
  if (native()) {
    const exit=document.exitFullscreen || document.webkitExitFullscreen;
    exit.call(document)?.catch(()=>setActive(native()));
  }
}
function sync() {
  if (active && !native()) setActive(null);
}
document.addEventListener("fullscreenchange",sync);
document.addEventListener("webkitfullscreenchange",sync);
window.addEventListener("keydown",e=>{
  if (active && !native() && e.key==="Escape" && !document.querySelector("dialog[open],.fieldAtlas:not([hidden])")) {
    if (active.querySelector("#movie:not([hidden])")) return;
    // In a playable field Escape belongs to the party menu, even when
    // iPhone-style viewport fullscreen is used with a keyboard.
    if (active.matches("#story,#world.playingHero") &&
        active.querySelector(":is(#storyAtlas,#worldAtlas):enabled")) return;
    e.preventDefault();
    e.stopPropagation();
    exitFullscreen();
  }
},true);

export function fullscreenButton(button) {
  button.type="button";
  button.classList.add("fullToggle");
  update(button);
  button.onclick=async ()=>{
    if (active) return exitFullscreen();
    const section=button.closest("main > section");
    setActive(section);
    // The fixed layout also works in iPhone Safari and restricted embeds.
    const request=section.requestFullscreen || section.webkitRequestFullscreen;
    if (request && (document.fullscreenEnabled ?? document.webkitFullscreenEnabled)) {
      try {
        await request.call(section);
      } catch {
        // A rejected request leaves the viewport layout and exit button intact.
      }
    }
  };
}

// Reuse the decoded frame behind a contained movie. Only the soft background
// is cropped. timeupdate avoids running a second render loop on mobile.
export function movieBackdrop(video) {
  const mat=document.createElement("canvas");
  mat.className="filmMat";
  mat.setAttribute("aria-hidden","true");
  video.before(mat);
  function paint() {
    if (!active?.contains(video) || video.readyState<2 || !video.videoWidth) return;
    const h=Math.max(1,Math.round(80*video.videoHeight/video.videoWidth));
    if (mat.width!==80 || mat.height!==h) {mat.width=80;mat.height=h;}
    mat.getContext("2d")?.drawImage(video,0,0,80,h);
  }
  video.addEventListener("loadeddata",paint);
  video.addEventListener("timeupdate",paint);
  video.addEventListener("emptied",()=>{mat.width=0;});
}
