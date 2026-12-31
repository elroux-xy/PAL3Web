import {storyModels} from "./game-state.js";
import {requiredTexture} from "./network.js";
import {assetURL} from "./resources.js";
import * as THREE from "three";
import {swordMesh,socketMotion} from "./sword.js";
import {createClip} from "./motion.js";
import {ground,terrain,stepAt,TILE} from "./navigation.js";
import {tilePoint} from "./exploration.js";
import {outfit} from "./hd-models.js";
import {casualBodyIndex,fieldCasual} from "./casual-outfit.js";

// PAL3 ActorConstants. Some unarmed actions (hurt, faint, use item, flee)
// have animated hand tags too. Only the armed actions use the equipped POL.
const armed=new Set(["z01","z02","z03","z04","z061","z06","z09","z10","z13","z14","z141","z142","z15","z17","z20"]);
const owners=new Map([["101",0],["104",1],["105",2],["106",2],["107",3],["102",4]]);

function weaponLibrary(api,loader) {
  const cache=new Map();
  return (item,name)=>{
    if (!item?.model || item.kind!==11) return null;
    const code=item.model.toUpperCase();
    const key=code.startsWith("JT")?code:code+item.image;
    const path=key+(name==="z02" && item.weaponType===7?"?z02=true":"");
    if (!cache.has(path)) {
      const entry={};
      entry.pending=api("swords/"+path).then(async info=>{
        const map=await requiredTexture(loader,assetURL("texture/"+info.pack+"/"+info.map.id));
        map.colorSpace=THREE.SRGBColorSpace;
        entry.mesh=swordMesh(info,map);
      }).catch(error=>{
        // A missing optional prop must not interrupt a parallel dialogue.
        cache.delete(path);
        console.warn("剧情武器加载失败",key,error);
      }).finally(()=>entry.pending=null);
      cache.set(path,entry);
    }
    return cache.get(path);
  };
}

// Action files can replace the entire mesh, including props and another
// character. Only the immutable samples and textures are shared by actors.
export async function actorFactory(api,data,equipped) {
  const actions=new Map(),textures=new Map();
  const loader=new THREE.TextureLoader();
  const weapon=weaponLibrary(api,loader);
  for (const id of Object.values(data.skins))
    textures.set(id,requiredTexture(loader,assetURL("texture/"+data.pack+"/"+id)));
  const jobs=Object.entries(data.actions).flatMap(([role,list])=>Object.entries(list).map(([name,id])=>async()=>{
    const model=await api("model/"+data.pack+"/"+id+"?animation=true");
    for (const m of model.materials) {
      // Q09's 274/37.mv3 includes a part with an empty texture slot.
      if (m.id==null || textures.has(m.id)) continue;
      textures.set(m.id,requiredTexture(loader,assetURL("texture/"+data.pack+"/"+m.id)));
    }
    const hands=equipped && owners.has(role) && armed.has(name) ?
      [model.sockets?.tag_weapon1,model.sockets?.tag_weapon2]
        .map((keys,hand)=>keys?.length && {motion:socketMotion(keys),hand}).filter(Boolean) : [];
    actions.set(role+name,{model,clip:createClip(model),hands});
  }));
  for (let i=0;i<jobs.length;i+=5) await Promise.all(jobs.slice(i,i+5).map(job=>job()));
  await Promise.all(Array.from(textures,async ([id,promise])=>{
    const tex=await promise;
    tex.colorSpace=THREE.SRGBColorSpace;
    textures.set(id,tex);
  }));
  function actor(role) {
    const shade=data.shade??new THREE.Color();
    const idle=actions.has(role+"c01")?"c01":actions.has(role+"z0")?"z0":"z1";
    const walk=actions.has(role+"z4")?"z4":"z3";
    const root=new THREE.Group(),poses=new Map(),layouts=new Map();
    // SCE 42 and manual form changes reuse the same actor. Cached poses
    // must keep their own form even after role changes again.
    const outfits=new Map();
    function costume() {
      if(!outfits.has(role)) outfits.set(role,fieldCasual(role,shade));
      return outfits.get(role);
    }
    let active,elapsed=0,loop=-1,hd=false,pausedPose=false,playingPose=false;
    const obj={root,role,shade,auto:true,
      get body(){return active.group;},
      get gaitClip(){return obj.action==="c02" || obj.action==="c03"?active.clip:null;},
      get gaitTime(){return elapsed;},
      get loopCount(){return pausedPose?0:loop;},
      get pausedPose(){return pausedPose;},
      // A non-looping SCN Hold starts on frame zero. It is independent
      // of an SCE -2 action, which plays up to an MV3 hold event.
      scenePose(name,repeat){
        play(name);
        pausedPose=!repeat;
      },
      playScenePose(){
        if (!pausedPose) return;
        elapsed=0;playingPose=true;
      },
      // Saves are taken outside cutscenes. Keep persistent loops and holds
      // only. In particular, M06/1202 leaves a different held MV3 in place.
      savedPose(){
        if (pausedPose || loop!==-1 && loop!==-2) return;
        return [obj.action,loop,obj.auto,loop===-1?elapsed%obj.duration:Math.min(elapsed,obj.duration)];
      },
      restorePose(record){
        if (!Array.isArray(record)) return;
        const [name,count,auto,time]=record;
        if (typeof name!=="string" || !actions.has(role+name) || ![-1,-2].includes(count) ||
            typeof auto!=="boolean" || !Number.isFinite(time) || time<0) return;
        obj.auto=auto;
        play(name,count);
        sample(Math.min(time,obj.duration));
      },
      // SCE 221 consumes a reached MV3 hold once. The remaining motion
      // uses the same clock, sockets and auto-stand rule as a single play.
      resumeHold(){
        if (!holding()) return 0;
        loop=1;
        return obj.duration-elapsed;
      },
      prepareWeapon(name){
        if (actions.get(role+name)?.hands.length)
          return weapon(equipped(owners.get(role)),name)?.pending;
      },
      weldMap(index){return active.clip.weldMap(index);},
      // Whole MV3 action bounds, in the same units as the story actor.
      motionBounds(){
        const {min,max}=active.clip;
        return new THREE.Box3(...[min,max].map(p=>new THREE.Vector3(...p).divideScalar(63.5)));
      }
    };
    // A single holder per actor, independent of cached body poses and HD
    // variants. A late network response only fills the library, never the scene.
    let holder,currentItem,blade;
    function disarm() {
      if (holder) {
        holder.removeFromParent();
        for (const mesh of holder.children) mesh.material.dispose();
        holder=null;
      }
      currentItem=blade=null;
    }
    function sampleHands(t) {
      const item=equipped(owners.get(role));
      if (currentItem!==item) {
        disarm();
        currentItem=item;
        blade=weapon(item,obj.action);
      }
      if (!blade?.mesh) return;
      if (!holder) {
        holder=new THREE.Group();
        holder.scale.setScalar(1/63.5);
        for (let i=0;i<active.hands.length;i++) {
          const mesh=blade.mesh.clone();
          mesh.material=blade.mesh.material.clone();
          mesh.material.color=shade;
          holder.add(mesh);
        }
        root.add(holder);
      }
      active.hands.forEach(({motion,hand},i)=>{
        const mesh=holder.children[i];
        motion.apply(mesh,t);
        if(active.bodyIndex>=0) active.casual.grip(active.group.children[active.bodyIndex],active.clip,mesh.position,t,hand);
      });
    }
    let skin=null;
    function changeSkin(name) {
      obj.skinName=name;
      skin=name==="109"?null:textures.get(data.skins[name]);
      mount(obj.action);
      sample(0);
    }
    function holding() {
      return loop===-2 && active.holdTick!=null && elapsed>=active.holdTick/active.clip.hz;
    }
    function sample(dt) {
      const {clip,parts}=active;
      if (!pausedPose || playingPose) elapsed+=dt;
      // Do not carry frame overshoot into the tail when the script resumes.
      const held=holding();
      if (held) elapsed=active.holdTick/clip.hz;
      const end=pausedPose || loop===-2 ? 1 : loop;
      const finished=end>0 && elapsed>=end*obj.duration;
      if (finished && pausedPose) playingPose=false;
      if (finished && obj.auto && loop>0) return play(idle);
      const t=held ? active.holdTick : finished ? clip.duration-1 : (elapsed*clip.hz)%clip.duration;
      if (obj.weapon && active.socket) {
        active.socket.apply(obj.weapon,t);
        obj.weapon.position.divideScalar(63.5);
      }
      parts.forEach(({sample,update},i)=>{
        clip.sample(i,t,sample);
        update(t);
      });
      // Resolve the costume and its hand pose before placing the weapons.
      if (active.hands.length) sampleHands(t);
    }
    function mount(name) {
      const key=role+":"+(skin?.uuid??"")+(hd?hd+":":"")+name;
      if (!poses.has(key)) {
        // As in the explorer, keep red's atlas on a borrowed traversal
        // clip, including while the outfit loads or quality changes.
        const native=actions.get(role+name);
        const {model,clip,hands}=native??actions.get("105"+name);
        const materials=native?model.materials:actions.get("106c01").model.materials;
        const code=name==="c01" ? data.idleMotion??name : name;
        const casual=hd===true && !skin && costume();
        const bodyIndex=casual?casualBodyIndex(role,clip,code,model.groups):-1;
        const group=new THREE.Group();
        const parts=model.groups.map((part,i)=>{
          const map=skin??textures.get(materials[part.material].id)??null;
          const geometry=new THREE.BufferGeometry();
          geometry.setAttribute("position",new THREE.Float32BufferAttribute(part.xyz,3).setUsage(THREE.DynamicDrawUsage));
          geometry.setAttribute("uv",new THREE.Float32BufferAttribute(part.uv,2));
          geometry.setIndex(part.indices);
          const material=new THREE.MeshBasicMaterial({map,side:THREE.DoubleSide,alphaTest:.45});
          material.color=shade;
          material.name=materials[part.material].name;
          const mesh=new THREE.Mesh(geometry,material);
          mesh.scale.setScalar(1/63.5);
          mesh.frustumCulled=false;
          group.add(mesh);
          const attr=geometry.attributes.position;
          const hdBody=hd===true && outfit(mesh,clip,i,role,material.name,layouts);
          return {sample:attr.array,update(tick){
            attr.needsUpdate=true;
            if(hdBody && i===bodyIndex && root.visible && root.parent && casual.apply(mesh,clip,code,tick,part,i)) return;
            if(hdBody) hdBody.update(true);
          }};
        });
        const frames=obj.weapon && model.sockets?.tag_weapon1;
        const holdTick=model.events?.findLast(e=>e.name==="hold" && e.tick>=0 && e.tick<clip.duration)?.tick;
        poses.set(key,{group,clip,parts,hands,casual,bodyIndex,holdTick,socket:frames?.length?socketMotion(frames):null});
      }
      disarm();
      if (active) root.remove(active.group);
      active=poses.get(key);
      root.add(active.group);
      obj.action=name;
      obj.duration=active.clip.duration/active.clip.hz;
    }
    function setHD(value) {
      if (hd===value) return;
      hd=value;
      mount(obj.action);
      sample(0);
    }
    function play(name,count=-1) {
      if (idle!=="c01") name=({c01:idle,c02:walk,c03:walk})[name]??name;
      // Q10/1001 asks the same guard to bar the gate again while held.
      // Keep the spear down until the corresponding release.
      if (count===-2 && obj.action===name && holding()) return 0;
      const borrow=role==="106" && hd===true && ["c04","c05","c052","c06","c07"].includes(name) &&
        actions.has("105"+name) && costume();
      mount(actions.has(role+name) || borrow?name:idle);
      elapsed=0;loop=count;pausedPose=playingPose=false;
      sample(0);
      if (count===-2 && active.holdTick!=null) return active.holdTick/active.clip.hz;
      return obj.duration*Math.max(1,count);
    }
    // SCE 42 changes the model in the same actor slot, preserving the
    // current transform, visibility, lighting and camera/FX references.
    if (role==="105" && actions.has("106c01")) obj.setLongkuiMode=mode=>{
      const next=mode?"106":"105";
      if (role===next) return;
      role=obj.role=next;
      layouts.clear();
      play(idle);
    };
    Object.assign(obj,{play,sample,setHD,changeSkin,disposeOutfit(){
      for(const outfit of outfits.values()) outfit?.dispose();
    }});
    play("c01");
    return obj;
  }
  return actor;
}

// PAL3 HuaYingController follows Xuejian's shoulder. GameBox reverses X
// and has 20 units per Unity unit. The explorer parents the pet to its
// cached hero, so retain its flight position in world space in either case.
export function huayingFlight(pet) {
  const perch=new THREE.Vector3(),p=new THREE.Vector3();
  return (root,yaw,height,dt,active)=>{
    const bird=pet.root,wasVisible=bird.visible;
    bird.visible=active && !root.userData.flowerFocus;
    if (!bird.visible) return;
    const c=Math.cos(yaw),s=Math.sin(yaw);
    perch.set(-16*c-20*s,height-16,16*s-20*c).add(root.position);
    const d=p.distanceTo(perch);
    if (!dt || !wasVisible || d>300) {
      p.copy(perch);
      bird.rotation.y=yaw;
    } else {
      if (d>0) p.lerp(perch,Math.min(1,dt*(d>160?220:150)/d));
      if (d>=40) bird.rotation.y=Math.atan2(perch.x-p.x,perch.z-p.z);
      else {
        const turn=yaw-bird.rotation.y;
        bird.rotation.y+=THREE.MathUtils.clamp(Math.atan2(Math.sin(turn),Math.cos(turn)),-10*dt,10*dt);
      }
    }
    bird.position.copy(p);
    if (bird.parent===root) bird.position.sub(root.position);
    const gait=!dt || d<=1 || !wasVisible || d>300 ? "c01" : d>140 ? "c03" : "c02";
    if (pet.action!==gait && ["c01","c02","c03"].includes(pet.action)) pet.play(gait);
  };
}

// Q08/121 only. The authored straight flights cross both ice shells and
// the seated C09 pose. Keep the SCE stops, turns, expressions and waits.
export function mourningFlight(pet,offset,to,tween) {
  const {position,rotation}=pet.root,from=position.clone();
  if (offset===581) {
    // Allow the wing to turn across the near knee on the next flight.
    to.z=110;
  } else if (offset===937) {
    // Box18 ends at Y=50.68. Stay above Xuejian's head, clear of the
    // post behind the lid (Z=-27) when C11 leans forward to cry.
    to.set(to.x,52,-4);
  } else if (offset===1523 || offset===1555 || offset===1877) {
    // Two lunges and the last low hover. C09's boots reach Z=93.
    to.z=112;
    to.y=Math.max(14,to.y);
  }
  let path;
  if (offset===937 || offset===1143) {
    // The suspended ice shard above the lid reaches Y=75.4. Climb
    // before crossing the near rim and descend vertically at the head.
    const high=p=>new THREE.Vector3(p.x,110,p.z);
    path=new THREE.CubicBezierCurve3(from,high(from),high(to),to);
  } else if (offset===741 || offset===1283 || offset===1523) {
    // Bow out in front of his boots on the right-to-left passes.
    const mid=from.clone().lerp(to,.5);
    mid.z+=16;
    path=new THREE.QuadraticBezierCurve3(from,mid,to);
  } else path=new THREE.LineCurve3(from,to);
  rotation.y=Math.atan2(to.x-from.x,to.z-from.z);
  pet.play("c03");
  return tween(path.getLength()/144,t=>{
    path.getPointAt(t,position);
    if (t===1) pet.play("c01");
  });
}

export async function cast(api,data,equipped) {
  const actor=await actorFactory(api,data,equipped);
  const team=new Map(Array.from(storyModels,([id,model])=>[id,actor(model)]));
  for (const [id,a] of team) a.root.userData.storyActor=id;
  team.make=actor;
  return team;
}

// Test the whole segment, independent of rendering speed. A long staircase
// can rise much more than one step even though every adjacent pair is legal.
function continuousFloor(layer,from,to,limit) {
  const dx=to.x-from.x,dz=to.z-from.z;
  const steps=Math.ceil(Math.hypot(dx,dz)/(TILE/2));
  let height=from.y;
  for (let i=1;i<=steps;i++) {
    const t=i/steps,x=from.x+dx*t,z=from.z+dz*t;
    const y=ground(layer,x,z);
    const step=limit??stepAt(layer,Math.floor((x-layer.x)/TILE),Math.floor((z-layer.z)/TILE));
    if (y===null || Math.abs(y-height)>step) return false;
    height=y;
  }
  return true;
}

// CurvePath asks each segment for getPointAt(). Keep the original length,
// XZ interpolation and script clock, but sample the actor's own floor there.
// Forced exits, unsupported gaps and authored vertical motion keep their Y.
export class StoryWalk extends THREE.LineCurve3 {
  constructor(layer,from,to,slide=false) {
    super(from,to);
    if (from.x===to.x && from.z===to.z) return;
    const start=terrain(layer,from.x,from.z),end=terrain(layer,to.x,to.z);
    if (start===null || end===null || !continuousFloor(layer,from,to)) return;
    this.floor=layer;
    if (slide) this.v2=to.clone().setY(end);
    this.startOffset=from.y-start;
    this.endOffset=this.v2.y-end;
    this.tiles=Math.max(1,Math.hypot(to.x-from.x,to.z-from.z)/TILE);
  }

  getPointAt(t,p) {
    const point=super.getPointAt(t,p);
    if (!this.floor || t<=0 || t>=1) return point;
    const y=terrain(this.floor,point.x,point.z);
    // Team offsets and NPC starts need not lie at tile centres. Blend those
    // small endpoint differences only within the first and last tile.
    if (y!==null) point.y=y+this.startOffset*Math.max(0,1-t*this.tiles)
      +this.endOffset*Math.max(0,1-(1-t)*this.tiles);
    return point;
  }
}

// Find a walkable route on the SCN actor's NAV layer, including diagonal steps.
// Explicit off-screen movement is allowed to leave the last tile.
export function route(layer,start,x,z,direct=false) {
  const last=tilePoint(layer,[x,z]);
  const endHeight=ground(layer,last.x,last.z);
  last.y=endHeight ?? start.y;
  // ActorMoveTo (214) uses a single waypoint, unlike ActorPathTo (20).
  if (direct || endHeight===null) return [last];
  const {w,h,heights}=layer;
  const index=(p)=>Math.floor((p.x-layer.x)/TILE)+w*Math.floor((p.z-layer.z)/TILE);
  const first=index(start),goal=index(last);
  if (first===goal || first<0 || first>=w*h) return [last];
  // A breadth-first search may select any equally short diagonal detour,
  // including a long excursion through the bamboo in Q01/1005.
  if (continuousFloor(layer,start,last,layer.step??26)) return [last];
  const previous=new Int32Array(w*h).fill(-1), queue=[first];
  previous[first]=first;
  for (let i=0;i<queue.length && previous[goal]<0;i++) {
    const j=queue[i],u=j%w,v=Math.floor(j/w);
    for (let a=-1;a<=1;a++) for (let b=-1;b<=1;b++) {
      const k=j+a+b*w;
      if (u+a<0 || u+a>=w || v+b<0 || v+b>=h || previous[k]!==-1 ||
          heights[k]===-99999 || Math.abs(heights[j]-heights[k])>(layer.step??26)) continue;
      if (a && b && (heights[j+a]===-99999 || heights[j+b*w]===-99999)) continue;
      queue.push(k);
      previous[k]=j;
    }
  }
  if (previous[goal]===-1) return [last];
  const result=[];
  for (let k=goal;k!==first;k=previous[k]) {
    const point=tilePoint(layer,[k%w,Math.floor(k/w)]);
    point.y=terrain(layer,point.x,point.z);
    result.unshift(point);
  }
  return result;
}

// SCE 22/28 can prepare a main actor before replacing a stand-in. A hidden
// NPC does not run an animation or hold a script waiter.
export function actorEffects(jobs,restoring) {
  const poses=new Map(),fades=new Map();
  function activate(a,visible) {
    a.root.visible=visible;
    if(visible && poses.has(a.root)) {
      a.play(...poses.get(a.root));
      poses.delete(a.root);
    }
  }
  function fadeActor(a,enter) {
    const {root}=a;
    fades.get(root)?.();
    if(enter) activate(a,true);
    const materials=new Map();
    let job;
    return new Promise(resolve=>{
      function finish() {
        jobs.delete(job);
        fades.delete(root);
        for(const [mesh,{original,copy}] of materials) {
          if(mesh.material===copy) mesh.material=original;
          copy.dispose();
        }
        resolve();
      }
      function update(t) {
        const value=.5+(enter?-.5:.5)*Math.cos(Math.PI*t);
        root.traverse(mesh=>{
          if(!mesh.isMesh || Array.isArray(mesh.material)) return;
          if(!materials.has(mesh)) {
            const original=mesh.material,copy=original.clone();
            copy.transparent=true;
            copy.depthWrite=false;
            if(copy.isShaderMaterial) {
              copy.uniforms={...original.uniforms,actorOpacity:{value:1}};
              copy.fragmentShader="uniform float actorOpacity;\n"+original.fragmentShader.replace(/}\s*$/,"gl_FragColor.a*=actorOpacity; }");
            }
            mesh.material=copy;
            materials.set(mesh,{original,copy});
          }
          const {copy,original}=materials.get(mesh);
          if(copy.isShaderMaterial) copy.uniforms.actorOpacity.value=value;
          else copy.opacity=original.opacity*value;
        });
        if(t===1 && !enter) root.visible=false;
      }
      job={t:0,duration:5,update,resolve:finish};
      if(restoring()) {update(1);finish();return;}
      fades.set(root,finish);
      jobs.add(job);
      update(0);
    });
  }
  function perform(a,name,count,tween) {
    poses.delete(a.root);
    if(!a.root.visible) {
      const id=a.root.userData.storyActor;
      if(id!=null && id!==11 && (count===-1 || count===-2)) poses.set(a.root,[name,count]);
      return;
    }
    if(a.root.patrol) a.root.userData.scripted=true;
    const duration=a.play(name,count);
    if(duration>0 && (count>0 || count===-2)) return tween(duration);
  }
  function stand(a) {
    poses.delete(a.root);
    if(a.root.patrol) delete a.root.userData.scripted;
    a.play("c01");
  }
  function clearActors() {
    for(const finish of fades.values()) finish();
    poses.clear();
  }
  return {activate,fadeActor,perform,stand,clearActors};
}
