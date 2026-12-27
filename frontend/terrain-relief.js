// Only the visual pass may use the extra vertices. Keep even duplicated POL
// edges at UV charts, lightmap islands, material boundaries and open borders.
import * as T from "three";
import {ground} from "./navigation.js";

const cache=new Map(),limit=2*1024*1024;
let bytes=0;
function remember(key,entry) {
  if(entry.bytes>limit) return;
  while(bytes+entry.bytes>limit) {
    const oldest=cache.keys().next().value;
    bytes-=cache.get(oldest).bytes;
    cache.delete(oldest);
  }
  bytes+=entry.bytes;
  cache.set(key,entry);
}

// Count coincident edges across the whole model. A seam can have distinct
// indices at identical positions. Only *indexed* neighbours may actually bend.
function interior(main,candidates) {
  const vertices=new Map(),edges=new Map(),pairs=[];
  const eligible=new Set(candidates);
  // Index only candidate vertices. The rest can invalidate a seam, never
  // introduce one. Skip unusually large or unfamiliar replacements.
  if(main.children.reduce((n,m)=>n+m.geometry.index.count,0)>300000) return [];
  for(const mesh of [...candidates,...main.children.filter(m=>!eligible.has(m))]) {
    const selected=eligible.has(mesh);
    const {index,attributes:{position:p}}=mesh.geometry;
    if(!p || !index || index.count%3) return [];
    const ids=[];
    for(let i=0;i<p.count;i++) {
      const k=[p.getX(i),p.getY(i),p.getZ(i)].join(",");
      if(selected && !vertices.has(k)) vertices.set(k,vertices.size);
      ids.push(vertices.get(k));
    }
    for(let i=0;i<index.count;i+=3) for(let j=0;j<3;j++) {
      const a=index.getX(i+j),b=index.getX(i+(j+1)%3),c=index.getX(i+(j+2)%3);
      const x=ids[a],y=ids[b];
      if(x===undefined || y===undefined) continue;
      const key=Math.min(x,y)*4294967296+Math.max(x,y);
      const edge=edges.get(key);
      if(edge===undefined) {if(selected) edges.set(key,{mesh,i,a,b,c});}
      else if(edge) {
        if(!edge.mate && mesh===edge.mesh && a===edge.b && b===edge.a && edge.i!==i) {
          edge.mate={i,c};
          pairs.push(edge);
        } else {
          edge.seam=true;
          edges.set(key,null);
        }
      }
    }
  }
  return pairs.filter(e=>!e.seam);
}

function refine(main,candidates,high,layers) {
  const output=[],v=new T.Vector3(),u=v.clone(),edge=v.clone(),left=v.clone(),right=v.clone();
  const pairs=interior(main,candidates);
  let remaining=high?960:320,size=0,count=0;
  for(const mesh of candidates) {
    const {attributes,index}=mesh.geometry,p=attributes.position;
    const splits=new Map(),extra=[];
    for(const e of pairs) {
      if(!remaining) break;
      if(e.mesh!==mesh || splits.has(e.i) || splits.has(e.mate.i)) continue;
      const {a,b,c,mate}=e;
      u.fromBufferAttribute(p,a);
      edge.fromBufferAttribute(p,b).sub(u);
      const length=edge.length();
      if(length<(high?26:56) || length>310) continue;
      edge.normalize();
      left.fromBufferAttribute(p,c).sub(u).cross(edge);
      right.fromBufferAttribute(p,mate.c).sub(u).cross(edge).negate();
      const height=Math.min(left.length(),right.length());
      if(height<10 || height<length*.12) continue;
      left.normalize();right.normalize();
      const cos=left.dot(right);
      if(cos<.55 || cos>.998 || Math.max(Math.abs(left.y),Math.abs(right.y))>.8) continue;
      // Exclude folds near NAV landings even on steep sloped banks.
      v.copy(u).addScaledVector(edge,.5*length);
      if(layers.some(layer=>{
        const h=ground(layer,v.x,v.z);
        return h!==null && Math.abs(h-v.y)<40;
      })) continue;
      // Round the fold towards the intersection of the two tangent planes.
      // Bound lateral travel by both triangle altitudes. Never raise a foot.
      const normal=left.add(right).normalize();
      const sign=-Math.sign(v.fromBufferAttribute(p,c).sub(u).dot(normal));
      const move=sign*Math.min(high?3.2:1.8,Math.min(height,length)*.085*Math.sqrt(1-cos));
      normal.y=0;
      if(!Number.isFinite(move) || !move) continue;
      const mid=p.count+extra.length;
      extra.push({a,b,delta:normal.clone().multiplyScalar(move)});
      splits.set(e.i,[a,b,c,mid]);
      splits.set(mate.i,[b,a,mate.c,mid]);
      remaining--;
    }
    if(!extra.length) continue;
    const attrs={};
    for(const [name,attr] of Object.entries(attributes)) {
      const n=attr.itemSize,arr=new attr.array.constructor((p.count+extra.length)*n);
      arr.set(attr.array);
      let j=attr.array.length;
      for(const {a,b,delta} of extra) for(let k=0;k<n;k++) {
        const mean=(arr[a*n+k]+arr[b*n+k])*.5;
        arr[j++]=name==="position"?mean+delta.getComponent(k):mean;
      }
      attrs[name]=arr;
      size+=arr.byteLength;
    }
    const indices=new Uint32Array(index.count+splits.size*3);
    let offset=0;
    for(let i=0;i<index.count;i+=3) {
      const split=splits.get(i);
      if(split) {
        const [a,b,c,m]=split;
        indices.set([a,m,c,m,b,c],offset);
        offset+=6;
      } else for(let k=0;k<3;k++) indices[offset++]=index.getX(i+k);
    }
    output.push({slot:main.children.indexOf(mesh),attrs,indices});
    size+=indices.byteLength;
    count+=extra.length;
  }
  return {output,bytes:size,count};
}

export function terrainRelief(main,candidates,revision,quality,layers) {
  const key="fold1/"+revision+"/"+quality;
  const hit=cache.has(key);
  const entry=cache.get(key)??refine(main,candidates,quality==="enhanced",layers);
  if(entry.bytes>limit || !entry.count) return;
  if(!hit && revision.startsWith("/r/")) remember(key,entry);
  const active=[];
  function dispose() {
    for(const {source,mesh} of active) {
      source.material.dispose();
      source.material=mesh.material;
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
    active.length=0;
  }
  try {
    for(const {slot,attrs,indices} of entry.output) {
      const source=main.children[slot],g=new T.BufferGeometry();
      for(const [name,array] of Object.entries(attrs)) {
        const {itemSize,normalized}=source.geometry.attributes[name];
        g.setAttribute(name,new T.BufferAttribute(array,itemSize,normalized));
      }
      g.setIndex(new T.BufferAttribute(indices,1));
      const mesh=new T.Mesh(g,source.material);
      mesh.raycast=()=>{};
      // A hidden material skips the draw but leaves Three's original raycast
      // (including side and face indices) and all obstacle visibility intact.
      source.material=new T.MeshBasicMaterial({visible:false,side:mesh.material.side});
      source.add(mesh);
      active.push({source,mesh});
    }
    return {dispose,hit,edges:entry.count,bytes:entry.bytes};
  } catch(error) {
    dispose();
    throw error;
  }
}
