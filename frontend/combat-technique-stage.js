import {gameTime} from "./activity.js";
import {bodyTime} from "./combat-physical.js";

const approaches={4101:"flash",4205:"fly",4304:"flash",4505:"run"};
const returns=["run","fly","flash","fly","run"];

// Skill travel uses the current MV3 collision radii, without the ordinary
// attack's formation anchor, weapon extension or scythe offset.
function landing(v,target) {
  const radius=o=>Math.max(0,o.idle.halfDepth-(o.actor.role===1?10:0));
  return v.home.clone().sub(target.home).setLength(radius(v)+radius(target)).add(target.home);
}

function movement(kind,from,to,run) {
  const up=run?.events.find(e=>e.name==="flyup");
  const wait=up?bodyTime(up.tick):0;
  const travel=kind==="fly"?500:Math.max(20,from.distanceTo(to)*1000/380);
  const end=kind==="flash"?800:kind==="fly"?bodyTime(run.durationTicks):travel;
  return {end,step(v,t) {
    if (kind==="flash") {
      v.fade=Math.min(1,Math.abs(t-400)/400);
      v.root.position.copy(t>=400?to:from);
    } else v.root.position.lerpVectors(from,to,Math.max(0,Math.min(1,(t-wait)/travel)));
  }};
}

export function techniqueJob({v,others,pose,run,program,script,cmd,effects,spells,hit,resolve}) {
  const a=v.actor,id=cmd.spell.id,kind=approaches[id],back=returns[a.role];
  const target=others[0],dest=kind?landing(v,target):v.home;
  const approach=kind && movement(kind,v.home,dest,run);
  const body=bodyTime(pose.durationTicks),act=60+(approach?.end??0);
  const work=id===4101?body:Math.round((program?.groups[0]?.work??0)*1000);
  // The 83 camera list has already returned to its start by 6.3s.
  // Let the body return after the last actor task while the effect continues.
  const motionEnd=program?.groups.flatMap(g=>g.controls).filter(c=>c.kind==="action")
    .reduce((end,c)=>Math.max(end,c.at+c.duration),0)??0;
  const duration=Math.max(work,body,motionEnd);
  let feedback;
  let start=gameTime(),began=false,worked=false,returning=false,ret;
  effects.announce(cmd.spell.name,false,1000);
  const away=()=>{a.away=v.root.position.distanceToSquared(v.home)>169;};
  function travel(type,to,at) {
    v.orient(to);
    v.show(type==="flash"?v.idle:run,type!=="fly",at);
  }
  if (kind) travel(kind,dest,start+60);
  function end() {
    v.swordTrail=false;
    v.fade=1;
    v.root.position.copy(v.home);
    v.orient();
    a.away=false;
    if (a.hp) v.show(v.idle);
    resolve();
  }
  return {resume(ms){start+=ms;},resolve,position(now) {
    const ms=now-start;
    if (ret) ret.step(v,ms-act-duration);
    else if (approach && !began) approach.step(v,Math.max(0,ms-60));
    away();
  },tick(now) {
    if (!a.hp) {if(!worked) feedback?.([]);script?.restore(v);end();return;}
    const t=now-start-act;
    if (t<0) return;
    if (!began) {
      began=true;
      v.fade=1;
      v.root.position.copy(dest);
      v.orient();
      v.show(pose,false,start+act);
      v.swordTrail=true;
      if (program) feedback=spells.start(program,a,cmd.targets,cmd.range==="all",start+act,cmd);
    }
    if (!returning) {
      if (t>=body && v.swordTrail) {
        v.swordTrail=false;
        v.show(v.idle,true,start+act+body);
      }
      script?.update(Math.min(t,duration));
      away();
      if (t>=work && !worked) {
        worked=true;
        const results=hit(now);
        feedback?.(results);
        if(!program) spells.strikes?.contact(cmd.targets,results,now,id);
      }
      if (t<duration) return;
      returning=true;
      script?.restore(v);
      if (a.away) {
        ret=movement(back,v.root.position.clone(),v.home,run);
        travel(back,v.home,start+act+duration);
        ret.step(v,t-duration);
      }
    }
    if (!ret || t>=duration+ret.end) end();
  }};
}
