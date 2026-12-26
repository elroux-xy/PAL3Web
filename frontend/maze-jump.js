import {TILE,RADIUS,ground,sceneryCell} from "./navigation.js";
import {tilePoint} from "./exploration.js";

const inside=([a,b,c,d],x,z)=>x>=a && x<=c && z>=b && z<=d;
const grid=(l,q)=>[Math.floor((q.x-l.x)/TILE),Math.floor((q.z-l.z)/TILE)];
const maxRange=160, maxRise=70;

export function jumpZones(world,level) {
  const areas=(world.mechanisms?.jumpAreas??[]).filter(t=>t.level===level).map(t=>t.rect);
  const {city,code}=world.info;
  // M10/2 #37 only describes the save-point end of the log. Add the
  // narrow outer bank, excluding both the log middle and (91,40).
  if (city==="M10" && code==="2" && level===1 && areas.some(a=>a.join()==="56,36,65,40"))
    areas.push([87,37,96,39]);
  return areas;
}

// An isolated walkable NAV cell, or a pair with no exit, can trap the
// player permanently. Test two consecutive steps on the landing bank.
export function walkOff(layer,x,z,blocked) {
  const {heights:H,w,h}=layer;
  const start=x+w*z;
  const seen=[start];
  for (const i of seen) {
    for (const j of [i-1,i+1,i-w,i+w]) {
      if (j<0 || j>=w*h || Math.abs(i%w-j%w)>1 || seen.includes(j) ||
          H[j]===-99999 || Math.abs(H[i]-H[j])>(layer.step??26) || blocked?.has(j)) continue;
      const q=tilePoint(layer,[j%w,Math.floor(j/w)]);
      if (layer.trapAt?.(q) || layer.scenery?.has(j) ||
          layer.contacts?.some(o=>o.solid && o.distance(q.x,H[j],q.z)<RADIUS)) continue;
      if (seen.push(j)===3) return true;
    }
  }
  return false;
}

export function jumpSafe(layer,p,q,areas,people=[],level=0) {
  const [u,v]=grid(layer,p),[x,z]=grid(layer,q);
  const y=ground(layer,q.x,q.z);
  if (y===null || Math.abs(y-p.y)>maxRise || Math.hypot(q.x-p.x,q.z-p.z)>maxRange+.01 ||
      layer.trapAt?.(p) || layer.trapAt?.(q) || layer.scenery?.has(sceneryCell(layer,q.x,q.z)) ||
      layer.contacts?.some(o=>o.solid && o.distance(q.x,y,q.z)<RADIUS) ||
      people.some(n=>n.visible && n.userData.level===level && Math.hypot(q.x-n.position.x,q.z-n.position.z)<22) ||
      !areas.some(r=>inside(r,u,v)) || !walkOff(layer,x,z)) return false;
  // M15/B1 has takeoff-only rectangles. For a tap just beyond another
  // bank, require a walk back into the original rectangle on that bank.
  if (layer.takeoffOnly || areas.some(r=>inside(r,x,z))) return true;
  const n=Math.max(Math.abs(x-u),Math.abs(z-v));
  let last=y;
  for (let i=1;i<n;i++) {
    const a=x+Math.round((u-x)*i/n),b=z+Math.round((v-z)*i/n);
    const t=tilePoint(layer,[a,b]),h=ground(layer,t.x,t.z);
    if (h===null || Math.abs(last-h)>(layer.step??26) || layer.trapAt?.(t) ||
        layer.scenery?.has(a+b*layer.w)) break;
    if (areas.some(r=>inside(r,u,v) && inside(r,a,b))) return true;
    last=h;
  }
  return false;
}

// SCN pits can have a walkable NAV floor. Aiming at a particular cell
// must not turn a short tap into a full-range jump over another bank.
export function jumpLanding(layer,p,heading,areas,people=[],level=0,target) {
  const [u,v]=grid(layer,p);
  if (!areas.some(r=>inside(r,u,v)) || layer.trapAt?.(p)) return;
  if (target) {
    const q=tilePoint(layer,grid(layer,target));
    q.y=ground(layer,q.x,q.z);
    if (q.y===null || q.distanceTo(p)<TILE-.01 || !jumpSafe(layer,p,q,areas,people,level)) return;
    q.jump=true;
    return q;
  }
  let crossed=false,previous=p.y;
  for (let i=1;i<=13;i++) {
    const x=u+Math.round(Math.sin(heading)*i),z=v+Math.round(Math.cos(heading)*i);
    const q=tilePoint(layer,[x,z]),y=ground(layer,q.x,q.z);
    if (y===null || layer.trapAt?.(q)) {crossed=true;continue;}
    if (Math.abs(y-previous)>(layer.step??26)) crossed=true;
    previous=y;
    if (!crossed || i<2 || !(layer.takeoffOnly || areas.some(r=>inside(r,x,z)))) continue;
    q.y=y;
    if (!jumpSafe(layer,p,q,areas,people,level)) continue;
    q.jump=true;
    return q;
  }
}

// Keep the same wind-up and recovery in both modes and clear the lip
// while crossing between banks of different heights.
export function jumpPose(p,start,end,progress) {
  const phase=Math.min(1,Math.max(0,(progress*2.5-.7)/1.1));
  const t=.5-.5*Math.cos(Math.PI*phase);
  const rise=4*t*(1-t)*(60+Math.abs(start.y-end.y)*.5);
  p.lerpVectors(start,end,t);p.y+=rise;
  return rise;
}
