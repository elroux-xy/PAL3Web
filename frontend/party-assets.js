import * as T from "three";
import {keyAt} from "./motion.js";
import {characterURL} from "./resources.js";

// Only the PAL3 idle export format is supported. No external glTF URIs,
// script extensions, remote buffers or arbitrary scene hierarchies.
export async function idleAsset(role,signal,url=characterURL(role)) {
  const response=await fetch(url,{signal});
  if(!response.ok) throw Error("待机模型不可用");
  const data=await response.arrayBuffer(),header=new DataView(data);
  const length=header.getUint32(12,true),start=28+length;
  const doc=JSON.parse(new TextDecoder().decode(new Uint8Array(data,20,length)));
  const body=doc.meshes[0].primitives[0],track=doc.animations[0].samplers[0];
  function read(id,width,Type=Float32Array) {
    const attr=doc.accessors[id],view=doc.bufferViews[attr.bufferView];
    if(attr.componentType!==(Type===Float32Array?5126:5123) ||
       attr.count*width*Type.BYTES_PER_ELEMENT!==view.byteLength) throw Error("待机模型格式不匹配");
    return new Type(data,start+view.byteOffset,attr.count*width);
  }
  const ticks=read(track.input,1);
  const poses=[body.attributes,...body.targets].map(a=>({p:read(a.POSITION,3),n:read(a.NORMAL,3)}));
  const base=poses[0],indices=read(body.indices,1,Uint16Array);
  if(ticks.length!==poses.length || poses.some(a=>a.p.length!==base.p.length || a.n.length!==base.p.length))
    throw Error("待机帧数量不匹配");
  const geometry=new T.BufferGeometry();
  const position=new T.BufferAttribute(new Float32Array(base.p.length),3);
  const normal=new T.BufferAttribute(new Float32Array(base.n.length),3);
  const uv=read(body.attributes.TEXCOORD_0,2).map((x,i)=>i%2?1-x:x);
  geometry.setIndex(new T.BufferAttribute(indices,1));
  geometry.setAttribute("uv",new T.BufferAttribute(uv,2));
  geometry.setAttribute("position",position);
  geometry.setAttribute("normal",normal);
  geometry.userData.packedRole=role;
  // Actors may share the read-only GLB tracks, but never the output buffers.
  function sample(seconds,target=geometry) {
    const {position,normal}=target.attributes;
    const a=keyAt(ticks,seconds),b=Math.min(ticks.length-1,a+1);
    const mix=a===b?0:(seconds-ticks[a])/(ticks[b]-ticks[a]);
    // Each nonzero key stores a delta from the rest mesh in metres.
    for(let i=0;i<base.p.length;i++) {
      position.array[i]=(base.p[i]+(a?poses[a].p[i]*(1-mix):0)+poses[b].p[i]*mix)*(4000/1.58);
      normal.array[i]=base.n[i]+(a?poses[a].n[i]*(1-mix):0)+poses[b].n[i]*mix;
    }
    position.needsUpdate=normal.needsUpdate=true;
  }
  // Optional outfits are self-contained. Decode the maps from this exact
  // buffer, without modifying the shared textures used by the party.
  async function embeddedMap(index) {
    const view=doc.bufferViews[doc.images[index].bufferView];
    const png=new Uint8Array(data,start+view.byteOffset,view.byteLength);
    const image=new Image();
    const src=URL.createObjectURL(new Blob([png],{type:"image/png"}));
    try {
      image.src=src;
      await image.decode();
      const canvas=document.createElement("canvas");
      canvas.width=image.naturalWidth;
      canvas.height=image.naturalHeight;
      canvas.getContext("2d").drawImage(image,0,0);
      return canvas;
    } finally {
      URL.revokeObjectURL(src);
    }
  }
  return {geometry,sample,embeddedMap};
}
