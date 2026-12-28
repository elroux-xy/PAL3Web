import * as THREE from "three";
import {createClip,keyAt} from "./motion.js";
import {unpack} from "./pol.js";
import {ground,terrain,TILE} from "./navigation.js";
import {clearStep,monsterStep,route} from "./monster-navigation.js";

function interval(times,t) {
  const a=keyAt(times,t), b=Math.min(times.length-1,a+1);
  return [a,b,a===b ? 0 : THREE.MathUtils.clamp((t-times[a])/(times[b]-times[a]),0,1)];
}

function curve(keys,offset,rotation=false) {
  const values=keys.map(row=>rotation ? new THREE.Quaternion().fromArray(row,offset).normalize()
    : new THREE.Vector3().fromArray(row,offset));
  const times=keys.map(row=>row[0]);
  const value=values[0].clone();
  return time=>{
    if (values.length===1) return values[0];
    const [a,b,t]=interval(times,time);
    return rotation ? value.slerpQuaternions(values[a],values[b],t) : value.lerpVectors(values[a],values[b],t);
  };
}

// CVD stores both a hierarchy of transform channels and per-frame geometry.
// All parts of one object share a single clock. Shorter tracks hold their
// last key instead of restarting independently inside a longer animation.
export function cvdMotion(mesh,part) {
  const transforms=part.transforms.map(t=>({
    pos:curve(t.pos,1),rot:curve(t.rot,1,true),size:curve(t.size,1),
    axis:curve(t.size,4,true),scale:t.scale
  }));
  const pose=new THREE.Matrix4(), matrix=new THREE.Matrix4(), inverse=new THREE.Quaternion();
  const size=new THREE.Vector3();
  const frames=part.frames && unpack(part.frames,Float32Array);
  const duration=Math.max(part.times?.at(-1) || 0,...part.transforms.flatMap(t=>
    [t.pos,t.rot,t.size].map(keys=>keys.length>1 ? keys.at(-1)[0] : 0)));
  mesh.matrixAutoUpdate=false;
  const {position,uv}=mesh.geometry.attributes;
  const channels=part.surfaceTracks?.map(({field,axis,indices,values})=>{
    const attr=mesh.geometry.attributes[field], offsets=unpack(indices,Uint32Array);
    const curves=unpack(values,Float32Array);
    for (let i=0;i<offsets.length;i++) offsets[i]*=part.times.length;
    attr.setUsage(THREE.DynamicDrawUsage);
    return (a,b,t)=>{
      for (let i=0,j=axis;i<offsets.length;i++,j+=attr.itemSize) {
        const start=offsets[i];
        attr.array[j]=curves[start+a]*(1-t)+curves[start+b]*t;
      }
      attr.needsUpdate=true;
    };
  });
  function sample(time) {
    mesh.matrix.identity();
    for (const t of transforms) {
      const axis=t.axis(time);
      pose.makeRotationFromQuaternion(t.rot(time)).setPosition(t.pos(time));
      pose.multiply(matrix.makeRotationFromQuaternion(axis));
      pose.scale(size.copy(t.size(time)).multiplyScalar(t.scale));
      pose.multiply(matrix.makeRotationFromQuaternion(inverse.copy(axis).invert()));
      mesh.matrix.multiply(pose);
    }
    mesh.matrixWorldNeedsUpdate=true;
    if (!frames && !channels) return;
    const [a,b,t]=interval(part.times,time);
    if (channels) {
      for (const update of channels) update(a,b,t);
      return;
    }
    const stride=position.count*8;
    const lerp=j=>frames[a*stride+j]*(1-t)+frames[b*stride+j]*t;
    for (let i=0;i<position.count;i++) {
      const j=i*8;
      position.setXYZ(i,lerp(j+5),lerp(j+7),-lerp(j+6));
      uv.setXY(i,lerp(j),lerp(j+1));
    }
    position.needsUpdate=uv.needsUpdate=true;
  }
  sample(0);
  return duration>0 ? {duration,sample} : null;
}

// SCN 1 shakes on entry. SCN 2 falls once for this scene allocation only.
// The upright footprint stays solid during playback and can only shrink afterwards.
export function contactProp(root,pose,duration) {
  const info=root.userData,fall=info.playback==="fall";
  function footprint() {
    const box=new THREE.Box3().setFromObject(root,true);
    const margin=box.getSize(new THREE.Vector3()).multiplyScalar(.075);
    margin.y=0;
    box.min.add(margin);
    box.max.sub(margin);
    return box;
  }
  const box=footprint();
  // Click paths stop at NAV cell centers. On the far side of a cell the
  // nearest reachable center can be half a tile beyond the actor radius.
  const reach=12+TILE/2;
  let time=0,playing=false,inside=false,remaining=info.times;
  function distance(x,y,z) {
    if (!root.visible || box.isEmpty() || y>box.max.y+10 || y+64<box.min.y) return Infinity;
    return Math.hypot(Math.max(box.min.x-x,0,x-box.max.x),Math.max(box.min.z-z,0,z-box.max.z));
  }
  function touch(x,y,z) {
    const d=distance(x,y,z);
    if (d>reach+4) inside=false;
    if (d<=reach && !inside) {
      inside=true;
      if (!playing && remaining) {
        if (fall) remaining=0;
        else if (remaining!==255) remaining--;
        playing=true;
        time=0;
      }
    }
    return d;
  }
  function tick(dt) {
    if (!playing) return;
    time+=dt;
    if (time<duration*(fall?1:4)) return pose(time%duration);
    playing=false;
    pose(fall?duration:0);
    if (fall) box.intersect(footprint());
  }
  return {distance,touch,tick,reach,solid:info.solid};
}

function skeletalMotion(root,data) {
  const matrices=new Map(), one=new THREE.Vector3(1,1,1);
  const rotation=new THREE.Quaternion();
  function transform(m,p,q) {
    // The original POL axes are retained, so use the inverse GameBox rotation.
    return m.compose(p,rotation.copy(q).conjugate(),one);
  }
  const bones=data.bones.map(b=>{
    const parent=matrices.get(b.parent);
    const bind=transform(new THREE.Matrix4(),new THREE.Vector3().fromArray(b.pose),
      new THREE.Quaternion().fromArray(b.pose,3).normalize());
    if (parent) bind.premultiply(parent.bind);
    const frames=data.channels[b.id] && unpack(data.channels[b.id],Float32Array);
    const rows=frames ? Array.from({length:frames.length/8},(_,i)=>frames.subarray(i*8,i*8+8)) : [[0,...b.pose]];
    const bone={parent,bind,inverse:bind.clone().invert(),world:new THREE.Matrix4(),skin:new THREE.Matrix4(),
      pos:curve(rows,1),rot:curve(rows,4,true)};
    matrices.set(b.id,bone);
    return bone;
  });
  const parts=data.skins.map((s,i)=>{
    const rest=unpack(s.bind,Float32Array);
    return {rest,points:rest.slice(),weights:s.weights,src:unpack(s.source,Uint32Array),
      attr:root.children[i].geometry.attributes.position};
  });
  const sum=new THREE.Vector3(), v=new THREE.Vector3();
  return seconds=>{
    const time=seconds%(data.duration || 1);
    for (const bone of bones) {
      transform(bone.world,bone.pos(time),bone.rot(time));
      if (bone.parent) bone.world.premultiply(bone.parent.world);
      bone.skin.multiplyMatrices(bone.world,bone.inverse);
    }
    for (const {weights,points,rest,attr,src} of parts) {
      for (let i=0;i<weights.length;i++) {
        const w=weights[i];
        let total=0;
        sum.set(0,0,0);
        for (let j=0;j<w.length;j+=2) {
          const bone=matrices.get(w[j]);
          if (!bone) continue;
          sum.addScaledVector(v.fromArray(rest,3*i).applyMatrix4(bone.skin),w[j+1]);
          total+=w[j+1];
        }
        if (total) sum.multiplyScalar(1/total).toArray(points,3*i);
      }
      for (let i=0;i<src.length;i++) {
        const k=3*src[i];
        attr.setXYZ(i,points[k],points[k+1],points[k+2]);
      }
      attr.needsUpdate=true;
    }
  };
}

export function actorMotion(root,data) {
  if (data.bones) return skeletalMotion(root,data);
  const clip=createClip(data),meshes=root.children.slice();
  const sample=seconds=>{
    const time=(seconds*clip.hz)%clip.duration;
    sample.tick=time;
    meshes.forEach((mesh,i)=>{
      const attr=mesh.geometry.attributes.position;
      clip.sample(i,time,attr.array);
      for (let j=0;j<attr.array.length;j++) attr.array[j]/=63.5;
      attr.needsUpdate=true;
    });
  };
  sample.clip=clip;
  sample.tick=0;
  return sample;
}

// SCN patrol coordinates can extend into a wall. Only repair a monster
// waypoint on a nearby bank with a clear connection to another waypoint.
function monsterPoints(layer,points) {
  const floor=p=>ground(layer,p.x,p.z);
  const anchors=points.filter(p=>floor(p)!==null);
  return points.map(p=>{
    if (floor(p)!==null) return p;
    let best=5,bank;
    for (let i=-2;i<=2;i++) for (let j=-2;j<=2;j++) {
      const d=i*i+j*j;
      if (d>=best) continue;
      const q=new THREE.Vector3(layer.x+(Math.floor((p.x-layer.x)/TILE)+i+.5)*TILE,0,
        layer.z+(Math.floor((p.z-layer.z)/TILE)+j+.5)*TILE);
      q.y=floor(q);
      if (q.y!==null && anchors.some(a=>Math.abs(floor(a)-q.y)<=monsterStep &&
          route(layer,a,q,true))) {
        best=d;bank=q;
      }
    }
    return bank;
  }).filter(Boolean);
}

// Keep the destination, not an absolute clock. A resumed route starts at
// the actor's actual position after dialogue, a chase or a saved game.
export function patrol(actor,layers) {
  const data=actor.userData,p=actor.position;
  const raw=data.route.map(q=>new THREE.Vector3(...q));
  let layer,points,index=0,direction=1,wait=0,path=[];
  function reset(saved) {
    path=[];wait=0;
    if (Array.isArray(saved) && Number.isInteger(saved[0]) && saved[0]>=0 && saved[0]<raw.length &&
        Math.abs(saved[1])===1 && Number.isFinite(saved[2])) [index,direction,wait]=saved;
  }
  function step(dt) {
    if (!data.speed || dt<=0) return false;
    if (layer!==layers[data.level]) {
      layer=layers[data.level];
      points=layer && data.hostile?monsterPoints(layer,raw):raw;
      path=[];
      if (index>=points.length) index=0;
    }
    if (!layer || !points.length) return false;
    if (wait>0) {wait=Math.max(0,wait-dt);return false;}
    let remaining=dt*data.speed,moved=false;
    while (remaining>0) {
      if (!path.length) {
        const next=data.hostile?route(layer,p,points[index]):[points[index]];
        // A mechanism can open a route later. Stay on this bank and retry.
        if (!next) {wait=1;return false;}
        path=next;
      }
      while (path.length && remaining>0) {
        const q=path[0],dx=q.x-p.x,dz=q.z-p.z,d=Math.hypot(dx,dz);
        // PAL3 YN15 guard 11 starts 0.003 units off wp0. Never aim at
        // the rounding residual or dwell at the starting end of a patrol.
        if (data.guard && Math.abs(dx)<1 && Math.abs(dz)<1) {
          path.shift();
          continue;
        }
        if (data.hostile && !clearStep(layer,p,q)) {path=[];wait=.25;return false;}
        if (d>.001) {
          actor.rotation.y=Math.atan2(dx,dz);
          p.lerp(q,Math.min(1,remaining/d));
          p.y=terrain(layer,p.x,p.z)??p.y;
          moved=true;
        }
        if (remaining>=d) path.shift();
        remaining-=d;
      }
      if (path.length) break;
      const next=index+direction;
      if (next<0 || next>=points.length) {
        direction*=-1;
        if (points.length>1) index+=direction;
        wait=3+5*Math.random();
        return false;
      }
      index=next;
    }
    return moved;
  }
  return {step,reset,save:()=>[index,direction,wait]};
}
