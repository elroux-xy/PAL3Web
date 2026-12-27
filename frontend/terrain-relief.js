// Only the visual pass may use the extra vertices. Keep even duplicated POL
// edges at UV charts, lightmap islands, material boundaries and open borders.
import * as T from "three";
import {unpack} from "./pol.js";
import {ground,TILE} from "./navigation.js";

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

// Use numeric position buckets to veto coincident edges, including edges on
// other materials. A bucket collision can only veto a split: the actual pair
// must still use the same two indices in reverse in a single POL group.
function interior(main,candidates) {
  const pairs=new Map(),edges=new Map();
  if(main.children.reduce((n,m)=>n+m.geometry.index.count,0)>300000) return pairs;
  for(const mesh of [...candidates.keys(),...main.children.filter(m=>!candidates.has(m))]) {
    const selected=candidates.has(mesh);
    const {index,attributes:{position:p}}=mesh.geometry;
    if(!p || !index || index.count%3) return new Map();
    const ids=new Uint32Array(p.count);
    for(let i=0;i<p.count;i++) {
      const x=Math.round(p.getX(i)*64),y=Math.round(p.getY(i)*64),z=Math.round(p.getZ(i)*64);
      ids[i]=(Math.imul(x,73856093)^Math.imul(y,19349663)^Math.imul(z,83492791))&0x3ffffff;
    }
    const triangles=index.array;
    for(let i=0;i<triangles.length;i+=3) for(let j=0;j<3;j++) {
      const a=triangles[i+j],b=triangles[i+(j+1)%3],c=triangles[i+(j+2)%3];
      const x=ids[a],y=ids[b];
      const key=Math.min(x,y)*0x4000000+Math.max(x,y);
      const edge=edges.get(key);
      if(edge===undefined) {
        if(selected && x!==y) edges.set(key,{mesh,i,a,b,c});
      } else if(edge) {
        if(!edge.mate && mesh===edge.mesh && a===edge.b && b===edge.a && edge.i!==i) {
          edge.mate={i,c};
          if(!pairs.has(mesh)) pairs.set(mesh,[]);
          pairs.get(mesh).push(edge);
        } else {
          edge.seam=true;
          edges.set(key,null);
        }
      }
    }
  }
  return pairs;
}

// Use the unmodified resource layers. A restored save, drained channel or
// moving platform may have rewritten the live NAV before the first draw.
function protection({layers,exits=[],mechanisms={}}) {
  const floors=layers.map(({x,z,w,h,heights})=>({x,z,w,h,heights:unpack(heights,Float32Array)}));
  const zones=[];
  for(const {level,rect} of [...exits,...(mechanisms.jumpAreas??[])]) {
    const layer=floors[level];
    if(!layer || !rect) continue;
    const [a,b,c,d]=rect;
    zones.push([layer.x+(a-2)*TILE,layer.z+(b-2)*TILE,layer.x+(c+3)*TILE,layer.z+(d+3)*TILE]);
  }
  for(const obj of mechanisms.objects??[]) {
    for(const [x,,z] of [obj.pos,...obj.path]) zones.push([x-36,z-36,x+36,z+36]);
  }
  return (start,axis,length)=>{
    // Check the whole crease, including ends and the adjacent row of
    // tiles, so a long edge cannot cross a doorway between two samples.
    const n=Math.ceil(length/TILE);
    for(let i=0;i<=n;i++) {
      const t=i*length/n,x=start.x+axis.x*t,y=start.y+axis.y*t,z=start.z+axis.z*t;
      for(const zone of zones)
        if(x>=zone[0] && z>=zone[1] && x<=zone[2] && z<=zone[3]) return true;
      for(const floor of floors) for(let u=-1;u<=1;u++) for(let v=-1;v<=1;v++) {
        const h=ground(floor,x+u*TILE,z+v*TILE);
        if(h!==null && y-h>=-40 && y-h<=64) return true;
      }
    }
    return false;
  };
}

function refine(main,candidates,high,layout) {
  const output=[],v=new T.Vector3(),u=v.clone(),edge=v.clone(),left=v.clone(),right=v.clone();
  if(!layout.layers.length) return {output,bytes:0,count:0};
  const pairs=interior(main,candidates),protectedEdge=protection(layout);
  let remaining=high?960:320,size=0,count=0,buildings=0;
  for(const [mesh,kind] of candidates) {
    const building=kind==="building";
    const minLength=(high?26:56)+(building?12:0);
    const maxOffset=building?(high?1.25:.7):(high?3.2:1.8);
    const {attributes,index}=mesh.geometry,p=attributes.position;
    const splits=new Map(),extra=[];
    for(const e of pairs.get(mesh)??[]) {
      if(!remaining) break;
      if(e.seam || splits.has(e.i) || splits.has(e.mate.i)) continue;
      const {a,b,c,mate}=e;
      u.fromBufferAttribute(p,a);
      edge.fromBufferAttribute(p,b).sub(u);
      const length=edge.length();
      if(length<minLength || length>310) continue;
      edge.normalize();
      left.fromBufferAttribute(p,c).sub(u).cross(edge);
      right.fromBufferAttribute(p,mate.c).sub(u).cross(edge).negate();
      const height=Math.min(left.length(),right.length());
      if(height<10 || height<length*.12) continue;
      left.normalize();right.normalize();
      const cos=left.dot(right);
      if(cos<(building ? .76 : .55) || cos>.998 || Math.max(Math.abs(left.y),Math.abs(right.y))>.8) continue;
      if(protectedEdge(u,edge,length)) continue;
      // Round the fold towards the intersection of the two tangent planes.
      // Bound lateral travel by both triangle altitudes. Never raise a foot.
      const normal=left.add(right).normalize();
      const sign=-Math.sign(v.fromBufferAttribute(p,c).sub(u).dot(normal));
      const move=sign*Math.min(maxOffset,Math.min(height,length)*.085*Math.sqrt(1-cos));
      normal.y=0;
      if(!Number.isFinite(move) || !move) continue;
      const mid=p.count+extra.length;
      extra.push({a,b,delta:normal.clone().multiplyScalar(move)});
      splits.set(e.i,[a,b,c,mid]);
      splits.set(mate.i,[b,a,mate.c,mid]);
      remaining--;
    }
    if(!extra.length) continue;
    const extraBytes=Object.values(attributes).reduce((n,a)=>n+(p.count+extra.length)*a.itemSize*a.array.BYTES_PER_ELEMENT,0)
      +(index.count+splits.size*3)*4;
    if(size+extraBytes>limit) {
      remaining+=extra.length;
      continue;
    }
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
    if(building) buildings+=extra.length;
  }
  return {output,bytes:size,count,buildings};
}

export function terrainRelief(main,candidates,revision,quality,layout) {
  const key="fold2/"+revision+"/"+quality;
  const hit=cache.has(key);
  const entry=cache.get(key)??refine(main,candidates,quality==="enhanced",layout);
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
    return {dispose,hit,edges:entry.count,buildings:entry.buildings,bytes:entry.bytes};
  } catch(error) {
    dispose();
    throw error;
  }
}
