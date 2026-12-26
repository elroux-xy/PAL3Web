import {Box3,Matrix4,MathUtils} from "three";
import {assetURL} from "./resources.js";
import {boatGears} from "./sailing.js";

// bar_2.tga has a 90 × 12 frame at (0,4) on a 128 × 16 transparent page.
// Draw the fill inside its black track. Project all corners to follow turns,
// pitch and camera shake independently of canvas resolution and safe insets.
export function hullMeter(canvas) {
  const meter=document.createElement("div"),fill=document.createElement("span");
  meter.className="hullMeter";
  meter.hidden=true;
  meter.setAttribute("role","meter");
  meter.setAttribute("aria-label","船体耐久");
  meter.setAttribute("aria-valuemin","0");
  meter.setAttribute("aria-valuemax","1000");
  meter.append(fill);
  canvas.after(meter);
  const projection=new Matrix4(),bounds=new Box3();
  let texture;
  return (world,pilot,camera)=>{
    if (!pilot) {
      if (!meter.hidden) meter.hidden=true;
      return;
    }
    if (meter.hidden) meter.hidden=false;
    if (texture!==world.hullBar) {
      texture=world.hullBar;
      meter.style.backgroundImage=texture?'url("'+assetURL("texture/"+texture.pack+"/"+texture.id)+'")':"";
    }
    camera.updateMatrixWorld();
    world.hull.updateWorldMatrix(true,false);
    projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(world.hull.matrixWorld);
    bounds.copy(pilot.box).applyMatrix4(projection);
    meter.style.left=(50+25*(bounds.min.x+bounds.max.x))+"%";
    meter.style.top=(50-50*bounds.max.y)+"%";
    if (meter.getAttribute("aria-valuenow")!==String(pilot.motion.hp)) meter.setAttribute("aria-valuenow",pilot.motion.hp);
    fill.style.transform="scaleX("+pilot.displayHP/1000+")";
  };
}

export function gearControls(root,current) {
  const buttons=[...boatGears,{label:"原速"}].map(({label},i)=>{
    const gear=i===boatGears.length?null:i;
    const button=document.createElement("button");
    button.textContent=label;
    button.dataset.gear=gear??"original";
    button.onclick=()=>select(gear);
    root.append(button);
    return button;
  });
  let shown;
  function update() {
    const gear=current()?.gear;
    if (shown!==gear) {
      shown=gear;
      buttons.forEach((b,i)=>b.setAttribute("aria-pressed",String(i===(gear??boatGears.length))));
    }
    return boatGears[gear]?.label??"原速";
  }
  function select(i) {
    const m=current();
    if (!m?.hp) return;
    m.gear=i;
    update();
  }
  function shift(delta) {
    const m=current();
    if (!m || (m.gear===null && delta>0)) return;
    select(MathUtils.clamp((m.gear??boatGears.length)+delta,0,boatGears.length-1));
  }
  function key(e) {
    if (!current()) return false;
    if (["ArrowUp","KeyW","ArrowDown","KeyS"].includes(e.code)) {
      if (!e.repeat) shift(e.code==="ArrowUp" || e.code==="KeyW"?1:-1);
    } else if (e.code==="Digit0") select(null);
    else if (/^Digit[1-4]$/.test(e.code)) select(Number(e.code.at(-1))-1);
    else return false;
    e.preventDefault();
    return true;
  }
  return {key,shift,update};
}

export function helm(root,active) {
  const status=root.querySelector("output"),turns=new Map(),keys=new Set();
  const pilot=()=>active()?.pilot?.motion;
  const gears=gearControls(root.querySelector(".boatGears"),pilot);
  for (const b of root.querySelectorAll("[data-helm]")) {
    b.onpointerdown=e=>{
      if (!pilot()) return;
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      turns.set(e.pointerId,+b.dataset.helm);
    };
    b.onlostpointercapture=b.onpointercancel=b.onpointerup=e=>turns.delete(e.pointerId);
  }
  function clear() {
    keys.clear();turns.clear();
    pilot()?.observe(0);
  }
  function key(e) {
    if (!pilot()) return false;
    if (gears.key(e)) return true;
    if (!["ArrowRight","ArrowLeft","KeyD","KeyA"].includes(e.code)) return false;
    keys.add(e.code);
    e.preventDefault();
    return true;
  }
  window.addEventListener("keyup",e=>keys.delete(e.code));
  window.addEventListener("blur",clear);
  function input() {
    let turn=Number(keys.has("KeyD")||keys.has("ArrowRight"))-Number(keys.has("KeyA")||keys.has("ArrowLeft"));
    for (const t of turns.values()) turn+=t;
    return MathUtils.clamp(turn,-1,1);
  }
  function update() {
    const trip=active();
    root.hidden=!trip;
    if (!trip) {clear();return;}
    const text=(trip.sea?"海上 ":"长江 ")+(trip.index+1)+(trip.sea?"/3":"/2")+" · "+gears.update();
    if (status.textContent!==text) status.textContent=text;
  }
  return {input,key,clear,update};
}
