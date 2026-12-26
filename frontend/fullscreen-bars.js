// One movable button for the active section, including the title's modal layer.
const dock=document.createElement("div");
dock.className="barDock";
const toggle=document.createElement("button");
toggle.type="button";
toggle.id="barToggle";
dock.append(toggle);
const dialog=document.getElementById("gameDialog");
const preference="pal3.fullscreen.button";
let section,drag,moved=false,touch=false;

function place(x,y) {
  // Percentages refer to the dock for left/top and to the button for translate.
  // Together they keep the whole button in bounds, even after a rotation.
  const px=x*100+"%",py=y*100+"%";
  toggle.style.left=px;
  toggle.style.top=py;
  toggle.style.transform="translate(-"+px+",-"+py+")";
}
let position=[1,.5];
try {
  const saved=JSON.parse(localStorage.getItem(preference));
  if (Array.isArray(saved) && saved.length===2 && saved.every(n=>Number.isFinite(n) && n>=0 && n<=1)) position=saved;
} catch {}
place(...position);

function expand(open) {
  section.classList.toggle("barsFolded",!open);
  const action=open?"收起":"展开";
  toggle.textContent=action;
  toggle.title=action+"上下栏 · 拖动调整位置";
  toggle.setAttribute("aria-label",action+"上下栏");
  toggle.setAttribute("aria-expanded",String(open));
}
function cancel() {
  drag=null;
  place(...position);
}
document.addEventListener("pal3activity",cancel);
function attach() {
  // A modal makes controls outside of it inert. The game rebuilds this dialog
  // when moving between the title, menu and story.
  const host=dialog.matches(".gTitle[open]") && section.contains(dialog) ? dialog : section;
  if (dock.parentNode!==host) {
    cancel();
    host.append(dock);
  }
}
const observer=new MutationObserver(attach);
export function fullscreenBars(next) {
  observer.disconnect();
  section?.classList.remove("barsFolded");
  section=next;
  if (!section) {
    cancel();
    dock.remove();
    return;
  }
  expand(true);
  attach();
  observer.observe(dialog,{attributes:true,attributeFilter:["open","class"]});
}

toggle.onpointerdown=e=>{
  if (drag || e.button!==0) return;
  e.preventDefault();
  toggle.setPointerCapture(e.pointerId);
  moved=false;
  touch=e.pointerType==="touch";
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,
    width:Math.max(1,dock.clientWidth-toggle.offsetWidth),
    height:Math.max(1,dock.clientHeight-toggle.offsetHeight)};
};
toggle.onpointermove=e=>{
  if (drag?.id!==e.pointerId) return;
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
  if (!moved && Math.hypot(dx,dy)<6) return;
  moved=true;
  const clamp=n=>Math.min(1,Math.max(0,n));
  drag.next=[clamp(position[0]+dx/drag.width),clamp(position[1]+dy/drag.height)];
  place(...drag.next);
};
toggle.onpointerup=e=>{
  if (drag?.id!==e.pointerId) return;
  if (drag.next) {
    position=drag.next;
    try {localStorage.setItem(preference,JSON.stringify(position));} catch {}
  } else if (touch) {
    // Some mobile browsers suppress the synthesized click after a rotation.
    // Commit taps on release, never on a cancelled gesture or a drag.
    expand(section.classList.contains("barsFolded"));
  }
  drag=null;
};
toggle.onlostpointercapture=toggle.onpointercancel=e=>{
  if (drag?.id===e.pointerId) cancel();
};
toggle.oncontextmenu=e=>e.preventDefault();
toggle.onkeydown=e=>{
  if (e.key==="Enter" || e.key===" ") e.stopPropagation();
};
toggle.onclick=e=>{
  e.stopPropagation();
  if (e.detail && (moved || touch)) return;
  expand(section.classList.contains("barsFolded"));
};
