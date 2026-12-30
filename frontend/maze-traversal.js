import * as THREE from "three";
import {ground,TILE,safeLanding,travel} from "./navigation.js";
import {tilePoint} from "./exploration.js";

const V=THREE.Vector3;
const forward=obj=>new V(0,0,1).applyQuaternion(obj.quaternion);

// Bounds in model coordinates. Do not include child props, moving heads or hints.
export function bodyBox(obj) {
  const box=new THREE.Box3();
  for (const mesh of obj.children) {
    if (!mesh.geometry) continue;
    // CVD motion writes its sampled matrix directly. Never reset it to TRS.
    if (mesh.matrixAutoUpdate) mesh.updateMatrix();
    mesh.geometry.computeBoundingBox();
    box.union(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrix));
  }
  return box;
}

// SCE 74 animates only the visible part of the climb. The following script
// owns the transfer and the landing, unlike a two-ended NAV vine.
export async function scriptClimb(obj,direction,host) {
  if (!obj) return;
  const actor=host.player(),p=actor.position,from=p.clone(),up=direction===1;
  const axis=forward(obj).setY(0).normalize();
  const foot=obj.position.clone().addScaledVector(axis,10).setY(from.y);
  const entry=up?foot:foot.clone().addScaledVector(axis,-20);
  const rise=bodyBox(obj).max.y/2;
  if (!(rise>0)) return;
  if (entry.distanceTo(from)>.01) {
    host.face(entry);
    await host.action("c02",entry.distanceTo(from)/90,f=>p.lerpVectors(from,entry,f));
    if (!host.current() || actor!==host.player()) return;
  }
  p.copy(foot);
  host.face(obj.position);
  await host.action(up?"c05":"c052",rise/40,f=>p.y=from.y+(up?rise:-rise)*f);
}

export function traversal(world,entries,meshes,host,translate,traps) {
  const rams=[],climbs=new Map(),returns=[];
  const canal=world.info?.city==="M09" && ["1","2"].includes(world.info.code);
  let recovered;
  function destination(level,tile) {
    const layer=world.layers[level];
    if (!layer) return;
    const point=tilePoint(layer,tile);
    point.y=ground(layer,point.x,point.z);
    if (point.y!==null) return {level,point};
  }
  for (const t of entries.values()) {
    const obj=meshes.get(t.id);
    if ((t.kind===0 || t.kind===36) && t.rect) returns.push(t);
    if (!obj) continue;
    if (t.kind===13) {
      const head=obj.getObjectByName("ramHead");
      if (head) rams.push({t,obj,head,box:bodyBox(head),phase:Math.random()*3});
    }
    if (t.kind===15 && !t.script) {
      const ends=[destination(t.level,t.params),destination(t.params[4]===1?1:t.level,t.params.slice(2))];
      if (ends.every(Boolean)) climbs.set(t,ends.sort((a,b)=>a.point.y-b.point.y));
    }
  }
  function tick(dt) {
    for (const ram of rams) {
      const stroke=200*Math.sin(ram.phase+=dt*1.4);
      ram.head.position.z=30-THREE.MathUtils.clamp(stroke,-60,60);
      ram.armed=stroke<=60;
    }
  }
  // Guide to the swept head, then wait for a real contact. The stem is
  // solid and some heads (notably 27) only reach a narrow strip of NAV.
  function sweptHead(ram) {
    const {obj,box}=ram;
    obj.updateWorldMatrix(true,false);
    const inverse=obj.matrixWorld.clone().invert();
    const stroke=box.clone();
    stroke.min.y-=45;
    stroke.min.z-=30;
    stroke.max.z+=90;
    const local=new V();
    return p=>stroke.distanceToPoint(local.copy(p).applyMatrix4(inverse));
  }
  for (const ram of rams) ram.distance=sweptHead(ram);
  function ramApproach(id) {
    const ram=rams.find(r=>r.t.id===id && r.t.active);
    return ram && (p=>ram.distance(p)<=6);
  }
  function waitForRam(p,next,target) {
    // Enter another ram's lane early in its retracted interval. Once
    // inside keep moving, even if the player started the route there.
    return rams.some(r=>r.t.active && r.t.level===host.level() && r.t.id!==target &&
      r.distance(next)<=12 && r.distance(p)>12 &&
      (r.armed || Math.cos(r.phase)<0 && Math.sin(r.phase)<.95));
  }
  tick(0);
  function contact(p,level) {
    const layer=world.layers[level];
    const x=Math.floor((p.x-layer.x)/TILE),z=Math.floor((p.z-layer.z)/TILE);
    const zone=returns.find(({active,times,level:l,rect:[a,b,c,d]})=>active && times && level===l &&
      x>=a && x<=c && z>=b && z<=d);
    if (zone) return zone;
    if (recovered && recovered.level===level && recovered.point.distanceTo(p)<TILE) return;
    recovered=null;
    if (!traps.ready) return;
    for (const {t,head,armed,box} of rams) {
      if (!armed || !t.active || t.level!==level) continue;
      const q=head.worldToLocal(p.clone());
      if (q.y>box.max.y || q.y+45<box.min.y) continue;
      q.y=THREE.MathUtils.clamp(q.y,box.min.y,box.max.y);
      if (box.distanceToPoint(q)<=8) return t;
    }
  }
  function portalLanding(p,dx,dz,requested) {
    const level=host.level(),layer=world.layers[level],other=world.layers[1-level];
    if (!other || !layer.portals?.length || requested==null && !(dx || dz)) return;
    const u=Math.floor((p.x-layer.x)/TILE),v=Math.floor((p.z-layer.z)/TILE);
    for (let i=0;i<layer.portals.length;i++) {
      if (requested!=null && requested!==i) continue;
      const [left,top,right,bottom]=layer.portals[i];
      if (!other.portals?.[i]) continue;
      // East stair 3 extends past both trigger strips. Catch the final NAV
      // column (including old saves there) without moving either landing.
      const east=canal && world.info.code==="2" && i===3;
      const lastStep=east && (level ? u===left-1 && v>=top-2 && v<=bottom+1 :
        u===right+1 && v>=top && v<=bottom);
      if (!lastStep && (u<left || u>right || v<top || v>bottom)) continue;
      const [a,b,c,d]=other.portals[i];
      const x=THREE.MathUtils.clamp(Math.floor((p.x-other.x)/TILE),a,c);
      const z=THREE.MathUtils.clamp(Math.floor((p.z-other.z)/TILE),b,d);
      const end=destination(1-level,[x,z]);
      // M11/1 has overlapping pairs, including a projection onto a much higher road.
      if (!end || Math.abs(end.point.y-p.y)>=6*TILE) continue;
      // Cell-centre rounding must not turn a sidestep into a return trip.
      const ox=canal && top===bottom?0:end.point.x-p.x;
      const oz=canal && left===right?0:end.point.z-p.z;
      // Pal3.Unity TryGetPortalLanding: only take a stair in the direction of travel.
      if (requested==null && ox*dx+oz*dz<=.3*Math.hypot(ox,oz)*Math.hypot(dx,dz)) continue;
      return end;
    }
  }
  function portal(p,dx,dz,requested) {
    const end=portalLanding(p,dx,dz,requested);
    if (!end) return false;
    host.layer(end.level);
    p.copy(end.point);
    return true;
  }
  async function push(t) {
    const actor=host.player();
    if (contact(actor.position,host.level())!==t) return;
    if (!traps.strike(5)) return;
    const {obj}=rams.find(r=>r.t===t);
    host.sound(t.sound || "wb002");
    const start=actor.position.clone(),delta=forward(obj).multiplyScalar(120);
    const layer=world.layers[t.level],level=t.params[2];
    const current=()=>host.current() && actor===host.player() && host.level()===t.level;
    try {
      await host.action("z05",.5,f=>{
        if (!current()) return;
        const pos=start.clone();
        travel(layer,pos,delta.x*f,delta.z*f,undefined,undefined,true);
        actor.position.copy(pos);
        actor.position.y+=40*f;
      });
    } finally {
      if (current()) {
        const dest=world.layers[level];
        const point=dest && safeLanding(dest,tilePoint(dest,t.params));
        if (point) {
          actor.position.copy(point);
          host.layer(level);
        } else {
          actor.position.copy(safeLanding(layer,start)??start);
          recovered={point:actor.position.clone(),level:t.level};
        }
      }
    }
  }
  function endAt(t,p,level) {
    const ends=climbs.get(t);
    if (!ends) return;
    const i=Math.abs(p.y-ends[0].point.y)<=Math.abs(p.y-ends[1].point.y)?0:1;
    const end=ends[i],obj=meshes.get(t.id);
    if (level!==end.level || Math.abs(p.y-end.point.y)>55) return;
    // A long approach bridge (M11/2) separates the upper NAV tile from the vine.
    const lip=obj.position.clone();lip.y=end.point.y;
    if (Math.min(p.distanceTo(lip),p.distanceTo(end.point))<=100) return i;
  }
  async function climb(t,direction) {
    const obj=meshes.get(t?.id),actor=host.player();
    if (direction!=null) return scriptClimb(obj,direction,host);
    const ends=climbs.get(t),i=endAt(t,actor.position,host.level());
    if (i==null) return;
    const next=ends[1-i],axis=forward(obj);
    const entry=obj.position.clone().addScaledVector(axis,i?-20:20);
    entry.y=ends[i].point.y;
    const y=next.point.y;
    host.face(entry);
    await translate(actor,entry,actor.position.distanceTo(entry)/90);
    if (!host.current()) return;
    actor.position.copy(obj.position).addScaledVector(axis,20);
    actor.position.y=entry.y;
    host.face(obj.position);
    await host.action(i?"c052":"c05",Math.abs(y-entry.y)/40,
      f=>actor.position.y=THREE.MathUtils.lerp(entry.y,y,f));
    if (!host.current()) return;
    host.layer(next.level);
    const exit=obj.position.clone().addScaledVector(axis,i?20:-42);
    exit.y=y;
    // Leave long bridges to the player. Short lips step through to the SCN tile.
    const landing=world.info.city==="M11" && exit.distanceTo(next.point)>100?exit:next.point;
    host.face(landing);
    await translate(actor,landing,actor.position.distanceTo(landing)/90);
  }
  return {tick,contact,push,climb,endAt,portal,portalLanding,climbs,ramApproach,waitForRam};
}
