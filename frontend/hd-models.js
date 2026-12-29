import {characterURL} from "/resources.js";
import {idleAsset} from "/party-assets.js";
import {atlasMap} from "./hd-maps.js";
import {subdividedMesh} from "./hd-loop.js";
import {forehead,prepareLongkui} from "./hd-seams.js";
import {studio} from "./hd-light.js";

const names={101:"景天",102:"徐长卿",104:"雪见",105:"蓝葵",106:"红葵",107:"紫萱"};

// Side edges and centre seams of the two neck rings, in 256px atlas units.
// Gloves and collars reuse the same panels, so don't mask whole rectangles.
const neck={
  101:[[4.25,134],[5.64,133.87],[4.66,143],[6.38,143.61],
       [14.98,133.31],[205.14,255.18],[15.08,142.04],[20.81,139.71]],
  102:[[120.48,238.56],[137.38,238.52],[120.57,243.46],[135.81,244.16],
       [127.83,236.86],[128.21,238.57],[129.72,249.36],[128.23,244.58]],
  104:[[23.25,1],[53.26,1.18],[21.95,4.73],[53.96,4.92],
       [36.71,1.79],[108.7,.99],[38.11,5.85],[108.92,3.02]],
  107:[[24.69,.37],[43.05,.84],[21.41,8.8],[45.29,7.4],
       [32.41,.78],[130.03,1.29],[33.34,11.07],[128.67,5.63]]
};
const crown=[[218.09,57.42],[217.96,41.28],[230.57,52.95],[228.48,63.5],
             [206.85,73.94],[217.9,48.66],[218.57,76.64],[230.71,66.72]];
const near=(anchors,u,v)=>anchors.some(([x,y])=>Math.abs(u-x)<.03 && Math.abs(v-y)<.03);

function prepareHead(role){
  if(!neck[role]) return;
  return ({inputs,points,uv,triangles})=>{
    const weights=new Array(inputs.length).fill(1);
    const ends=new Set(),browSeams=new Map();
    points.forEach((p,i)=>{
      const u=256*uv[2*i],v=256*(1-uv[2*i+1]);
      if(near(neck[role],u,v)) weights[p]=role==="104" ? .18 : .14;
      if(role==="104"){
        if(near(crown,u,v)) weights[p]=.065;
        // Xuejian's brow crosses a split between forehead and eyelid.
        // Bring both copies to the eyelid's UV before subdividing.
        if(u>180 && u<228 && v>179 && v<208){
          if(!browSeams.has(p)) browSeams.set(p,[]);
          browSeams.get(p).push(i);
        }
        if(u>201 && u<232 && v>32 && v<96)
          weights[p]=Math.min(weights[p],v>90?.05:.55);
      }else if(role==="107" && Math.abs(u-242.3)<.4 && Math.abs(v-2)<.5){
        // Only one corner of each triangular end cap has this UV.
        ends.add(p);
      }
    });
    for(const copies of browSeams.values()){
      weights[points[copies[0]]]=1;
      const lower=copies.reduce((a,b)=>uv[2*a+1]<uv[2*b+1]?a:b);
      for(const i of copies){
        uv[2*i]=uv[2*lower];uv[2*i+1]=uv[2*lower+1];
      }
    }
    if(role==="107"){
      // Trace three rings towards the ears. The crown shares the same
      // hair texture but does not belong to either hanging lock.
      for(const factor of [.06,.13,.3]){
        const ring=new Set();
        for(let i=0;i<triangles.length;i+=3){
          const a=points[triangles[i]],b=points[triangles[i+1]],c=points[triangles[i+2]];
          if(ends.has(a)||ends.has(b)||ends.has(c)) ring.add(a).add(b).add(c);
        }
        for(const p of ring){
          weights[p]=Math.min(weights[p],factor);
          ends.add(p);
        }
      }
    }
    return weights;
  };
}

// Each action keeps its low-poly input. A wardrobe belongs to one actor,
// including when the same action contains two characters and a prop.
export function outfit(mesh,clip,index,owner,filename,wardrobe,{idle}={}){
  const {material,geometry,name}=mesh,position=geometry.attributes.position;
  const file=filename?.toLowerCase().split(/[\\/]/).pop();
  const role=/^(101|102|104|105|106|107)a?\.tga$/.exec(file)?.[1] ??
    (file==="b.tga" || file==="l.tga"?owner:null);
  if(!names[owner] || !names[role] || !material.map) return null;
  if(!characterURL(role)) return null;
  let net,surface,packed,request;
  function update(enabled,seconds=0){
    if(enabled && !net){
      const weld=clip.weldMap(index);
      const key=[role,index,weld.join(),geometry.index.array.join(),geometry.attributes.uv.array.join()].join("/");
      if(!wardrobe.has(key)){
        const longkui=role==="105" || role==="106";
        const adjust=longkui?forehead(geometry,weld):null;
        const prepare=longkui?prepareLongkui:prepareHead(role);
        wardrobe.set(key,subdividedMesh(geometry,weld,2,adjust,prepare));
      }
      net=wardrobe.get(key);
      surface=studio(role).material;
      // The actor owns one tint across original and HD action meshes.
      surface.color=surface.uniforms.shade.value=material.color;
      surface.userData.party=role;
      surface.uniforms.atlas.value=atlasMap(role,file,material.map);
    }
    if(enabled && idle && !request){
      request=new AbortController();
      idleAsset(role,request.signal).then(asset=>{
        if(request.signal.aborted) {asset.geometry.dispose();return;}
        packed=asset;
        idle();
      }).catch(()=>{}); // The original clip drives the live HD mesh on fallback.
    }
    const next=enabled?surface:material;
    if(mesh.material!==next){
      // Carry a scripted fade across a quality switch, never the wrap's
      // per-texel blending mode onto the original opaque body.
      next.transparent=mesh.material.defines?.OUTFIT_ALPHA ? mesh.material.opacity<1 : mesh.material.transparent;
      next.opacity=mesh.material.opacity;
      next.wireframe=mesh.material.wireframe;
      mesh.material=next;
      mesh.name=enabled?names[role]+" · 高精度":name;
    }
    mesh.geometry=enabled?(packed?.geometry??net.geometry):geometry;
    if(enabled) {
      if(packed) packed.sample(seconds);
      else net.sample(position.array);
    }
  }
  // The viewer owns one clip and its textures at a time. Restore the
  // original mesh before the viewer's generic release pass.
  function dispose(){
    if(!surface) return;
    request?.abort();
    packed?.geometry.dispose();
    update(false);
    surface.dispose();
    net.geometry.dispose();
  }
  return {position,update,dispose};
}
