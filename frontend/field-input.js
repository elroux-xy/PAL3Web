import {handleTouchRelease,iphone,touchButtons,touchPad} from "./touch-pad.js";
const directions=new Set(["KeyW","KeyA","KeyS","KeyD"]);
const preference=iphone?"pal3.story.movement.iphone":"pal3.story.movement";

// GameBox world units per second (10 Unity units at 20:1).
export const runSpeed=200;

// The story camera scales this same range around its own scripted distance.
export const followDistance=183;
export function zoomDistance(distance,pixels) {
  return Math.max(87,Math.min(440,distance+pixels*.2));
}

export function fieldVector(yaw,right,forward) {
  const a=-yaw*Math.PI/180;
  return [right*Math.cos(a)-forward*Math.sin(a),-right*Math.sin(a)-forward*Math.cos(a)];
}

function wheelPixels(e,height) {
  if (e.ctrlKey || e.metaKey) return 0;
  e.preventDefault();
  return e.deltaY*(e.deltaMode===1?32:e.deltaMode===2?height:1);
}

export function wheelTurn(turn) {
  let pending=0;
  function push(e,height) {
    const pixels=wheelPixels(e,height);
    pending-=Math.max(-32,Math.min(32,pixels*.16));
  }
  function tick(dt) {
    if (!pending) return;
    const step=pending*(1-Math.exp(-18*dt));
    turn(step,0);
    pending=Math.abs(pending-step)<.01?0:pending-step;
  }
  return {push,tick,reset(){pending=0;}};
}

export function fieldInput(canvas,selector,{enabled,turn,steer,change}) {
  const keys=new Set();
  const wheel=wheelTurn(turn);
  let distance=followDistance;
  function resetZoom() {distance=followDistance;}
  const pad=touchPad(document.getElementById("storyPad"),document.getElementById("storyPadMode"));
  const sprint=document.getElementById("storySprint");
  const cancelButtons=touchButtons(sprint,document.getElementById("partyHead"),
    document.getElementById("investigate"),document.getElementById("goDoor"));
  let sprinting=false;
  sprint.onclick=toggleSprint;
  function toggleSprint() {
    if (sprint.hidden || !enabled()) return;
    sprinting=!sprinting;
    sprint.setAttribute("aria-pressed",String(sprinting));
    sprint.textContent=sprinting?"行走":"奔跑";
    sprint.title="切换到"+sprint.textContent;
    canvas.focus({preventScroll:true});
  }
  function show(visible) {
    pad.show(visible && !pointing());
    if (sprint.hidden===visible) sprint.hidden=!visible;
  }
  let pointer=null,suppress=false,lastTap=null,runKey=null;
  try {if (localStorage.getItem(preference)==="point") selector.value="point";} catch {}
  const pointing=()=>selector.value==="point";
  function cancel() {
    if (pointer) suppress=true;
    pointer=lastTap=runKey=null;
    cancelButtons();
    keys.clear();
    show(false);
    wheel.reset();
  }
  selector.disabled=false;
  selector.onchange=()=>{
    cancel();
    resetZoom();
    try {localStorage.setItem(preference,selector.value);} catch {}
    change();
    canvas.focus({preventScroll:true});
  };
  function keydown(e) {
    if (!enabled() || pointing() || e.repeat || keys.has(e.code)) return;
    keys.add(e.code);
    if (!directions.has(e.code)) return;
    if (lastTap?.code===e.code && e.timeStamp-lastTap.time<=300) {
      runKey=e.code;
      lastTap=null;
    } else lastTap={code:e.code,time:e.timeStamp};
  }
  window.addEventListener("keyup",e=>{
    keys.delete(e.code);
    if (e.code===runKey) runKey=null;
  });
  window.addEventListener("blur",cancel);
  window.addEventListener("pagehide",cancel);
  window.addEventListener("resize",cancel);

  handleTouchRelease(canvas);
  canvas.addEventListener("pointerdown",e=>{
    if (pointer) return;
    suppress=false;
    const active=enabled();
    if ((!active && e.pointerType!=="touch") || ![0,2].includes(e.button)) return;
    pointer={id:e.pointerId,active,x:e.clientX,y:e.clientY,next:performance.now()+160,
      threshold:e.pointerType==="touch"?8:5,width:canvas.clientWidth,height:canvas.clientHeight};
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove",e=>{
    if (pointer?.id!==e.pointerId) return;
    const dx=e.clientX-pointer.x,dy=e.clientY-pointer.y;
    if (!suppress && Math.hypot(dx,dy)<pointer.threshold) return;
    if (!suppress) pointer.next=0;
    suppress=true;
    pointer.x=e.clientX;pointer.y=e.clientY;
    if (pointer.active && enabled() && !pointing()) turn(dx*270/pointer.width,-dy*100/pointer.height);
  });
  canvas.addEventListener("pointerup",e=>{
    if (pointer?.id!==e.pointerId) return;
    if (Math.hypot(e.clientX-pointer.x,e.clientY-pointer.y)>=pointer.threshold) suppress=true;
    const active=pointer.active;
    pointer=null;
    if (active!==enabled()) return;
    if (active && pointing() && (suppress || e.button===2)) steer(e.clientX,e.clientY,suppress);
    else if (!suppress && e.pointerType==="touch" && document.elementFromPoint(e.clientX,e.clientY)===canvas)
      canvas.dispatchEvent(new MouseEvent("click",{bubbles:true,clientX:e.clientX,clientY:e.clientY}));
  });
  function abortDrag(e) {
    if (pointer?.id===e.pointerId) {pointer=null;suppress=true;}
  }
  canvas.addEventListener("lostpointercapture",abortDrag);
  canvas.addEventListener("pointercancel",abortDrag);
  // A drag must not also activate an item, NPC or dialogue on release.
  canvas.addEventListener("click",e=>{
    if (suppress && e.detail) e.stopImmediatePropagation();
    suppress=false;
  },true);
  canvas.addEventListener("contextmenu",e=>{if (enabled()) e.preventDefault();});
  canvas.addEventListener("wheel",e=>{
    if (!enabled()) return;
    if (pointing()) wheel.push(e,canvas.clientHeight);
    else distance=zoomDistance(distance,wheelPixels(e,canvas.clientHeight));
  },{passive:false});

  function tick(dt) {
    if (!enabled()) return;
    wheel.tick(dt);
    // The ground under a stationary cursor changes as the camera follows.
    // Rate-limit ray casts and path searches independently of pointer events.
    const now=performance.now();
    if (pointing() && pointer?.active && now>=pointer.next) {
      suppress=true;
      pointer.next=now+100;
      steer(pointer.x,pointer.y,true);
    }
  }
  const running=()=>sprinting || !!runKey || keys.has("ShiftLeft") || keys.has("ShiftRight");
  return {cancel,show,keys,keydown,running,pointing,tick,pad,resetZoom,zoom:()=>distance/followDistance};
}
