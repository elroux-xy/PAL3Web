import {TILE,RADIUS,ground,fits,sceneryCell,travel} from "./navigation.js";
import {poisonousFloor} from "./field-items.js";
import {exitGap} from "./scene-stream.js";

const maps=new WeakMap();
const axes=[[1,0],[-1,0],[0,1],[0,-1]];
const diagonals=[[1,1],[1,-1],[-1,1],[-1,-1]];
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export const unavailable="请在可自由行动时使用脱困。";
const safe="当前位置可以通行，无需脱困。",failed="附近没有安全的落脚点。";

function portal(layer,p) {
  return layer.portals?.some(rect=>exitGap({rect},layer,p)===0);
}

// Snapshot the active actors and triggers only on demand. Probing a contact
// must never play its animation, run an SCE or change the current NAV layer.
function survey(world,level,{maze,entries=world.mechanisms?.objects??[],cast=[]}) {
  const l=world.layers[level],cell=p=>sceneryCell(l,p.x,p.z);
  if (!maps.has(l)) maps.set(l,{margin:atob(l.distance??""),floor:atob(l.floor??"")});
  const {margin,floor}=maps.get(l);
  const actors=[...(world.people.visible?world.people.children:[]),...cast].filter(n=>
    n.visible && (n.userData.level??level)===level);
  const zones=[...world.exits,...entries,...world.mechanisms?.jumpAreas??[]].filter(t=>
    t.active!==false && (t.level??level)===level && t.rect);
  function occupied(p) {
    return actors.some(n=>Math.abs(n.position.y-p.y)<35 &&
      Math.hypot(n.position.x-p.x,n.position.z-p.z)<(n.fieldAI || n.userData.hostile?32:24));
  }
  // Town previews without the journey overlay only have the height grid.
  const distance=p=>margin.length?margin.charCodeAt(cell(p)):ground(l,p.x,p.z)===null?0:3;
  const contact=p=>l.contacts?.some(o=>o.solid && o.distance(p.x,p.y,p.z)<RADIUS);
  const solid=p=>l.scenery?.has(cell(p)) || contact(p);
  const unsafe=p=>portal(l,p) || maze?.onDeck(p) || l.trapAt?.(p) ||
    poisonousFloor(floor.charCodeAt(cell(p))) ||
    zones.some(t=>exitGap(t,l,p)<(t.door?6:2)) || maze?.touching(p);
  return {distance,solid,contact,unsafe,occupied,floor:p=>floor.charCodeAt(cell(p))};
}

// The web player tests an eight-unit footprint, so even a centre still
// inside NAV can be slightly embedded. Only nudge on a movement request.
export function correctEdge(world,level,p,options={}) {
  const l=world.layers[level];
  if (!l || fits(l,p.x,p.z,p.y) || sceneryCell(l,p.x,p.z)<0 ||
      world.layers.some(layer=>portal(layer,p))) return false;
  const {solid,contact,unsafe,occupied,floor,distance}=survey(world,level,options);
  if (floor(p)===1 || solid(p) || unsafe(p) || occupied(p)) return false;
  let best=TILE/2,target,fallback;
  const u=Math.floor((p.x-l.x)/TILE),v=Math.floor((p.z-l.z)/TILE);
  const hasExit=q=>axes.some(([dx,dz])=>{
    const end=q.clone();
    return travel(l,end,dx*TILE,dz*TILE,undefined,undefined,true)>=TILE-.01 &&
      !solid(end) && !unsafe(end) && !occupied(end);
  });
  // ARC coordinates can hug a blocked neighbour even when the current NAV
  // tile reports distance 2 (Q07). Restore just enough clearance to slide,
  // staying inside the same cell and preserving the axis along the wall.
  if (distance(p)>1) {
    const y=ground(l,p.x,p.z);
    if (y===null || Math.abs(y-p.y)>4 || fits(l,p.x,p.z,y,p)) return false;
    const x=l.x+(u+.5)*TILE,z=l.z+(v+.5)*TILE;
    for (const q of [p.clone().set(x,y,p.z),p.clone().set(p.x,y,z),p.clone().set(x,y,z)]) {
      const d=q.distanceTo(p);
      if (d>best || !fits(l,q.x,q.z,y,p) || solid(q) || unsafe(q) || occupied(q) ||
          world.layers.some(layer=>portal(layer,q)) || !hasExit(q)) continue;
      best=d;target=q;
    }
    if (!target) return false;
    p.copy(target);
    options.items?.relocated();
    return true;
  }
  for (let i=u-1;i<=u+1;i++) for (let j=v-1;j<=v+1;j++) {
    const x=l.x+i*TILE,z=l.z+j*TILE;
    const q=p.clone().set(clamp(p.x,x+.2,x+TILE-.2),0,clamp(p.z,z+.2,z+TILE-.2));
    q.y=ground(l,q.x,q.z);
    const d=q.distanceTo(p);
    if (q.y===null || distance(q)<2 || Math.abs(q.y-p.y)>4 || d>=best) continue;
    // M15/B has zero-distance tiles directly adjoining playable ground.
    // Measure the half-tile limit to the edge first. Then make space for
    // the footprint inside that same cell, preserving the parallel axis.
    const insetX=x+(i>u?RADIUS:TILE-RADIUS),insetZ=z+(j>v?RADIUS:TILE-RADIUS);
    const points=[q];
    if (i!==u) points.push(q.clone().setX(insetX));
    if (j!==v) points.push(q.clone().setZ(insetZ));
    if (i!==u && j!==v) points.push(q.clone().set(insetX,q.y,insetZ));
    const candidate=points.find(r=>fits(l,r.x,r.z,r.y) && !contact(r) && !unsafe(r) &&
      !occupied(r) && !world.layers.some(layer=>portal(layer,r)));
    if (!candidate || !hasExit(candidate)) continue;
    if (!solid(candidate)) {best=d;target=candidate;}
    // Old M15/B saves can have only a scenery-covered foothold. The
    // verified outward step uses sceneryStep's existing one-way exit.
    else if (distance(p)===0 && (!fallback || fallback.d>d)) fallback={d,candidate};
  }
  target??=fallback?.candidate;
  if (!target) return false;
  p.copy(target);
  options.items?.relocated();
  return true;
}

export function recoverPlayer(world,level,p,options={}) {
  const l=world.layers[level];
  if (!l || ![p.x,p.y,p.z].every(Number.isFinite)) return failed;
  if (options.maze?.onDeck(p)) return unavailable;
  const {distance,solid,unsafe,occupied}=survey(world,level,options);
  const passable=q=>distance(q)>=2 && fits(l,q.x,q.z,q.y) && !solid(q);
  function offset(q,dx,dz) {
    const r=q.clone();
    r.x+=dx*TILE;r.z+=dz*TILE;
    r.y=ground(l,r.x,r.z);
    if (r.y!==null && Math.abs(r.y-q.y)<=(l.step??26)) return r;
  }
  // Use the same swept footprint as walking, including narrow diagonals.
  // Don't count a slide against a wall as a successful step.
  function clear(q,dx,dz,landing) {
    const r=offset(q,dx,dz);
    if (!r || !passable(r) || landing && (occupied(r) || unsafe(r))) return false;
    const probe=q.clone();
    travel(l,probe,dx*TILE,dz*TILE,undefined,undefined,true);
    return Math.hypot(probe.x-r.x,probe.z-r.z)<.01;
  }
  // A contact prop may occupy only the middle of a doorway. Verify both
  // the lateral approach and the step beside it without touching the prop.
  function lane(q,dx,dz,landing) {
    if (clear(q,dx,dz,landing)) return true;
    if (!l.contacts?.length) return false;
    for (const side of [TILE/2-.2,.2-TILE/2]) {
      const r=q.clone();
      if (travel(l,r,dz*side,dx*side,undefined,undefined,true)<Math.abs(side)-.01) continue;
      if (passable(r) && (!landing || !occupied(r)) && clear(r,dx,dz,landing)) return true;
    }
    return false;
  }
  function diagonal(q,landing) {
    return distance(q)===2 && diagonals.some(([dx,dz])=>{
      const a=offset(q,dx,0),b=offset(q,0,dz);
      return a && b && distance(a)===1 && distance(b)===1 && clear(q,dx,dz,landing);
    });
  }
  // A single straight row trapped between wall margins is not an exit.
  // Stop at a bend, widening, stair, trigger or supported diagonal.
  function sealed(q,dx,dz) {
    if (distance(q)!==2 || unsafe(q)) return false;
    for (const sign of [-1,1]) {
      let r=q;
      while (r && passable(r)) {
        if (distance(r)!==2 || unsafe(r) || diagonal(r,false)) return false;
        for (const side of [-1,1]) {
          const next=offset(r,dz*side,dx*side);
          if (next && passable(next)) return false;
        }
        r=offset(r,dx*sign,dz*sign);
      }
    }
    return true;
  }
  function exit(q,landing) {
    if (diagonal(q,landing)) return true;
    const axis=axes.find(([dx,dz])=>lane(q,dx,dz,landing));
    return axis && !sealed(q,...axis);
  }
  const u=clamp(Math.floor((p.x-l.x)/TILE),0,l.w-1);
  const v=clamp(Math.floor((p.z-l.z)/TILE),0,l.h-1);
  const center=(x,z)=>p.clone().set(l.x+(x+.5)*TILE,l.heights[z*l.w+x],l.z+(z+.5)*TILE);
  // Moving actors rule out landings but never authorize relocation.
  if (fits(l,p.x,p.z,p.y) && !solid(p) && (portal(l,p) ||
      passable(p) && (exit(center(u,v),false) || exit(p,false)))) return safe;
  let best=Infinity,target;
  function consider(x,z) {
    if (x<0 || x>=l.w || z<0 || z>=l.h) return;
    const y=l.heights[z*l.w+x];
    if (y===-99999 || Math.abs(y-p.y)>TILE) return;
    const q=center(x,z),d=q.distanceTo(p);
    if (d>=best || !passable(q) || occupied(q) || unsafe(q) || !exit(q,true)) return;
    best=d;target=q;
  }
  consider(u,v);
  for (let r=1;r<Math.max(l.w,l.h) && best>(r-.5)*TILE;r++) {
    for (let i=-r;i<r;i++) {
      consider(u+i,v-r);consider(u+r,v+i);consider(u-i,v+r);consider(u-r,v-i);
    }
  }
  if (!target) return failed;
  p.copy(target);
  options.items?.relocated();
  options.onMove?.();
  return "已移至最近的可通行位置。";
}
