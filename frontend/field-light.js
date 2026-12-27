import * as T from "three";
import {graphics} from "./graphics.js";
import {pressure} from "./render-scale.js";

// Apply a bounded fill after the PAL3 baked surface, before final brightness.
// Actors get the same falloff through their shared material tint.
export const fillShader=`
uniform vec4 fillSource[4];
uniform vec3 fillColor[4];
uniform int fillCount;
vec3 localFill(vec3 point) {
  vec3 extra=vec3(0.);
  for(int i=0;i<4;i++) {
    if(i>=fillCount) break;
    vec3 d=(point-fillSource[i].xyz)/fillSource[i].w;
    float f=max(0.,1.-dot(d,d));
    extra+=fillColor[i]*(f*f);
  }
  return min(extra,vec3(.18));
}`;

export function fieldLight(info,lights,enabled) {
  const entries=new Set(),active=[];
  const uniforms={fillCount:{value:0},
    fillSource:{value:Array.from({length:4},()=>new T.Vector4())},
    fillColor:{value:Array.from({length:4},()=>new T.Color())}};
  let terrain;
  function bind(group) {
    terrain=group;
    if(entries.size) enable();
  }
  // A script may introduce the first light long after the POL was built.
  // Keep the compiled program for subsequent pulses on this map.
  function enable() {
    if(!terrain) return;
    for(const {material:mat} of terrain.children) {
      if(!mat.uniforms) continue;
      mat.defines.PAL_FILL=1;
      Object.assign(mat.uniforms,uniforms);
      mat.needsUpdate=true;
    }
    terrain=null;
  }
  const frustum=new T.Frustum(),matrix=new T.Matrix4();
  // One registration per source. A temporary effect releases its handle on
  // completion. No global light list can survive a scene switch.
  function add(root,offset,color,radius,power,{phase=0,rise=0,flameHeight=0}={}) {
    // The oil lamp in YN09A and both candles in BN06A also have LGT
    // records on their stems. Only the SCN flame should pulse there.
    if(flameHeight) for(const lamp of entries) {
      if(lamp.root) continue;
      const {x,y,z}=lamp.offset.clone().sub(root.position);
      if(Math.hypot(x-offset[0],z-offset[2])<8 && y>=-2 && y<=offset[1]+flameHeight+2)
        entries.delete(lamp);
    }
    const entry={root,offset:new T.Vector3(...offset),color:new T.Color(...color),
      bounds:new T.Sphere(new T.Vector3(),radius),phase,power,rise};
    entries.add(entry);
    return ()=>entries.delete(entry);
  }
  // Effect time is supplied by the owner. Do not flicker like an oil lamp.
  function pulse(root,offset,color,radius) {
    const entry={root,offset:offset.clone(),color:new T.Color(...color),rise:0,power:0,
      bounds:new T.Sphere(new T.Vector3(),radius),transient:true};
    return {
      set(power,position) {
        if(position) entry.offset.copy(position);
        entry.power=power;
        if(power>0) entries.add(entry);
      },
      release() {
        if(entries.delete(entry)) active.length=uniforms.fillCount.value=0;
      }
    };
  }
  if(info.night) for(const lamp of lights?.lamps??[]) {
    const {pos,rgb,end}=lamp;
    if(rgb[0]>rgb[2]*1.2 && rgb[1]>rgb[2] && end>0)
      add(null,pos,rgb.map(n=>n/Math.max(...rgb)),Math.min(125,end),.052,{phase:pos[0]});
  }
  function prepare(renderer,camera,t) {
    active.length=uniforms.fillCount.value=0;
    if(!entries.size || !enabled.value) return;
    const mode=graphics("lights");
    if(mode==="off") return;
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    for(const e of entries) {
      if(!e.power || e.root && !e.root.visible) continue;
      const p=e.bounds.center.copy(e.offset);
      if(e.root) e.root.localToWorld(p);
      p.y+=e.rise;
      if(!frustum.intersectsSphere(e.bounds)) continue;
      const distance=p.distanceToSquared(camera.position);
      if(distance>1200**2) continue;
      e.score=e.power*e.bounds.radius**2/(1+distance);
      active.push(e);
    }
    active.sort((a,b)=>b.score-a.score);
    const count=Math.min(active.length,mode==="light" || pressure(renderer)>=2?1:4);
    if(count) enable();
    uniforms.fillCount.value=count;
    for(let i=0;i<count;i++) {
      const {bounds,color,power,phase}=active[i],p=bounds.center;
      const pulse=active[i].transient?1:.92+.055*Math.sin(5*t+phase)+.025*Math.cos(11*t-phase);
      uniforms.fillSource.value[i].set(p.x,p.y,p.z,bounds.radius);
      uniforms.fillColor.value[i].copy(color).multiplyScalar(power*pulse);
    }
  }
  const delta=new T.Vector3(),extra=new T.Color(),flash=new T.Color();
  function illuminate({root,shade},height=30) {
    if(!uniforms.fillCount.value) return;
    extra.setRGB(0,0,0);flash.setRGB(0,0,0);
    for(let i=0;i<uniforms.fillCount.value;i++) {
      const p=uniforms.fillSource.value[i],c=uniforms.fillColor.value[i];
      delta.copy(root.position).sub(p);delta.y+=height;
      const w=Math.max(0,1-delta.lengthSq()/(p.w*p.w))**2;
      const fill=active[i].transient?flash:extra;
      fill.r+=c.r*w;fill.g+=c.g*w;fill.b+=c.b*w;
    }
    // Both MeshBasicMaterial and the HD shader multiply by this tint.
    // A neutral battle tint starts at 1, so a brief cold flash needs headroom.
    for(const k of ["r","g","b"]) {
      shade[k]+=Math.min(.18,extra[k])*(1-shade[k]);
      shade[k]*=1+Math.min(.32,flash[k]*1.6);
    }
  }
  return {bind,add,pulse,prepare,illuminate,get hasSources(){return entries.size>0;},get count(){return uniforms.fillCount.value;},
    dispose(){terrain=null;entries.clear();active.length=uniforms.fillCount.value=0;}};
}
