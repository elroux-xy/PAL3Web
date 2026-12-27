import {Vector3 as V} from "three";
import {ground,terrain,fits,TILE,RADIUS} from "./navigation.js";
import {bodyBox} from "./maze-traversal.js";
import {tilePoint} from "./exploration.js";

// Walking onto a deck is a character action. Once aboard only the
// carrier moves the root, while the actor keeps sampling the idle clip.
export async function boardStep(host,translate,to) {
  const actor=host.player(),p=actor.position;
  const walk=Math.hypot(to.x-p.x,to.z-p.z)>.1;
  if(walk) host.face(to);
  host.gait?.(walk);
  try {
    await translate(actor,to,p.distanceTo(to)/90);
  } finally {
    if(host.current() && host.player()===actor) host.gait?.(false);
  }
  return host.current() && host.player()===actor;
}

// Keep original dock heights separate from the live deck's NAV overlay.
export function pedalStops(world,t) {
  return [0,1].map(i=>{
    const layer=world.layers[i];
    const point=tilePoint(layer,t.params.slice(i*2,i*2+2));
    point.y=ground(layer,point.x,point.z);
    return point;
  });
}

export async function elevator(t,obj,host,translate) {
  const next=1-t.level,to=t.stops[next],from=t.stops[t.level],actor=host.player();
  if (to.y===null || from.y===null) return false;
  const center=obj.position.clone();
  center.y=from.y;
  if(!await boardStep(host,translate,center)) return false;
  const end=obj.position.clone();
  end.y+=to.y-from.y;
  await translate(obj,end,from.distanceTo(to)/60,[actor]);
  if (!host.current()) return false;
  host.layer(t.level=next);
  return boardStep(host,translate,to);
}

const heading=(a,b)=>new V(b.x-a.x,0,b.z-a.z).normalize();

// Search only on the arrival bank, outside the platform and within one step
// of its top. Never snap to an arbitrary walkable floor on a different ledge.
function bank(layer,end,dir,radius,strict) {
  const target=end.clone().addScaledVector(dir,radius);
  let best,score=Infinity;
  for (let i=-4;i<=4;i++) for (let j=-4;j<=4;j++) {
    if (strict && (i || j)) continue;
    const q=target.clone().add(new V(i*TILE,0,j*TILE)),delta=q.clone().sub(end);
    if (delta.dot(dir)<radius-22 || !fits(layer,q.x,q.z,end.y)) continue;
    q.y=terrain(layer,q.x,q.z);
    const cost=q.distanceToSquared(target);
    if (cost<score) {best=q;score=cost;}
  }
  return best;
}

export async function ride(world,t,obj,host,translate,linked,forward=false) {
  const points=t.path.map(pt=>new V(...pt)),actor=host.player(),deck=obj.position;
  if (points.length<2) return false;
  const multi=t.params[0]===1;
  const last=points.length-1;
  let i=0;
  for (let j=1;j<=last;j++) if (deck.distanceTo(points[j])<deck.distanceTo(points[i])) i=j;
  if (!multi) i=deck.distanceTo(points[0])<deck.distanceTo(points[last])?0:last;
  if (linked) {
    if (multi) return false;
    if (t.locked) {
      // The linked lock in M17/6 moves an empty carrier along its SCN path.
      const step=i===0?1:-1;
      for (let n=i+step;n>=0 && n<=last;n+=step) {
        await translate(obj,points[n],deck.distanceTo(points[n])/100);
        if (!host.current()) return false;
      }
    } else deck.copy(points[last-i]);
    t.switched=true;
    return true;
  }
  const origin=actor.position.clone(),approach=heading(origin,deck);
  // Reboarding from the landing tile normally points back to the previous
  // dock. A guided ride in M23/5 explicitly requests the next island.
  const step=i===0?1:i===last?-1:multi && forward?1:
    heading(points[i],points[i+1]).dot(approach)<heading(points[i],points[i-1]).dot(approach)?-1:1;
  const size=bodyBox(obj).getSize(new V());
  const radius=multi?144:Math.hypot(size.x,size.z)/2+30;
  if(!await boardStep(host,translate,deck.clone())) return false;
  const start=i,layer=world.layers[t.level];
  let landing;
  async function leg(next) {
    const to=points[next],dir=heading(deck,to);
    host.face(to);
    await translate(obj,to,deck.distanceTo(to)/(multi?90:100),[actor]);
    i=next;
    return dir;
  }
  while (i+step>=0 && i+step<=last) {
    const dir=await leg(i+step);
    if (!host.current()) return false;
    if (!multi && i!==0 && i!==last) continue;
    // Pal3.Unity PAL3 MovableCarrierObject: the curved paths on M25/2
    // end obliquely. Check the authored bank, not just the final tangent.
    if (world.info.city==="M25" && world.info.code==="2") {
      const tile=t.id===7 && i===last?[224,66]:t.id===8 && i===0?[51,116]:null;
      if (tile) {
        const q=tilePoint(layer,tile);
        // Row 117 is void. Keep the full footprint inside row 116.
        if (t.id===8) q.z-=RADIUS-TILE/2;
        if (fits(layer,q.x,q.z,deck.y)) {
          q.y=terrain(layer,q.x,q.z);
          landing=q;
        }
      }
    }
    landing??=bank(layer,deck,dir,radius,multi);
    if (landing) break;
  }
  if (!landing) {
    // M17/7 can have a raised platform instead of a bank.
    while (host.current() && i!==start) await leg(i-step);
    if (!host.current()) return false;
    host.notify("对岸无法落脚");
  }
  const to=landing??origin;
  const arrived=await boardStep(host,translate,to);
  return arrived && !!landing;
}
