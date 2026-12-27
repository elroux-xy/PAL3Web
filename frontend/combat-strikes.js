// Unblocking battle strokes. Sample the original socket curve, not the
// previous rendered frame, so a pause, a dropped frame or a camera cut
// cannot leave a long streak between positions.
import {Quaternion,Vector3} from "three";
import {bodyTick} from "./combat-physical.js";
import {graphics} from "./graphics.js";
import {pressure} from "./render-scale.js";

const ice=[.53,.86,1],gold=[1,.68,.2],jade=[.42,1,.81],white=[1,.95,.75];
const tips=new WeakMap();
function bladeTip({mesh}){
  if(tips.has(mesh)) return tips.get(mesh);
  const tip=new Vector3(),v=new Vector3();
  if(mesh.tags[0]) tip.fromArray(mesh.tags[0].xyz);
  else for(let i=0;i<mesh.xyz.length;i+=3){
    v.fromArray(mesh.xyz,i);
    if(v.lengthSq()>tip.lengthSq()) tip.copy(v);
  }
  tips.set(mesh,tip);
  return tip;
}

export function battleStrikes(paint,camera,{views,renderer}){
  const jobs=new Set();
  const p=new Vector3(),q=p.clone(),a=p.clone(),b=p.clone();
  const socket={position:p.clone(),quaternion:new Quaternion()};
  let reduced;
  function stroke(view,attachment,tick,out){
    attachment.motion.apply(socket,tick);
    out.copy(bladeTip(attachment.info)).applyQuaternion(socket.quaternion)
      .addScaledVector(socket.position,20/1270);
    view.root.localToWorld(out);
  }
  function swing(view,pose,others,cues,start){
    if(graphics("spells")!=="enhanced") return;
    const actor=view.actor,ranged=actor.weaponType===5 || actor.id===7366;
    for(const {hits,at} of cues){
      if(!hits) continue; // sound-only work1
      const lead=Math.min(at,ranged?290:185);
      jobs.add({start:start+at,from:-lead,end:ranged?0:96,draw(batch,t){
        if(!actor.hp || !view.is(pose) || !view.root.visible) return;
        if(ranged){
          const u=1+t/lead;
          const bow=pose.attachments[0];
          if(bow){
            bow.motion.apply(socket,bodyTick(at-lead));
            view.root.localToWorld(a.copy(socket.position).multiplyScalar(20/1270));
          } else a.copy(view.root.position).y+=view.height*.58;
          for(const target of others){
            b.copy(target.root.position).y+=target.height*.48;
            for(let i=0;i<hits;i++){
              // One volley, one work marker. Stagger the middle of
              // each path while keeping the socket and destination fixed.
              const side=i-(hits-1)*.5;
              const progress=u**(.84+.27*Math.abs(side)+.09*side);
              const tail=Math.max(0,progress-.11);
              p.lerpVectors(a,b,progress);
              q.lerpVectors(a,b,tail);
              p.y+=Math.sin(progress*Math.PI)*(side*7+7);
              q.y+=Math.sin(tail*Math.PI)*(side*7+7);
              batch.line(q,p,1.3,ice,.74);
              batch.card(p,3.3,3.3,white,.86);
            }
          }
          return;
        }
        const fade=Math.min(1,(96-t)/110,(t+lead)/54);
        const tick=pose.fixedTick??bodyTick(at+t);
        const steps=reduced?4:9;
        for(const attachment of pose.attachments){
          stroke(view,attachment,tick,p);
          for(let j=1;j<=steps;j++){
            const u=j/steps;
            stroke(view,attachment,Math.max(0,tick-bodyTick(120*u)),q);
            if(p.distanceToSquared(q)>.04){
              batch.line(p,q,3.8-2*u,ice,.38*fade*(1-u*.75));
              if(!reduced) batch.line(p,q,1,white,.62*fade*(1-u*.85));
            }
            p.copy(q);
          }
        }
      }});
    }
  }
  function contact(targets,results,now,technique){
    if(graphics("spells")!=="enhanced") return;
    results.forEach((hit,i)=>{
      const view=views.get(hit?.receiver??targets[i]);
      if(!view || !hit) return;
      // Steal and concealment have no linker. Only a real success gives
      // a glint. For multiple arrows count landed hits, never a MISS.
      if(technique?!hit.status:!(hit.amount>0)) return;
      const count=hit.parts?.filter(part=>part.amount>0).length??1;
      const point=view.root.position.clone();
      point.y+=view.height*.48;
      // Start on the visible side of the body, not inside an opaque mesh.
      // Retain depth testing against intervening scenery and characters.
      const reach=Math.min(view.height*.52,Math.max(view.height*.32,view.idle?.halfDepth??0));
      point.add(a.subVectors(camera.position,point).setLength(reach));
      const color=technique===4404?jade:hit.guarded?ice:gold;
      const size=hit.critical?1.4:1;
      jobs.add({start:now,from:0,end:270,draw(batch,t){
        const u=t/270,f=1-u,n=(reduced?4:8)+Math.min(count-1,4)*2;
        batch.card(point,23*f*size,22*f*size,color,.78*f);
        for(let j=0;j<n;j++){
          const angle=j*2.4,d=(23+j%4*8)*size*u;
          p.set(Math.cos(angle)*d,Math.sin(angle)*d+(technique?20*u:-7*u*u),Math.sin(3*j)*d).add(point);
          q.lerpVectors(point,p,.55+u*.38);
          batch.line(p,q,1.5,j%2?color:white,f);
        }
      }});
    });
  }
  return {swing,contact,
    resume(delay){for(const job of jobs) job.start+=delay;},
    clear(){jobs.clear();},
    draw(now){
      if(!jobs.size) return;
      if(graphics("spells")!=="enhanced"){jobs.clear();return;}
      reduced=pressure(renderer)>=2;
      for(const job of jobs){
        const t=now-job.start;
        if(t>=job.end){jobs.delete(job);continue;}
        if(t<job.from) continue;
        try {paint.append(job.draw,t);}
        catch(error){jobs.delete(job);console.warn("武器轨迹已跳过",error);}
      }
    }};
}
