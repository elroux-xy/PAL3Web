import {Vector3} from "three";
import {terrain,sceneryCell,TILE} from "./navigation.js";
import {route,open,clearStep,stairs,landing,distance} from "./monster-navigation.js";

// PAL3 always uses FindRadiusL. GDB controls the leash and movement speeds.
function monster(root,layers,field,preview) {
  const data=root.userData,p=root.position,spawn=data.level,home=p.clone();
  // The SCN anchor controls detection. Only return paths use the resolved spawn.
  const anchor=data.authoredSpawn?new Vector3(...data.authoredSpawn):home;
  const range=[400,400,600,1000][field.rangeLevel]??1000;
  const walk=[0,30,50,100][field.walkLevel]??100;
  const run=[160,210,240][field.chaseLevel]??240;
  const canWander=walk && field.rangeLevel && !root.patrol && [0,1,2].includes(data.behaviour);
  const velocity=new Vector3(),heading=new Vector3(),wander=new Vector3(),screen=new Vector3();
  let mode="patrol",path=[],delay=0,target,portal,crossing,walking=false;
  const moving=value=>{
    walking=value;
    root.moving?.(value);
  };
  function clear() {
    path=[];delay=0;target=crossing=undefined;
  }
  function change(next) {
    if (next===mode) return;
    if (mode==="patrol" && root.patrol && walking)
      velocity.set(Math.sin(root.rotation.y)*walk,0,Math.cos(root.rotation.y)*walk);
    mode=next;clear();root.patrol?.reset();
    if (mode==="patrol") {
      velocity.set(0,0,0);
      wander.set(-Math.sin(root.rotation.y),0,Math.cos(root.rotation.y));
    }
  }
  function restore(saved) {
    clear();velocity.set(0,0,0);
    const i=saved?.portal;
    portal=walk && data.level===1-spawn && Number.isInteger(i) &&
      layers[spawn]?.portals?.[i] && layers[data.level]?.portals?.[i]?i:undefined;
    if (!layers[data.level] || data.level!==spawn && portal==null) {
      data.level=spawn;p.copy(home);
    }
    const layer=layers[data.level];
    if (!layer) return;
    if (data.authoredSpawn && data.level===spawn && distance(p,anchor)<.001 && open(layer,home))
      p.copy(home);
    // Old saves can put a patrol in the wall margin or above a sloping tile.
    if (!open(layer,p)) {
      let best=Infinity,point;
      for (let x=-1;x<=1;x++) for (let z=-1;z<=1;z++) {
        const q=p.clone();q.x+=x*TILE;q.z+=z*TILE;
        q.y=terrain(layer,q.x,q.z);
        if (open(layer,q) && p.distanceTo(q)<best) {best=p.distanceTo(q);point=q;}
      }
      if (point) p.copy(point);
      else {p.copy(home);data.level=spawn;portal=undefined;}
    }
    p.y=terrain(layers[data.level],p.x,p.z)??p.y;
    mode=walk && (portal!=null || saved?.returning)?"return":"patrol";
    moving(false);
  }

  // Role::Wander uses local axes and a normalized 3D jitter sample.
  function roam(layer,dt) {
    const sample=()=>Math.random()*2-1;
    heading.set(sample(),sample(),sample()).normalize().setY(0);
    wander.addScaledVector(heading,.2).normalize();
    const x=Math.sin(root.rotation.y),z=Math.cos(root.rotation.y);
    heading.set(x*(1.414+wander.z)+z*wander.x,0,z*(1.414+wander.z)-x*wander.x)
      .multiplyScalar(80).clampLength(0,120);
    const back=anchor.clone().sub(p).setY(0);
    const excess=Math.hypot(velocity.x*1.4-back.x,velocity.z*1.4-back.z)-range/10;
    if (excess>0) {
      back.normalize();wander.set(-back.x,0,back.z);
      heading.addScaledVector(back,excess*1.4).clampLength(0,400);
    }
    velocity.addScaledVector(heading,dt).clampLength(0,walk*.5);
    const q=p.clone().addScaledVector(velocity,dt);
    if (velocity.lengthSq() && clearStep(layer,p,q)) {
      root.rotation.y=Math.atan2(velocity.x,velocity.z);
      p.copy(q);p.y=terrain(layer,p.x,p.z);
      return moving(true);
    }
    if (velocity.lengthSq() && clearStep(layer,p,p.clone().addScaledVector(velocity,-dt))) {
      root.rotation.y=Math.atan2(-velocity.x,-velocity.z);
      wander.set(velocity.x,0,-velocity.z).normalize();
    }
    velocity.set(0,0,0);moving(false);
  }
  function planStairs(level,hero) {
    const pair=stairs(layers,level,p,portal);
    if (!pair) return false;
    if (portal==null) {
      const back=landing(layers,1-level,pair.i,pair.exit);
      if (!back || !route(layers[level],back,home) || !route(layers[1-level],pair.exit,hero)) return false;
    }
    const steps=route(layers[level],p,pair.entry);
    if (!steps) return false;
    crossing=pair.i;path=steps;
    return true;
  }
  function flee(layer,hero) {
    const d=distance(p,hero),angle=d?Math.atan2(p.x-hero.x,p.z-hero.z):root.rotation.y;
    for (let length=144;length>=9;length/=2) {
      let best=d,choice;
      for (const turn of [0,-1,1,-2,2,-3,3]) {
        const q=p.clone(),a=angle+turn*Math.PI/6;
        q.x+=length*Math.sin(a);q.z+=length*Math.cos(a);
        if (distance(q,hero)<=best) continue;
        const steps=route(layer,p,q,true);
        if (!steps?.length) continue;
        if (!turn) return steps;
        best=distance(q,hero);choice=steps;
      }
      if (choice) return choice;
    }
    return [];
  }
  function step(dt,hero,current,camera,detect,evade) {
    if (!root.visible || data.scripted || data.speaking) return;
    const level=data.level,layer=layers[level];
    if (!layer) return;
    screen.copy(p).project(camera);
    if (Math.max(Math.abs(screen.x),Math.abs(screen.y),Math.abs(screen.z))>1) return moving(false);
    const same=current===layer,d=distance(p,hero),away=distance(anchor,p);
    const pursuing=mode==="chase" || mode==="evade";
    const front=Math.sin(root.rotation.y)*(hero.x-p.x)+Math.cos(root.rotation.y)*(hero.z-p.z);
    delay-=dt;
    if (pursuing) {
      if (!detect || (evade?d>560:away>range)) change(walk?"return":"patrol");
      else change(evade?"evade":"chase");
    } else if (same && detect && (evade || away<=range) && distance(hero,anchor)<=.8*range &&
        open(layer,p) && (d<120 || d<400 && front>.7*d && route(layer,p,hero,true))) {
      change(evade?"evade":"chase");
    }
    if (mode==="chase" || mode==="evade") {
      if (!same) {
        if (mode==="evade" || !walk || level!==spawn || crossing==null && !planStairs(level,hero))
          change(walk?"return":"patrol");
      } else {
        if (crossing!=null) clear(); // player turned back before the crossing
        if (preview && mode==="chase" && d<24 && Math.abs(p.y-hero.y)<35 && route(layer,p,hero,true)) {
          clear();velocity.set(0,0,0);return moving(false);
        }
        if (delay<=0) {
          const cell=sceneryCell(layer,hero.x,hero.z);
          if (mode==="evade") path=flee(layer,hero);
          else if (!path.length || target!==cell) path=route(layer,p,hero)??[];
          target=cell;delay=.25;
        }
      }
    }
    if (mode==="patrol") {
      if (root.patrol) return moving(root.patrol.step(dt));
      if (canWander) return roam(layer,dt);
      return moving(false);
    }
    if (mode==="return" && !path.length && crossing==null && delay<=0) {
      if (portal!=null) {
        if (!planStairs(level)) delay=1;
      } else {
        path=route(layer,p,home)??[];
        if (!path.length) change("patrol");
      }
    }
    const speed=mode==="return"?walk:run;
    if (!path.length) velocity.set(0,0,0);
    else if (mode==="return" || pursuing) {
      heading.subVectors(path[0],p).setY(0).setLength(speed);
      velocity.addScaledVector(heading.sub(velocity).clampLength(0,800),dt).clampLength(0,speed);
    }
    let remaining=Math.min(18,dt*velocity.length()),moved=false;
    while (path.length && remaining>0) {
      const q=path[0],length=distance(p,q);
      if (!clearStep(layer,p,q)) {
        clear();delay=.25;velocity.set(0,0,0);
        break;
      }
      if (length>.001) {
        root.rotation.y=Math.atan2(q.x-p.x,q.z-p.z);
        p.lerp(q,Math.min(1,remaining/length));
        p.y=terrain(layer,p.x,p.z)??p.y;moved=true;
      }
      if (length>remaining) break;
      path.shift();remaining-=length;
    }
    moving(moved);
    if (!path.length && crossing!=null) {
      const exit=landing(layers,level,crossing,p);
      if (exit) {
        data.level=1-level;p.copy(exit);
        portal=data.level===spawn?undefined:crossing;
      }
      clear();
      if (!exit) {change("return");delay=1;}
    }
  }
  return {step,restore,save:()=>({portal,returning:!!walk && portal==null && mode!=="patrol"})};
}

export function fieldMonsters(world,area,game) {
  const actors=[];
  for (const root of world.people.children) {
    const {actorId,hostile,monster:id}=root.userData;
    if (!hostile) continue;
    const first=id || area?.monsters?.[actorId]?.ids.find(Boolean);
    const field=game.monsters.find(m=>m.id===first)?.field;
    if (!field) continue;
    root.fieldAI=monster(root,world.layers,field,!area);
    actors.push(root);
  }
  return (dt,hero,layer,camera,effects,grace)=>{
    const detect=!grace && !effects.has(6402),evade=effects.has(6404);
    let changed=false;
    for (const actor of actors) {
      const before=actor.userData.level;
      actor.fieldAI.step(dt,hero,layer,camera,detect,evade);
      if (actor.userData.level!==before) changed=true;
    }
    return changed;
  };
}
