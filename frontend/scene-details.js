import {pressure} from "./render-scale.js";
import {graphicsProfile} from "./graphics.js";
import * as T from "three";

export function detailInstances(geometry,material,count) {
  const mesh=new T.InstancedMesh(geometry,material,count);
  mesh.raycast=()=>{};
  return mesh;
}

// Use a rank derived from position so both render passes see the same subset.
// LOD distances are Unity units, positions are native GameBox units.
function cutoff([x,,z],bands) {
  let rank=Math.imul(Math.round(-x*12.8),0x9e3779b9)^Math.imul(Math.round(z*12.8),0x85ebca6b);
  rank=Math.imul(rank^(rank>>>16),0x7feb352d);
  rank=(rank^(rank>>>15))&255;
  const band=bands.find(({keep})=>rank<Math.round((1-keep)*256));
  return band ? (20*band.end)**2 : Infinity;
}

export function sceneDetails(scene,rules) {
  if(!rules.length) return;
  const batches=new Map(),group=new T.Group();
  group.name="sceneDetails";
  let remaining=1024,triangles=250000;
  for(const {instances,lod} of rules) for(const item of instances) {
    if(!remaining) break;
    const source=scene.children.find(n=>n.userData.objectId===item.objectId && n.userData.general &&
      n.userData.key.endsWith(".pol") && !n.userData.door && n.visible);
    if(!source || !source.children.length || source.children.some(m=>!m.isMesh || !m.material.uniforms?.base ||
        m.material.transparent || m.material.uniforms.waterMode)) continue;
    const cost=source.children.reduce((sum,m)=>sum+m.geometry.index.count/3,0);
    if(cost>triangles) continue;
    triangles-=cost;
    remaining--;
    if(!batches.has(source)) batches.set(source,{meshes:[],points:[]});
    const position=new T.Vector3(...item.pos),scale=new T.Vector3().setScalar(item.scale??1);
    const angle=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),T.MathUtils.degToRad(item.yaw??0));
    batches.get(source).points.push({position,limit:cutoff(item.pos,lod),
      matrix:new T.Matrix4().compose(position,angle,scale)});
  }
  for(const [source,{meshes,points}] of batches) for(const part of source.children) {
    const mesh=detailInstances(part.geometry,part.material,points.length);
    meshes.push(mesh);
    group.add(mesh);
  }
  scene.add(group);
  function prepare(camera,renderer) {
    const state=graphicsProfile();
    group.visible=state.enabled && state.preset!=="original";
    if(!group.visible) return;
    const far=pressure(renderer)>=2?640**2:Infinity;
    for(const [source,{meshes,points}] of batches) {
      const changed=points.reduce((dirty,p)=>{
        const visible=source.visible && p.position.distanceToSquared(camera.position)<Math.min(far,p.limit);
        const changed=visible!==p.visible;
        p.visible=visible;
        return dirty || changed;
      },false);
      if(!changed) continue;
      for(const mesh of meshes) {
        mesh.count=0;
        for(const p of points) if(p.visible) mesh.setMatrixAt(mesh.count++,p.matrix);
        mesh.visible=mesh.count>0;
        mesh.instanceMatrix.needsUpdate=true;
        mesh.boundingSphere=null;
      }
    }
  }
  function dispose() {
    group.removeFromParent();
    group.children.forEach(mesh=>mesh.dispose());
    batches.clear();
  }
  return {prepare,dispose};
}
