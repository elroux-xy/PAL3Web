import * as THREE from "three";
import {keyAt} from "./motion.js";

// POL vertices and the MV3 socket are in GameBox world units. The body's
// packed positions instead have 1270 units per Unity unit, versus 20 for POL.
const units = 1270 / 20;

export function socketMotion(frames,grip) {
  const times=frames.map(f=>f[0]);
  const positions=frames.map(f=>new THREE.Vector3(f[1],f[2],f[3]).multiplyScalar(units));
  // Both meshes stay in the original XYZ basis. GameBox stores inverse rotation.
  const rotations=frames.map(f=>new THREE.Quaternion(f[4],f[5],f[6],f[7]).normalize().conjugate());
  function apply(target,tick) {
    const a=keyAt(times,tick), b=Math.min(a+1,times.length-1);
    const t=a===b ? 0 : Math.max(0,(tick-times[a])/(times[b]-times[a]));
    target.position.lerpVectors(positions[a],positions[b],t);
    target.quaternion.slerpQuaternions(rotations[a],rotations[b],t);
    // Blade, trail and hit effects all sample this same curve.
    grip?.(target.position,tick);
  }
  return {times,apply};
}

export function swordMesh(info, texture) {
  // POL uses top-origin V coordinates, unlike the character's MV3 material.
  texture.flipY=false;
  const {xyz,uv,indices}=info.mesh;
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute("position",new THREE.Float32BufferAttribute(xyz,3));
  geometry.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);
  const material=new THREE.MeshBasicMaterial({map:texture,side:THREE.DoubleSide,alphaTest:.45});
  const mesh=new THREE.Mesh(geometry,material);
  mesh.name=info.name;
  mesh.scale.setScalar(units);
  return mesh;
}

export function attachSword(model, info, texture) {
  const mesh=swordMesh(info,texture);
  model.group.add(mesh);
  return mesh;
}

// Rebuild from animation time, so reverse scrubbing and paused frames are
// independent of the frame rate. The first row is exactly on the current blade.
export function bladeTrail(info, socket) {
  let tags=info.mesh.tags;
  if (!tags.length && info.code.startsWith("JT")) {
    const tip=Math.min(...info.mesh.xyz.filter((_,i)=>i%3===2));
    const rgb={JT11:[255,164,67],JT12:[59,194,250],JT13:[140,78,255]}[info.code];
    tags=[{xyz:[0,0,tip],rgb},{xyz:[0,0,tip*.16],rgb:[110,237,255]}];
  }
  if (tags.length<2) return null;
  const points=tags.map(t=>new THREE.Vector3(...t.xyz).multiplyScalar(units));
  const rows=40, width=points.length;
  const position=new THREE.BufferAttribute(new Float32Array(rows*width*3),3).setUsage(THREE.DynamicDrawUsage);
  const color=new THREE.BufferAttribute(new Float32Array(rows*width*4),4);
  const indices=[];
  for (let i=0;i<rows;i++) {
    for (let j=0;j<width;j++) {
      const k=i*width+j;
      const [r,g,b]=tags[j].rgb;
      const c=new THREE.Color().setRGB(r/255,g/255,b/255,THREE.SRGBColorSpace);
      color.setXYZW(k,c.r,c.g,c.b,.84*(1-i/(rows-1))**1.5);
      if (i && j) indices.push(k-width-1,k-width,k,k,k-1,k-width-1);
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute("position",position);
  geometry.setAttribute("color",color);
  geometry.setIndex(indices);
  const mesh=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({
    vertexColors:true,side:THREE.DoubleSide,transparent:true,depthWrite:false,forceSinglePass:true
  }));
  mesh.frustumCulled=false;
  mesh.userData.trail=true;
  const pose=new THREE.Object3D(), p=new THREE.Vector3(), prev=new THREE.Vector3();
  function sample(tick, span) {
    mesh.visible=false;
    if (!span || !tick) return;
    let travel=0;
    for (let i=0;i<rows;i++) {
      socket.apply(pose,tick-Math.min(tick,span)*i/(rows-1));
      for (let j=0;j<width;j++) {
        const k=i*width+j;
        p.copy(points[j]).applyQuaternion(pose.quaternion).add(pose.position);
        if (i) travel+=p.distanceTo(prev.fromBufferAttribute(position,k-width));
        position.setXYZ(k,p.x,p.y,p.z);
      }
    }
    mesh.material.opacity=THREE.MathUtils.smoothstep(travel/(width*units),2,15);
    mesh.visible=mesh.material.opacity>0;
    position.needsUpdate=true;
  }
  return {mesh,sample};
}

// Frame the swept sword in the default three-quarter view. Include intermediate
// rotations so a fast swing between two keys doesn't exit the viewport.
export function swordView(model, camera, target, tick) {
  const {group,attachments,size}=model;
  const position=group.position.clone();
  if (model.teleport) group.position.copy(model.strikePosition);
  const back=new THREE.Vector3(-.85,.16,1).normalize();
  const right=new THREE.Vector3().crossVectors(camera.up,back).normalize();
  const up=new THREE.Vector3().crossVectors(back,right);
  const p=new THREE.Vector3(), box=new THREE.Box3();
  const slope=Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
  let distance=0;
  function consider() {
    const x=p.dot(right), y=p.dot(up), z=p.dot(back);
    box.expandByPoint(p.set(x,y,z));
    distance=Math.max(distance, z + 1.16*Math.max(Math.abs(x-target.x)/camera.aspect,Math.abs(y-target.y))/slope);
  }
  function sweep() {
    for (const x of [-.5,.5]) for (const y of [-.5,.5]) for (const z of [-.5,.5]) {
      p.set(x*size.x,y*size.y,z*size.z);
      consider();
      if (model.teleport) {
        p.set(x*size.x,y*size.y,z*size.z).add(model.homeOffset);
        consider();
      }
    }
    group.updateMatrixWorld();
    for (const {socket,weapon} of attachments) {
      const attr=weapon.geometry.attributes.position;
      for (let i=0;i<socket.times.length;i++) {
        const start=socket.times[i], end=socket.times[i+1] ?? start;
        for (const mix of [0,.5]) {
          socket.apply(weapon,start+(end-start)*mix);
          weapon.updateMatrixWorld();
          for (let j=0;j<attr.count;j++) {
            p.fromBufferAttribute(attr,j).applyMatrix4(weapon.matrixWorld);
            consider();
            if (model.teleport && (i===0 || i===socket.times.length-1)) {
              p.fromBufferAttribute(attr,j).applyMatrix4(weapon.matrixWorld).add(model.homeOffset);
              consider();
            }
          }
        }
      }
    }
  }
  sweep();
  box.getCenter(target);
  distance=0;
  sweep();
  target.copy(right.multiplyScalar(target.x).addScaledVector(up,target.y));
  camera.position.copy(target).addScaledVector(back,distance);
  group.position.copy(position);
  for (const {socket,weapon} of attachments) socket.apply(weapon,model.teleport?.(tick).time ?? tick);
}
