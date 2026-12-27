import {boxStart,boxDeck,planBox,recoverBoxContact} from "./maze-boxes.js";
import {fieldReach,staticLayer} from "./field-reach.js";
import {canCollect,giveSingle,grantItem} from "./field-rewards.js";
import {changeFavor} from "./favor.js";
import * as THREE from "three";
import {damageTraps,inTrigger,trapContains,transport} from "./maze-traps.js";
import {boardStep,elevator,pedalStops,ride} from "./maze-platforms.js";
import {ground,TILE,sceneryCell} from "./navigation.js";
import {traversal,bodyBox} from "./maze-traversal.js";
import {fieldParticles} from "./combat-spells.js";

const V=THREE.Vector3;
const skillSounds=["we026","we027","we028","we029","we030"];
const names=["景天","雪见","龙葵","紫萱","长卿"];
// SCN element order differs from the order used by the combat UI.
// Pal3.Unity RareChestObject.Pal3 uses an inclusive roll from 0 through 99.
const chestChance=[[50,50,50,80,30],[50,50,30,50,80],[80,30,50,50,50],
  [30,50,80,50,50],[50,80,50,30,50]];
export function mechanismLabel(t) {
  if (t.kind===41) return "宝箱";
  if (t.kind===26) return "五灵宝箱（"+"水火风雷土"[t.element]+"）";
  return t.kind===12 ? names[t.params[0]]+"专属机关" :
    ({5:"移动浮台",11:"推箱子",15:"攀爬",23:"机关开关",29:"石龟机关",33:"踏板",38:"神树传送点",40:"升降踏板"})[t.kind];
}
export function direct(t) {
  return !!mechanismLabel(t) && !t.locked && t.active && t.times!==0 && (t.kind!==23 || t.params[1]!==1);
}
export const reachMechanism=t=>t.kind===5?(t.params[0]?160:110):t.kind===15?100:t.kind===12?80:t.kind===23?60:t.kind===29?24:70;
const from=a=>new V().fromArray(a);
const gap=(p,t)=>Math.hypot(p.x-t.pos[0],p.z-t.pos[2]);

// SCE 158 precedes a scene change and refers to objects in the destination.
export function resetArrival(state,room,ids) {
  for (const id of ids??[]) {
    const key=room.toLowerCase()+":"+id;
    for (const bag of ["mechanisms","switches","cleared","chestFailures","pickupFlags","ambientFlags"])
      state[bag]?.delete(key);
  }
}

// One runtime per loaded room. Story saves and the explorer own separate maps.
export function mechanisms(world,objects,state,camera,host) {
  const key=t=>world.info.city.toLowerCase()+"_"+world.info.code.toLowerCase()+":"+t.id;
  const records=state.mechanisms??=new Map();
  const entries=new Map(objects.filter(t=>t.times!=null).map(t=>[t.id,t]));
  // Script targets can be plain POL/CVD scenery absent from the campaign trigger list.
  for (const t of world.mechanisms?.objects??[]) if ([17,25].includes(t.kind) && !entries.has(t.id)) entries.set(t.id,t);
  const room=world.info.city+"_"+world.info.code;
  if (room==="M15_B1") world.layers[0].takeoffOnly=true;
  const meshes=new Map(world.scene.children.map(n=>[n.userData.objectId,n]));
  const buds=new Map(world.scene.children.filter(n=>n.userData.closedFlower!=null)
    .map(n=>[n.userData.closedFlower,n]));
  const fogs=[],original=new Map(),pending=new Set();
  const {tween,player,sound,notify}=host;
  let standing;
  let lotus,standTime=0,descent=false,transfer;
  const lotusTiles=new Map();
  for (const t of entries.values()) {
    // SCE 114/116 return from 1B to these vines on NAV 1. The SCN
    // anchors say 0, where neither vine has a reachable climbing face.
    if (room==="M08_1A" && t.kind===15 &&
        (t.id===5 && t.script===115 || t.id===6 && t.script===113)) t.level=1;
    if (t.kind===11) boxStart(room,t,meshes.get(t.id),records,key(t),host.restoring);
    t.origin=t.pos.slice();
    if (t.kind===12 && t.params[0]===1 && world.fog) {
      const root=new THREE.Group();
      root.userData.objectId=t.id;
      root.position.fromArray(t.pos);
      root.visible=t.active;
      world.scene.add(root);
      meshes.set(t.id,root);
      world.ambient?.fog(root,world.fog.map);
      fogs.push([root,fieldParticles(root,camera,world.fog)]);
    }
    const obj=meshes.get(t.id),saved=records.get(key(t));
    if(obj && [5,22,29,33,38,40].includes(t.kind)) obj.userData.supportsPlayer=true;
    if (t.kind===26 || t.kind===41) {
      if (t.kind===41) t.level=staticLayer(world.layers,t);
      const party=host.party();
      const broken=t.kind===26 && party.chestFailures?.get(key(t))>=3;
      if (broken || party.cleared.has(key(t))) {
        t.active=false;
        if (broken) world.breakChest(t.id);
        else world.openDoor(t.id,1);
      }
      continue;
    }
    if (saved) {
      Object.assign(t,{...saved,pos:saved.pos.slice()});
      if (obj) {
        obj.position.fromArray(t.pos);
        obj.visible=t.active;
        obj.rotation.y=saved.yaw;
      }
    } else if (t.kind===12 && state.cleared.has(key(t))) {
      t.active=false;
      if (obj) obj.visible=false;
    } else if (state.switches.has(key(t))) {
      t.switched=true;
      if (t.times!==255) t.times=0;
    }
    // This reusable SCN count belongs to a single-use weight switch.
    // Match the exact depressed pose in old slots, not a nearby animation frame.
    if (room==="M24_3" && t.kind===29 && t.id===8 && saved &&
        from(t.pos).distanceTo(from(t.origin).add(new V(0,-7,0)))<.01) {
      t.times=0;t.switched=true;remember(t);
    }
    if (t.kind===22 && t.params[1] && obj) {
      // Cross-layer lifts have exactly two stops. Recover old records saved
      // with the deck and handle at different stages of the same movement.
      const upper=Math.abs(t.pos[1]-t.params[0])<Math.abs(t.pos[1]-t.origin[1]);
      t.switched=saved?upper:t.switched;
      t.level=Number(t.switched);
      obj.position.y=t.pos[1]=t.switched?t.params[0]:t.origin[1];
      if (saved) remember(t);
    }
    if (t.kind===40 && obj) {
      t.stops=pedalStops(world,t);
      const y=t.stops[t.level].y;
      if (y!==null) obj.position.y=t.pos[1]=y+bodyBox(obj).getSize(new V()).y/2;
    }
    if (t.kind===5 && room==="M17_6" && t.id===10) t.locked=!t.switched && !state.switches.has("m17_6:6");
    if (t.kind===22 && obj && t.switched && !saved) {
      obj.position.y=t.pos[1]=t.params[0];
      if (t.params[1]) t.level=1;
    }
    // Reusable handles reset visually on load, except the master flower
    // and handles synchronized to a cross-layer lift (see below).
    const atEnd=t.kind===23 ? !t.times || (t.params[0] || t.params[2]) && t.switched :
      t.kind===19 || t.kind===29 ? !t.times : t.switched;
    if (atEnd) world.openDoor(t.id,1);
  }
  // Mirror SCE 1502 in the explorer. The SCN initially displays both
  // models and the campaign runs its own init script after this setup.
  if (room==="M16_2") for (const id of [6,27]) {
    const flower=meshes.get(id);
    if (flower) flower.visible=(id===27)===state.switches.has("m16_4:22");
  }
  for (const handle of entries.values()) {
    if (handle.kind!==23) continue;
    const lift=entries.get(handle.link);
    if (lift?.kind!==22 || !lift.params[1]) continue;
    handle.switched=lift.switched;
    world.openDoor(handle.id,Number(handle.switched));
    if (lift.params[2]===handle.id) {
      handle.level=lift.level;
      handle.pos[1]=handle.origin[1]+lift.pos[1]-lift.origin[1];
      meshes.get(handle.id).position.fromArray(handle.pos);
    }
    if (records.has(key(handle)) || records.has(key(lift))) remember(handle);
  }
  // The two bridge sections can be interrupted after the plate has been
  // consumed. Rebuild the end stops from the authored anchors, never add
  // another full length to a section that was already extended.
  if (room==="M24_3" && entries.get(8)?.times===0) {
    for (const id of [17,10]) {
      const span=entries.get(id),mesh=meshes.get(id);
      if (span?.kind!==34 || !mesh) continue;
      mesh.position.fromArray(span.origin).add(new V(0,0,120).applyQuaternion(mesh.quaternion));
      span.switched=true;
      remember(span);
    }
  }

  const pits=[...entries.values()].filter(t=>t.kind===6);
  if(pits.length) world.layers.forEach((layer,level)=>{
    layer.trapAt=p=>pits.find(t=>t.active && t.times && t.level===level &&
      trapContains(t,layer,p,world.mechanisms?.jumpAreas??[]));
  });
  const traps=damageTraps(world,entries,meshes,host,remember);
  const routes=traversal(world,entries,meshes,host,translate,traps);
  const bodies=new Map();
  const soil=new Map();
  if (world.info.city==="M09") for (const floor of world.layers) {
    const data=atob(floor.floor),cells=[];
    for (let i=0;i<data.length;i++) if (data.charCodeAt(i)===2 && floor.heights[i]!==-99999) cells.push(i);
    soil.set(floor,cells);
  }
  function solid(t) {
    // PAL3 GeneralSceneObject gives the M15/2 boulder its own collider.
    if (room==="M15_2" && t.id===15) return true;
    if (world.info.city==="M22" && t.kind===25) return !t.params[0] && t.id!==45;
    if (t.kind===30) return !t.switched;
    if (t.kind===28) return t.params[0]===1 && !t.switched;
    if (t.kind===11) return !highBoxes;
    return !t.nonBlocking && (
      [12,13,15,26,36].includes(t.kind) || (t.kind===19 && !t.switched) ||
      (t.kind===23 && !t.params[2] && !(t.params[0] && t.switched)));
  }
  const bridge=[...entries.values()].find(t=>t.kind===34 && meshes.get(t.id)?.userData.key.endsWith("/_t.pol"));
  let upper=false,highBoxes=false;
  // Rebuild only the cells touched by mechanisms. Keep the original NAV
  // underneath so a removed obstacle never opens a wall or a cliff.
  function terrain() {
    for (const [layer,cells] of original) {
      for (const [index,y] of cells) layer.heights[index]=y;
      cells.clear();
    }
    bodies.clear();
    lotusTiles.clear();
    if (soil.size && [...entries.values()].some(t=>t.kind===31 && t.active && !records.has(key(t)))) {
      for (const [layer,indices] of soil) {
        const cells=new Map();
        original.set(layer,cells);
        for (const i of indices) {cells.set(i,layer.heights[i]);layer.heights[i]=-99999;}
      }
    }
    // Obstacles take precedence over walkable planks, regardless of SCN order.
    for (const t of [...entries.values()].sort((a,b)=>Number(solid(a))-Number(solid(b)))) {
      if (!t.active) continue;
      const obj=meshes.get(t.id),layer=world.layers[t.level];
      if (!obj || !layer) continue;
      const marker=obj.getObjectByName("switchMarker");
      if (marker) marker.visible=direct(t);
      const flower=t.kind===37;
      if (flower) {
        obj.visible=!state.switches.has("m16_4:22");
        const bud=buds.get(t.id);
        if (bud) bud.visible=!obj.visible;
        if (!obj.visible) continue;
      }
      const block=solid(t);
      // The Divine Tree master switch is itself a flower that the hero stands on.
      const round=flower || t.kind===38 || (t.kind===23 && t.params[2]===1);
      const top=t.kind===11 && highBoxes;
      const height=t.pos[1]+(top?63:0);
      const deck=top || round || [5,7,34,40].includes(t.kind) || (t.kind===19 && !t.times) ||
        (t.kind===22 && (t.params[3] || t.switched || t.traversable));
      if (!block && !deck) continue;
      // M11's bridge and the vine foot overlap on a single NAV layer.
      if (t===bridge && !upper) continue;
      // PoisonFogEffect.CollisionBounds is fixed. Sampling the expanding
      // particle batch when a switch rebuilds terrain can seal a whole path.
      const local=t.kind===12 && t.params[0]===1?new THREE.Box3(new V(-30,16,-24),new V(30,64,24)):
        t===bridge?new THREE.Box3(new V(-60,-18,-295),new V(60,2,-5)):bodyBox(obj);
      if (t.kind===19 && deck) local.set(new V(-45,-11,-32),new V(45,3,88));
      if (t.kind===7 && world.info.city==="M19") local.set(new V(-35,-18,-230),new V(35,2,230));
      if (t.kind===7 && room==="M17_3") local.set(new V(-35,-22,-190),new V(35,2,190));
      if (t.kind===34 && world.info.city==="M15") local.set(new V(-45,-18,-190),new V(45,38,190));
      if (t.kind===22) local.expandByVector(new V(room==="M19_2"?12:6,0,room==="M24_3" && t.id===18?12:6));
      if (t.kind===5) {
        const lip=world.info.city==="M20" || room==="M25_2" && t.id===7?2*TILE:TILE;
        local.expandByVector(new V(lip,0,lip));
      }
      if (local.isEmpty() && t.kind===12) local.set(new V(-32,-24,-32),new V(32,72,32));
      if (local.isEmpty()) continue;
      obj.updateWorldMatrix(true,false);
      const inverse=obj.matrixWorld.clone().invert();
      const box=local.clone().applyMatrix4(obj.matrixWorld);
      if (block) bodies.set(t,{local,inverse});
      const test=new V();
      if (!original.has(layer)) original.set(layer,new Map());
      const cells=original.get(layer),pad=block?2:0;
      const r=round ? Math.floor((Math.min(box.max.x-box.min.x,box.max.z-box.min.z)/TILE+1.5)/2) : 0;
      const cx=Math.floor((obj.position.x-layer.x)/TILE),cz=Math.floor((obj.position.z-layer.z)/TILE);
      if (t.kind===38) lotusTiles.set(t,{cx,cz,r});
      if (top) {
        const [x0,z0,x1,z1]=boxDeck(layer,t,cx,cz);
        for (let z=z0;z<=z1;z++) for (let x=x0;x<=x1;x++) {
          if (x<0 || x>=layer.w || z<0 || z>=layer.h) continue;
          const i=z*layer.w+x;
          if (!cells.has(i)) cells.set(i,layer.heights[i]);
          layer.heights[i]=height;
        }
        continue;
      }
      const minX=Math.max(0,Math.floor((box.min.x-pad-layer.x)/TILE));
      const minZ=Math.max(0,Math.floor((box.min.z-pad-layer.z)/TILE));
      const maxX=Math.min(layer.w-1,Math.floor((box.max.x+pad-layer.x)/TILE));
      const maxZ=Math.min(layer.h-1,Math.floor((box.max.z+pad-layer.z)/TILE));
      for (let z=minZ;z<=maxZ;z++) for (let x=minX;x<=maxX;x++) {
        if (round && (x-cx)**2+(z-cz)**2>r*r) continue;
        const i=z*layer.w+x,y=layer.heights[i];
        if (block && (y===-99999 || y<box.min.y-45 || y>box.max.y+12)) continue;
        if (block || deck && !round) {
          test.set(layer.x+(x+.5)*TILE,obj.position.y,layer.z+(z+.5)*TILE).applyMatrix4(inverse);
          if (test.x<local.min.x-pad || test.x>local.max.x+pad ||
              test.z<local.min.z-pad || test.z>local.max.z+pad) continue;
        }
        if (deck && !top && ![5,22,40].includes(t.kind) && t!==bridge && y!==-99999 && Math.abs(y-height)>30) continue;
        if (!cells.has(i)) cells.set(i,y);
        layer.heights[i]=block?-99999:height;
      }
    }
  }
  terrain();
  function remember(t) {
    const obj=meshes.get(t.id);
    if (obj) t.pos=obj.position.toArray();
    records.set(key(t),{active:t.active,pos:t.pos.slice(),level:t.level,
      times:t.times,switched:t.switched,yaw:obj?.rotation.y??0,shift:t.shift,traversable:t.traversable});
    if (t.switched) state.switches.add(key(t));else state.switches.delete(key(t));
  }
  function use(t) {
    if (t.times!==255) t.times=Math.max(0,t.times-1);
    t.switched=!t.switched;
    remember(t);
  }
  function near(t,p=player().position,level=host.level()) {
    if (!direct(t)) return false;
    if (t.kind===38) return lotusAt(p,level)===t;
    if (routes.climbs.has(t)) return routes.endAt(t,p,level)!=null;
    if (t.level!==level || t.kind===11 && highBoxes) return false;
    if (t.kind===26 || t.kind===41) return fieldReach(world,t,p,level);
    // Both banks of the Bishan sluice are NAV 0. Only the upper bank
    // reaches the handle, even where the mesh extends down the cliff.
    if (room==="M01_1" && t.kind===23 && t.id===9 && p.y<t.pos[1]-36) return false;
    const body=bodies.get(t);
    if (body && (t.kind===11 || t.kind===12 || t.kind===23)) {
      const q=p.clone().applyMatrix4(body.inverse);
      if (t.kind===11) return body.local.distanceToPoint(q)<=35;
      if (body.local.distanceToPoint(q)<=36) return true;
    }
    if (t.kind===40 && t.stops[level].distanceTo(p)<18) return true;
    if (gap(p,t)>reachMechanism(t)) return false;
    if (t.kind===15 && t.script) {
      const obj=meshes.get(t.id);
      return obj && new THREE.Box3().setFromObject(obj).distanceToPoint(p)<55;
    }
    if (Math.abs(t.pos[1]-p.y)<50) return true;
    // Some levers in the tower are anchored at the foot of a tall column.
    const lever=t.kind===23 && meshes.get(t.id);
    if (!lever) return false;
    const box=new THREE.Box3().setFromObject(lever);
    return p.y>=box.min.y-20 && p.y<=box.max.y;
  }
  function lotusAt(p=player().position,level=host.level()) {
    if (!lotusTiles.size) return;
    const l=world.layers[level];
    const x=Math.floor((p.x-l.x)/TILE),z=Math.floor((p.z-l.z)/TILE);
    for (const [t,{cx,cz,r}] of lotusTiles)
      if (direct(t) && t.level===level && Math.abs(p.y-t.pos[1])<26 && (x-cx)**2+(z-cz)**2<=r*r)
        return t;
  }
  function landed() {
    const t=lotusAt();
    if (t?.params[1]) {lotus=t;descent=true;standTime=0;}
  }
  function contact(dt=0) {
    const p=player().position;
    const current=lotusAt();
    if (current!==lotus) {
      lotus=current;standTime=0;descent=false;transfer=null;
      if (lotus) notify(lotus.params[0] ? (lotus.params[1]?"莲台上站立四秒上升，原地跳跃下降":"莲台上站立四秒上升") :
        "莲台上原地跳跃下降");
    }
    if (lotus && !pending.has(lotus.id)) {
      standTime+=dt;
      if (descent || (lotus.params[0] && standTime>=4)) {
        transfer={t:lotus,down:descent};
        standTime=0;descent=false;
        return lotus;
      }
    }
    const trap=routes.contact(p,host.level());
    if (trap) return trap;
    const t=touching(p);
    if (standing===t || pending.has(t?.id)) return;
    // A declined slide request must not consume the tile.
    standing=t?.kind===35?null:t;
    return t;
  }
  function touching(p) {
    const floor=world.layers[host.level()];
    return [...entries.values()].find(t=>{
      if (!t.active || !t.times || t.level!==host.level()) return false;
      if (t.kind===6) return floor.trapAt(p)===t;
      if (t.recovery || [32,35,39].includes(t.kind)) return inTrigger(t,floor,p);
      if (t.kind===11) {
        const body=bodies.get(t);
        return body && body.local.distanceToPoint(p.clone().applyMatrix4(body.inverse))<17;
      }
      if (t.kind===40 && near(t,p)) {
        // M15/A's upper NAV starts 50 units beyond the pedal centre.
        const dx=Math.max(floor.x-t.pos[0],t.pos[0]-floor.x-floor.w*TILE,0);
        const dz=Math.max(floor.z-t.pos[2],t.pos[2]-floor.z-floor.h*TILE,0);
        return gap(p,t)<Math.hypot(dx,dz)+22;
      }
      return [5,29,33].includes(t.kind) && near(t,p) &&
        gap(p,t)<(t.kind===29?24:t.kind===5?(t.params[0]?85:34):22);
    });
  }
  const shells=[...entries.values()].filter(t=>t.kind===29);
  function shell(p) {
    return shells.find(t=>t.level===host.level() && (t.active || state.cleared.has(key(t))) &&
      Math.abs(t.pos[1]-p.y)<34 && gap(p,t)<24);
  }
  // A positive overlay is a deck, bridge, box top or lift. Its NAV may
  // disappear with the next switch. Negative overlays are real obstacles.
  function onDeck(p) {
    const layer=world.layers[host.level()];
    return original.get(layer)?.has(sceneryCell(layer,p.x,p.z)) && ground(layer,p.x,p.z)!==null;
  }
  async function translate(obj,to,seconds,passengers=[],current=host.current) {
    const start=obj.position.clone(),delta=to.clone().sub(start);
    const riders=passengers.map(n=>[n,n.position.clone()]);
    await tween(seconds,f=>{
      if(!current()) return;
      obj.position.copy(start).addScaledVector(delta,f);
      for (const [n,p] of riders) n.position.copy(p).addScaledVector(delta,f);
    },true);
  }
  function pushPlan(t,obj,p) {
    const layer=world.layers[t.level];
    return planBox(t,obj,p,layer,original.get(layer),bodies);
  }
  async function pushBox(t,obj) {
    const p=player().position,plan=pushPlan(t,obj,p);
    if (!plan) return;
    const {start,hold,offset,dual,shift,previous}=plan;
    host.face(start);
    const before=p.clone(),actor=player(),current=()=>host.current() && actor===player() && t.active;
    let committed=false;
    try {
      await translate(actor,hold,hold.distanceTo(p)/90,[],current);
      if (!current()) return;
      sound("we025");
      await host.action("c06",1.7,f=>{
        if (!current()) return;
        p.copy(hold).addScaledVector(offset,f);
        obj.position.copy(start).addScaledVector(offset,f);
      });
      if (!current()) return;
      if (dual) {
        const door=entries.get(t.params[(shift || previous)<0?1:2]);
        if (!door?.active || door.kind!==30 || !door.times || pending.has(door.id)) return;
        const old=door.switched;
        await run(door.id,true);
        if (!current() || door.switched===old) return;
        t.shift=shift;
      }
      if (t.times!==255) t.times--;
      if (t.script) t.pos=obj.position.toArray();
      else remember(t);
      committed=true;
      terrain();
      // Back off after contact so another push requires fresh input.
      if (!t.script) {
        const end=p.clone().addScaledVector(offset,-20/offset.length());
        const layer=world.layers[t.level],y=ground(layer,end.x,end.z);
        if (y!==null && Math.abs(y-p.y)<26) {end.y=y;p.copy(end);}
      }
      if (t.script) await host.script(t.script);
    } finally {
      if (!committed) {
        obj.position.copy(start);
        if (host.current() && player()===actor) p.copy(before);
      }
    }
  }
  function commitChest(t,party) {
    if (!host.current() || host.party()!==party || !t.active || party.cleared.has(key(t))) return false;
    t.active=false;
    party.cleared.add(key(t));
    return true;
  }
  function boatChest(t) {
    const party=host.party();
    // Sailing consumes the contact even if the medicine stack is full.
    // All PAL3 river and sea chests are scriptless.
    if (t.kind!==41 || !t.times || pending.has(t.id) || !commitChest(t,party)) return;
    world.openDoor(t.id,1);
    giveSingle(party,t,host.game,sound,notify);
  }
  async function openSmallChest(t,obj) {
    const party=host.party();
    if (party.cleared.has(key(t)) || !canCollect(party,host.game,t.params[0],notify)) return;
    host.face(from(t.pos));
    sound("wg011");
    await Promise.all([host.action("c10"),tween(obj?.userData.duration || .6,f=>world.openDoor(t.id,f),true)]);
    if (!commitChest(t,party)) return;
    if (t.script) await host.script(t.script);
    giveSingle(party,t,host.game,sound,notify);
  }
  async function openChest(t,obj) {
    const party=host.party(),actor=host.role(),id=key(t);
    const chance=chestChance[t.element]?.[actor];
    if (chance==null || party.cleared.has(id)) return;
    const failures=party.chestFailures??=new Map(),count=failures.get(id)??0;
    host.face(from(t.pos));
    await host.action("c10");
    if (!host.current() || host.party()!==party || !t.active || count>=3) return;
    if (Math.floor(Math.random()*100)>chance) {
      failures.set(id,count+1);
      sound("wa004");
      if (count<2) return notify("宝箱未能打开。");
      if (!commitChest(t,party)) return;
      if (actor!==0) {
        changeFavor(party,actor,-2,"五灵宝箱损坏");
        sound("wa048");
      }
      world.breakChest(t.id);
      notify("宝箱损坏了。");
    } else {
      sound("wg011");
      await tween(obj?.userData.duration || .6,f=>world.openDoor(t.id,f),true);
      if (!commitChest(t,party)) return;
      // Each of the six slots is an independent item, including duplicates.
      const rewards=[],xp=[55,33,11][count];
      for (const id of t.params) {
        const item=host.game.items[id];
        if (id && item && grantItem(party.inventory,id,item)) rewards.push(item.name);
      }
      party.gainExperience(host.game,actor,xp);
      if (rewards.length) sound("wa006");
      if (rewards.length) notify("得到"+rewards.join("、")+"，获得经验 "+xp);
      else notify("获得经验 "+xp);
    }
    terrain();
  }
  async function run(id,linked=false,forward=false) {
    const t=entries.get(id),obj=meshes.get(id);
    if (!t || pending.has(id) || !t.times || !host.current()) return;
    if ((t.kind===26 || t.kind===41) && host.party().cleared.has(key(t))) return;
    if (!t.active && linked) {
      t.active=true;
      if (obj) obj.visible=true;
      remember(t);terrain();return;
    }
    if (!t.active) return;
    if (t.kind===13) return routes.push(t);
    if ([6,32,35,39].includes(t.kind)) {
      pending.add(id);
      try {await transport(world,t,meshes,host,translate,()=>{standing=t;});}
      finally {pending.delete(id);}
      return;
    }
    if (t.kind===22 && room==="M22_4") return;
    if (t.kind===28 && linked && t.params[0]===1) {
      if (t.switched) traps.stop(t);
      use(t);terrain();return;
    }
    if (t.kind===17 && linked && obj) {
      await world.playObject(id,tween);
      if (host.current()) use(t);
      return;
    }
    if (t.kind===0 && t.rect) {
      await host.script(t.script);
      if (host.current() && t.times!==255) use(t);
      return;
    }
    if (t.kind===36) {
      const pair=entries.get(t.link);
      const rocks=pair && pair!==t && pair.active && pair.kind===36 && pair.times?[t,pair]:[t];
      sound("wg009");
      await Promise.all(rocks.map(r=>{
        const mesh=meshes.get(r.id),to=mesh.position.clone();
        to.y=ground(world.layers[r.level],to.x,to.z)??player().position.y;
        return translate(mesh,to,1.1);
      }));
      if (!host.current()) return;
      for (const rock of rocks) use(rock);
      terrain();
      if (t.script) await host.script(t.script);
      return;
    }
    if (!linked && !near(t)) return;
    if (t.kind===15) return t.script?host.script(t.script):routes.climb(t);
    // Key doors delegate the condition to SCE. On success 124 calls back into
    // this same object for the physical animation.
    if (t.kind===23 && t.params[1]===2 && !linked) return host.script(t.script);
    pending.add(id);
    try {
      if (t.kind===41) return await openSmallChest(t,obj);
      if (t.kind===26) return await openChest(t,obj);
      if (t.kind===11 && obj) return await pushBox(t,obj);
      const [a,b,c]=t.params;
      const actor=player();
      if (t.kind===12) {
        if (host.role()!==a) return notify("我不能打开这个机关…");
        host.face(from(t.pos));
        await host.action("c07");
        if (!host.current()) return;
        sound(skillSounds[a]);
        if (a===1 && obj) {
          await tween(1.5,f=>obj.scale.setScalar(1-f),true);
        } else await tween(obj?.userData.duration??.6,f=>world.openDoor(id,f),true);
        if (!host.current()) return;
        t.active=false;
        if (obj) obj.visible=false;
        state.cleared.add(key(t));
      } else if (t.kind===23 || t.kind===19) {
        if (!linked) {
          host.face(from(t.pos));
          await host.action("c10");
        }
        if (t.sound) sound(t.sound);
        await tween(obj?.userData.duration??.55,f=>world.openDoor(id,t.switched?1-f:f),true);
      } else if (t.kind===38 && obj) {
        if (transfer?.t!==t || lotusAt()!==t) return;
        const up=!transfer.down;
        transfer=null;
        if (!(up?a:b)) return;
        const center=obj.position.clone();
        center.y=actor.position.y;
        if(!await boardStep(host,translate,center)) return;
        const end=obj.position.clone();
        end.y+=up?200:-200;
        await translate(obj,end,3,[actor]);
        if (host.current()) await host.script(up?a:b);
        return;
      } else if (t.kind===40 && obj) {
        if (!await elevator(t,obj,host,translate)) return;
      } else if (t.kind===5 && obj) {
        if (t.sound) sound(t.sound);
        if (await ride(world,t,obj,host,translate,linked,forward)) {
          t.locked=false;
          remember(t);terrain();
        }
        return;
      } else if ((t.kind===29 || t.kind===33) && obj) {
        const turtle=t.kind===29;
        if (turtle && host.count()<a) return notify("重量不够");
        const center=obj.position.clone();
        center.y+=turtle?26:5;
        if (!linked && !await boardStep(host,translate,center)) return;
        if (turtle) {
          sound("we026");
          await tween(obj.userData.duration??.6,f=>world.openDoor(id,f),true);
          if(!host.current()) return;
          sound("wg005");
        } else if (t.sound) sound(t.sound);
        const end=obj.position.clone();
        end.y=t.origin[1]-(turtle?7:5);
        await translate(obj,end,turtle?2.5:2,linked?[]:[actor]);
        if (turtle) t.times=1;
      } else if (t.kind===7 && obj) {
        sound("wg004");
        const start=obj.rotation.y;
        await tween(3.5,f=>obj.rotation.y=start+Math.PI*(1-Math.cos(Math.PI*f))/4,true);
      } else if (t.kind===22 && obj) {
        if (t.sound) sound(t.sound);
        const riders=[],carried=c && entries.get(c),passenger=c && meshes.get(c);
        if (passenger) riders.push(passenger);
        const box=new THREE.Box3().setFromObject(obj),p=actor.position;
        const aboard=host.level()===t.level && Math.abs(p.y-t.pos[1])<40 &&
          p.x>=box.min.x && p.x<=box.max.x && p.z>=box.min.z && p.z<=box.max.z;
        if (aboard) {
          host.gait?.(false);
          riders.push(actor);
        }
        const end=obj.position.clone();end.y=t.switched?t.origin[1]:a;
        await translate(obj,end,2.5,riders);
        if (!host.current()) return;
        if (b && world.layers.length>1) {
          t.level=1-t.level;
          if (aboard) host.layer(t.level);
        }
        t.traversable=true;
        if (carried) {carried.level=t.level;remember(carried);}
      } else if (t.kind===31 && obj) {
        sound("wc007");
        const end=obj.position.clone();end.y=a;
        await translate(obj,end,4);
        if (host.current()) {
          if (world.info.city==="M09") obj.visible=t.active=false;
          remember(t);terrain();
        }
        return;
      } else if (t.kind===30 && obj) {
        sound("wg005");
        const end=obj.position.clone();
        end.y=t.switched?t.origin[1]:end.y-new THREE.Box3().setFromObject(obj).getSize(new V()).y-10;
        await translate(obj,end,2);
      } else if (t.kind===34 && obj) {
        sound("wg005");
        await translate(obj,obj.localToWorld(new V(0,0,120)),1.5);
      } else return;
      if (!host.current()) return;
      // A handle and its lift are one operation. No upper-stop handle
      // state may leak into a new scene while the deck is still moving.
      if (t.kind===23 && entries.get(t.link)?.kind===22 && entries.get(t.link).params[1]) {
        const lift=entries.get(t.link),before=lift.switched;
        await run(t.link,true);
        if (host.current() && lift.switched!==before) {use(t);terrain();}
        return;
      }
      use(t);
      terrain();
      if (t.script && (!linked || t.kind===22 || t.kind===23 && b===1)) await host.script(t.script);
      if (t.link!==65535 && host.current()) {
        // Pal3.Unity ToggleSwitchObject delays the linked Penglai gate.
        if (room==="M06_2" && t.kind===23) {
          await tween(1,()=>{},true);
          if (!host.current()) return;
        }
        if (entries.has(t.link)) await run(t.link,true);
        else if (meshes.has(t.link)) await world.playObject(t.link,tween);
      }
    } finally {pending.delete(id);}
  }
  function elevation(y) {
    if (room==="M24_3" && highBoxes!==(y>90)) {
      highBoxes=y>90;
      terrain();
    }
    if (bridge && upper!==(y>bridge.pos[1]-100)) {
      upper=!upper;
      terrain();
    }
  }
  function canPush(t,p,direction=0) {
    const obj=meshes.get(t.id);
    const plan=t.kind===11 && obj && pushPlan(t,obj,p);
    if (!plan) return false;
    if (Array.isArray(direction)) return plan.offset.x*direction[0]+plan.offset.z*direction[1]>plan.offset.length()*.9;
    return !direction || plan.shift-plan.previous===direction;
  }
  function restorePlayer() {
    const p=player().position,level=host.level(),layer=world.layers[level];
    elevation(p.y);
    const boxes=[...bodies].filter(([t])=>t.kind===11 && t.level===level).map(([,b])=>b);
    if (boxes.length) recoverBoxContact(layer,p,boxes,original.get(layer));
  }
  return {refreshFlowers:terrain,near,shell,canPush,contact,run,boatChest,routes,elevation,restorePlayer,lotusAt,landed,onDeck,touching,has:id=>entries.has(id),
    get movingPlatform() {
      for (const id of pending) if ([5,7,22,23,29,32,33,38,39,40].includes(entries.get(id)?.kind)) return true;
      return false;
    },
    tick(dt,active=true) {
      if(!active && standing?.kind===6 && (host.level()!==standing.level ||
          !trapContains(standing,world.layers[standing.level],player().position,world.mechanisms?.jumpAreas??[]))) standing=null;
      traps.tick(dt,active);
      routes.tick(dt);
      if ((bridge || room==="M24_3") && player()) elevation(player().position.y);
      for (const [root,update] of fogs) if (root.visible) update(dt);
    },
    save(id) {
      const t=entries.get(id);
      if (t) {remember(t);terrain();}
    }
  };
}
