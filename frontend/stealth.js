import * as THREE from "three";
import {grid} from "./campaign.js";
import {ground} from "./navigation.js";

const limit=180;
export const clothes=[6308,6309,6310];
export const goalRect=[23,93,29,95];

// PAL3 traces the NAV cells on the guard's layer, including both endpoints.
// This is visibility, so neither a character footprint nor a jump is used.
export function clearSight(layer,from,to) {
  let [x,z]=grid(layer,from);
  const [u,v]=grid(layer,to);
  const dx=Math.abs(u-x),dz=Math.abs(v-z),sx=Math.sign(u-x),sz=Math.sign(v-z);
  let error=dx-dz;
  while (x>=0 && z>=0 && x<layer.w && z<layer.h && layer.heights[z*layer.w+x]!==-99999) {
    if (x===u && z===v) return true;
    const twice=error*2;
    if (twice>=-dz) {error-=dz;x+=sx;}
    if (twice<=dx) {error+=dx;z+=sz;}
  }
  return false;
}

export function detects(guard,p,layer) {
  if (!guard.visible || !layer) return false;
  const origin=guard.position,yaw=guard.rotation.y;
  const d=origin.distanceTo(p);
  if (d>435) return false;
  if (d<24) return true;
  const forward=(p.x-origin.x)*Math.sin(yaw)+(p.z-origin.z)*Math.cos(yaw);
  return forward>d*.87 && clearSight(layer,origin,p);
}

// The authored 500-unit triangle is a warning, distinct from the sight test.
const edge=500/Math.hypot(.5,.87);
export function triangle(buffer,index,guard,layer) {
  const p=guard.position,s=Math.sin(guard.rotation.y),c=Math.cos(guard.rotation.y);
  buffer.setXYZ(index++,p.x,p.y+2,p.z);
  for (const side of [-.5,.5]) {
    const x=p.x+edge*(.87*s+side*c),z=p.z+edge*(.87*c-side*s);
    buffer.setXYZ(index++,x,(ground(layer,x,z)??p.y)+2,z);
  }
}

export function nightStealth(clock) {
  let elapsed=null,mesh;
  function hide() {
    clock.hidden=true;
    if (mesh) mesh.visible=false;
  }
  function leave() {
    hide();
    if (!mesh) return;
    mesh.removeFromParent();
    mesh.geometry.dispose();
    mesh.material.dispose();
    mesh=null;
  }
  function reset(seconds=null) {
    leave();
    elapsed=Number.isFinite(seconds)?Math.max(0,Math.min(limit,seconds)):null;
  }
  function draw(world,guards) {
    if (!guards.length) return;
    if (!mesh) {
      const geometry=new THREE.BufferGeometry();
      geometry.setAttribute("position",new THREE.BufferAttribute(new Float32Array(guards.length*9),3)
        .setUsage(THREE.DynamicDrawUsage));
      const material=new THREE.MeshBasicMaterial({color:0x05c805,transparent:true,opacity:128/255,
        side:THREE.DoubleSide,depthWrite:false,toneMapped:false});
      mesh=new THREE.Mesh(geometry,material);
      mesh.frustumCulled=false;
      mesh.raycast=()=>{};
      world.scene.add(mesh);
    }
    const positions=mesh.geometry.attributes.position;
    let count=0;
    for (const guard of guards) {
      const floor=world.layers[guard.userData.level];
      if (!guard.visible || !floor) continue;
      triangle(positions,count,guard,floor);
      count+=3;
    }
    positions.needsUpdate=true;
    mesh.geometry.setDrawRange(0,count);
    mesh.visible=count>0;
  }
  function tick(dt,world,guards,layer,position,inventory) {
    if (elapsed===null) return;
    elapsed+=dt;
    const pawn=world.info.city==="Q01";
    const [x,z]=grid(layer,position);
    const won=pawn?clothes.some(id=>inventory.get(id)>0):
      x>=goalRect[0] && x<=goalRect[2] && z>=goalRect[1] && z<=goalRect[3];
    const timeout=elapsed>=limit;
    if (won || timeout || guards.some(g=>detects(g,position,world.layers[g.userData.level]))) {
      reset();
      return {script:won?1701:1702,reason:won?"":timeout?"天已亮":"被守卫发现"};
    }
    draw(world,guards);
    const left=Math.ceil(limit-elapsed);
    const text=(pawn?"潜入仓库取衣":"潜入刺史府 · 前往西侧廊桥")+"　"+left+" 秒";
    if (clock.textContent!==text) clock.textContent=text;
    clock.classList.toggle("urgent",left<=10 && Math.floor(elapsed*4)%2===0);
    clock.hidden=false;
  }
  return {tick,hide,leave,reset,get elapsed(){return elapsed;},get active(){return elapsed!==null;}};
}
