import * as THREE from "three";
import {allySlot,home} from "./combat-rules.js";
import {bodyTick,face} from "./combat-physical.js";

const V=THREE.Vector3,clamp=THREE.MathUtils.clamp;

// The PAL3 time command waits on the scaled clock, then expires in
// wall-clock seconds. All authored cues (including work) share this clock.
export function effectTime(groups,elapsed) {
  let time=elapsed;
  for (const group of groups) for (const cue of group.controls) {
    if (cue.kind==="time" && time>cue.at) time-=Math.min(time-cue.at,cue.duration)*(1-cue.rate);
  }
  return time;
}

export function cameraPose(shots,ms,initial,trace) {
  let last=initial;
  for (const shot of shots) {
    const {flags,params:p,end}=shot;
    const start=flags&1?shot.start:last;
    const t=shot.ms?clamp(ms/shot.ms,0,1):1;
    const pose=start.map((a,i)=>{
      if (i===3 && flags&512) a+=Math.sign(end[i]-a)*2*Math.PI;
      return a+(end[i]-a)*t;
    });
    if (flags&32) {
      // GameBox Euler poses use radians, circle angles use degrees.
      const a=p[6]*t*Math.PI/180,x=start[0]-p[8],z=start[2]-p[10];
      pose[0]=p[8]+x*Math.cos(a)+z*Math.sin(a);
      pose[1]=start[1]+(p[12]-p[9])*t;
      pose[2]=p[10]-x*Math.sin(a)+z*Math.cos(a);
    } else if (!(flags&2)) {
      pose.splice(0,3,...start.slice(0,3));
    } else if (shot.ms && (p[4] || p[5])) {
      const duration=shot.ms/1000;
      const acceleration=x=>p[4]*Math.max(0,x-p[2])**2/2+(p[4]+p[5])*Math.max(0,x-p[3])**2/2;
      const delta=new V().fromArray(end).sub(new V().fromArray(start));
      const distance=Math.max(0,delta.length()-acceleration(duration))*t+acceleration(duration*t);
      delta.setLength(Math.min(distance,delta.length()));
      pose.splice(0,3,...new V().fromArray(start).add(delta).toArray());
    }
    if (flags&8192) {
      const dir=trace(shot.trace).clone().sub(new V().fromArray(pose)).normalize();
      pose[3]=Math.atan2(dir.x,-dir.z);
      pose[4]=Math.asin(dir.y);
    }
    if (ms<shot.ms) return {pose,trail:!!(flags&4096)};
    ms-=shot.ms;
    last=pose;
  }
  return {pose:last,trail:false};
}

export function director(views,catalog,canvas) {
  const bySlot=new Map();
  const center=new V(catalog.lineup.ally.x,0,catalog.lineup.ally.z);
  const fade=document.createElement("div");
  fade.className="simFade";
  fade.hidden=true;
  canvas.after(fade);
  let shot,shake;
  const trace=slot=>slot===-1?center:bySlot.get(slot)?.root.position??new V();
  function index() {
    bySlot.clear();
    for (const [a,v] of views) bySlot.set(a.ally?a.role:a.slot,v);
  }
  function camera(base) {
    if (shot) base=cameraPose(shot.cue.shots,shot.time,base.pose,trace);
    if (shake) {
      const {cue,time}=shake;
      const amplitude=cue.amplitude-cue.decay*time;
      if (amplitude>0) {
        const pose=base.pose.slice();
        pose[1]+=amplitude*Math.sin(time*cue.frequency);
        base={...base,pose};
      }
    }
    return base;
  }
  function curtain(amount,white) {
    fade.hidden=amount<=0;
    fade.style.opacity=clamp(amount,0,1);
    fade.style.background=white?"white":"black";
  }
  function reposition(combo,target) {
    if (combo.range===2) bySlot.set(10,views.get(target));
    for (const [a,v] of views) {
      if (a.ally && a.hp) {
        const [x,z]=home(catalog,allySlot(a.element,0));
        v.root.position.set(x,0,z);
        v.orient();
        v.show(v.idle);
      } else if (!a.ally && combo.range===2) {
        if (a===target) v.root.position.copy(new V(catalog.positions[10][0],0,catalog.positions[10][1]));
        else if (a.slot===10) v.root.visible=false;
      }
    }
  }

  async function prepare(groups,combo,source) {
    index();
    const tracks=new Map(),controls=groups.flatMap(g=>g.controls);
    const poses=new Map(),owner={};
    let length=0;
    for (const c of controls) {
      length=Math.max(length,c.at+c.duration);
      if (c.kind!=="action") continue;
      // Boss action tracks address the native center slot even when the
      // simulator places the caster on a wing.
      const v=source && !source.ally && c.slot===10?views.get(source):bySlot.get(c.slot);
      if (!v || !catalog.actions[v.actor.model][c.action]) continue;
      if (!tracks.has(v)) tracks.set(v,[]);
      tracks.get(v).push(c);
      poses.set(c,v.prepare(c.action));
    }
    await Promise.all([...poses].map(async ([cue,p])=>poses.set(cue,await p)));
    let initialized=false;
    function update(ms) {
      if (!initialized) {
        for (const [v] of tracks) {
          v.scriptOrigin=v.root.position.clone();
          v.scriptYaw=v.root.rotation.y*180/Math.PI;
        }
        initialized=true;
      }
      // Reconstruct the authored displacement from elapsed seconds, so a
      // skipped frame still applies every zero-duration teleport and turn.
      for (const [v,cues] of tracks) {
        let current,opacity=1,yaw=v.scriptYaw;
        const p=v.scriptOrigin.clone();
        for (const c of cues) {
          if (ms<c.at) break;
          const dt=Math.min(ms-c.at,c.duration),prev=p.clone();
          if (c.target) p.lerp(new V(...c.target),c.duration?dt/c.duration:1);
          else p.addScaledVector(new V(...c.move),dt/1000);
          if (c.face && !p.equals(prev)) {
            const d=p.clone().sub(prev).normalize();
            yaw=Math.acos(clamp(d.z,-1,1))*180/Math.PI*(d.x<0?-1:1);
          }
          if (dt===c.duration && c.yaw>0) yaw=c.yaw;
          opacity=clamp(opacity+c.opacity*dt/1000,0,1);
          current=c;
        }
        if (!current) continue;
        const pose=poses.get(current);
        v.script={pose,opacity,tick:Math.min(bodyTick(ms-current.at),pose.clip.duration-1),weapons:current.weapons,
          blade:current.blade && ms<current.at+current.duration};
        v.root.position.copy(p);
        face(v.root,yaw);
      }
      for (const cue of controls) {
        if (ms<cue.at) continue;
        if (cue.kind==="camera") shot={owner,cue,time:ms-cue.at};
        if (cue.kind==="quake") shake={owner,cue,time:(ms-cue.at)/1000};
      }
    }
    function restore(returning) {
      if (shot?.owner===owner) shot=null;
      if (shake?.owner===owner) shake=null;
      for (const [a,v] of views) {
        if (!combo && !tracks.has(v)) continue;
        v.script=null;
        if (v===returning) continue;
        v.root.position.copy(v.home);
        v.orient();
        if (a.hp) {
          v.root.visible=true;
          v.resumePose();
        } else if (!a.ally) v.root.visible=false;
      }
    }
    return {length,update,restore};
  }
  function clear() {
    shot=shake=null;
    fade.hidden=true;
    for (const v of views.values()) v.script=null;
  }
  return {prepare,camera,reposition,curtain,clear,dispose(){fade.remove();}};
}
