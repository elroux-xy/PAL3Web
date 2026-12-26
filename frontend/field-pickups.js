import {grade} from "./pawnshop.js";
import {conditions} from "./npc-preview.js";
import {Sphere,Vector3} from "three";
import {hiddenPickup,fieldReach} from "./field-reach.js";
import {safeLanding,ground,TILE,fits} from "./navigation.js";
import {canCollect,giveSingle} from "./field-rewards.js";

// The model, NAV and even object number can be shared by different SCNs.
export const sceneKey=info=>(info.city+"_"+info.code).toLowerCase();
export {hiddenPickup};
// Keep SCN coordinates intact. Several objects carry an impossible layer
// index or have no matching ground on that layer (notably Q08 #19/#20).
export function pickupLayer(layers,t) {
  if (layers.length===1) return 0;
  const [x,y,z]=t.pos;
  const supports=(layer,radius,height)=>{
    if (!layer) return false;
    for (let u=-radius;u<=radius;u++) for (let v=-radius;v<=radius;v++) {
      const h=ground(layer,x+u*TILE,z+v*TILE);
      if (h!=null && Math.abs(h-y)<=height) return true;
    }
    return false;
  };
  if (supports(layers[t.level],6,80)) return t.level;
  const match=layers.findIndex(layer=>supports(layer,1,26));
  return match>=0?match:t.level;
}

export function available(state,key,t) {
  return t.active && t.times!==0 && !state.cleared.has(key) &&
    !(hiddenPickup(t) && state.inventory.get(t.params[0])>0);
}

export function takePickup(state,key,t,prop,game,sounds,notify) {
  if (!available(state,key,t) || !canCollect(state,game,t.params[0],notify)) return;
  state.cleared.add(key);
  if (prop) prop.visible=false;
  giveSingle(state,t,game,s=>sounds.play(s),notify);
}

// Only the explorer previews stages. The live story runs the original VM.
export function stageExits(exits,stage,party) {
  return exits.flatMap(e=>{
    if (e.pawnTargets && party) {
      const target=e.pawnTargets[grade(party)];
      return target?[{...e,target}]:[];
    }
    if (!e.routes) return [e];
    const target=e.routes.findLast(r=>stage>=r.stage)?.target;
    return target?[{...e,target}]:[];
  });
}

export function previewStages(world,catalog,party,selection,select) {
  const gate=world.exits.find(e=>e.routes);
  const trigger=world.pickups.find(t=>t.after!=null);
  const stages=conditions(world.npcInit).get(32768);
  select.parentElement.hidden=!gate && !trigger && !world.npcInit;
  if (select.parentElement.hidden) {
    world.exits=stageExits(world.exits,0,party);
    return;
  }
  const key=sceneKey(world.info);
  const fallback=gate?.script===2030?50300:0;
  const automatic=party.flightPreview??party.globals.get(32768)??fallback;
  const stage=selection.get(key)??automatic;
  const choices=new Map();
  if (gate) {
    for (const {target,stage} of gate.routes) {
      if (!target || choices.has(target.code)) continue;
      const label=catalog.find(s=>s.city===target.city && s.code===target.code)?.label;
      choices.set(target.code,new Option((label??target.city)+" · "+target.code,stage));
    }
  } else if (trigger) {
    choices.set("before",new Option("龙葵苏醒前",0));
    choices.set("after",new Option("龙葵苏醒后",trigger.after));
  }
  const existing=new Set([...choices.values()].map(o=>Number(o.value)));
  if (world.npcInit) for (const n of [...(stages??[0])].sort((a,b)=>a-b))
    if (!existing.has(n)) choices.set(n,new Option("进度 "+n,n));
  const current=gate?.routes.findLast(r=>automatic>=r.stage)?.target;
  const label=gate?(current?.code??"未开放"):
    trigger?(automatic>=trigger.after?"苏醒后":"苏醒前"):(party.flightPreview??party.globals.get(32768)??"场景初始");
  select.replaceChildren(new Option("自动 · "+label,""),...choices.values());
  select.value=selection.has(key)?String(stage):"";
  world.exits=stageExits(world.exits,stage,party);
  if (trigger) trigger.active=stage>=trigger.after;
}

export function explorerPickups(world,journey,game,sounds,notify) {
  const props=new Map(world.scene.children.map(n=>[n.userData.objectId,n]));
  const rows=world.pickups.map(t=>({t:{...t,level:pickupLayer(world.layers,t)},prop:props.get(t.id),
    key:sceneKey(world.info)+":"+t.id,point:new Vector3(...t.pos)}));
  const present=(state,r)=>available(state,r.key,r.t);
  function reachable(r,p) {
    return fieldReach(world,r.t,p,r.t.level);
  }
  const landing=document.getElementById("landing");
  for (const r of rows) {
    const {t,point}=r;
    if (hiddenPickup(t) || !t.active) continue;
    const name=game.items[t.params[0]]?.name??"文钱";
    r.option=new Option("拾取 · "+name+" · "+t.id,"pickup"+t.id);
    landing.add(r.option);
    journey.placements.set(r.option.value,()=>{
      if (r.option.disabled) return;
      const layer=world.layers[t.level];
      for (let i=0;i<8;i++) {
        const heading=i*Math.PI/4;
        const p=safeLanding(layer,point.clone().add(new Vector3(42*Math.sin(heading),0,42*Math.cos(heading))));
        if (p && reachable(r,p)) return {point:p,level:t.level,heading};
      }
      // Some anchors are outside NAV or behind furniture. Use a real
      // interaction tile for the explorer shortcut, without extending reach.
      if (layer) {
        const u=Math.floor((point.x-layer.x)/TILE),v=Math.floor((point.z-layer.z)/TILE);
        let best,nearest=Infinity;
        for (let x=Math.max(0,u-12);x<=Math.min(layer.w-1,u+12);x++)
          for (let z=Math.max(0,v-12);z<=Math.min(layer.h-1,v+12);z++) {
            const p=new Vector3(layer.x+(x+.5)*TILE,layer.heights[x+z*layer.w],layer.z+(z+.5)*TILE);
            const distance=p.distanceToSquared(point);
            if (distance>=nearest || p.y===-99999 || !fits(layer,p.x,p.z,p.y) || !reachable(r,p)) continue;
            const safe=safeLanding(layer,p,q=>!reachable(r,q) || layer.trapAt?.(q));
            if (safe) {best=safe;nearest=distance;}
          }
        if (best) return {point:best,level:t.level,heading:Math.atan2(best.x-point.x,best.z-point.z)};
      }
      notify("附近没有可用落点");
    });
  }
  function refresh(state) {
    for (const r of rows) {
      const active=present(state,r);
      if (r.prop) r.prop.visible=active && !hiddenPickup(r.t);
      if (r.option) r.option.disabled=!active;
    }
  }
  function find(state,level,p,ray) {
    let best,nearest=Infinity;
    for (const r of rows) {
      if (r.t.level!==level || !present(state,r)) continue;
      let d=p.distanceToSquared(r.point);
      if (ray) {
        if (hiddenPickup(r.t)) {
          const hit=ray.ray.intersectSphere(new Sphere(r.point.clone().add(new Vector3(0,4,0)),12),new Vector3());
          if (!hit) continue;
          d=ray.ray.origin.distanceTo(hit);
        } else {
          if (!r.prop?.visible) continue;
          const hit=ray.intersectObject(r.prop,true)[0];
          if (!hit) continue;
          d=hit.distance;
        }
      } else if (!reachable(r,p)) continue;
      if (d<nearest) {nearest=d;best=r;}
    }
    return best;
  }
  function take(state,r,p) {
    if (!reachable(r,p)) return notify("请靠近物品");
    takePickup(state,r.key,r.t,r.prop,game,sounds,notify);
    refresh(state);
  }
  return {refresh,find,take};
}
