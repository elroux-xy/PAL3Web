// PAL3 kind 11. Positions and the player footprint use original GameBox units.
import {Vector3 as V} from "three";
import {TILE,RADIUS,ground,fits,sceneryCell,travel} from "./navigation.js";
import {bodyBox} from "./maze-traversal.js";

export function boxStart(room,t,obj,records,key,restoring) {
  // Ordinary crates are part of this visit. Keep them for a checkpoint
  // load, but allow an unsolvable pile to be reset by leaving the room.
  if (t.script || (!t.params[0] && !restoring)) records.delete(key);
  if (room==="M24_3" && t.id===13 && Math.abs(t.pos[0]-980.934)<.1) {
    // Align the two-push lane at the single break in the upper walkway.
    const saved=records.get(key);
    if (saved && Math.abs((saved.pos[0]-t.pos[0])%50)<.1)
      saved.pos[0]+=950-t.pos[0];
    t.pos[0]=obj.position.x=950;
  }
}

// One NAV covers both heights in M24/3. Extend only a completed span
// across the empty bank margin. A partly moved box supports its own top.
export function boxDeck(layer,t,cx,cz) {
  const strip=(x,z,w,d)=>[x,z,x+w-1,z+d-1];
  if (!t.times) return strip(cx-3,cz-1,7,3);
  if (cx>=147 && cx<=150 && (cz===159 || cz===160))
    return strip(148,156,3,9);
  if (cz>=177 && cz<=179 && cx>=119 && cx<=125)
    return strip(cx<=121?117:123,cz-1,cx<=121?6:7,3);
  const x=(t.pos[0]-layer.x)/TILE,z=(t.pos[2]-layer.z)/TILE;
  return [Math.ceil(x-2.5),Math.ceil(z-2.5),Math.floor(x+1.5),Math.floor(z+1.5)];
}

export function planBox(t,obj,p,layer,original,bodies) {
  const start=obj.position.clone();
  if (Math.abs(p.y-start.y)>20) return;
  const size=bodyBox(obj).getSize(new V()),step=(size.x+size.z)/2;
  const axis=new V(0,0,1).applyQuaternion(obj.quaternion);
  const side=new V(axis.z,0,-axis.x),delta=start.clone().sub(p);
  const dual=t.params[0]===2,previous=t.shift??0;
  if (!dual && Math.abs(delta.dot(side))>Math.abs(delta.dot(axis))) axis.copy(side);
  const sign=Math.sign(delta.dot(axis)),shift=previous+sign;
  if (!sign || dual && Math.abs(shift)>1) return;
  const offset=axis.multiplyScalar(sign*step),target=start.clone().add(offset);
  const hold=start.clone().addScaledVector(offset,-.8);
  hold.y=p.y;
  if (hold.distanceTo(p)>30) return;
  function support(q) {
    const x=Math.floor((q.x-layer.x)/TILE),z=Math.floor((q.z-layer.z)/TILE);
    if (x<0 || z<0 || x>=layer.w || z>=layer.h) return false;
    const y=original?.get(z*layer.w+x)??ground(layer,q.x,q.z);
    return y!=null && Math.abs(y-start.y)<30;
  }
  if (!support(target) || !support(hold)) return;
  const others=[...bodies].filter(([o])=>o!==t && o.level===t.level);
  const blocked=(q,r)=>others.some(([,body])=>
    body.local.distanceToPoint(q.clone().add(new V(0,10,0)).applyMatrix4(body.inverse))<r);
  // Never align the actor through another crate, or push through a thin gate.
  for (const fraction of [.5,1]) {
    const q=p.clone().lerp(hold,fraction);
    if (!support(q) || blocked(q,RADIUS)) return;
  }
  const regular=!dual && !t.script;
  for (const x of [-1,1]) for (const z of [-1,1]) {
    const corner=new V(x*size.x*.42,0,z*size.z*.42).applyQuaternion(obj.quaternion);
    const q=target.clone().add(corner);
    if (regular && !support(q)) return;
    for (const f of [.25,.5,.75,1]) {
      const probe=start.clone().addScaledVector(offset,f).add(corner);
      if (blocked(probe,1)) return;
    }
  }
  return {start,hold,offset,dual,shift,previous};
}

// Older slots can put the actor inside a reset crate or right at its
// trigger. Only search across the same underlying NAV, never through walls.
export function recoverBoxContact(layer,p,boxes,original) {
  const distance=q=>Math.min(...boxes.map(b=>b.local.distanceToPoint(q.clone().applyMatrix4(b.inverse))));
  if (distance(p)>=17) return;
  const u=Math.floor((p.x-layer.x)/TILE),v=Math.floor((p.z-layer.z)/TILE);
  const seen=new Set(),queue=[[u,v]];
  let best,cost=Infinity;
  for (const [x,z] of queue) {
    const i=x+z*layer.w;
    if (x<0 || z<0 || x>=layer.w || z>=layer.h || seen.has(i) || Math.hypot(x-u,z-v)>8) continue;
    seen.add(i);
    const q=new V(layer.x+(x+.5)*TILE,original?.get(i)??layer.heights[i],layer.z+(z+.5)*TILE);
    if (Math.abs(q.y-p.y)>26 || layer.scenery?.has(sceneryCell(layer,q.x,q.z)) ||
        layer.trapAt?.(q) || layer.contacts?.some(o=>o.solid && o.distance(q.x,q.y,q.z)<RADIUS)) continue;
    queue.push([x-1,z],[x+1,z],[x,z-1],[x,z+1]);
    if (!fits(layer,q.x,q.z,q.y) || distance(q)<17 || q.distanceToSquared(p)>=cost) continue;
    if (![[1,0],[-1,0],[0,1],[0,-1]].some(([a,b])=>
      travel(layer,q.clone(),a*TILE*2,b*TILE*2,undefined,undefined,true)>=TILE)) continue;
    best=q;cost=q.distanceToSquared(p);
  }
  if (best) p.copy(best);
}
