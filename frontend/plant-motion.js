import * as T from "three";

// Two 200 ms segments per walker. Positions are in native units. The
// leader and nearest walkers share the same uniforms across all passes.
export function plantMotion() {
  const path=Array.from({length:12},()=>new T.Vector4());
  const uniforms={plantPath:{value:path},plantCount:{value:0},plantClock:{value:0}};
  let tracks=new Map();
  function update(now,leader,level,people,eye,limit) {
    const next=new Map();
    let index=0;
    function track(root,floor) {
      const p=root.position;
      let t=tracks.get(root);
      if(!t || t.level!==floor || now<t.time || now-t.time>.4 || t.last.distanceToSquared(p)>2500) {
        t={level:floor,last:p.clone(),near:p.clone(),far:p.clone(),time:now,stamp:now};
      }
      const {near,far,last}=t;
      const dx=p.x-last.x,dz=p.z-last.z;
      if(dx*(last.x-near.x)+dz*(last.z-near.z)<-.1) {
        far.copy(last);near.copy(last);t.stamp=now;
      }
      if(now-t.stamp>=.2) {
        far.copy(near);near.copy(last);t.stamp=now;
      }
      path[index++].set(p.x,p.y,p.z,floor);
      const fade=(now-t.stamp)*2.5;
      path[index++].set(near.x,near.y,near.z,1-fade);
      path[index++].set(far.x,far.y,far.z,.5-fade);
      last.copy(p);t.time=now;
      next.set(root,t);
    }
    if(leader?.visible && limit) track(leader,level);
    if(limit>1 && people.visible) {
      const distance=n=>eye.distanceToSquared(n.position);
      const actors=people.children.filter(n=>n.visible && n!==leader && n.userData.walk &&
        Number.isInteger(n.userData.level) && distance(n)<480**2);
      actors.sort((a,b)=>distance(a)-distance(b));
      for(const actor of actors.slice(0,limit-next.size)) track(actor,actor.userData.level);
    }
    tracks=next;
    uniforms.plantClock.value=now;
    uniforms.plantCount.value=next.size;
  }
  return {uniforms,update};
}

export const plantBend=`
  uniform float plantClock;
  uniform vec4 plantPath[12];
  uniform int plantCount;

  void press(vec3 root,vec4 start,vec4 end,inout vec3 best) {
    vec3 seg=start.xyz-end.xyz, delta=root-end.xyz;
    float t=clamp(dot(delta.xz,seg.xz)/max(dot(seg.xz,seg.xz),.001),0.,1.);
    vec3 d=delta-seg*t;
    d.y*=1.75;
    float weight=(1.-smoothstep(2.,16.,length(d)))*mix(end.w,start.w,t);
    if(weight>best.z) {
      vec2 dir=d.xz+.38*seg.xz;
      best=vec3(dir/max(1.,length(dir)),weight);
    }
  }

  vec3 plantOffset(vec3 root,float level,float flex) {
    if(flex<=0.) return vec3(0.);
    vec3 best=vec3(0.);
    for(int i=0;i<4;i++) {
      if(i>=plantCount) break;
      vec4 head=plantPath[3*i];
      if(abs(head.w-level)>.25 || distance(head.xyz,root)>110.) continue;
      head.w=1.;
      press(root,head,plantPath[3*i+1],best);
      press(root,plantPath[3*i+1],plantPath[3*i+2],best);
    }
    float gust=sin(dot(root.xz,vec2(.024,.011))-plantClock*1.8);
    float wave=sin(dot(root.xz,vec2(.11,-.048))-plantClock*3.1);
    vec2 wind=vec2(1.09*gust+.43*wave,.53*gust-.36*wave);
    vec2 bend=mix(wind,best.xy*6.8,best.z);
    return vec3(bend.x,-6.4*best.z,bend.y)*flex;
  }
`;
