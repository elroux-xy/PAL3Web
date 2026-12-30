import {jumpLanding,jumpPose,jumpZones} from "./maze-jump.js";
import {inTrigger} from "./maze-traps.js";
import * as THREE from "three";
import {mechanisms,direct,mechanismLabel,reachMechanism} from "./maze.js";
import {ground,placeOnFloor} from "./navigation.js";
import {tilePoint} from "./exploration.js";
import {spellEffects} from "./combat-spells.js";
import {ScriptMachine} from "./sce.js";

const V=THREE.Vector3;
const $=id=>document.getElementById(id);

// Explorer state is isolated from the campaign, even when visiting the same SCN.
export function mazeExplorer(world,camera,journey,state,host) {
  const {objects,programs}=world.mechanisms;
  if (world.info.city==="M16") journey.syncTreeExits(state);
  const zones=world.layers.map((l,i)=>jumpZones(world,i).map(rect=>({rect})));
  const props=new Map(world.scene.children.map(n=>[n.userData.objectId,n]));
  const jobs=new Set();
  let walking=false,busy=false,reacting=false,nearby,notice,preferred,stopped=false,shake=0;
  function notify(text) {
    $("worldMessage").textContent=text;
    clearTimeout(notice);
    notice=setTimeout(()=>{if (!stopped) $("worldMessage").textContent="";},2200);
  }
  function tween(duration,update=()=>{}) {
    if (stopped) return Promise.resolve();
    return new Promise(resolve=>jobs.add({duration,update,resolve,time:0}));
  }
  // Town recovery plates are SCN walk-on events. Let their SCE control the
  // timing, turns, target, stat changes and walk off the trigger rectangle.
  const spring=objects.find(t=>t.recovery),textures=new Map();
  if (spring) {
    const stops=programs[spring.script].ops.filter(([,op])=>op===20).map(([,,args])=>
      tilePoint(world.layers[spring.level],args.slice(1,3)));
    if (stops.length===2) {
      const [center,outside]=stops;
      $("landing").add(new Option("全队回复台 · 台前","spring"));
      journey.placements.set("spring",()=>({point:outside.clone(),level:spring.level,
        heading:Math.atan2(outside.x-center.x,outside.z-center.z)}));
    }
  }
  let effect,target,clock=0;
  function texture(url) {
    if (!textures.has(url)) textures.set(url,new THREE.TextureLoader().loadAsync(url).then(t=>{
      t.colorSpace=THREE.SRGBColorSpace;
      t.wrapS=t.wrapT=THREE.RepeatWrapping;
      return t;
    }));
    return textures.get(url);
  }
  async function recover(op,id,x,y) {
    const hero=host.hero(),p=hero.root.position;
    if (op===20 && id===-1) {
      const layer=world.layers[host.level()],to=tilePoint(layer,[x,y]),from=p.clone();
      to.y=ground(layer,to.x,to.z);
      if (to.y===null || to.distanceToSquared(from)<.01) return;
      hero.face(to);
      walking=true;
      try {await tween(from.distanceTo(to)/80,f=>p.lerpVectors(from,to,f));}
      finally {walking=false;}
    }
    if (op===71) walking=false;
    if (op===142) target=new V(id,x,y);
    if (op===144) target=p.clone();
    if (op===143) {
      effect??=spellEffects(world.scene,camera,host.game,host.api,texture,
        {prepare:()=>{},play:host.sound},
        {context:"story",lights:world.lights,renderer:host.renderer,placed:world.rituals.owns});
      const data=await effect.prepare(-id);
      if (!stopped && data) effect.spawn(data,{source:target??p,recovery:p},clock);
      target=null;
    }
    if (op===68) host.notify(id);
    if (op===54) host.party().partyCommand(host.game,op,[id,x]);
  }
  const vm=new ScriptMachine(programs,(op,[id,x,y,z,time])=>{
    if (stopped) return;
    const obj=props.get(id);
    if (op===1) return tween(id);
    if (spring && vm.script===spring.script && op!==23) return recover(op,id,x,y);
    if (op===74) return maze.routes.climb(objects.find(t=>t.id===id),x);
    if (op===203 && id===-1) host.layer(x);
    if (op===21 && id===-1) {
      const layer=world.layers[host.level()],point=tilePoint(layer,[x,y]);
      point.y=ground(layer,point.x,point.z);
      if (point.y!==null) host.hero().root.position.copy(point);
    }
    if (op===23 && id===-1) host.hero().face(host.hero().root.position.clone()
      .add(new V(Math.sin(x*Math.PI/4),0,Math.cos(x*Math.PI/4))));
    if (op===63) {
      const exit=programs[vm.script]?.exit;
      if (exit) host.leave(exit);
      return;
    }
    if (op===22 && id===-1 && x==="c10") return host.hero().perform(x,tween);
    if (op===210 && id===-1) {
      const actor=host.hero();
      actor.face(actor.root.position.clone().add(new V(Math.sin(x*Math.PI/4),0,Math.cos(x*Math.PI/4))));
    }
    if (op===68) notify(id);
    if (op===79) host.sound(id,x);
    if (op===85) {
      host.ambient?.(id,!!x);
      if (obj) obj.visible=!!x;
      const entry=objects.find(t=>t.id===id);
      if (entry) {entry.active=!!x;maze.save(id);}
    }
    if (op===90 && obj) {
      const start=obj.position.clone(),delta=new V(x,y,z);
      return tween(time,f=>obj.position.copy(start).addScaledVector(delta,f)).then(()=>maze.save(id));
    }
    if (op===124) return maze.has(id)?maze.run(id,true):world.playObject(id,tween);
    if (op===118) return tween(id,f=>{shake=Math.sin(f*40)*x*(1-f);});
  },Math.random,state);
  vm.scope=world.info.city.toLowerCase();
  vm.locals=state.locals;
  const maze=mechanisms(world,objects,state,camera,{
    ...host,gait:walk=>{walking=walk;},player:()=>host.hero().root,face:p=>host.hero().face(p),current:()=>!stopped,
    action:(clip,wait,move)=>host.hero().perform(clip,tween,wait,move),tween,notify,
    async react() {
      reacting=busy=true;
      try {await host.hero().perform("z05",tween);}
      catch (error) {if (!stopped) console.warn("迷宫受击动作加载失败",error);}
      finally {reacting=busy=false;}
    },
    async script(id) {
      if (!programs[id]) return;
      // The southeast gate reads the ice woman's story flag. The other
      // gate keeps its own switch (32815) in the maze session.
      if (vm.scope==="m17" && id===500) vm.globals.set(32812,host.party().globals.get(32812)??0);
      await vm.run(id);
    }
  });
  for (const t of objects.filter(t=>t.kind===13 && t.active)) {
    const key="ram"+t.id;
    $("landing").add(new Option("冲撞机关 · "+t.id,key));
    journey.placements.set(key,()=>{
      const obj=props.get(t.id),layer=world.layers[t.level];
      if (!obj) return;
      for (const z of [84,60,42,30]) {
        const point=obj.localToWorld(new V(0,0,z));
        const y=ground(layer,point.x,point.z);
        if (y!==null && Math.abs(y-t.pos[1])<25 && placeOnFloor(layer,point) && Math.abs(point.y-t.pos[1])<25)
          return {point,heading:obj.rotation.y,level:t.level};
      }
    });
  }
  for (const t of objects.filter(t=>direct(t) || t.locked)) {
    const key="mechanism"+t.id;
    $("landing").add(new Option(mechanismLabel(t)+" · "+t.id,key));
    journey.placements.set(key,()=>{
      if (t.locked) {notify("请先启动浮台开关");return;}
      preferred=t;
      const foot=maze.routes.climbs.get(t)?.[0];
      if (foot) {
        maze.elevation(foot.point.y);
        return {...foot,heading:props.get(t.id).rotation.y};
      }
      const layer=world.layers[t.level],center=new V(...t.pos);
      if (!layer) return;
      if (t.kind===11) {
        maze.elevation(center.y);
        for (const heading of [-Math.PI/2,0,Math.PI/2,Math.PI]) {
          const d=t.script?63:46;
          const point=center.clone().add(new V(Math.sin(heading)*d,0,Math.cos(heading)*d));
          if (placeOnFloor(layer,point) && maze.near(t,point,t.level) && maze.canPush(t,point))
            return {point,heading,level:t.level};
        }
      }
      for (const scale of [1,1.3,1.6,1.9]) for (let i=0;i<16;i++) {
        const heading=i*Math.PI/8;
        const offset=t.kind===29?18:reachMechanism(t)*.78*scale;
        const point=center.clone().add(new V(Math.sin(heading)*offset,0,Math.cos(heading)*offset));
        if (ground(layer,point.x,point.z)!==null && placeOnFloor(layer,point) &&
            // Prefer the bank so selecting a preview does not board the carrier.
            (t.kind!==5 || Math.hypot(point.x-center.x,point.z-center.z)>=36) &&
            maze.near(t,point,t.level))
          return {point,heading,level:t.level};
      }
      const point=center.clone();
      if (placeOnFloor(layer,point)) return {point,heading:0,level:t.level};
    });
  }
  async function interact(t=nearby,automatic=false) {
    if (busy || stopped || !t) return;
    if (!automatic && !maze.near(t)) return notify("请靠近机关");
    if (!automatic && t.kind===38) return t.params[1]?jump():notify("请在莲台上站立四秒");
    preferred=null;
    busy=true;
    $("speak").hidden=true;
    $("worldView").dataset.mechanism=t.id;
    try {
      await maze.run(t.id);
      if (stopped) return;
      if (world.info.city==="M16" && world.info.code==="4" && t.id===22) {
        journey.syncTreeExits(state);
        host.layer(host.level());
      }
      for (const entry of objects) {
        const option=$("landing").querySelector('[value="mechanism'+entry.id+'"]');
        if (option) option.disabled=!direct(entry);
      }
    } catch(error) {
      if (!stopped) {notify(error.message);console.error(error);}
    } finally {
      busy=false;
      if (!stopped) {
        host.follow();
        delete $("worldView").dataset.mechanism;
      }
    }
  }
  function tick(dt,active) {
    clock+=dt*1000;
    effect?.update(clock);
    maze.tick(dt,(reacting || active && !busy) && !journey.locked);
    if(busy) host.hero().stepPose(walking,dt);
    if (busy || jobs.size) {
      for (const j of jobs) {
        j.time+=dt;
        const f=j.duration?Math.min(1,j.time/j.duration):1;
        j.update(f);
        if (f===1) {jobs.delete(j);j.resolve();}
      }
      return;
    }
    nearby=null;
    if (!active || journey.locked) return;
    const p=host.hero().root.position;
    const step=maze.contact(dt);
    if (step) {interact(step,true);return;}
    const shell=maze.shell(p);
    if (shell && !shell.times) p.y=shell.pos[1]+26;
    const d=t=>p.distanceToSquared(new V(...t.pos));
    if (preferred && !maze.near(preferred)) preferred=null;
    nearby=preferred??objects.filter(t=>maze.near(t)).sort((a,b)=>d(a)-d(b))[0];
    if (nearby) {
      const button=$("speak");
      button.hidden=button.disabled=false;
      button.textContent="E · "+mechanismLabel(nearby);
    }
  }
  function canJump() {
    const level=host.level(),p=host.hero().root.position,layer=world.layers[level];
    return !!maze.lotusAt()?.params[1] || zones[level].some(a=>inTrigger(a,layer,p)) && !layer.trapAt?.(p);
  }
  async function jump() {
    if(busy || stopped || journey.locked) return;
    const hero=host.hero(),p=hero.root.position,level=host.level(),layer=world.layers[level];
    const areas=jumpZones(world,level);
    const end=maze.lotusAt()?.params[1]?p.clone():jumpLanding(layer,p,hero.facing,areas,world.people.children,level);
    if(!end) return notify("请在跳跃区面向可落脚的对岸");
    const start=p.clone();
    busy=true;
    try {
      await hero.perform("c04",tween,2.5,f=>jumpPose(p,start,end,f));
      if (!stopped) maze.landed();
    } catch(error) {
      if(!stopped) {p.copy(start);notify(error.message);}
    } finally {busy=false;}
  }
  return {tick,interact,jump,canJump,boatChest(t) {
      maze.boatChest(t);
      const option=$("landing").querySelector('[value="mechanism'+t.id+'"]');
      if (option) option.disabled=!direct(t);
    },get shake(){return shake;},async initialize() {
      const {init}=world.mechanisms;
      if (init) await vm.run(init);
      // Restoring the underground drain in older saves also silences its water.
      if (world.info.city==="M09" && world.info.code==="2" && state.switches.has("m09_2:15"))
        await vm.run(500);
    },climbs:maze.routes.climbs,portal:maze.routes.portal,elevation:maze.elevation,restorePlayer:maze.restorePlayer,
    onDeck:maze.onDeck,touching:maze.touching,async resume(arrival) {
      busy=true;
      Object.assign(programs,arrival.scripts);
      try {
        for (const id of arrival.resume) if (!stopped) await vm.run(id);
      } finally {busy=false;}
    },get nearby(){return nearby;},get busy(){return busy;},
    pick(ray) {
      const choices=objects.filter(t=>direct(t) && (t.level===host.level() || maze.routes.climbs.has(t)) && props.get(t.id)?.visible);
      let node=ray.intersectObjects(choices.map(t=>props.get(t.id)),true)[0]?.object;
      while (node && node.userData.objectId==null) node=node.parent;
      return choices.find(t=>t.id===node?.userData.objectId);
    },
    dispose() {
      stopped=vm.cancelled=true;
      effect?.dispose();
      for (const promise of textures.values()) promise.then(t=>t.dispose(),()=>{});
      delete $("worldView").dataset.mechanism;
      clearTimeout(notice);
      for (const j of jobs) j.resolve();
      jobs.clear();
    }};
}
