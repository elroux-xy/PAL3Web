import {Vector3} from "three";
import {actorFactory} from "./story-actors.js";
import {TILE} from "./navigation.js";
import {poisonOf} from "./field-use.js";

const terrain={6:2,10:0,13:3};
export const poisonousFloor=floor=>terrain[floor]!=null;
const maxFloat32=3.4028234663852886e38;
export function poisonStep(member,maximum,floor,dt,distance) {
  const old=poisonOf(member),id=terrain[floor]??old;
  if (id==null) {delete member.poison;return;}
  const acquired=id!==old;
  if (acquired) {
    if (old!=null) member.conditions.delete(old);
    member.conditions.add(id);
  }
  const first=acquired || member.poison?.id!==id;
  if (first) member.poison={id,time:0,distance:0,hurt:0};
  const status=member.poison;
  if (!first) {
    status.time+=dt;
    status.distance+=distance;
  }
  const hp=member.current[0];
  let lost=0;
  if (first || status.time>=4) {
    status.time=0;
    if (id===4) status.hurt=first?maximum*.5:Math.min(maxFloat32,Math.fround(status.hurt*1.5));
    const damage=[first?Math.ceil(hp/2):1,first?Math.ceil(maximum/2):1,
      Math.ceil(maximum/2),Math.floor(maximum*.05),Math.floor(status.hurt)][id];
    lost=Math.max(0,Math.min(hp-1,damage));
    member.current[0]-=lost;
  }
  if (status.distance>=1200) {
    member.conditions.delete(id);
    delete member.poison;
  }
  return {acquired,first,lost};
}

const factories=new Map();
function guide(api,game,role) {
  if (!factories.has(role)) {
    const source={pack:game.pack,skins:{},actions:{[role]:{c01:game.guides[role]}}};
    factories.set(role,actorFactory(api,source).catch(e=>{factories.delete(role);throw e;}));
  }
  return factories.get(role).then(make=>make(role));
}

export function fieldItems(api,game,box,world,sounds,notify) {
  let previous,bee,mouse,disposed=false;
  const counters=new Map(),point=new Vector3();
  const floors=new WeakMap();
  function label(cls,text) {
    const el=document.createElement("span");
    el.className=cls;el.textContent=text;box.append(el);
    return el;
  }
  function place(el,p,dy,camera) {
    point.copy(p);point.y+=dy;point.project(camera);
    el.hidden=Math.abs(point.z)>1 || Math.abs(point.x)>1 || Math.abs(point.y)>1;
    el.style.left=(1+point.x)*50+"%";
    el.style.top=(1-point.y)*50+"%";
  }
  function treasure(state) {
    const key=(world.info.city+"_"+world.info.code).toLowerCase();
    return world.treasures.find(t=>!state.inventory.has(t.item) && !state.cleared.has(key+":"+t.id));
  }
  function canGuide(id) {
    return !disposed && !mouse && (id===6401?world.info.maze && !!world.bee:
      id===6427?world.info.maze && world.info.city!=="M22" && !!world.earthOrb:id===6407);
  }
  async function useGuide(id,state,position) {
    if (id===6427 || !canGuide(id) || !state.inventory.has(id)) return false;
    const flying=id===6401,target=flying?null:treasure(state);
    if (!flying && !target) return state.take(id);
    const actor=await guide(api,game,flying?"dxa":"dxd");
    if (!canGuide(id)) return false;
    if (flying) {
      const [level,x,z]=world.bee,layer=world.layers[level];
      if (!layer || x<0 || x>=layer.w || z<0 || z>=layer.h) return false;
      const y=layer.beeHeight??layer.heights[x+z*layer.w];
      const end=new Vector3(layer.x+(x+.5)*TILE,(y===-99999?position.y:y)+80,layer.z+(z+.5)*TILE);
      actor.root.position.copy(position).y+=80;
      actor.root.rotation.y=Math.atan2(end.x-position.x,end.z-position.z);
      bee?.actor.root.removeFromParent();
      bee={actor,end};
    } else {
      actor.root.position.fromArray(target.pos);
      mouse={actor,time:1};
    }
    actor.root.name=flying?"dxa":"dxd";
    world.scene.add(actor.root);
    return state.take(id);
  }
  function advanceTimers(dt,state) {
    for (const [item,left] of state.effects) {
      if (left<=dt*1000) state.effects.delete(item);
      else state.effects.set(item,left-dt*1000);
    }
  }
  function tick(dt,state,id,layer,p,camera,walking=true) {
    advanceTimers(dt,state);
    if (bee) {
      const {actor,end}=bee;
      const distance=actor.root.position.distanceTo(end);
      actor.sample(dt);
      if (distance<=dt*80) {actor.root.removeFromParent();bee=null;}
      else actor.root.position.lerp(end,dt*80/distance);
    }
    if (mouse) {
      mouse.actor.sample(dt);
      if ((mouse.time-=dt)<=0) {mouse.actor.root.removeFromParent();mouse=null;}
    }
    if (state.effects.has(6403) && world.people.visible) {
      for (const n of world.people.children) {
        if (!n.userData.hostile || !n.visible || n.userData.level!==world.layers.indexOf(layer)) {
          counters.get(n)?.remove();counters.delete(n);continue;
        }
        if (!counters.has(n)) counters.set(n,label("enemyCount",""));
        const el=counters.get(n);
        el.textContent=state.effects.has(6405)?6:Math.max(1,Math.min(6,n.userData.enemyCount));
        place(el,n.position,80,camera);
      }
    } else clearCounts();
    if (!walking) {previous=null;return;}
    updatePoison(dt,state,id,layer,p,camera);
  }
  function updatePoison(dt,state,id,layer,p,camera) {
    if (!state.party.includes(id)) {previous=null;return;}
    let floor=0;
    if (world.info.maze && layer.floor) {
      if (!floors.has(layer)) floors.set(layer,atob(layer.floor));
      const x=Math.floor((p.x-layer.x)/TILE),z=Math.floor((p.z-layer.z)/TILE);
      if (x>=0 && x<layer.w && z>=0 && z<layer.h) floor=floors.get(layer).charCodeAt(z*layer.w+x);
    }
    const member=state.members[id];
    if (terrain[floor]==null && poisonOf(member)==null) {previous=null;delete member.poison;return;}
    const distance=previous?.layer===layer && previous.id===id?Math.hypot(p.x-previous.x,p.z-previous.z):0;
    previous={layer,id,x:p.x,z:p.z};
    state.vitals(game,id);
    const hit=poisonStep(member,state.attributes(game,id)[0],floor,dt,distance);
    if (hit.acquired) notify(game.heroes[id].name+"中毒");
    if (hit.lost) {
      if (hit.first) sounds.play("we0"+(15+id));
      damage(hit.lost,p,camera);
    }
  }
  let flash;
  const losses=new Map();
  function damage(amount,p,camera) {
    flash={p,start:performance.now()};
    if (amount<=0) return;
    const el=label("fieldLoss","-"+amount);
    losses.set(el,p);
    place(el,p,72,camera);
    setTimeout(()=>{losses.delete(el);el.remove();},850);
  }
  function draw(renderer,camera,actor) {
    if (losses.size) camera.updateMatrixWorld();
    for (const [el,p] of losses) place(el,p,72,camera);
    const ms=flash && performance.now()-flash.start;
    if (!flash || actor?.position!==flash.p || !(ms<130 || ms>=210 && ms<350))
      return renderer.render(world.scene,camera);
    // Restore the original colours after each flash, even on a failed draw.
    const saved=new Map();
    try {
      actor.traverseVisible(node=>{
        if (!node.isMesh) return;
        for (const m of [node.material].flat()) {
          const c=m?.color;
          if (!c?.isColor || saved.has(c)) continue;
          saved.set(c,c.clone());
          c.setRGB(c.r*2.5,c.g*.22,c.b*.18);
        }
      });
      renderer.render(world.scene,camera);
    } finally {
      for (const [c,original] of saved) c.copy(original);
    }
  }
  function clearCounts() {
    for (const el of counters.values()) el.remove();
    counters.clear();
  }
  return {tick,advanceTimers,updatePoison,damage,draw,canGuide,useGuide,get focus(){return mouse?.actor.root.position;},
    relocated(){previous=null;},
    hide(keepPosition=false){if (!keepPosition) previous=null;clearCounts();},
    dispose(){
      disposed=true;clearCounts();losses.clear();flash=null;
      bee?.actor.root.removeFromParent();
      mouse?.actor.root.removeFromParent();
      box.querySelectorAll(".fieldLoss").forEach(el=>el.remove());
    }};
}
