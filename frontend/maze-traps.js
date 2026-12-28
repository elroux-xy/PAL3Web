import {Box3,Quaternion,Vector3 as V} from "three";
import {ground,TILE,safeLanding} from "./navigation.js";
import {tilePoint} from "./exploration.js";
import {boardStep} from "./maze-platforms.js";
import {bodyBox} from "./maze-traversal.js";

export function inTrigger(t,layer,p) {
  const x=Math.floor((p.x-layer.x)/TILE),z=Math.floor((p.z-layer.z)/TILE);
  const [a,b,c,d]=t.rect;
  return x>=a && x<=c && z>=b && z<=d;
}

export function trapContains(t,layer,p,jumps) {
  return inTrigger(t,layer,p) && Math.hypot(p.x-t.pos[0],p.z-t.pos[2])<48 &&
    !jumps.some(area=>area.level===t.level && inTrigger(area,layer,p));
}

// Tile triggers with no normal "use" action. Always resolve the destination
// using its own NAV origin. Two floors need not share a grid.
const transports=new WeakMap();
export async function transport(world,t,meshes,host,translate,started) {
  const actor=host.player(),previous=transports.get(actor);
  if(!actor || !host.current() || previous?.current()) return;
  // A room change may reuse the same player before a cancelled tween resumes.
  previous?.restore?.();
  const owner={current:()=>transports.get(actor)===owner && host.current() &&
    host.player()===actor && host.level()===t.level};
  transports.set(actor,owner);
  try {
    if (t.kind===32) return await flowerTrip(world,t,meshes,host,actor,owner);
    return await move(world,t,meshes,host,translate,actor,started,owner.current);
  } finally {
    if (transports.get(actor)===owner) {
      owner.restore?.();
      transports.delete(actor);
    }
  }
}

async function flowerTrip(world,t,meshes,host,actor,owner) {
  const {tween}=host,layer=world.layers[t.level],[x,z,id]=t.params;
  const obj=meshes.get(t.id),other=meshes.get(id);
  const exit=world.mechanisms.objects.find(o=>o.id===id && o.kind===32);
  const target=()=>safeLanding(layer,tilePoint(layer,[x,z]),p=>
    inTrigger(t,layer,p) || inTrigger(exit,layer,p));
  const ready=()=>owner.current() && t.active && exit.active && obj.visible && other.visible;
  if (!obj || !other || !exit || !ready() || !target()) return;
  const visible=actor.visible,scale=actor.scale.clone(),shadow=actor.getObjectByName("contactShadow");
  const original=actor.position.clone(),grounded=shadow?.visible;
  // Field input steers by writing rotation.y. Decomposing a quaternion
  // beyond +/-90 degrees can leave two half-turns on X/Z, mirroring the
  // next turn. Preserve the actual Euler angles across both flight legs.
  const facing=actor.rotation.clone(),upright=new Quaternion(),focus=original.clone();
  actor.userData.flowerFocus=focus;
  owner.restore=()=>{
    actor.visible=visible;
    actor.scale.copy(scale);
    // Keep the yaw of a new scene if it has already reset the reused root.
    if (owner.current() || actor.quaternion.x || actor.quaternion.z)
      actor.rotation.copy(facing);
    delete actor.userData.flowerFocus;
    if (shadow) shadow.visible=grounded;
  };
  let landed=false;
  // The 15 PAL3 flowers share one throat in local coordinates. The actor
  // pitches head-first along the flight path, not around the camera axis.
  const enter=obj.localToWorld(new V(0,-18,-12)),leave=other.localToWorld(new V(0,0,12));
  const axis=new V(),tilt=new Quaternion();
  function aim(from,to) {
    host.face(to);
    facing.copy(actor.rotation);
    upright.setFromEuler(facing);
    axis.set(to.z-from.z,0,from.x-to.x).normalize();
  }
  function fly(from,to,f,out) {
    if (!ready()) return;
    const s=f*f*(3-2*f),pitch=out?1-s:s;
    // Clear the raised lower lip before the feet cross it.
    actor.position.lerpVectors(from,to,out?s:s*s);
    actor.position.y=from.y+(to.y-from.y)*s+(out?0:92*s*(1-s));
    actor.quaternion.copy(upright).premultiply(tilt.setFromAxisAngle(axis,Math.PI/2*pitch));
    actor.scale.copy(scale).multiplyScalar(1-.2*pitch);
    // The camera trails the pull, then starts between the open exit
    // and the bank so that the ejection is visible in the first frame.
    focus.lerpVectors(from,to,out ? .5+.5*s : .55*s);
  }
  try {
    host.gait?.(false);
    host.sound("wg008");
    if (shadow) shadow.visible=false;
    aim(original,enter);
    await tween(.32,f=>fly(original,enter,f,false),true);
    if (!ready()) return;
    actor.visible=false;
    actor.rotation.copy(facing);
    const bite=obj.userData.duration/2;
    await tween(bite+.06,f=>{
      if (!ready()) return;
      world.openDoor(t.id,Math.max(0,(f*(bite+.06)-.06)/bite));
      focus.lerpVectors(original,enter,.55+.45*Math.min(1,f*3));
    },true);
    const point=ready() && target();
    if (!point) return;
    actor.position.copy(leave);
    aim(leave,point);
    actor.visible=visible;
    fly(leave,point,0,true);
    world.lens?.cut();
    await tween(.08,()=>{},true);
    if (!ready()) return;
    await tween(.35,f=>fly(leave,point,f,true),true);
    const end=ready() && target();
    if (!end) return;
    actor.position.copy(end);
    landed=true;
  } finally {
    if (!landed && owner.current()) actor.position.copy(original);
    world.openDoor(t.id,0);
    world.openDoor(id,0);
  }
}

async function move(world,t,meshes,host,translate,actor,started,owns) {
  const {tween,script,sound}=host,obj=meshes.get(t.id);
  const layer=world.layers[t.level],[x]=t.params;
  const current=()=>owns() && t.active;
  const original=actor.position.clone();
  if (t.kind===6) {
    sound("wg007");
    const duration=obj.userData.duration;
    try {
      await tween(duration,f=>{
        if (!current()) return;
        world.openDoor(t.id,f);
        actor.position.y=original.y-490*(duration*f)**2;
      },true);
    } finally {
      if (owns()) actor.position.copy(original);
      if (!current()) world.openDoor(t.id,0);
    }
    if (current()) await script(t.script);
    return;
  }
  // A slide may pass over void by design. Only commit after rechecking
  // the destination against live obstacles, even on a cross-floor lift.
  let landed=false;
  try {
    if (t.kind===35) {
      if (!t.path?.length || t.path.some(v=>v.length!==3 || !v.every(Number.isFinite))) return;
      const exit=new V(...t.path.at(-1));
      if (!current() || !safeLanding(layer,exit)) return;
      started?.();
      for (const waypoint of t.path) {
        if (!current()) return;
        const to=new V(...waypoint);
        host.face(to);
        await translate(actor,to,actor.position.distanceTo(to)/500,[],current);
      }
      const point=current() && safeLanding(layer,exit);
      if (!point) return;
      actor.position.copy(point);
      landed=true;
      if (t.script) await script(t.script);
    } else if (t.kind===39) {
      const [a,b,c,d]=t.rect,next=world.layers[x];
      if (!next) return;
      const start=tilePoint(layer,[Math.floor((a+c)/2),Math.floor((b+d)/2)]);
      const end=start.clone();
      start.y=ground(layer,start.x,start.z);
      end.y=ground(next,end.x,end.z);
      if (!Number.isFinite(start.y) || !Number.isFinite(end.y)) return;
      const exit=end.clone();exit.z+=100;
      const goal=safeLanding(next,exit);
      if (!goal) return;
      await boardStep(host,translate,start);
      if (!current()) return;
      sound("wc014");
      await translate(actor,end,start.distanceTo(end)/180);
      if (!current()) return;
      await boardStep(host,translate,goal);
      const point=current() && safeLanding(next,exit);
      if (!point) return;
      actor.position.copy(point);
      host.layer(x);
      landed=true;
    }
  } finally {
    if (!landed && owns())
      actor.position.copy(original);
  }
}

export function damageTraps(world,entries,meshes,host,remember) {
  const weapons=[],eyes=[],hammers=new Map();
  let clock=0,cooldown=0;
  for (const t of entries.values()) {
    const root=meshes.get(t.id);
    if (t.kind===21 && root) eyes.push(root);
    if (![3,4,28].includes(t.kind) || !root) continue;
    const obj=t.kind===3?root.getObjectByName("trapArrow"):root;
    if (!obj) continue;
    const box=bodyBox(obj);
    if (t.kind===4) box.expandByVector(box.getSize(new V()).multiplyScalar(-.25));
    if (t.kind!==28) obj.visible=false;
    const origin=obj.position.clone();
    if (t.kind===28 && t.params[0]) {
      origin.fromArray(t.origin);
      // Sample NAV before the stationary hammer marks its own footprint blocked.
      const floor=ground(world.layers[t.level],origin.x,origin.z)??origin.y;
      hammers.set(t,{obj,floor});
      if (!t.switched) obj.position.y=floor;
    }
    weapons.push({t,obj,box,swing:new Quaternion(),axis:new V(0,0,1),origin,rotation:obj.quaternion.clone()});
  }
  function strike(percent,react=false) {
    if (cooldown>0) return false;
    const party=host.party?.();
    if (!party?.vitals) return false;
    const leader=host.role();
    cooldown=1.2;
    const rate=Math.fround(percent*Math.fround(.01));
    let lost=0;
    for (const id of new Set(party.party)) {
      party.vitals(host.game,id);
      const hp=party.members[id].current,current=hp[0];
      if (current<=0) continue;
      // SceneDamageTrapController.RemainingHp truncates the remaining HP.
      hp[0]=Math.max(1,Math.trunc(Math.fround(current-Math.fround(party.attributes(host.game,id)[0]*rate))));
      if (id===leader) lost=current-hp[0];
    }
    if (react) host.react?.();
    if (lost) host.sound("we0"+(15+leader));
    host.damage?.(lost);
    return true;
  }
  // A rotated pendulum's world AABB also covers the air beside its blade.
  // Test the player's vertical body in the moving box's own coordinates.
  function swingHit(w,p) {
    const q=new V();
    w.obj.updateWorldMatrix(true,false);
    const inverse=w.obj.matrixWorld.clone().invert();
    for (let y=10;y<=48;y+=4.75) {
      if (w.box.distanceToPoint(q.set(p.x,p.y+y,p.z).applyMatrix4(inverse))<=10) return true;
    }
    return false;
  }
  function bounds(w) {
    w.obj.updateWorldMatrix(true,false);
    return w.box.clone().applyMatrix4(w.obj.matrixWorld);
  }
  function tick(dt,active) {
    cooldown=Math.max(0,cooldown-dt);
    if (!active || !host.player() || dt<=0) return;
    clock+=dt;
    const p=host.player().position;
    for (const eye of eyes) eye.lookAt(p.x,p.y+60,p.z);
    const body=new Box3(new V(p.x-10,p.y,p.z-10),new V(p.x+10,p.y+58,p.z+10));
    for (const w of weapons) {
      const {t,obj,origin,rotation}=w;
      if (!t.active) continue;
      const layer=world.layers[t.level],here=host.level()===t.level;
      if (t.kind===28) {
        let hit=false;
        if (!t.params[0]) {
          obj.quaternion.copy(rotation).multiply(w.swing.setFromAxisAngle(w.axis,-Math.sin(clock)*Math.PI*24/180));
          hit=here && !cooldown && bounds(w).intersectsBox(body) && swingHit(w,p);
        } else if (t.switched) {
          const before=bounds(w);
          obj.position.y=Math.max(hammers.get(t).floor,origin.y+t.params[1]*(1+Math.sin(clock))/2);
          hit=here && before.union(bounds(w)).intersectsBox(body);
        }
        if (hit && strike(t.params[0]?15:10) && t.sound) host.sound(t.sound);
        continue;
      }
      const arrow=t.kind===3,inside=here && inTrigger(t,layer,p);
      if (!cooldown && !w.remaining && t.times && inside && (!w.inside || t.trigger===1)) {
        w.elapsed=0;w.remaining=true;obj.visible=true;
        obj.position.copy(origin);
        host.sound(t.sound || (arrow || obj.userData.duration?"wg006":"wg009"));
        if (!arrow) {
          t.times=0;
          remember({...t,active:false});
          if (t.script) host.script(t.script);
        }
      }
      w.inside=inside;
      if (!w.remaining) continue;
      const previous=bounds(w),s=w.elapsed+=dt;
      if (arrow) {
        obj.position.z=origin.z+s*280;
        if (obj.visible && here && previous.union(bounds(w)).intersectsBox(body) && strike(5,true)) obj.visible=false;
        if (s>=5) {obj.position.copy(origin);obj.visible=false;w.remaining=false;}
      } else {
        const floor=ground(layer,origin.x,origin.z);
        const bottom=floor===null?origin.y:floor-10;
        if (w.hit==null || !obj.userData.duration) obj.position.y=Math.max(bottom,origin.y+s*(280-490*s));
        if (w.hit==null) {
          const hit=here && previous.union(bounds(w)).intersectsBox(body) && strike(obj.userData.duration?5:10,true);
          if (hit || obj.position.y<=bottom) w.hit=s;
        }
        if (w.hit!=null) {
          const f=Math.min(1,(s-w.hit)/(obj.userData.duration||.18));
          world.openDoor(t.id,f);
          if (f===1) {
            t.active=obj.visible=false;
            remember(t);
          }
        }
      }
    }
  }
  return {tick,strike,get ready(){return !cooldown;},stop(t) {
    const hammer=hammers.get(t);
    if (hammer) hammer.obj.position.y=hammer.floor;
  }};
}
