import {npcReach} from "./field-reach.js";
import * as THREE from "three";
import {exitGap as gap} from "./scene-stream.js";
import {TILE,ground,placeOnFloor} from "./navigation.js";

const $=id=>document.getElementById(id);
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);

export function tilePoint(layer,[x,z]) {
  return new THREE.Vector3(layer.x+(x+.5)*TILE,0,layer.z+(z+.5)*TILE);
}

// Only the automatic greeting is optional. SCE can still turn or move
// either actor, and can reinstate the original loop after a release (Q12).
export function faceSpeaker(n,player,pose=n.userData.previewPose) {
  const {noTurn,behaviour,initial,loopAction,currentKey,key}=n.userData;
  if (noTurn) return;
  if (behaviour===3) {
    if (pose?.loopCount===-2) return;
    const original=pose ? pose.action===initial && (loopAction?pose.loopCount===-1:pose.pausedPose) : currentKey===key;
    if (original) {
      if (!loopAction) (pose??n).playScenePose?.();
      return;
    }
  }
  const dx=player.x-n.position.x,dz=player.z-n.position.z;
  if (Math.hypot(dx,dz)<.001) return;
  n.talkYaw=n.rotation.y;
  n.rotation.y=Math.atan2(dx,dz);
}

export function endSpeaker(n) {
  n.userData.speaking=false;
  if (n.talkYaw!=null && n.visible) n.rotation.y=n.talkYaw;
  delete n.talkYaw;
}

// M16/103,104,111,112 check room 4, switch 22 == 0 before changing
// rooms. The summit (109/110) and the lotus lifts have no such guard.
export function treeExitOpen(script,state) {
  return ![103,104,111,112].includes(script) || !state.switches.has("m16_4:22");
}

export function exploration(world,catalog,leave) {
  const {info,layers,people}=world;
  const routes=world.exits.filter(e=>catalog.some(s=>s.city===e.target.city && s.code===e.target.code));
  let exits=routes;
  const placements=new Map();
  const landing=$("landing"), layout=$("layout");
  function syncTreeExits(state) {
    exits=routes.filter(e=>treeExitOpen(e.script,state));
    for (const e of routes) landing.querySelector('[value="exit'+e.id+'"]').disabled=!exits.includes(e);
  }
  const penglai=info.city==="Q04" && ["Q04","Q04P"].includes(info.code);
  const variants=catalog.filter(s=>s.city===info.city &&
    (penglai?["Q04","Q04P"].includes(s.code):s.layout===info.layout));
  layout.replaceChildren(...variants.map(s=>new Option(s.label+" · "+s.code,s.code)));
  layout.value=info.code;
  $("layoutLabel").hidden=variants.length<2;
  landing.replaceChildren(new Option("选择位置…",""),new Option("本层起点","home"),
    new Option("在画面上点选","pick"));
  function add(value,label,get) {
    landing.add(new Option(label,value));
    placements.set(value,get);
  }
  if (info.layout==="shushan") {
    add("bridge","锁妖塔前 · 光桥",()=>({level:1,point:new THREE.Vector3(807,0,-1632),heading:-1.68,overview:true}));
  }
  if (info.city==="Q01" && info.code==="B") {
    add("shop","南北杂货",()=>({level:0,point:new THREE.Vector3(1074,0,309),heading:-.73}));
  }
  for (const e of exits) {
    const dest=catalog.find(s=>s.city===e.target.city && s.code===e.target.code);
    add("exit"+e.id,"门口 "+e.id+" · "+dest.label+" "+dest.code,()=>{
      const [a,b,c,d]=e.rect;
      const layer=layers[e.level],target=tilePoint(layer,[(a+c)/2,(b+d)/2]);
      // Choose the clear side of the doorway and face the trigger.
      for (const [dx,dz] of [[0,1],[0,-1],[1,0],[-1,0]]) {
        const p=target.clone().add(new THREE.Vector3(dx*78,0,dz*78));
        if (ground(layer,p.x,p.z)!==null && placeOnFloor(layer,p) && distance(p,target)>55)
          return {level:e.level,point:p,heading:Math.atan2(dx,dz)};
      }
      return {level:e.level,point:target};
    });
  }
  function service(actor) {
    const script=actor?.userData.talk?.script;
    if (info.city==="Q01" && script===1326 || info.city==="Q13" && script===1409) return script;
  }
  function name(actor) {
    if (service(actor)===1326) return "新安当 · 丁叔";
    if (service(actor)===1409) return "冶炼 · 莫子牙";
    const n=actor.userData;
    return n.hostile ? (info.layout==="shushan" ? "敌对弟子" : "敌对角色") :
      n.talk.name || "角色 "+n.role;
  }
  for (const actor of people.children) {
    const n=actor.userData;
    if (!layers[n.level]) continue;
    add("npc"+n.actorId,"人物 "+n.actorId+" · "+name(actor),()=>{
      const layer=layers[n.level],target=actor.position;
      let fallback;
      for (let i=0;i<12;i++) {
        const heading=i*Math.PI/6;
        const p=target.clone().add(new THREE.Vector3(48*Math.sin(heading),0,48*Math.cos(heading)));
        if (ground(layer,p.x,p.z)!==null && placeOnFloor(layer,p) && distance(p,target)<60 &&
            distance(p,target)>29 && Math.abs(p.y-target.y)<25 && !people.children.some(other=>
              other!==actor && other.userData.level===n.level && distance(other.position,p)<27)) {
          const option={level:n.level,point:p,heading,actor};
          if (!people.children.some(other=>other!==actor && other.userData.level===n.level &&
            distance(other.position,p)<distance(p,target))) return option;
          fallback ??=option;
        }
      }
      return fallback;
    });
  }

  let nearby, preferred, speaking, transition, closing, arrivalZone;
  function arrive(hero,level,from={}) {
    arrivalZone=exits.find(e=>e.level===level && gap(e,layers[level],hero.root.position)<(e.door ? 6 : 2));
    const ids=exits.filter(e=>e.level===level && e.door && e.target.city===from.city &&
      e.target.code===from.code && gap(e,layers[level],hero.root.position)<60).map(e=>e.id);
    if (ids.length) {
      closing={ids,t:0};
      for (const id of ids) world.openDoor(id,1);
    }
  }
  const visits=new Map();
  function end() {
    if (speaking) endSpeaker(speaking.actor);
    speaking=null;
    $("conversation").hidden=true;
    $("worldCanvas").focus({preventScroll:true});
  }
  function interact(hero) {
    if (transition) return;
    if (!speaking) {
      if (!nearby?.userData.talk.pages.length) return;
      const {talk,actorId}=nearby.userData;
      const visit=visits.get(actorId) || 0;
      visits.set(actorId,visit+1);
      speaking={actor:nearby,lines:talk.pages[visit%talk.pages.length],index:0};
      nearby.userData.speaking=true;
      hero.face(nearby.position);
      faceSpeaker(nearby,hero.root.position);
      $("speak").hidden=true;
      $("conversation").hidden=false;
    }
    const s=speaking;
    if (s.index>=s.lines.length) return end();
    const line=s.lines[s.index++];
    const m=line.match(/^([^：\n]{1,16})：\s*/);
    $("speaker").textContent=m?.[1] || name(s.actor);
    $("speech").textContent=line.slice(m?.[0].length || 0);
    $("lineNumber").textContent=s.index+" / "+s.lines.length;
    $("nextLine").textContent=s.index===s.lines.length ? "结束对话" : "继续 ›";
    $("conversation").scrollTop=0;
  }
  function blocked(level,p,x,z) {
    if (!people.visible) return false;
    for (const actor of people.children) {
      const a=actor.position;
      // The preview has no battle transition to clear a surrounding group.
      if (!actor.visible || actor.fieldAI || actor.userData.level!==level || Math.abs(a.y-p.y)>34) continue;
      const r=actor.userData.role==="283" ? 13 : 24;
      const d=Math.hypot(a.x-x,a.z-z);
      if (d<r && d<distance(a,p)) return true;
    }
    return false;
  }
  function reset() {
    if (speaking) end();
    for (const state of [transition,closing]) if (state) {
      for (const id of state.ids) world.openDoor(id,0);
    }
    arrivalZone=transition=closing=preferred=nearby=null;
    $("speak").hidden=$("crossing").hidden=true;
    landing.value="";
  }
  function tick(hero,level,dt,moved) {
    if (closing) {
      closing.t+=dt;
      for (const id of closing.ids) world.openDoor(id,Math.max(0,1-closing.t/.66));
      if (closing.t>=.66) closing=null;
    }
    if (transition) {
      transition.t+=dt;
      const f=Math.min(1,transition.t/.66);
      for (const id of transition.ids) world.openDoor(id,f);
      if (transition.t>=(transition.ids.length ? .78 : .18)) leave(transition.target);
      return;
    }
    if (speaking) return;
    const p=hero.root.position;
    let best=70;
    nearby=null;
    if (people.visible) for (const actor of people.children) {
      const a=actor.position;
      if (!npcReach(actor,p,level,best)) continue;
      const d=distance(p,a);
      if (d<best) {best=d;nearby=actor;}
    }
    if (moved) preferred=null;
    if (preferred && people.visible && npcReach(preferred,p,level,70)) nearby=preferred;
    $("speak").hidden=!nearby;
    if (nearby) {
      const canTalk=!!service(nearby) || nearby.userData.talk.pages.length>0;
      $("speak").disabled=!canTalk;
      const label=(canTalk ? "E · 对话　" : "")+name(nearby);
      if ($("speak").textContent!==label) $("speak").textContent=label;
    }
    const hit=exits.find(e=>e.level===level && gap(e,layers[level],p)<(e.door ? 6 : 2));
    if (arrivalZone && hit===arrivalZone) return;
    arrivalZone=null;
    if (!hit || !moved || !$("autoExit").checked) return;
    const ids=hit.door ? exits.filter(e=>e.door && e.level===level && e.target.city===hit.target.city &&
      e.target.code===hit.target.code && gap(e,layers[level],p)<85).map(e=>e.id) : [];
    transition={target:hit.target,ids,t:0};
    $("speak").hidden=true;
    $("crossing").hidden=false;
    $("crossing").textContent="前往 "+catalog.find(s=>s.city===hit.target.city && s.code===hit.target.code).label+"…";
  }
  return {tick,interact,end,reset,blocked,placements,syncTreeExits,get exits(){return exits;},arrive,prefer(actor){preferred=actor;},
    get service(){return !speaking && service(nearby);},
    get nearby(){return !!service(nearby) || nearby?.userData.talk.pages.length>0;},get locked(){return !!(transition || speaking);},get talking(){return !!speaking;}};
}
