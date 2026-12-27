// NAV samples are at tile centres, in GameBox world units.
export const TILE=12, RADIUS=8;
const BLOCK=-99999, STEP=26;

// Per-tile limit shared by manual movement, footprint, slope and path search.
export function stepAt(layer,u,v) {
  if (layer.ramps) for (const [a,b,c,d] of layer.ramps)
    if (u>=a && u<=c && v>=b && v<=d) return 44;
  return layer.step??STEP;
}

function sample(layer,u,v) {
  if (u<0 || v<0 || u>=layer.w || v>=layer.h) return null;
  const y=layer.heights[v*layer.w+u];
  return y===BLOCK ? null : y;
}

export function ground(layer,x,z) {
  return sample(layer,Math.floor((x-layer.x)/TILE),Math.floor((z-layer.z)/TILE));
}

// Interpolate valid neighbours on slopes without averaging across cliffs.
export function terrain(layer,x,z) {
  const base=ground(layer,x,z);
  if (base===null) return null;
  const u=(x-layer.x)/TILE-.5,v=(z-layer.z)/TILE-.5;
  const i=Math.floor(u),j=Math.floor(v);
  const step=stepAt(layer,Math.floor(u+.5),Math.floor(v+.5));
  let weight=0,sum=0;
  for (let a=i;a<=i+1;a++) for (let b=j;b<=j+1;b++) {
    const h=sample(layer,a,b);
    if (h===null || Math.abs(h-base)>step) continue;
    const w=(1-Math.abs(u-a))*(1-Math.abs(v-b));
    weight+=w;sum+=h*w;
  }
  return weight ? sum/weight : base;
}

export function fits(layer,x,z,y,from=null) {
  const u=x-layer.x,v=z-layer.z;
  const i=Math.floor(u/TILE),j=Math.floor(v/TILE),h=sample(layer,i,j);
  if (h===null || Math.abs(h-y)>stepAt(layer,i,j)) return false;
  // Test the footprint against the nearest point on each neighbouring tile.
  // Portals can be a single row against a blocked edge. At the landing
  // centre the usual eight-unit footprint would already overlap that edge.
  const radius=layer.portals?.some(([a,b,c,d])=>u>=a*TILE && u<(c+1)*TILE &&
    v>=b*TILE && v<(d+1)*TILE)?TILE/2:RADIUS;
  const clearance=clearanceSquared(layer,u,v,h,radius);
  if (clearance>=radius*radius) return true;
  // SCE 21 can place a player six units from a wall (Q05/N04, 32,2).
  // Allow sliding along or away from that wall until full clearance is restored.
  return !!from && y!==null && clearance>=(TILE/2)**2 &&
    clearance>=clearanceSquared(layer,from.x-layer.x,from.z-layer.z,y,radius);
}

function clearanceSquared(layer,u,v,h,radius) {
  const step=stepAt(layer,Math.floor(u/TILE),Math.floor(v/TILE));
  let closest=radius*radius;
  for (let i=Math.floor((u-radius)/TILE);i<=Math.floor((u+radius)/TILE);i++) {
    for (let j=Math.floor((v-radius)/TILE);j<=Math.floor((v+radius)/TILE);j++) {
      const d=sample(layer,i,j);
      if (d!==null && Math.abs(h-d)<=step) continue;
      const a=Math.max(0,i*TILE-u,u-(i+1)*TILE);
      const b=Math.max(0,j*TILE-v,v-(j+1)*TILE);
      closest=Math.min(closest,a*a+b*b);
    }
  }
  return closest;
}

export function placeOnFloor(layer,position) {
  const x=position.x,z=position.z;
  const y=ground(layer,x,z);
  if (y!==null && fits(layer,x,z,y)) {
    position.y=terrain(layer,x,z);
    return true;
  }
  let best=Infinity;
  for (let i=0;i<layer.heights.length;i++) {
    if (layer.heights[i]===BLOCK) continue;
    const a=layer.x+(i%layer.w+.5)*TILE, b=layer.z+(Math.floor(i/layer.w)+.5)*TILE;
    const distance=(a-x)**2+(b-z)**2;
    if (distance<best && fits(layer,a,b,layer.heights[i])) {
      best=distance;
      position.set(a,terrain(layer,a,b),b);
    }
  }
  return best!==Infinity;
}

// Hidden objects may be centred behind furniture. Only grant extra reach
// at a blocked approach, never across an open stretch or a different floor.
export function antiqueReach(layer,p,t,people=[]) {
  const dx=t.pos[0]-p.x,dz=t.pos[2]-p.z,d=Math.hypot(dx,dz);
  if (d<108) return true;
  if (d>156 || Math.abs(t.pos[1]-p.y)>85) return false;
  const x=p.x+dx*TILE/d,z=p.z+dz*TILE/d;
  return !fits(layer,x,z,p.y) || people.some(n=>n.visible && n.userData.level===t.level &&
    Math.hypot(n.position.x-x,n.position.z-z)<22 && Math.abs(n.position.y-p.y)<34);
}

export function sceneryCell(layer,x,z) {
  const u=Math.floor((x-layer.x)/TILE),v=Math.floor((z-layer.z)/TILE);
  return u<0 || v<0 || u>=layer.w || v>=layer.h?-1:u+layer.w*v;
}

// Old saves and scripted placements may start inside scenery. Allow movement
// within that footprint until the first free cell, then forbid re-entry.
export function sceneryStep(layer,from,to) {
  const cells=layer.scenery;
  if(!cells?.size || from===to) return true;
  // M16/2: an old save on the treasure branch can retreat through
  // the open blossom to the south, never cross north from the entrance.
  const flower=layer.openFlower;
  if(flower && (flower.petals.has(from) || flower.petals.has(to)))
    return (flower.petals.has(from) || from<flower.row*layer.w) &&
      (flower.petals.has(to) || to>=flower.row*layer.w && !cells.has(to));
  if(cells.has(from)) return true;
  if(cells.has(to)) return false;
  const dx=to%layer.w-from%layer.w;
  return !dx || to-from===dx || !cells.has(from+dx) && !cells.has(to-dx);
}

// Short sweeps prevent tunnelling even while sprinting on slow frames.
export function travel(layer,position,dx,dz,blocked,portal,probe=false) {
  const steps=Math.ceil(Math.hypot(dx,dz)/4);
  const x=position.x,z=position.z;
  function test(a,b) {
    if (!fits(layer,a,b,ground(layer,position.x,position.z),position)) return false;
    if (layer.scenery?.size && !sceneryStep(layer,sceneryCell(layer,position.x,position.z),sceneryCell(layer,a,b))) return false;
    if (blocked?.(a,b)) return false;
    for (const prop of layer.contacts??[]) {
      const d=probe?prop.distance(a,position.y,b):prop.touch(a,position.y,b);
      if (prop.solid && d<RADIUS && d<prop.distance(position.x,position.y,position.z)) return false;
    }
    position.set(a,terrain(layer,a,b),b);
    return true;
  }
  // A sprint can cross an entire portal tile in one frame. End the sweep
  // immediately on transfer so no remaining step samples the old layer.
  for (let i=0;i<=steps;i++) {
    if (steps && portal?.(position,dx,dz)) break;
    if (i===steps) break;
    const a=position.x+dx/steps,b=position.z+dz/steps;
    if (test(a,b)) continue;
    if (Math.abs(dx)>1e-6 && test(a,position.z)) continue;
    if (Math.abs(dz)>1e-6 && test(position.x,b)) continue;
    break;
  }
  return Math.hypot(position.x-x,position.z-z);
}

// Forced transfers must not use placeOnFloor's map-wide spawn search.
// Prefer the SCN point, then at most four tiles nearby with a walkable exit.
export function safeLanding(layer,wanted,avoid) {
  if (!layer || !Number.isFinite(wanted.x) || !Number.isFinite(wanted.z)) return;
  const base=ground(layer,wanted.x,wanted.z);
  function test(x,z) {
    const y=ground(layer,x,z);
    if (!Number.isFinite(y) || !fits(layer,x,z,base??y)) return;
    const point=wanted.clone().set(x,y,z);
    if (layer.scenery?.has(sceneryCell(layer,x,z)) || avoid?.(point) || layer.contacts?.some(o=>o.solid && o.distance(x,y,z)<RADIUS)) return;
    for (let i=0;i<8;i++) {
      const angle=i*Math.PI/4;
      if (travel(layer,point.clone(),2*TILE*Math.sin(angle),2*TILE*Math.cos(angle),
          undefined,undefined,true)>=TILE) return point;
    }
  }
  const exact=test(wanted.x,wanted.z);
  if (exact) return exact;
  const u=Math.floor((wanted.x-layer.x)/TILE),v=Math.floor((wanted.z-layer.z)/TILE);
  let best,distance=4*TILE;
  for (let i=-4;i<=4;i++) for (let j=-4;j<=4;j++) {
    const x=layer.x+(u+i+.5)*TILE,z=layer.z+(v+j+.5)*TILE;
    const d=Math.hypot(x-wanted.x,z-wanted.z);
    if (d>distance || d===0) continue;
    const p=test(x,z);
    if (p) {best=p;distance=d;}
  }
  return best;
}
