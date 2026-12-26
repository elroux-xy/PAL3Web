import {Vector3} from "three";
import {findPath,grid,inside} from "./campaign.js";
import {ground,terrain,sceneryCell,TILE,RADIUS} from "./navigation.js";

export const monsterStep=44;
export const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);

export function open(layer,p) {
  return layer && ground(layer,p.x,p.z)!==null &&
    !layer.scenery?.has(sceneryCell(layer,p.x,p.z)) && !layer.trapAt?.(p) &&
    !layer.contacts?.some(o=>o.solid && o.distance(p.x,p.y,p.z)<RADIUS);
}

function center(layer,x,z) {
  const p=new Vector3(layer.x+(x+.5)*TILE,0,layer.z+(z+.5)*TILE);
  p.y=terrain(layer,p.x,p.z);
  return p;
}

// Keep exact SCN endpoints, but search by cell. No player jumps or prop interactions.
export function route(layer,p,q,lineOnly=false) {
  if (!open(layer,p) || !open(layer,q)) return null;
  const end=center(layer,...grid(layer,q));
  const path=findPath(layer,p,{pos:end.toArray(),range:0,direct:true,lineOnly,monster:true,step:monsterStep},[],[]);
  if (path && distance(path.at(-1)??p,q)>.001)
    path.push(new Vector3(q.x,terrain(layer,q.x,q.z),q.z));
  return path;
}

// Recheck queued segments against live NAV and moving barriers.
export function clearStep(layer,p,q) {
  if (!open(layer,q)) return false;
  const a=sceneryCell(layer,p.x,p.z),b=sceneryCell(layer,q.x,q.z);
  if (a===b) return true;
  if (a<0 || Math.abs(a%layer.w-b%layer.w)>1 || Math.abs(Math.floor(a/layer.w)-Math.floor(b/layer.w))>1)
    return false;
  if (Math.abs(layer.heights[a]-layer.heights[b])>monsterStep) return false;
  return Math.abs(a-b)===1 || Math.abs(a-b)===layer.w || !!route(layer,p,q,true);
}

export function landing(layers,level,index,p) {
  const layer=layers[level],other=layers[1-level],rect=layer?.portals?.[index],pair=other?.portals?.[index];
  if (!rect || !pair || !inside(rect,...grid(layer,p)) || !open(layer,p)) return;
  const [a,b,c,d]=pair,[u,v]=grid(other,p);
  const q=center(other,Math.max(a,Math.min(c,u)),Math.max(b,Math.min(d,v)));
  if (open(other,q) && p.distanceTo(q)<6*TILE) return q;
}

// Role::PathToLayer checks the source midpoint within 32 squared tiles.
// For a return use only the saved pair, regardless of distance.
export function stairs(layers,level,p,back) {
  const layer=layers[level],[u,v]=grid(layer,p);
  let best=back==null?33:Infinity,result;
  for (const [i,rect] of (layer.portals??[]).entries()) {
    if (back!=null && i!==back) continue;
    const [a,b,c,d]=rect,x=(a+c)>>1,z=(b+d)>>1,rank=(x-u)**2+(z-v)**2;
    if (rank>=best) continue;
    let offset=Infinity;
    for (let j=b;j<=d;j++) for (let k=a;k<=c;k++) {
      const delta=(k-x)**2+(j-z)**2;
      if (delta>=offset) continue;
      const entry=center(layer,k,j),exit=landing(layers,level,i,entry);
      if (!exit) continue;
      best=rank;offset=delta;result={i,entry,exit};
    }
  }
  return result;
}
