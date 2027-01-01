import {requiredTexture,refreshReads} from "./network.js";
import {suspended,watchRenderer,gameTime} from "./activity.js";
import {battleNumbers,layoutNumbers} from "./combat-numbers.js";
import {overlayScale} from "./fullscreen.js";
import {iphone} from "./touch-pad.js";
import {assetURL} from "./resources.js";
import {techniqueJob} from "./combat-technique-stage.js";
import {director,effectTime} from "./combat-director.js";
import {has} from "./combat-status.js";
import {contactShadow} from "./contact-shadow.js";
import * as THREE from "three";
import {build} from "./scene-render.js";
import {sceneWater} from "./scene-water.js";
import {waterPreference} from "./scene-budget.js";
import {sceneRules} from "./scene-packs.js";
import {hdModels} from "./model-quality.js";
import {outfit} from "./hd-models.js";
import {casualBodyIndex,fieldCasual} from "./casual-outfit.js";
import {makeGroup} from "./viewer.js";
import {teleportMotion} from "./motion.js";
import {attachSword,bladeTrail,socketMotion} from "./sword.js";
import {presentation} from "./combat-presentation.js";
import {fieldLight} from "./field-light.js";
import {spellEffects} from "./combat-spells.js";
import {abilityClip,approach,attackCues,attackMovement,battleClips,bodyTick,bodyTime,face,hurtSound} from "./combat-physical.js";

// Battle POL ceilings and walls face inward. FlexCam can move outside
// them, so unlike exploration meshes they must not occlude from behind.
export function buildArena(groups,maps,atlas) {
  const arena=build(groups,maps,atlas,{value:true});
  for (const mesh of arena.children) mesh.material.side=THREE.FrontSide;
  return arena;
}

// The battle owns these textures and releases them with the rest of the arena.
// Only advance the diffuse slot. Lightmaps, UVs and cutouts stay untouched.
export function arenaWater(root,groups,water,load) {
  if (!water) return;
  const {frames,first,interval,reverse,slot}=water;
  const uniforms=root.children.flatMap((mesh,i)=>
    groups[i].material===slot && mesh.material.uniforms ? [mesh.material.uniforms.base] : []);
  if (!uniforms.length) return;
  const count=frames.length,period=reverse?2*(count-1):count;
  const ready=new Map([[first,uniforms[0].value]]);
  const index=tick=>{
    const i=(first+tick)%period;
    return i<count?i:period-i;
  };
  let start,previous=-1,pending=0;
  return now=>{
    start??=now;
    const tick=Math.floor(Math.max(0,now-start)/interval);
    // Look ahead a few frames without delaying first paint or queuing the
    // whole sequence on a slow connection. Ignore stale async completions.
    for (let n=0;n<=3 && pending<3;n++) {
      const i=index(tick+n);
      if (ready.has(i)) continue;
      ready.set(i,null);
      pending++;
      load(frames[i]).then(t=>ready.set(i,t),()=>{}).finally(()=>pending--);
    }
    const i=index(tick),map=ready.get(i);
    if (!map || previous===i) return;
    for (const uniform of uniforms) uniform.value=map;
    previous=i;
  };
}

// Keep the PAL3 animation clock independent of the optional water passes.
export function arenaSurface(scene,root,data,code) {
  const info={city:code.toUpperCase(),code:code.toUpperCase()};
  const rules=sceneRules(info);
  const slot=data.water?.slot??data.pondSlot;
  if(slot==null || !rules.enabled || !rules.water) return;
  const meshes=root.children.filter((m,i)=>data.groups[i].material===slot && m.material.uniforms?.base);
  if(!meshes.length) return;
  if(data.pondSlot!=null) {
    const pondPhase={value:0},pondAmount={value:0};
    for(const {material} of meshes) {
      material.defines.PAL_POND=1;
      Object.assign(material.uniforms,{pondPhase,pondAmount});
    }
    return {release(){pondAmount.value=0;},update(renderer,camera,now){
      pondAmount.value=waterPreference()==="original"?0:.003;
      pondPhase.value=now*.001*(rules.water.speed??1);
    }};
  }
  const fx=sceneWater(scene,info,meshes,rules.water);
  return {release:fx.release,stats:fx.stats,update(renderer,camera,now){
    fx.animate(now*.001);
    fx.prepare(renderer,camera);
  }};
}

// Geometry stays in GameBox world coordinates. Keep motion data and textures
// per encounter, but give repeated enemies their own deformable meshes.
export function createStage(api,canvas,catalog,swords,options,actors,banner,sounds) {
  const playSound=sounds.play;
  const {arena,encounter}=options;
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(48,1,1,5000);
  const renderer=new THREE.WebGLRenderer({canvas,antialias:!iphone});
  renderer.setClearColor(0x9bbaa8);
  let effects,absolute;
  const loader=new THREE.TextureLoader(),textures=new Map(),requests=new Map();
  let stopped=false,frame,finished=false,escaping=false,selected=[],onFrame;
  const playing=new Map();
  // Z18 can finish a full body length away from the standing anchor.
  // Project the sampled body only, excluding weapons, shadows and effects.
  const clipMatrix=new THREE.Matrix4(),vertex=new THREE.Vector3(),bounds=new THREE.Box3();
  function projectFallen(body,p) {
    bounds.makeEmpty();
    for (const mesh of body) {
      if (!mesh.visible) continue;
      mesh.updateWorldMatrix(true,false);
      clipMatrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(mesh.matrixWorld);
      const points=mesh.geometry.attributes.position;
      for (let i=0;i<points.count;i++) {
        vertex.fromBufferAttribute(points,i).applyMatrix4(clipMatrix);
        if (vertex.z>-1 && vertex.z<1) bounds.expandByPoint(vertex);
      }
    }
    if (bounds.isEmpty()) return;
    const {min,max}=bounds;
    p.x=50+25*(min.x+max.x);
    p.y=50-50*max.y;
    p.width=50*(max.x-min.x);
    p.height=50*(max.y-min.y);
  }
  const views=new Map(),retired=new WeakMap(),direction=director(views,catalog,canvas);
  const lights=fieldLight({},null,{value:true});
  const spells=spellEffects(scene,camera,catalog,read,texture,sounds,{context:"battle",lights,renderer,views});
  const url=id=>assetURL("texture/"+catalog.pack+"/"+id);
  function read(path) {
    if (!requests.has(path)) requests.set(path,options.preload?options.preload(path,()=>api(path,()=>!stopped)):api(path,()=>!stopped));
    return requests.get(path);
  }
  function texture(path,kind,block=true) {
    const key=kind+path;
    if (!textures.has(key)) textures.set(key,requiredTexture(loader,path,()=>!stopped,block).then(t=>{
      // The floor quad uses top-origin UVs like a POL surface. Flipping it
      // like an MV3 body places party members between adjacent glyphs.
      t.flipY=kind==="body";
      if (kind==="body" || kind==="weapon") t.colorSpace=THREE.SRGBColorSpace;
      if (kind==="light") {
        t.minFilter=THREE.LinearFilter;
        t.generateMipmaps=false;
      } else if (kind!=="lineup") t.wrapS=t.wrapT=THREE.RepeatWrapping;
      if (stopped) t.dispose();
      return t;
    }));
    return textures.get(key);
  }
  let backdrop,animateWater,surface,sceneCode=arena.code;
  async function scenery(code=arena.code) {
    const path="combat/"+code;
    const data=await read(path);
    const [atlas,maps]=await Promise.all([texture(assetURL(path+"/light.webp"),"light"),
      Promise.all(data.maps.map(id=>texture(url(id),"world")))]);
    if (stopped || finished || escaping) return;
    surface?.release();
    if (backdrop) backdrop.visible=false;
    sceneCode=code;
    backdrop=buildArena(data.groups,maps,atlas);
    // The starting frame is already available. Extra frames must never
    // suspend combat while offline or when a derivative cannot be decoded.
    animateWater=arenaWater(backdrop,data.groups,data.water,id=>texture(url(id),"world",false));
    lights.bind(backdrop);
    scene.add(backdrop);
    surface=arenaSurface(scene,backdrop,data,code);
  }
  function restingPose(a) {
    if (!a.hp) return "dead";
    if (a.guard) return "guard";
    if (has(a,13) || has(a,16)) return "z16";
    return a.hp<Math.floor(a.stats[0]/4)?"z17":"idle";
  }
  function actorView(a) {
    const root=new THREE.Group();
    const weapon=a.ally && swords.find(w=>w.number===a.gear[0]);
    const codes=battleClips(a,weapon);
    const actions=catalog.actions[a.model],poses=new Map();
    const wardrobe=new Map();
    const home=new THREE.Vector3(a.x,0,a.z);
    const lighting={root,shade:new THREE.Color()};
    const casual=options.field && a.ally && fieldCasual(a.model,lighting.shade);
    const pos=new THREE.Vector3(),foot=new THREE.Vector3();
    root.position.copy(home);
    face(root,a.angle);
    function orient(target) {
      a.angle=a.ally?45:-135;
      face(root,a.angle,target);
    }
    scene.add(root);
    function ground(geometry,color,opacity,y) {
      const mesh=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({color,opacity,transparent:true,depthWrite:false,side:THREE.DoubleSide}));
      mesh.rotation.x=-Math.PI/2;
      mesh.position.y=y;
      root.add(mesh);
      return mesh;
    }
    const shadow=contactShadow(root,29);
    const burst=ground(new THREE.RingGeometry(23,27,32),0xffe59a,.8,1.1);
    const numbers=battleNumbers(canvas,a.ally);
    let current,visible,reaction,start=0,flashed=-2000,height=60;
    let statusTime=-3000,missPoint=null;

    async function load(id,code) {
      const data=await read("model/"+catalog.pack+"/"+id+"?animation=true");
      if (stopped) return;
      const tags=Object.entries(data.sockets).filter(([name,keys])=>/^tag_weapon[12]$/.test(name) && keys.length);
      const scythe=weapon?.kind==="镰刀" && id===actions.z02;
      const info=weapon && tags.length && await read("swords/"+weapon.key+(scythe?"?z02=true":""));
      const [maps,blade]=await Promise.all([
        Promise.all(data.materials.map(m=>m.id==null?null:texture(url(m.id),"body"))),
        info && texture(assetURL("texture/"+info.pack+"/"+info.map.id),"weapon")
      ]);
      if (stopped) return;
      const model=makeGroup(data,maps);
      if(a.ally) model.details=model.body.map((mesh,i)=>
        outfit(mesh,model.clip,i,a.model,data.materials[data.groups[i].material]?.name,wardrobe));
      if(casual) {
        model.code=code;
        model.casualIndex=casualBodyIndex(a.model,model.clip,code,data.groups);
        if(casual.style==="swim") model.swimGroup=data.groups[model.casualIndex];
      }
      model.halfDepth=data.halfDepth || (model.clip.max[2]-model.clip.min[2])/127;
      model.events=data.events;
      model.durationTicks=data.durationTicks;
      // Some hurt clips (e.g. 366/B) include untextured skeleton helpers.
      model.body.forEach((mesh,i)=>{
        if (!mesh.material.map && /^Bip\d/.test(data.groups[i].name)) mesh.visible=false;
      });
      model.group.position.set(0,0,0);
      model.group.scale.setScalar(20/1270);
      model.group.visible=false;
      model.attachments=info?tags.map(([tag,keys])=>{
        // Script masks use left/right order. The MV3 tags use right/left.
        const hand=tag==="tag_weapon1"?1:0;
        const grip=model.casualIndex>=0 && (a.model==="104" || a.model==="107") ?
          (p,t)=>casual.grip(model.body[model.casualIndex],model.clip,p,t,1-hand) : null;
        return {mesh:attachSword(model,info,blade),motion:socketMotion(keys,grip),hand,info};
      }):[];
      if (scythe) for (const mesh of model.group.children) mesh.material.transparent=true;
      root.add(model.group);
      if (id===actions[codes.idle]) height=model.clip.max[1]*20/1270;
      return model;
    }
    function prepare(key) {
      const code=actions[key]!=null?key:actions[codes[key]]!=null?codes[key]:codes.idle;
      const id=actions[code];
      if (!poses.has(id)) poses.set(id,load(id,code));
      return poses.get(id);
    }
    // Prepare both sides of a normal hit before any gauges run. A guardian
    // or a confused ally can become the actual recipient after targeting.
    async function preparePhysical() {
      const [pose,run,hurt,dead,guardHurt,dodge,critical,attachment]=await Promise.all([
        prepare("attack"),attackMovement(a)==="run" && prepare("run"),
        prepare("hurt"),a.ally && prepare("dead"),a.ally && prepare("guardHurt"),a.ally && prepare("dodge"),
        spells.prepare(-470),a.attackModes?.[a.attackMode]?.linked && spells.prepare(a.attackMode)
      ]);
      view.physical={pose,run,critical,attachment};
      view.hits={hurt,dead,guardHurt,dodge};
    }
    function show(model,loop=true,at=gameTime()) {
      current=model;
      current.loop=loop;
      start=at;
    }
    // Keep the same looping clip and clock across a chant, formation
    // change or combo. The enemy's native waiting action stays Z1.
    function resumePose(now=gameTime()) {
      const pose=a.pending ? (a.ally && view.charging || view.idle) :
        (a.guard && view.guardPose || view.idle);
      if (current!==pose || !current.loop) show(pose,true,now);
    }
    function clearReaction() {
      reaction=null;
      a.reacting=false;
    }
    function resume(delay) {
      start+=delay;
      flashed+=delay;
      numbers.resume(delay);
      statusTime+=delay;
      if (reaction) {
        reaction.start+=delay;
        reaction.until+=delay;
      }
    }
    function update(now) {
      if (view.afterWin && now-start>=bodyTime(current.durationTicks)) {
        show(view.afterWin,true,start+bodyTime(current.durationTicks));
        view.afterWin=null;
      }
      // A hit belongs to the recipient, even after the attacker has returned
      // home. A second hit restarts this clock. A revive cancels it.
      if (reaction && now>=reaction.until) {
        if (!a.hp) {
          if (a.ally) show(reaction.dead,false,now);
          else root.visible=false;
        } else if (!a.busy && !view.shifting) resumePose(now);
        clearReaction();
      }
      if (!finished && a.hp && !a.busy && !a.pending && !reaction && !view.shifting) {
        const locked=has(a,13) || has(a,16);
        const rest=locked?view.locked:!a.guard && restingPose(a)==="z17"?view.dying:view.idle;
        if (rest && current!==rest && (locked || current===view.idle || current===view.dying ||
            current===view.locked || current===view.charging)) {
          show(rest,true,now);
          view.charging=null;
        }
      }
      const pose=view.script?.pose??reaction?.pose??current;
      if (visible!==pose) {
        if (visible) visible.group.visible=false;
        visible=pose;
        visible.group.visible=true;
      }
      const {clip,body,attachments,loop}=pose;
      const elapsed=pose===view.idle?Math.max(0,now-start)*clip.hz*.65/1000:bodyTick(now-(reaction?.start??start));
      const tick=view.script?.tick??pose.fixedTick??(!reaction && loop?elapsed%clip.duration:Math.min(elapsed,clip.duration-1));
      const alpha=(view.script?.opacity??view.fade??1)*(has(a,22)?.44:1);
      body.forEach((mesh,i)=>{
        const detail=pose.details?.[i];
        if(hdModels && detail && i===pose.casualIndex &&
            casual.apply(mesh,clip,pose.code,tick,pose.swimGroup,i)) {
          // One costume spans all of this fighter's poses. Do not carry a
          // scythe teleport or a scripted fade over to the next action.
          const opacity=pose.flashAlpha??alpha;
          mesh.material.opacity=opacity;
          mesh.material.transparent=opacity<1 || pose.fixedTick!=null || !!mesh.material.defines.OUTFIT_ALPHA;
          return;
        }
        const p=detail?.position??mesh.geometry.attributes.position;
        clip.sample(i,tick,p.array);
        p.needsUpdate=true;
        detail?.update(hdModels);
      });
      for (const attachment of attachments) {
        const {mesh,motion,info,hand}=attachment;
        motion.apply(mesh,tick);
        mesh.visible=(view.script?.weapons[hand]??0)>=0;
        if ((view.script?.blade || view.swordTrail) && mesh.visible && attachment.trail===undefined) {
          attachment.trail=bladeTrail(info,motion);
          if (attachment.trail) pose.group.add(attachment.trail.mesh);
        }
        attachment.trail?.sample(tick,(view.script?.blade || view.swordTrail) && mesh.visible ? .25*clip.hz : 0);
      }
      const shade=selected.includes(a) ? .3+.18*Math.cos(now/120) : 1;
      lighting.shade.setScalar(shade);
      lights.illuminate(lighting,height*.5);
      for (const part of pose.group.children) part.material.color?.copy(lighting.shade);
      if (pose.fixedTick==null && (pose.alpha!=null || alpha!==1) && pose.alpha!==alpha) {
        for (const {material,userData} of pose.group.children) {
          if (userData.trail) continue;
          material.transparent=true;
          material.opacity=alpha;
          material.alphaTest=.45*alpha;
        }
        pose.alpha=alpha;
      }
      shadow.visible=(view.result??a).hp>0 && alpha>.1;
      pos.copy(root.position);
      pos.y+=height;
      pos.project(camera);
      foot.copy(root.position).project(camera);
      const p=a.projection??={};
      p.x=50+pos.x*50;p.y=50-pos.y*50;p.height=Math.abs(pos.y-foot.y)*50;
      p.visible=root.visible && pos.z<1 && pos.z> -1;
      p.width=0;
      if (p.visible && a.ally && !a.hp && selected.length) projectFallen(body,p);
      const time=now-flashed;
      const status=now-statusTime<1150;
      burst.visible=!finished && !missPoint && (status || time<440);
      if (burst.visible) {
        burst.scale.setScalar(status?1.1+.2*Math.sin(time/95):.4+time/260);
        burst.material.opacity=1-time/(status?1150:440);
      }
      numbers.update(now,camera,finished,labels);
    }
    function impact(damage,poses,now,aim) {
      if (!damage) return;
      // A physical dodge borrows the body for one clip without a hurt cue.
      const dodgePose=!damage.amount && damage.dodgeBody && poses.dodge;
      if (damage.amount>0 || damage.roundHit || dodgePose) {
        const sound=!dodgePose && hurtSound(a,damage.guarded);
        if (sound) playSound(sound);
        const pose=dodgePose || (damage.guarded && poses.guardHurt) || poses.hurt;
        reaction={pose,start:now,until:now+bodyTime(pose.durationTicks),dead:poses.dead};
        a.reacting=true;
      } else if (damage.revived) {
        clearReaction();
        root.visible=true;
        root.position.copy(home);
        orient();
        show(view.idle,true,now);
      }
      missPoint=null;
      flashed=now;
      statusTime=damage.status?flashed:-3000;
      burst.material.color.setHex(damage.status?0x83faff:0xffe59a);
      const point=root.position.clone();
      point.y+=height;
      if (damage.status && !damage.heal && !damage.amount && !damage.gains?.length)
        numbers.show(damage.status,"status",point,now);
      else if (damage.gains?.length || damage.heal!=null) {
        const gains=damage.gains??[["heal",damage.heal]];
        gains.forEach(([kind,value],i)=>{
          const prefix=i===0?(damage.status?damage.status+" ":"")+(damage.revived?"复活 ":""):"";
          numbers.show(prefix+(kind==="sp"?"气 ":kind==="mp"?"神 ":"")+"+"+value,kind,point,now,i===0);
        });
      } else if (damage.amount) {
        const parts=damage.parts??[damage];
        parts.forEach((hit,i)=>{
          const tag=i?"":damage.fleeFailed?" 逃跑失败":damage.interrupted?" 打断":damage.delayed?" 重新蓄力":"";
          const prefix=(i===0 && damage.status?damage.status+" ":"")+(hit.critical?"会心 ":"");
          numbers.show(prefix+(hit.amount?"−"+hit.amount:"MISS")+tag,
            !hit.amount?"miss":hit.critical?"critical":"damage",point,now,i===0);
        });
      } else {
        missPoint=aim?new THREE.Vector3(aim[0],height,aim[1]):home.clone().setY(height);
        numbers.show("MISS","miss",missPoint,now);
      }
    }
    const view={actor:a,root,get height(){return height;},numbers,home,orient,prepare,preparePhysical,show,update,resume,resumePose,impact,clearReaction,weapon,is:model=>current===model};
    return view;
  }
  const labels=[];
  let overlaySize=1;
  function draw(now) {
    if (stopped) return;
    frame=requestAnimationFrame(draw);
    if (suspended) return;
    now=gameTime(now);
    labels.length=0;
    animateWater?.(now);

    // Resolve all positions first. A spell and a departure can share a frame.
    if (absolute) {
      const job=absolute;
      const elapsed=Math.max(0,now-job.at);
      if (elapsed>=job.body && job.v.swordTrail) {
        job.v.swordTrail=false;
        job.v.show(job.rest,true,job.at+job.body);
      }
      const t=Math.min(1,elapsed/job.work);
      effects.update(now,base=>job.camera?job.camera(base,t):base);
      if (now>=job.at) spells.update(now,job.groups);
      if (elapsed>=job.work) {
        const delay=now-job.start;
        for (const other of playing.values()) other.resume?.(delay);
        for (const v of views.values()) if (v!==job.v) v.resume(delay);
        spells.resume(job.groups,delay);
        absolute=null;
        job.hit(now);
        job.done();
      }
      lights.prepare(renderer,camera,now/1000);
      for (const v of views.values()) v.update(absolute && v!==job.v?job.start:now);
      layoutNumbers(canvas,labels,overlaySize);
      onFrame?.(now);
      effects.render(now,surface);
      return;
    }
    const jobs=[...playing.values()];
    for (const job of jobs) job.position?.(now);
    for (const job of jobs) job.tick(now);
    effects.update(now,direction.camera);
    spells.update(now);
    lights.prepare(renderer,camera,now/1000);
    for (const view of views.values()) view.update(now);
    layoutNumbers(canvas,labels,overlaySize);
    if (!finished) onFrame?.(now);
    effects.render(now,surface);
  }
  const unwatch=watchRenderer(renderer,()=>effects?.resize());
  // The HUD is already gone during settlement. Keep following the canvas.
  const observer=new ResizeObserver(()=>{
    effects.resize();
    overlaySize=overlayScale(canvas.clientWidth,canvas.clientHeight);
    canvas.parentElement.style.setProperty("--battle-scale",overlaySize);
  });
  function init() {
    for (const a of actors) views.set(a,actorView(a));
    // Draw the opening as soon as scenery and idle poses are ready. The
    // caller installs the battle clock only after both jobs have finished.
    return Promise.all([opening(),...actors.map(a=>views.get(a).preparePhysical())]);
  }
  async function opening() {
    const [ring,center]=await Promise.all([
      texture(url(catalog.lineup.ring),"lineup"),texture(url(catalog.lineup.center),"lineup"),
      scenery(),...actors.map(async a=>{
        const view=views.get(a);
        [view.idle,view.locked,view.dying]=await Promise.all([view.prepare("idle"),
          a.ally && view.prepare("z16"),a.ally && view.prepare("z17")]);
        if (stopped) return;
        const first=!a.hp?await view.prepare("dead"):view.idle;
        if (!stopped) view.show(first,!!a.hp);
      })
    ]);
    if (stopped) return;
    effects=presentation(scene,camera,renderer,catalog,arena.element,encounter,ring,center,banner);
    effects.resize();
    observer.observe(canvas);
    frame=requestAnimationFrame(draw);
  }

  // Each actor owns a timeline. Escape and forced results invalidate pending
  // asset loads as well as movements that have not reached their hit frame.
  async function perform(source,targets,kind,resolveHit,cmd={}) {
    const v=views.get(source),others=targets.map(t=>views.get(t)??retired.get(t));
    const aim=cmd.aim;
    const physical=kind==="attack",combo=kind==="combo",guard=kind==="guard";
    const movement=physical && attackMovement(source);
    const melee=physical && movement!=="ranged";
    const flash=movement==="flash";
    const clip=guard?"z14":kind==="failedFlee"?"idle":abilityClip(source,cmd);
    // Missing optional NPC clips retain the current pose.
    const retain=kind==="cast" && !source.ally && catalog.actions[source.model][clip]==null;
    const [pose,run,program,rest,explosion]=physical?[v.physical.pose,v.physical.run]:await Promise.all([
      v.prepare(clip),kind==="skill" && v.prepare("run"),
      cmd.spell && spells.prepare(cmd.spell.id),
      guard?v.prepare("guard"):kind==="sword" && v.prepare(restingPose(source)),
      source.id===7312 && cmd.spell?.id===210 && Promise.all([spells.prepare(-324),spells.prepare(-325)])]);
    const critical=physical && v.physical.critical,attachment=physical && v.physical.attachment;
    const groups=program?.groups??[];
    if (absolute) await absolute.wait;
    if (finished || stopped || escaping || !source.hp) return;
    if (cmd.summon) {
      const hits=resolveHit(1),now=gameTime();
      others.forEach((o,i)=>o.impact(hits[i],o.hits,now,aim?.[i]));
      for (const key of new Set(hits.flatMap(hit=>hit?.sounds??[]))) playSound(key);
      return;
    }
    if (kind==="sword") {
      if (!groups.length) throw Error("魔剑技资源加载失败");
      const start=gameTime(),at=start+20;
      // First effect handle only. Linker work, particle tails and the
      // second group of 地火惊天 do not control sword damage.
      const body=bodyTime(pose.durationTicks),work=groups[0].taskEnd;
      v.orient();
      v.swordTrail=true;
      v.show(pose,false,at);
      effects.announce(cmd.spell.name,false,1000);
      const feedback=spells.start(program,source,targets,true,at,cmd);
      let done;
      const wait=new Promise(resolve=>{done=resolve;});
      absolute={v,rest,start,at,groups,body,work,done,wait,
        camera:source.sword.preview?effects.preview(source,cmd.own):null,
        hit(now) {
          const hits=resolveHit(1);
          feedback?.(hits);
          others.forEach((o,i)=>o.impact(hits[i],o.hits,now));
          for (const key of new Set(hits.flatMap(hit=>hit?.sounds??[]))) playSound(key);
        }};
      return wait;
    }
    if (combo && !program) throw Error("合击资源加载失败");
    const script=groups.some(g=>g.controls.length)?await direction.prepare(groups,combo,source):null;
    if (finished || stopped || escaping || !source.hp) return;
    if (kind==="skill") {
      if (!program && ![4101,4404].includes(cmd.spell.id)) throw Error("特技资源加载失败");
      if (absolute) await absolute.wait;
      if (finished || stopped || escaping || !source.hp) return;
      return new Promise(done=>{
        playing.set(source,techniqueJob({v,others,pose,run,program,script,cmd,effects,spells,
          resolve(){playing.delete(source);done();},
          hit(now){
            const hits=resolveHit(1);
            others.forEach((o,i)=>o.impact(hits[i],o.hits,now));
            for (const key of new Set(hits.flatMap(hit=>hit?.sounds??[]))) playSound(key);
            return hits;
          }}));
      });
    }
    const {point,dest}=melee?approach(source,targets,views,catalog.positions,pose.halfDepth):{point:others[0]?.home};
    if (!combo) v.orient(point);
    const teleport=flash && teleportMotion(pose.clip);
    const speed=!source.ally && [738,739].includes(source.id)?570:380;
    const travel=flash?800:melee?Math.max(20,Math.ceil(v.home.distanceTo(dest)*50/speed)*20):0;
    // Z14 has no work marker. Defence starts at the end of the one-shot
    // entry clip, when the actor switches to the looping Z141.
    const body=bodyTime(pose.durationTicks);
    const bodyDuration=retain?0:physical || guard?body:kind==="failedFlee"?600:Math.max(420,body);
    const work=guard?body:groups.length?Math.round(groups[0].work*1000):kind==="cast"?0:bodyDuration*.51;
    const duration=Math.max(bodyDuration,work,script?.length??0);
    const cues=physical?attackCues(source,pose.events):[{at:work,hits:1}];
    let started=gameTime();
    let spellFeedback;
    function beginEffects(at) {
      if (cmd.kind==="cast") effects.cast(source.ally,at);
      if (physical) spells.strikes?.swing(v,pose,others,cues,at+travel);
      if (program) spellFeedback=spells.start(program,source,targets,cmd.range==="all",at,cmd);
    }
    if (!combo) beginEffects(started);
    if (run) v.show(run);
    if (flash) v.show(pose,false);
    let swung=false,nextCue=0,returning=false,placed=false,restored=false,fadeOut;
    function endAction() {
      source.away=false;
      playing.delete(source);
    }
    return new Promise(resolve=>{
      playing.set(source,{resolve,resume(delay){started+=delay;},position(now) {
        if (!melee) return;
        const t=Math.max(0,now-started);
        if (flash) {
          // Fade at 2.5/s while the swing itself uses the PAL3 active rate.
          const swing=Math.min(bodyTick(t-travel),pose.clip.timeline.at(-1));
          const phase=teleport.phase((Math.min(t,travel)+Math.max(0,t-duration-travel))*pose.clip.hz/1000+
            swing);
          v.root.position.copy(phase.home?v.home:dest);
          if (phase.home && t>travel) v.orient();
          pose.fixedTick=phase.time;
          pose.flashAlpha=phase.opacity;
          for (const mesh of pose.group.children) {
            mesh.material.opacity=phase.opacity;
            mesh.material.alphaTest=.45*phase.opacity;
          }
        } else {
          const progress=Math.min(t/travel,1,Math.max(0,(2*travel+duration-t)/travel));
          v.root.position.lerpVectors(v.home,dest,progress);
        }
        // BattleSession.Formation.IsWithinHome includes the 13-unit boundary.
        source.away=v.root.position.distanceToSquared(v.home)>13*13;
      },tick(now) {
        // A slow frame after loading weapons can swallow the entire 140 ms
        // entry. Advance at most one PAL3 step on its first visible frame.
        if (guard && !swung) started=Math.max(started,now-20);
        const elapsed=Math.max(0,now-started);
        if (combo) {
          if (elapsed<1000) {direction.curtain(elapsed/1000,true);return;}
          if (!placed) {
            placed=true;
            direction.reposition(cmd.spell,targets[0]);
          }
          if (elapsed<2000) {direction.curtain(2-elapsed/1000,true);return;}
          if (fadeOut!=null) {
            const f=(now-fadeOut)/1000;
            if (f>=1 && !restored) {
              restored=true;
              script.restore();
              spells.clear();
            }
            direction.curtain(1-Math.abs(1-f),false);
            if (f>=2) {endAction();resolve();}
            return;
          }
        }
        const t=effectTime(groups,elapsed-(combo?2000:0));
        if (!source.hp && !combo) {
          spellFeedback?.([]);
          script?.restore();
          v.root.position.copy(v.home);
          v.orient();
          playing.delete(source);
          source.away=false;
          resolve();
          return;
        }
        if (t<travel) return;
        if (!swung) {
          swung=true;
          if (combo) {
            direction.curtain(0,true);
            effects.announce(cmd.spell.name,false,1000);
            beginEffects(started+2000);
          } else if (!flash && !retain) v.show(pose,false,started+travel);
        }
        script?.update(t);
        while (nextCue<cues.length && t-travel>=cues[nextCue].at) {
          const {sound,hits}=cues[nextCue++];
          if (sound) playSound(sound);
          if (!hits) continue;
          const results=resolveHit(hits);
          if (physical) spells.strikes?.contact(targets,results,now);
          spellFeedback?.(results);
          spellFeedback=null;
          if (explosion) for (const burst of explosion) spells.start(burst,source,[source],false,now);
          // Linker work times must not add another hit to the physical timeline.
          if (attachment) results.forEach((h,i)=>{
            if (h?.attackEffect===source.attackMode) spells.start(attachment,source,[h.receiver??targets[i]],false,now);
          });
          if (critical) results.forEach((h,i)=>{
            const recipient=h?.receiver??targets[i];
            if (h?.critical && h.amount) spells.start(critical,recipient,[recipient],false,now);
          });
          if (cmd.spell) {
            const sounds=new Set(results.flatMap(h=>h?.sounds??[]));
            for (const key of sounds) playSound(key);
          }
          others.forEach((o,i)=>{
            const receiver=results[i]?.receiver;
            const target=receiver?views.get(receiver):o;
            target.impact(results[i],target.hits,now,receiver?undefined:aim?.[i]);
          });
        }
        if (t<travel+duration) return;
        if (combo) {
          if (!spells.blocking(now)) fadeOut=now;
          return;
        }
        if (!returning) {
          script?.restore();
          returning=true;
          if (run) {
            v.orient(v.home);
            v.show(run);
          }
        }
        if (t<2*travel+duration) return;
        v.root.position.copy(v.home);
        v.orient();
        if (guard) {
          v.guardPose=rest;
          v.show(v.guardPose,true,started+duration);
        } else v.show(v.idle);
        source.away=false;
        playing.delete(source);
        resolve();
      }});
    });
  }
  async function waitPose(a) {
    const view=views.get(a),pending=a.pending;
    // PAL3 enemies idle during MagicWait. X1/X2/X3 are release clips.
    const pose=a.ally?await view.prepare("charge"):view.idle;
    if (!stopped && !finished && !escaping && a.pending===pending && a.hp>0) {
      view.charging=pose;
      if (!view.shifting) view.resumePose();
    }
  }
  let shift;
  async function move(party) {
    const moving=shift=party.map(a=>({a,v:views.get(a),flash:a.role===2,fly:[1,3].includes(a.role)}));
    try {
      await Promise.all(moving.map(async o=>{
        o.from=o.v.root.position.clone();
        o.run=o.flash?o.v.idle:await o.v.prepare("run");
      }));
    } catch (error) {
      if (shift===moving) throw error;
      return;
    }
    // Cancellation can precede the run clip, even across a new edit.
    if (shift!==moving || stopped || finished) return;
    const start=gameTime();
    const crossing=moving.length===2 && moving.every(o=>!o.flash && !o.fly);
    for (const o of moving) {
      const {a,v,run,flash,fly}=o;
      v.shifting=true;
      a.away=true;
      v.home.set(a.x,0,a.z);
      v.orient(v.home);
      v.show(run,!fly,start);
      const up=run.events.find(e=>e.name==="flyup");
      o.wait=fly && up?bodyTime(up.tick):0;
      o.travel=fly?500:Math.max(20,o.from.distanceTo(v.home)/380*1000);
      o.end=flash?800:fly?bodyTime(run.durationTicks):o.travel;
    }
    return new Promise(resolve=>playing.set("shift",{resolve,tick(now){
      if (shift!==moving) return;
      const ms=now-start;
      for (const o of moving) {
        const {v,from,a}=o;
        if (!v.shifting) continue;
        const t=THREE.MathUtils.clamp((ms-o.wait)/o.travel,0,1);
        if (o.flash) {
          v.root.position.copy(ms>=400?v.home:from);
          v.fade=Math.min(1,Math.abs(1-ms/400));
        } else {
          v.root.position.lerpVectors(from,v.home,t);
          if (crossing) {
            const side=from.clone().sub(v.home).normalize();
            v.root.position.x+=side.z*Math.sin(Math.PI*t)*30;
            v.root.position.z-=side.x*Math.sin(Math.PI*t)*30;
          }
        }
        a.away=v.root.position.distanceToSquared(v.home)>169;
        if (ms>=o.end) {
          a.away=false;
          v.shifting=false;
          v.fade=1;
          v.root.position.copy(v.home);
          v.resumePose(now);
          v.orient();
        }
      }
      if (moving.every(o=>!o.v.shifting)) {shift=null;playing.delete("shift");resolve();}
    }}));
  }
  function ground(x,y,ally) {
    const rect=canvas.getBoundingClientRect(),ray=new THREE.Raycaster();
    ray.setFromCamera({x:(x-rect.left)*2/rect.width-1,y:1-(y-rect.top)*2/rect.height},camera);
    const p=ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0),0),new THREE.Vector3());
    const lineup=ally?catalog.lineup.ally:catalog.lineup.enemy;
    return p && Math.hypot(p.x-lineup.x,p.z-lineup.z)<=lineup.radius?p:null;
  }
  async function spawn(a,old) {
    const v=actorView(a);
    v.root.visible=false;
    const transform=old?.id===738 && a.id===739;
    const [idle,entry]=await Promise.all([v.prepare("idle"),spells.prepare(-321),v.preparePhysical(),sounds.prepare([a.attackSound,a.hurtSound]),
      transform && sceneCode!=="z39" && scenery("z39")]);
    if (stopped || finished || escaping) return;
    if (old) {
      const previous=views.get(old);
      previous.root.visible=false;
      previous.numbers.remove();
      retired.set(old,previous);
      views.delete(old);
    }
    v.idle=idle;
    v.show(idle);
    v.root.visible=true;
    views.set(a,v);
    spells.start(entry,a,[a],false,gameTime());
  }
  function relocate(team,restore=false) {
    shift=null;
    playing.get("shift")?.resolve();
    playing.delete("shift");
    for (const a of team) {
      const v=views.get(a);
      if (v.shifting) {
        v.shifting=a.away=false;
        v.fade=1;
        if (a.hp) v.resumePose();
      }
      v.home.set(a.x,0,a.z);
      v.root.position.copy(v.home);
      if (restore) face(v.root,a.angle);
      else v.orient();
    }
  }
  // Reflection and fireball self-destruction have no hurt body or voice.
  function feedback(a,status) {
    const v=views.get(a);
    v.impact({status,amount:0},{},gameTime());
    if (!a.hp) {
      if (!a.ally) v.root.visible=false;
      else v.prepare("dead").then(p=>{if (!finished && !stopped && !a.hp) v.show(p,false);});
    }
  }
  function cost(a,money,gu) {
    const view=views.get(a),point=view.home.clone(),now=gameTime();
    point.y+=70;
    if (money>0) view.numbers.show("−"+money+" 文","money",point,now,false);
    if (gu>0) view.numbers.show("蛊 −"+gu,"gu",point,now,false);
  }
  function roundHit(a,guarded) {
    // Poison and 吸精蛊 share a single reaction when both tick in this step.
    const status=[a.poisonHit && "毒 −"+a.poisonHit,a.wormHit && "吸精蛊 −"+a.wormHit].filter(Boolean).join(" · ");
    const v=views.get(a);
    v.impact({status,roundHit:true,guarded},v.hits,gameTime());
  }
  function cancel() {
    if (absolute) {
      absolute.v.swordTrail=false;
      absolute.done();
      absolute=null;
    }
    direction.clear();
    spells.clear();
    for (const v of views.values()) {v.fade=1;v.swordTrail=false;}
    for (const job of playing.values()) job.resolve();
    playing.clear();
  }
  async function enemyEscape(a) {
    const v=views.get(a),run=await v.prepare("run");
    if (stopped || finished || escaping || !a.hp) return;
    const to=new THREE.Vector3(800,0,800),duration=v.home.distanceTo(to)/380*1000;
    let start=gameTime();
    v.orient(to);v.show(run);
    return new Promise(resolve=>playing.set(a,{resolve,resume(delay){start+=delay;},position(now){
      const t=THREE.MathUtils.clamp((now-start)/duration,0,1);
      v.root.position.lerpVectors(v.home,to,t);
      a.away=v.root.position.distanceToSquared(v.home)>169;
    },tick(now){
      if (a.hp && now-start<duration) return;
      if (a.hp) {
        a.escaped=true;
        v.root.visible=false;
      }
      playing.delete(a);
      resolve();
    }}));
  }
  async function escape() {
    escaping=true;
    cancel();
    selected=[];
    onFrame=null;
    const team=actors.filter(a=>a.ally && a.hp);
    for (const [a,v] of views) {
      v.clearReaction();
      v.root.position.copy(v.home);
      v.orient();
      if (a.hp) v.show(v.idle);
    }
    const poses=await Promise.all(team.map(a=>views.get(a).prepare("flee")));
    if (stopped) return;
    const start=gameTime();
    effects.announce(catalog.opening.escape[1],false,3000);
    team.forEach((a,i)=>{
      const v=views.get(a);
      v.show(poses[i]);
      v.root.rotation.y=-Math.PI*.6;
    });
    return new Promise(resolve=>playing.set("escape",{resolve,tick(now){
      const t=Math.max(0,(now-start)/3000);
      for (const a of team) {
        const v=views.get(a);
        v.root.position.copy(v.home);
        v.root.position.x-=t*1000;
        v.root.position.z-=t*325;
      }
      if (t>=1) {playing.delete("escape");resolve();}
    }}));
  }
  function finish(report) {
    const win=!!report;
    finished=true;
    cancel();
    effects.finish(win,sceneCode);
    for (const [a,v] of views) {
      v.clearReaction();
      v.root.position.copy(v.home);
      v.orient();
      if (!a.ally) v.root.visible=!win && a.hp>0 && !a.escaped;
      else {
        // PAL3 checks the pre-settlement actor for Z20, but displays the
        // recovered HP and shadow immediately, starting with the win banner.
        v.result=report?.roles.find(role=>role.role===a.role);
        if (!a.hp && v.result?.hp) {
          v.root.visible=true;
          v.show(v.dying);
          continue;
        }
        // Z20 is a one-shot. Return to the appropriate looping battle
        // action immediately after its last sample, including role 106.
        const locked=has(a,13) || has(a,16);
        const resting=restingPose(a);
        const cheer=win && a.hp && !locked;
        if (a.hp) v.show(v.idle);
        Promise.all([v.prepare(resting),cheer && v.prepare("win")]).then(([next,pose])=>{
          if (stopped) return;
          if (pose) v.afterWin=next;
          v.show(pose||next,!pose && !!a.hp);
        }).catch(e=>console.warn("结算动作加载失败",e));
      }
    }
  }
  function dispose() {
    stopped=true;
    cancel();
    unwatch();refreshReads();observer.disconnect();
    cancelAnimationFrame(frame);
    surface?.release();
    spells.dispose();
    lights.dispose();
    effects?.dispose();
    direction.dispose();
    scene.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});
    for (const promise of textures.values()) promise.then(t=>t.dispose(),()=>{});
    for (const v of views.values()) v.numbers.remove();
    renderer.dispose();
    renderer.forceContextLoss();
  }
  return {init,perform,spawn,relocate,feedback,cost,finish,dispose,move,escape,enemyEscape,waitPose,ground,roundHit,
    get moving(){return !!shift;},
    prepareSpell:spells.prepare,
    hasSpellEffects:spells.blocking,
    releaseGuard(a){const view=views.get(a);if (view.is(view.guardPose)) view.show(view.idle);},
    formation(open){effects.changeFormation(open,gameTime());},
    announce: (...args)=>effects.announce(...args),
    frame(callback){onFrame=callback;},
    mark(targets=[]){selected=targets;}};
}
