import * as THREE from "three";

const gaits=new WeakMap();
const clamp=THREE.MathUtils.clamp;
const median=a=>{
  a.sort((x,y)=>x-y);
  return (a[a.length>>1]+a[(a.length-1)>>1])/2;
};

// MV3 has no foot events. Search each mesh for two low, similarly swinging
// vertex clusters, then measure the first flat plant, not the trailing toe.
// Values here use PAL3 coordinates (63.5 packed units per scene unit).
function plant(track,frames,side) {
  const {values,stride,ticks}=track;
  const feet=[];
  for(let j=2;j<stride;j+=4) {
    let low=Infinity,min=Infinity,max=-Infinity,x=0,total=0;
    for(const t of frames) {
      const i=t*stride+j,z=values[i+2];
      x+=values[i];total+=z;
      low=Math.min(low,values[i+1]);
      min=Math.min(min,z);max=Math.max(max,z);
    }
    if(low<3*63.5 && side*x>.5*63.5*frames.length && max-min>7.2*63.5)
      feet.push({j,mean:total/frames.length});
  }
  if(feet.length<3) return;
  const swing=(v,t)=>(values[t*stride+v.j+2]-v.mean)/63.5;
  const ref=frames.map(t=>median(feet.map(v=>swing(v,t))));
  if(Math.max(...ref)-Math.min(...ref)<8) return;
  const group=feet.filter(v=>frames.reduce((e,t)=>e+(swing(v,t)-ref[t])**2,0)<26*frames.length);
  if(group.length<3) return;
  const axis=(t,k)=>group.map(v=>values[t*stride+v.j+k]/63.5);
  const forward=frames.map(t=>median(axis(t,2)));
  const reach=(Math.max(...forward)-Math.min(...forward))*.12;
  const score=frames.map((t,i)=>{
    const z=forward[i],rise=forward[(i+1)%frames.length]-z;
    return median(axis(t,1).map(Math.abs))+.45*Math.max(0,rise)-.13*z+.4*Math.max(0,reach-z);
  });
  const t=score.indexOf(Math.min(...score));
  if(median(axis(t,1).map(Math.abs))>5.2) return;
  const xs=axis(t,0),zs=axis(t,2);
  const mid=a=>(Math.max(...a)+Math.min(...a))/2;
  const x=mid(xs),z=mid(zs);
  if(side*x<=.3 || side*x>=13.8 || z<=-6 || z>=34) return;
  const width=Math.max(...xs)-Math.min(...xs),length=Math.max(...zs)-Math.min(...zs);
  let cross=0,diff=0;
  for(let i=0;i<xs.length;i++) {
    const dx=xs[i]-x,dz=zs[i]-z;
    cross+=2*dx*dz;diff+=dz*dz-dx*dx;
  }
  const angle=Math.atan2(cross,diff)/2;
  return {tick:ticks[t],side,x,z,width:clamp(width,3.6,7.8),length:clamp(length,8.4,17.4),
    angle:Math.abs(angle)>.38 || length<1.3*width?side*.07:angle};
}

export function footfalls(clip) {
  if(!gaits.has(clip)) {
    let pair=[];
    for(const track of clip.tracks) {
      if(track.ticks.length<4) continue;
      const frames=track.ticks.map((_,i)=>i);
      if(track.ticks.at(-1)>=clip.duration-2) frames.pop();
      const a=plant(track,frames,-1),b=plant(track,frames,1);
      if(!a || !b) continue;
      const gap=Math.abs(a.tick-b.tick)/clip.duration;
      if(gap>.27 && gap<.73) {pair=[a,b];break;}
    }
    gaits.set(clip,pair);
  }
  return gaits.get(clip);
}

const size=256,span=320,scale=size/span,life=9;
export function snowTracks() {
  const pixels=new Uint8Array(size*size*4);
  const texture=new THREE.DataTexture(pixels,size,size);
  texture.minFilter=texture.magFilter=THREE.LinearFilter;
  texture.needsUpdate=true;
  const window=new THREE.Vector3(0,0,span),history=[];
  let previous=new Map(),dirty=false,lastFade=-1,clock=-1;
  function stamp(mark,now) {
    const {x,z,level,yaw,width,length,time}=mark;
    const u=(x-window.x)*scale-.5,v=(z-window.y)*scale-.5;
    const sin=Math.sin(yaw),cos=Math.cos(yaw);
    const opacity=Math.min(1,(life-now+time)/3)*255;
    const r=Math.ceil(length*scale*.7);
    for(let j=Math.max(0,Math.ceil(v-r));j<=Math.min(size-1,v+r);j++) {
      for(let i=Math.max(0,Math.ceil(u-r));i<=Math.min(size-1,u+r);i++) {
        const a=((i-u)*cos-(j-v)*sin)/(scale*width*.5);
        const b=((i-u)*sin+(j-v)*cos)/(scale*length);
        const d=Math.min(a*a+((b-.18)/.32)**2,(a/.78)**2+((b+.31)/.19)**2);
        if(d>2) continue;
        const k=4*(j*size+i)+level;
        pixels[k]=Math.max(pixels[k],opacity*clamp((1.2-d)*1.8,0,1));
        pixels[k+2]=Math.max(pixels[k+2],opacity*Math.max(0,1-Math.abs(d-1.25)*1.4));
      }
    }
  }
  function add(mark) {
    if(!mark.leader && history.filter(m=>!m.leader).length>=64)
      history.splice(history.findIndex(m=>!m.leader),1);
    if(history.length>=96) {
      const npc=history.findIndex(m=>!m.leader);
      if(npc<0 && !mark.leader) return;
      history.splice(npc<0?0:npc,1);
    }
    history.push(mark);dirty=true;
  }
  function update(now,actor,level,people,motions,allowance,ground) {
    if(now===clock) return;
    const dt=now-clock;
    if(dt<0) {history.length=0;dirty=true;}
    clock=now;
    const next=new Map();
    function sample(root,clip,seconds,yaw,leader) {
      if(!clip || !root.visible) return;
      const {x,y,z}=root.position,tick=seconds*clip.hz,prev=previous.get(root);
      next.set(root,{clip,x,y,z,tick,yaw,level});
      if(!prev || prev.clip!==clip || prev.level!==level || tick<=prev.tick || dt<=0 || dt>.25) return;
      const dx=x-prev.x,dz=z-prev.z,dist=Math.hypot(dx,dz);
      if(dist<.01 || dist>dt*300+2 || Math.abs(y-prev.y)>14 || tick-prev.tick>clip.hz*.26) return;
      const delta=Math.atan2(Math.sin(yaw-prev.yaw),Math.cos(yaw-prev.yaw));
      for(const foot of footfalls(clip)) {
        const crossing=foot.tick+clip.duration*(1+Math.floor((prev.tick-foot.tick)/clip.duration));
        if(crossing>tick) continue;
        const t=(crossing-prev.tick)/(tick-prev.tick),angle=prev.yaw+delta*t;
        const c=Math.cos(angle),s=Math.sin(angle);
        const px=prev.x+t*dx+foot.x*c+foot.z*s,pz=prev.z+t*dz+foot.z*c-foot.x*s;
        if(!ground.accepts(level,px,prev.y+t*(y-prev.y),pz)) continue;
        add({...foot,x:px,z:pz,yaw:angle+foot.angle,level,leader,time:now});
      }
    }
    if(actor?.root.visible) {
      const root=actor.root;
      sample(root,actor.gaitClip,actor.gaitTime,actor.facing??root.rotation.y,true);
      for(const n of people.children) {
        if(!allowance || !people.visible) break;
        const obj=n.userData;
        if(!n.visible || obj.level!==level || !obj.walk || obj.currentKey!==obj.walk ||
            n.position.distanceToSquared(root.position)>145**2) continue;
        // Only human PAL3 walking meshes, never animals, spirits or enemies.
        const id=Number(/^role\/(2\d\d)\/z3\.mv3$/i.exec(obj.walk)?.[1]);
        if(!id || [280,281,282,283,293,294].includes(id)) continue;
        sample(n,motions.get(obj.walk)?.clip,now,n.rotation.y,false);
        allowance--;
      }
      const x=Math.round(root.position.x/32)*32-span/2,z=Math.round(root.position.z/32)*32-span/2;
      if(window.x!==x || window.y!==z) {
        window.set(x,z,span);
        if(history.length) dirty=true;
      }
    }
    previous=next;
    while(history.length && now-history[0].time>=life) {history.shift();dirty=true;}
    if(history.length && now-history[0].time>=life-3 && now-lastFade>.1) dirty=true;
    if(!dirty) return;
    pixels.fill(0);
    for(const mark of history) stamp(mark,now);
    texture.needsUpdate=true;
    dirty=false;lastFade=now;
  }
  return {window,texture,history,update,dispose(){texture.dispose();previous.clear();history.length=0;}};
}
