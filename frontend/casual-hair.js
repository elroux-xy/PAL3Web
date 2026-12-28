// Outfits inherit their HD head triangles from C01.
// Rebuild only the moving locks from the current MV3, using the same two
// Loop passes as the HD viewer. The GLB keeps UV seams and face order.
import {MathUtils,Vector3} from "three";
import {subdividedMesh} from "./hd-loop.js";

// Reconstruct a moving patch from the source landmarks and the matching
// C01 triangle order. Each source face has 16 children after two Loop passes.
export function hairPatch(geometry,source,headFaces,patchFaces,prepare) {
  const index=geometry.index.array,indices=[],targets=[],ids=[...new Set(source.values())];
  const weld=Uint16Array.from(source.values(),id=>ids.indexOf(id)),corners=[...source.keys()];
  // After two splits each original triangle has 16 children. Its original
  // corners are the first vertices of children 0, 4 and 8.
  for(let i=0;i<headFaces*3;i+=48) {
    const face=[index[i],index[i+12],index[i+24]];
    if(!face.every(id=>source.has(id))) continue;
    indices.push(...face.map(id=>corners.indexOf(id)));
    targets.push(...index.subarray(i,i+48));
  }
  const uv=corners.flatMap(i=>[geometry.attributes.uv.getX(i),geometry.attributes.uv.getY(i)]);
  const patch=subdividedMesh({attributes:{uv:{array:uv}},index:{array:indices}},weld,2,null,prepare);
  const {position,normal}=patch.geometry.attributes,refs=patch.geometry.index.array;
  if(refs.length!==patchFaces*48 || refs.length!==targets.length) throw Error("常服发梢网格不匹配");
  const input=new Float32Array(3*corners.length);
  return {weld,ids,patch,position,normal,refs,targets,input};
}

const locks=new Map();
function bind(geometry,red) {
  // Corners of the hanging locks, centre fringe and two side tufts.
  // Entries are C01 GLB vertex -> original 475-point MV3 landmark.
  const fringe=red?259:258;
  const source=new Map([
    [77,316],[78,287],[79,317],[80,306],[81,315],[82,287],[83,265],
    [84,318],[85,306],[86,316],[87,319],[88,307],[91,317],
    [215,393],[216,364],[217,392],[218,383],[219,265],[220,315],
    [221,392],[222,383],[223,394],[224,395],[225,384],[red?228:227,393],
    [43,296],[44,336],[132,271],[133,338],[134,337],[135,339],[136,340],[139,341],
    [185,412],[186,373],[fringe,413],[fringe+1,414],[fringe+3,415]
  ]);
  const {weld,ids,patch,position,normal,refs,targets,input}=hairPatch(geometry,source,4672,24);
  // Keep the seam with the rigid scalp fixed. Subdivide a mask once so
  // duplicate points on different texture islands have identical motion.
  const moving=new Set([315,316,317,318,319,392,393,394,395,337,338,339,340,341,413,414,415]);
  weld.forEach((id,i)=>{input[3*i]=Number(moving.has(ids[id]));});
  patch.sample(input);
  const weights=new Map();
  targets.forEach((target,i)=>{
    const mix=MathUtils.smoothstep(position.getX(refs[i]),.17,.64);
    if(mix) weights.set(target,{src:refs[i],mix});
  });
  const p=new Vector3(),n=new Vector3(),tip=new Vector3();
  return (at,xyz,normals,rest,root,body,face,run)=>{
    // Clearance at the nape follows the head even when looking down.
    const ease=new Vector3(0,32,-32).applyQuaternion(face);
    const inverse=body.clone().invert(),local=new Vector3();
    const controls=ids.map(id=>at(id));
    weld.forEach((id,i)=>controls[id].toArray(input,3*i));
    patch.sample(input);
    for(const [target,{src,mix}] of weights) {
      const i=target*3;
      tip.fromBufferAttribute(position,src);
      // The thicker collar sits higher than the original neckline.
      const ends=MathUtils.smoothstep(1250-rest[i+1],0,150);
      p.fromArray(xyz,i);
      if(ends && run) {
        // Keep the full back sheet moving. Only the short front edges
        // ride up over the shoulder caps. Let the rest trail behind them.
        local.copy(tip).sub(root).applyQuaternion(inverse);
        const edge=MathUtils.smoothstep(Math.abs(local.x),62,135);
        const front=MathUtils.smoothstep(rest[i+2],-55,12);
        const near=MathUtils.smoothstep(363-local.y,0,82);
        local.y+=front*near*Math.max(0,332-local.y);
        const sleeve=MathUtils.smoothstep(Math.abs(local.x),108,146);
        const collar=Math.max(0,local.z+100+edge*14);
        local.z-=near*(1-front)*(edge*22+sleeve*23+.52*collar);
        tip.copy(local).applyQuaternion(body).add(root);
      } else if(ends) {
        // Let the nape slide over the back of the collar. If the
        // shoulders rise, push the hair behind them instead of up.
        tip.addScaledVector(ease,ends);
        local.copy(tip).sub(root).applyQuaternion(inverse);
        const edge=MathUtils.smoothstep(Math.abs(local.x),63,125);
        const near=MathUtils.smoothstep(332-local.y,0,70);
        const depth=132-edge*18;
        const side=MathUtils.smoothstep(Math.abs(rest[i]),30,75);
        local.z-=near*side*Math.max(0,local.z+depth);
        tip.copy(local).applyQuaternion(body).add(root);
      }
      p.lerp(tip,mix).toArray(xyz,i);
      n.fromArray(normals,i).lerp(tip.fromBufferAttribute(normal,src),mix).normalize().toArray(normals,i);
    }
  };
}

export function hairMotion(geometry,red) {
  if(!locks.has(red)) locks.set(red,bind(geometry,red));
  return locks.get(red);
}
