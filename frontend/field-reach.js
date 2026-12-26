// Shared by the story, explorer and SCN audit. Coordinates are in GameBox units.
import {Box3} from "three";
import {TILE,ground,sceneryCell,antiqueReach} from "./navigation.js";

export const hiddenPickup=t=>t?.kind===24 && t.params[1]===1;
const furniture=new Map([
  ["q05_n14:1",6206],["q05_n14a:2",6212],["q09_cn02b:2",6231],
  ["q16_n02c:2",6202],["q16_n09:4",6230],["q13_n01a:2",6211]
]);

// Keep the SCN layer wherever it has support. A chest can retain a layer
// from a different layout (M11/2 #64), and Q08's west post sits on NAV 1.
export function staticLayer(layers,t) {
  if (layers.length===1) return 0;
  const [x,y,z]=t.pos;
  const height=l=>ground(l,x,z);
  if (layers[t.level] && height(layers[t.level])!==null) return t.level;
  const match=layers.findIndex(l=>height(l)!==null && Math.abs(height(l)-y)<=(t.kind===16?32:TILE));
  return match<0?t.level:match;
}

// Two banks can share a NAV layer. Stop at a cliff even when the horizontal
// distance is short. A solid chest or a ledge may cover the end of the ray.
export function continuousFloor(layer,p,x,z) {
  const step=TILE/3,n=Math.ceil(Math.hypot(x-p.x,z-p.z)/step);
  let last=ground(layer,p.x,p.z),edge;
  if (last===null) return false;
  for (let i=1;i<=n;i++) {
    const a=p.x+(x-p.x)*i/n,b=p.z+(z-p.z)*i/n;
    const y=ground(layer,a,b);
    if (y===null || layer.scenery?.has(sceneryCell(layer,a,b))) {
      edge??=i;
      continue;
    }
    if (edge || Math.abs(y-last)>(layer.step??26)) return false;
    last=y;
  }
  return !edge || (n-edge)*step<=3*TILE;
}

// Fixed pickup meshes can extend past a table edge. Measure to the actual
// mesh bounds without moving the item or lengthening all pickup ranges.
const boxes=new WeakMap();
function pickupBounds(world,t) {
  const prop=world.scene.children.find(n=>n.userData.objectId===t.id);
  if (!prop) return;
  if (!boxes.has(prop)) boxes.set(prop,new Box3().setFromObject(prop));
  return boxes.get(prop);
}

export function fieldReach(world,t,p,level) {
  const {info,layers}=world,layer=layers[level];
  if (!layer || t.level!==level) return false;
  const [x,y,z]=t.pos,d=Math.hypot(x-p.x,z-p.z);
  if (hiddenPickup(t)) return antiqueReach(layer,p,t,world.people.children);
  if (t.kind===16) return world.camps?.some(c=>c.id===t.id)?Math.hypot(d,p.y-y)<65:d<70;
  if (t.kind===24) {
    const hanging=layers.length===1 && [6401,6402].includes(t.params[0]);
    if (Math.abs(p.y-y)>(hanging?170:85)) return false;
    if (d>=76) {
      if (d>140) return false;
      const key=(info.city+"_"+info.code+":"+t.id).toLowerCase();
      const reach=furniture.get(key)===t.params[0]?108:76;
      const box=pickupBounds(world,t);
      if (d>=reach && (!box || Math.hypot(Math.max(0,box.min.x-p.x,p.x-box.max.x),
          Math.max(0,box.min.z-p.z,p.z-box.max.z))>=reach)) return false;
    }
  } else {
    // A zero-height save stone at M08/1B #24 is on the lower bank at Y=387.
    const height=t.kind===42 && y===0?ground(layer,x,z)??y:y;
    if (d>=70 || Math.abs(p.y-height)>50) return false;
  }
  if (!info.maze) return true;
  // This item hangs two cells beyond the walkable ledge in tower VI.
  if (info.city==="M17" && info.code==="5" && t.id===9 && t.kind===24 &&
      Math.floor((x-layer.x)/TILE)===196 && Math.floor((z-layer.z)/TILE)===37)
    return continuousFloor(layer,p,x,layer.z+39.5*TILE);
  // M16/4's western blossom overhangs NAV. Test up to the rim of the
  // same deck. The switch can remove it, so never invent ground here.
  if (info.city==="M16" && info.code==="4" && t.id===17 && t.kind===24 && x<layer.x) {
    const rim=layer.x+TILE/2;
    return Math.abs((ground(layer,rim,z)??-Infinity)-y)<TILE && continuousFloor(layer,p,rim,z);
  }
  return continuousFloor(layer,p,x,z);
}

export function npcReach(actor,p,level,range) {
  const a=actor.position;
  return actor.visible && actor.userData.level===level && Math.abs(a.y-p.y)<=34 &&
    Math.hypot(p.x-a.x,p.z-a.z)<range;
}
