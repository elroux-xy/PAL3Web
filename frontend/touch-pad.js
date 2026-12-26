export const iphone=/iPhone|iPod/.test(navigator.userAgent);
const preference="pal3.touch.pad";
let joystick=false;
try {joystick=localStorage.getItem(preference)==="stick";} catch {}

// Both screens share the choice, but never share held pointers or keyboard state.
export function touchPad(root,toggle,wake) {
  root.prepend(document.getElementById("padTemplate").content.cloneNode(true));
  const stick=root.querySelector(".stick");
  const held=new Map();
  let pointer=null,right=0,forward=0,bounds;

  function center() {
    right=forward=0;
    stick.firstElementChild.style.transform="";
  }
  function cancel() {
    if (!held.size && pointer===null) return;
    held.clear();
    pointer=null;
    center();
  }
  function refresh() {
    cancel();
    root.classList.toggle("joystick",joystick);
    toggle.textContent=joystick?"虚拟摇杆":"方向键";
    toggle.title=joystick?"切换到方向键":"切换到虚拟摇杆";
    toggle.setAttribute("aria-label",toggle.title);
  }
  toggle.onclick=()=>{
    joystick=!joystick;
    try {localStorage.setItem(preference,joystick?"stick":"arrows");} catch {}
    document.dispatchEvent(new Event("padchange"));
  };
  document.addEventListener("padchange",refresh);
  refresh();

  function move(e) {
    if (pointer!==e.pointerId) return;
    const rect=bounds,radius=rect.width*.32;
    const dx=e.clientX-rect.left-rect.width/2,dy=e.clientY-rect.top-rect.height/2;
    const length=Math.hypot(dx,dy);
    if (length<radius*.2 || !radius) return center();
    const scale=Math.min(length,radius);
    right=dx/length;
    forward=-dy/length;
    stick.firstElementChild.style.transform="translate("+right*scale+"px,"+-forward*scale+"px)";
    wake?.();
  }
  function release(e) {
    held.delete(e.pointerId);
    if (pointer===e.pointerId) {
      pointer=null;
      center();
    }
  }
  root.onpointerdown=e=>{
    const button=e.target.closest("[data-move]");
    if (e.button!==0) return;
    if (button) held.set(e.pointerId,button.dataset.move);
    else if (stick.contains(e.target) && pointer===null) {
      pointer=e.pointerId;
      bounds=stick.getBoundingClientRect();
    }
    else return;
    e.preventDefault();
    root.setPointerCapture(e.pointerId);
    move(e);
    wake?.();
  };
  root.onpointermove=move;
  root.onpointerup=root.onpointercancel=root.onlostpointercapture=release;
  root.oncontextmenu=e=>e.preventDefault();
  window.addEventListener("blur",cancel);
  window.addEventListener("resize",cancel);
  document.addEventListener("pal3activity",cancel);
  window.addEventListener("pagehide",cancel);
  function axis(a,b) {
    if (pointer!==null && a==="KeyW") return forward;
    if (pointer!==null && a==="KeyD") return right;
    let pos=false,neg=false;
    for (const key of held.values()) {
      if (key===a) pos=true;
      if (key===b) neg=true;
    }
    return Number(pos)-Number(neg);
  }
  function show(visible) {
    if (root.hidden!==visible) return;
    root.hidden=!visible;
    if (!visible) cancel();
  }
  return {axis,cancel,show};
}
