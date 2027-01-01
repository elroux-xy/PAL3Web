import {fieldAtlas,mapPoints} from "./field-atlas.js";
import {refreshReads} from "./network.js";
import {suspended,watchRenderer} from "./activity.js";
import {staticLayer} from "./field-reach.js";
import {sailingPreview} from "./sailing.js";
import {gearControls,hullMeter} from "./voyage.js";
import {waterSelector} from "./scene-budget.js";
import {renderScale} from "./render-scale.js";
import {iphone,touchButtons,touchPad} from "./touch-pad.js";
import {assetURL} from "./resources.js";
import * as THREE from "three";
import {refreshTalks} from "./small-events.js";
import {eventPanel} from "./event-panel.js";
import {previewFlight} from "./flight-progress.js";
import {mazeLanding,mazeFlightBlock} from "./sword-flight.js";
import {encamp} from "./encamp.js";
import {ScriptMachine} from "./sce.js";
import {fieldMonsters} from "./field-monsters.js";
import {menuTestState} from "./game-state.js";
import {fieldFeedback} from "./field-feedback.js";
import {fieldItems} from "./field-items.js";
import {explorerPortrait} from "./field-hud.js";
import {loadWorld,landscapePreview,exploreFocus} from "./scene-render.js";
import {exhibit,grade} from "./pawnshop.js";
import {exitGap,adjacentScenes} from "./scene-stream.js";
import {previewNpcs,eventControls} from "./npc-preview.js";
import {explorerPickups,previewStages,sceneKey} from "./field-pickups.js";
import {ground,TILE,placeOnFloor} from "./navigation.js";
import {correctEdge,recoverPlayer,unavailable} from "./player-recovery.js";
import {mazeExplorer} from "./maze-explorer.js";
import {resetArrival} from "./maze.js";
import {storySounds} from "./story-sound.js";
import {hdModels,modelSelector} from "./model-quality.js";
import {actorShadows} from "./hd-light.js";
import {loadHero} from "./hero.js";
import {exploration,tilePoint} from "./exploration.js";

const $=id=>document.getElementById(id);
const EYE=58;

// Fit walkable tiles to a square, preserving distances for click-to-travel.
function chart(layer,exits) {
  const paper=document.createElement("canvas"), ctx=paper.getContext("2d");
  paper.width=paper.height=300;
  const scale=278/Math.max(layer.w,layer.h);
  const left=(300-layer.w*scale)/2, top=(300-layer.h*scale)/2;
  ctx.fillStyle="#102f33dc";ctx.fillRect(0,0,300,300);
  ctx.fillStyle="#9cbcaf";
  let highest=-Infinity,lowest=Infinity;
  for (const h of layer.heights) if (h!==-99999) {
    highest=Math.max(highest,h); lowest=Math.min(lowest,h);
  }
  if (highest===-Infinity) return null;
  for (let i=0;i<layer.heights.length;i++) {
    const h=layer.heights[i];
    if (h===-99999) continue;
    ctx.globalAlpha=.52+.48*(h-lowest)/Math.max(1,highest-lowest);
    ctx.fillRect(left+i%layer.w*scale,top+Math.floor(i/layer.w)*scale,scale+.5,scale+.5);
  }
  ctx.globalAlpha=1;
  ctx.fillStyle="#ffd47c";
  for (const {rect:[a,b,c,d]} of exits) {
    ctx.beginPath();
    ctx.arc(left+(a+c+1)*scale/2,top+(b+d+1)*scale/2,4,0,Math.PI*2);
    ctx.fill();
  }
  function nearest(u,v) {
    let best=Infinity, point;
    for (let i=0;i<layer.heights.length;i++) {
      if (layer.heights[i]===-99999) continue;
      const a=i%layer.w+.5,b=Math.floor(i/layer.w)+.5,d=(u-a)**2+(v-b)**2;
      if (d<best) {
        best=d;
        point=new THREE.Vector3(layer.x+a*TILE,layer.heights[i]+EYE,layer.z+b*TILE);
      }
    }
    return point;
  }
  // Prefer a clear patch of floor over a tile directly against a wall.
  let start=nearest(layer.w/2,layer.h/2);
  for (const radius of [6,3,1]) {
    let best=Infinity;
    for (let i=0;i<layer.heights.length;i++) {
      const x=i%layer.w,z=Math.floor(i/layer.w);
      const distance=(x-layer.w/2)**2+(z-layer.h/2)**2;
      if (distance>=best || layer.heights[i]===-99999 || x<radius || z<radius ||
          x+radius>=layer.w || z+radius>=layer.h) continue;
      if ([i-radius,i+radius,i-radius*layer.w,i+radius*layer.w].every(k=>layer.heights[k]!==-99999)) {
        start.set(layer.x+(x+.5)*TILE,layer.heights[i]+EYE,layer.z+(z+.5)*TILE);
        best=distance;
      }
    }
    if (best<Infinity) break;
  }
  const mini=$("mini"), draw=mini.getContext("2d");
  let lastX,lastZ,lastYaw;
  return {
    center:()=>start.clone(),
    pick:(x,y)=>nearest((x*300-left)/scale,(y*300-top)/scale),
    mark(camera) {
      const {x:cx,z:cz}=camera.position,yaw=camera.rotation.y;
      if (cx===lastX && cz===lastZ && yaw===lastYaw) return;
      lastX=cx;lastZ=cz;lastYaw=yaw;
      draw.clearRect(0,0,300,300);
      draw.drawImage(paper,0,0);
      const x=left+(camera.position.x-layer.x)*scale/TILE;
      const z=top+(camera.position.z-layer.z)*scale/TILE;
      draw.save();
      draw.translate(THREE.MathUtils.clamp(x,12,288),THREE.MathUtils.clamp(z,12,288));
      draw.rotate(-camera.rotation.y);
      draw.fillStyle="#fff5a0a8";
      draw.beginPath();draw.moveTo(0,0);draw.arc(0,0,48,-2.12,-1.02);draw.fill();
      draw.fillStyle="#fbb756";draw.strokeStyle="#fffdf4";draw.lineWidth=3;
      draw.beginPath();draw.arc(0,0,8,0,Math.PI*2);draw.fill();draw.stroke();
      draw.restore();
    }
  };
}

export async function explore(api,getTheater,music) {
  const city=$("city"), district=$("district"), canvas=$("worldCanvas"), view=$("worldView");
  const showHull=hullMeter(canvas);
  const message=$("worldMessage"), mini=$("mini");
  const [catalog,game]=await Promise.all([api("scenes"),api("game")]);
  const adjacent=adjacentScenes(api,catalog);
  const feedback=fieldFeedback(game,view);
  const head=$("explorerHead"),portrait=explorerPortrait(game,head);
  const cancelButtons=touchButtons(head,$("sprint"),$("worldJump"),$("speak"),$("nextLine"),$("endTalk"));
  head.onclick=()=>$("worldMenu").click();
  $("worldJump").onclick=()=>{canvas.focus({preventScroll:true});maze?.jump();};
  function newParty() {
    const party=menuTestState(game);
    // The gallery grants antiques and sample poison. Keep both out of the
    // explorer so hidden objects can actually be found and poison acquired.
    for (const item of Object.values(game.items)) if (item.kind===4) party.inventory.delete(item.id);
    for (const member of party.members) member.conditions.clear();
    return party;
  }
  let party=newParty(),items,moveMonsters,pickups;
  const stageSelection=new Map(),events=new Map();
  async function returnToEntrance() {
    const target={level:0},origin=world;
    // Explorer uses the same 2101 branch tests, but translates its destination
    // into an explorer arrival instead of switching to the story player.
    const vm=new ScriptMachine({2101:origin.earthOrb},(op,[x,y,z])=>{
      if (op===63) {target.city=x.toUpperCase();target.code=y.toUpperCase();}
      if (op===21) target.tile=[y,z];
      if (op===23) target.heading=y*Math.PI/4-Math.PI;
      if (op===203) target.level=y;
    },Math.random,party);
    if (party.flightPreview!=null) {
      vm.globals=new Map(vm.globals);
      vm.globals.set(32768,party.flightPreview);
    }
    await vm.run(2101);
    if (world===origin && catalog.some(s=>s.city===target.city && s.code===target.code)) leave(target);
  }
  if (!catalog.length) throw Error("没有可用的场景");
  const renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:!iphone});
  const scale=renderScale(renderer,1.75,true);
  const camera=new THREE.PerspectiveCamera(61,1,1,60000);
  camera.rotation.order="YXZ";
  const keys=new Set();
  const pad=touchPad($("touchPad"),$("worldPadMode"),start);
  let loadingWorld=false,world, sailing, map, mode, level=0, serial=0, drag, frame=0, last=0;
  const gears=gearControls($("worldGears"),()=>sailing?.pilot?.motion);
  $("touchPad").addEventListener("pointerdown",e=>{
    if (mode!=="sail" || e.button!==0) return;
    const code=e.target.closest("[data-move]")?.dataset.move;
    if (code==="KeyW" || code==="KeyS") gears.shift(code==="KeyW"?1:-1);
  });
  const pos=camera.position;
  let seconds=0, wantHero=iphone || ["#hero","#bridge"].includes(location.hash);
  const roles=$("explorerRole"), cache=new Map();
  const sounds=storySounds($("audio"));
  new MutationObserver(()=>sounds.pause($("world").hidden)).observe($("world"),{attributes:true,attributeFilter:["hidden"]});
  let state={switches:new Set(),cleared:new Set(),globals:new Map(),locals:new Map()};
  let maze;
  let journey,role="101",roleName="景天";
  let hero=await loadHero(api).catch(e=>{
    $("hero").title=e.message;
    return null;
  });
  if (hero) {cache.set(role,hero);hero.setHD(hdModels);}
  modelSelector($("worldModels"),hd=>{
    hero?.setHD(hd);
    if(world) draw();
  });
  roles.onchange=async()=>{
    if (maze?.busy) {roles.value=role;return;}
    const id=roles.value;
    if (!world || mode!=="hero") return;
    const token=serial;
    roles.disabled=true;
    try {
      if (!cache.has(id)) cache.set(id,await loadHero(api,id));
      if (token!==serial || mode!=="hero") return;
      const next=cache.get(id);
      next.setHD(hdModels);
      // A leader swap preserves the exact position on moving decks and
      // the actor's facing, which may be independent of the orbit camera.
      next.takeOver(hero);
      if (journey.locked) journey.reset();
      hero.root.removeFromParent();
      hero=next;role=id;
      if (partySlot()===2) longkui=role;
      roleName=roles.selectedOptions[0].text;
      // Zixuan and Changqing share the explorer's fourth slot.
      party.alignExplorer(partySlot());
      $("hero").textContent=roleName;
      hero.root.visible=true;
      world.scene.add(hero.root);
      follow();draw();
    } catch(e) {
      message.textContent=e.message;
    } finally {
      roles.value=role;roles.disabled=false;
      canvas.focus({preventScroll:true});
    }
  };
  // Both Longkui appearances use the same inventory, vitals and party slot.
  const roleIds=["101","104","105","107","102"];
  let longkui="105";
  const appearance=id=>id===2?longkui:roleIds[id];
  const partySlot=()=>roleIds.indexOf(role==="106"?"105":role);
  const dialog=$("gameDialog"),menuButton=$("worldMenu");
  let insideFly=false,restoredRoom,resume;
  const atlas=fieldAtlas(view,$("worldAtlas"),$("worldLeader"),{
    canvas,keys,world:()=>world,level:()=>level,party:()=>party.party,current:partySlot,
    cameraMode:()=>mode!=="hero",
    ready:()=>mode!=="sail" && world?.layers[level] && !loadingWorld && !suspended && !dialog.open && !roles.disabled &&
      !menuButton.disabled && !journey.locked && !maze?.busy && !items.focus && (mode!=="hero" || hero.root.visible) && !!view.clientWidth,
    actor:()=>mode==="hero"?{position:hero.root.position,angle:hero.facing}:
      {position:camera.position,angle:camera.rotation.y+Math.PI},
    points:n=>mapPoints(world,catalog,n,{climbs:maze?.climbs,enabled:e=>journey.exits.some(a=>a.id===e.id)}),
    cancel(){keys.clear();pad.cancel();drag=null;},
    form:$("worldForm"),isRed:()=>role==="106",
    toggleForm(){roles.value=role==="106"?"105":"106";roles.onchange();},
    change(id){roles.value=appearance(id);roles.onchange();}
  });
  function checkpoint() {
    const monsters=world.people.children.filter(n=>n.fieldAI && n.visible).map(n=>({
      id:n.userData.actorId,level:n.userData.level,position:n.position.toArray(),yaw:n.rotation.y,
      route:n.patrol?.save(),motion:n.fieldAI.save()
    }));
    return {city:world.info.city,code:world.info.code,level,role,longkui,heading:hero.heading,facing:hero.facing,
      position:hero.root.position.toArray(),state,stages:stageSelection,events,monsters};
  }
  function validateExplorer(record) {
    const {city,code,role:id,position,state:progress}=record;
    if (!catalog.some(s=>s.city===city && s.code===code) ||
        !Array.from(roles.options).some(o=>o.value===id) ||
        !Array.isArray(position) || position.length!==3 || !position.every(Number.isFinite) ||
        !Number.isInteger(record.level) || !Number.isFinite(record.heading) ||
        !(progress?.switches instanceof Set) || !(progress.cleared instanceof Set) ||
        !(progress.globals instanceof Map) || !(progress.locals instanceof Map))
      throw Error("漫游存档无效");
  }
  async function resumeExplorer(saved,record) {
    validateExplorer(record);
    const {role:id,position}=record;
    if (!cache.has(id)) cache.set(id,await loadHero(api,id));
    resume={...record,position:new THREE.Vector3(...position),restoring:true};
    party=saved;
  }
  const shopSettings=()=>[grade(party),party.pawn?.manage??0,party.pawn?.period??1,
    party.pawn?.accrual??1,party.pawn?.unhock??1].join();
  function restoreParty(saved) {
    party=saved;
    if (world?.info.city==="Q01" && /^(D|[1-4]|1N01[A-E]|1N07A)$/.test(world.info.code)) restoredRoom=world;
  }
  const flyRoom=()=>world?.info.city==="Q07" && world.info.code==="N10";
  const flyZone=()=>flyRoom() && level===game.fly.level && exitGap(game.fly,world.layers[level],hero.root.position)===0;
  $("fieldEvents").onclick=()=>openEvents();
  async function openEvents(direct) {
    if (maze?.busy || !world || mode!=="hero" || roles.disabled || dialog.open || journey.locked) return;
    const scene=sceneKey(world.info),token=serial,before=shopSettings();
    const stage=stageSelection.get(scene)??party.flightPreview??party.globals.get(32768);
    stop();menuButton.disabled=true;
    try {
      const changed=await eventPanel(view,game,sounds.play,{scene,party,stage,direct});
      if (changed && token===serial) {
        portrait.invalidate();
        if (!direct || direct===1326 && shopSettings()!==before)
          await load(hero && {level,position:hero.root.position.clone(),heading:hero.heading});
      }
    } finally {menuButton.disabled=false;start();}
  }
  menuButton.onclick=async()=>{
    if (maze?.busy || !world || mode!=="hero" || roles.disabled || dialog.open) return;
    const token=serial;
    stop();menuButton.disabled=true;
    try {
      const menu=await getTheater();
      if (!menu) throw Error("菜单资源加载失败");
      if (token!==serial || mode!=="hero" || !view.clientWidth) return;
      menu.test({
        state:()=>party,restore:restoreParty,reset:()=>restoreParty(newParty()),
        saveAnywhere:$("explorerSave").checked,checkpoint,resume:resumeExplorer,validateExplorer,
        recover() {
          if (token!==serial || mode!=="hero" || journey.locked || maze?.busy || items.focus ||
              roles.disabled || resume || restoredRoom) return unavailable;
          return recoverPlayer(world,level,hero.root.position,{items,maze,onMove(){
            journey.prefer(null);
            journey.arrive(hero,level);
            follow();
          }});
        },
        canGuide:id=>!journey.locked && items.canGuide(id),returnToEntrance,
        useGuide:id=>items.useGuide(id,party,hero.root.position),
        city:world.info.city,locked:journey.locked || !!items.focus,arrive:leave,
        flightBlock:()=>token!==serial || mode!=="hero" || journey.locked || maze?.busy ||
          items.focus || roles.disabled || resume || restoredRoom ? "现在不能御剑飞行。" :
          mazeFlightBlock(party,world,level,hero.root.position),
        maze:world.info.maze,name:$("placeName").textContent,
        leader:partySlot,
        async change(id) {
          if (roles.disabled || !world || journey.locked || items.focus || token!==serial) return false;
          roles.value=appearance(id);
          await roles.onchange();
          return role===appearance(id);
        },
        snapshot(target) {
          draw();
          const ctx=target.getContext("2d");
          ctx.fillStyle="#10171d";ctx.fillRect(0,0,target.width,target.height);
          ctx.drawImage(canvas,0,0,target.width,target.height);
        }
      });
    } catch(e) {message.textContent=e.message;}
    finally {menuButton.disabled=false;if (!dialog.open) start();}
  };
  dialog.addEventListener("close",()=>{
    portrait.invalidate();
    const reload=restoredRoom && restoredRoom===world;
    restoredRoom=null;
    if (resume) {
      const saved=resume;
      resume=null;
      keys.clear();pad.cancel();
      hero.root.removeFromParent();
      role=roles.value=saved.role;
      longkui=partySlot()===2?role:saved.longkui==="106"?"106":"105";
      hero=cache.get(role);hero.setHD(hdModels);
      roleName=roles.selectedOptions[0].text;
      $("hero").textContent=roleName;
      state=saved.state;
      for (const [map,source] of [[stageSelection,saved.stages],[events,saved.events]]) {
        map.clear();
        for (const [id,value] of source??[]) map.set(id,value);
      }
      wantHero=true;
      city.value=saved.city;
      return districts(saved);
    }
    if (reload) return load(hero && {level,position:hero.root.position.clone(),heading:hero.heading});
    pickups?.refresh(party);
    if (view.clientWidth) start();
  });
  function follow() {hero.follow(camera);}
  function draw(dt=0) {
    if (!world || !view.clientWidth) return;
    if (mode==="hero") hero?.companion?.(world.info.maze,dt);
    const x=camera.position.x,shake=maze?.shake;
    try {
      // SCE 118 is a render offset. It must survive follow() but never drift.
      if (shake) camera.position.x+=shake;
      exploreFocus(world,mode==="hero" && !items?.focus?hero?.root:null);
      world.woods?.follow(mode==="hero"?hero?.root:null);
      world.plants?.follow(mode==="hero" && !maze?.busy?hero?.root:null,level);
      world.snow?.follow(mode==="hero" && !maze?.busy?hero:null,level);
      world.prepareFrame(renderer,camera,()=>{
        if (hero?.root.visible) world.shadeActor(hero);
      });
      showHull(world,sailing?.pilot,camera);
      if (hdModels) actorShadows(renderer,world.scene,camera);
      world.lens.draw(renderer,camera,()=>{
        if (items) items.draw(renderer,camera,hero?.root);
        else renderer.render(world.scene,camera);
      },{leader:mode==="hero" && !items?.focus?hero?.root:null,pivot:items?.focus,
         boat:sailing?.pilot?.box,hull:world.hull,paused:dialog.open});
    } finally {
      if (shake) {camera.position.x=x;camera.updateMatrixWorld();}
    }
    const player=mode==="hero";
    const position=player ? hero.root.position : mode==="sail" && sailing ? world.hull.position : pos;
    map?.mark({position,rotation:camera.rotation});
    const label=player ? roleName+" · "+hero.label : mode==="sail" ? "行船 · "+gears.update() : mode==="walk" ? "步行" : "飞行";
    const coords=["X","Y","Z"].map((k,i)=>k+" "+Math.round(position.getComponent(i))).join("   ");
    const caption=label+"　"+coords;
    if ($("worldCoords").textContent!==caption) $("worldCoords").textContent=caption;
  }
  waterSelector($("worldWater"),()=>draw());
  function resize() {
    const w=view.clientWidth,h=view.clientHeight;
    if (!w || !h) {stop();adjacent.cancel();world?.waterFX.release();return;}
    scale.resize(w,h);
    camera.aspect=w/h;
    camera.updateProjectionMatrix();
    draw();start();
  }
  watchRenderer(renderer,resize);
  new ResizeObserver(resize).observe(view);
  window.addEventListener("resize",()=>{if (mode) setMode(mode);});
  function setMode(next) {
    drag=null;
    cancelButtons();
    pad.cancel();
    if(mode==="sail" && next!=="sail") sailing?.stop();
    mode=next;
    $("worldGears").hidden=mode!=="sail";
    if (mode!=="hero") adjacent.cancel();
    wantHero=mode==="hero";
    $("worldJump").hidden=true;
    head.hidden=!wantHero;
    if (!wantHero) items?.hide();
    if (hero) hero.root.visible=wantHero;
    atlas.sync();
    $("journey").hidden=$("sprint").hidden=!wantHero;
    $("speedPicker").hidden=wantHero || mode==="sail";
    $("world").classList.toggle("playingHero",wantHero);
    const hash=wantHero ? "#hero" : "#scene";
    if (["#hero","#scene","#bridge"].includes(location.hash) && location.hash!==hash) history.replaceState(null,"",hash);
    for (const m of ["hero","aerial","vista","walk","sail"]) $(m).setAttribute("aria-pressed",String(mode===m));
    const small=matchMedia("(pointer:coarse), (max-width:760px)").matches;
    $("worldHint").textContent=mode==="sail" ? "A / D 掌舵 · W / S 或上下键换挡 · 1–4 选挡 · 0 原速 · 碰箱自动领取" : wantHero ?
      (small ? "左侧移动 · 点奔跑切换速度 · 拖动环视 · 点地图定位" :
      "WASD 移动 · Shift 奔跑 · E 对话 · 拖动环视 · 滚轮缩放 · 地图金点为出口") :
      small ? "拖动环视 · 左侧移动 · 点地图定位" :
      mode==="walk" ? "拖动环视 · WASD 沿地面行走 · E 切回飞行 · Shift 加速 · 点击地图定位" :
      "拖动环视 · WASD 移动 · Q 降 E 升 · Shift 加速 · 滚轮推进 · 点击地图定位";
  }
  function preset(which,arrival) {
    if (!world) return;
    journey.reset();
    if (which!=="walk" && which!=="hero" && level && world.info.layout!=="shushan") switchLayer(0);
    if(which==="sail" && sailing) {
      setMode("sail");
      sailing.start();
      sailing.step(0,0,camera);
      draw();start();return;
    }
    const center=map?.center() || world.bounds.getCenter(new THREE.Vector3());
    const size=world.bounds.getSize(new THREE.Vector3());
    const span=Math.max(size.x,size.z);
    const north=world.info.city==="Q01" && ["B","BA"].includes(world.info.code);
    if (which==="hero") {
      if (arrival) {center.copy(arrival.point);maze?.elevation(center.y);}
      else if (north && !level) center.set(0,0,530);
      if (hero && map && hero.spawn(world.layers[level],center,arrival?.heading,arrival?.restoring)) {
        world.scene.add(hero.root);
        if (arrival?.overview) {hero.orbit(0,64);hero.zoom(300);}
        journey.prefer(arrival?.actor);
        follow();
      } else {
        $("hero").disabled=true;
        return preset(map ? "walk" : "vista");
      }
    }
    setMode(which);
    start();
    if (which==="hero") return draw();
    if (which==="aerial") {
      pos.copy(world.bounds.getCenter(new THREE.Vector3()));
      pos.y=world.bounds.max.y+Math.max(size.x/camera.aspect,size.z)*.92;
      camera.rotation.set(-Math.PI*.5+.001,0,0);
    } else if (which==="walk") {
      pos.copy(center);
      if (north && !level) pos.set(0,ground(world.layers[0],0,530)+EYE,530);
      camera.rotation.set(-.07,0,0);
    } else if (north) {
      pos.set(800,470,845);
      camera.lookAt(45,120,280);
    } else {
      pos.copy(center);
      if (world.info.indoor) {
        pos.y-=10;
        camera.rotation.set(-.07,0,0);
      } else {
        pos.add(new THREE.Vector3(.21,.24,.43).multiplyScalar(span));
        camera.lookAt(center);
      }
    }
    draw();
  }
  for (const m of ["hero","aerial","vista","walk","sail"]) $(m).onclick=()=>{if (!maze?.busy) preset(m);};
  mini.onclick=e=>{
    if (!map || mode==="sail") return;
    const point=map.pick(e.offsetX/mini.clientWidth,e.offsetY/mini.clientHeight);
    if (mode==="hero") {
      if (maze?.busy) return;
      journey.reset();
      if (hero.spawn(world.layers[level],point)) follow();
      return draw();
    }
    if (mode!=="walk") {
      point.y+=world.info.indoor ? 0 : 190;
      camera.rotation.x=world.info.indoor ? -.1 : -.48;
      setMode("fly");
    }
    pos.copy(point); draw();
  };
  function move(forward,right,up) {
    if (!world) return;
    if (mode!=="fly" && (mode!=="walk" || up)) setMode("fly");
    const yaw=camera.rotation.y;
    const pitch=mode==="walk" ? 0 : camera.rotation.x;
    const dx=right*Math.cos(yaw)-forward*Math.sin(yaw)*Math.cos(pitch);
    const dz=-right*Math.sin(yaw)-forward*Math.cos(yaw)*Math.cos(pitch);
    if (mode==="walk") {
      const steps=Math.max(1,Math.ceil(Math.hypot(dx,dz)/5));
      for (let i=0;i<steps;i++) {
        const y=ground(world.layers[level],pos.x+dx/steps,pos.z+dz/steps);
        if (y===null || Math.abs(y+EYE-pos.y)>26) break;
        pos.x+=dx/steps;pos.z+=dz/steps;pos.y=y+EYE;
      }
    } else {
      pos.x+=dx;pos.z+=dz;pos.y+=up+forward*Math.sin(pitch);
    }
  }
  function start() {
    if (!loadingWorld && pickups && !frame && world && view.clientWidth && !suspended && !dialog.open && !menuButton.disabled) frame=requestAnimationFrame(animate);
  }
  function stop() {
    atlas.close(false);
    sounds.tick(0,null);
    cancelAnimationFrame(frame);frame=0;last=0;keys.clear();pad.cancel();drag=null;
    cancelButtons();
  }
  function animate(now) {
    frame=0;
    if (!view.clientWidth || suspended || !world) {stop();adjacent.cancel();return;}
    scale.frame(now);
    const delta=last ? (now-last)/1000 : 1/60;
    const dt=Math.min(.08,delta);
    last=now;
    const shift=keys.has("ShiftLeft") || keys.has("ShiftRight");
    const axis=(a,b)=>Number(keys.has(a))-Number(keys.has(b)) || pad.axis(a,b);
    const forward=axis("KeyW","KeyS"), right=axis("KeyD","KeyA"), up=axis("KeyE","KeyQ");
    const ambient=pressed("ambient");
    sounds.tick(delta,ambient ? camera.position : null);
    if (ambient) {
      seconds+=dt;
      if (moveMonsters && world.people.visible && !journey.locked && !maze?.busy && !items.focus) {
        const active=mode==="hero";
        moveMonsters(dt,active?hero.root.position:camera.position,active?world.layers[level]:null,
          camera,party.effects,!active);
      }
      world.animate(seconds,mode==="hero" ? hero.root.position : null);
    }
    $("worldJump").hidden=mode!=="hero" || maze?.busy || journey.locked || !!items.focus || !maze?.canJump();
    if (maze?.busy) {
      keys.clear();pad.cancel();
      maze.tick(dt,false);follow();
    } else if (mode==="hero") {
      const lock=journey.locked || !!items.focus;
      if (lock) pad.cancel();
      const corrected=!lock && (forward || right) && correctEdge(world,level,hero.root.position,{maze,items});
      const moved=hero.update(world.layers[level],lock ? 0 : forward,lock ? 0 : right,
        shift || pressed("sprint"),dt,(x,z)=>journey.blocked(level,hero.root.position,x,z),maze?.portal);
      world.contacts(dt,world.layers[level],hero.root.position);
      if (moved || corrected) follow();
      if (!$("autoExit").checked) adjacent.cancel();
      else if (!lock) adjacent.approach(world,level,hero.root.position);
      journey.tick(hero,level,dt,moved);
      if (!world) return;
      maze?.tick(dt,true);
      if (!world) return;
      const id=partySlot();
      const focused=items.focus;
      if (!journey.locked) items.tick(dt,party,id,world.layers[level],hero.root.position,camera);
      if (focused) follow();
      if (items.focus) {
        camera.position.sub(hero.root.position).add(items.focus);
        camera.lookAt(items.focus);
      }
      if (!journey.locked && !maze?.busy && !maze?.nearby && !journey.nearby) {
        const r=pickups.find(party,level,hero.root.position);
        if (r?.option) {
          $("speak").hidden=$("speak").disabled=false;
          $("speak").textContent="E · 拾取 "+(game.items[r.t.params[0]]?.name??"文钱");
        }
      }
      if (flyZone() && !journey.locked) {
        $("speak").hidden=$("speak").disabled=false;
        $("speak").textContent="E · 打苍蝇";
        if (!insideFly && moved) {insideFly=true;draw();openEvents(681);return;}
        insideFly=true;
      } else insideFly=false;
      if (nearCamp()) {
        $("speak").hidden=$("speak").disabled=false;
        $("speak").textContent="E · 四方四象枢";
      }
      if (!head.hidden) portrait(party,id);
    } else if (mode==="sail") {
      if(!ambient || !sailing) {last=0;return;}
      sailing.step(dt,right,camera);
    } else if (forward || right || up) {
      const step=dt*Number($("flySpeed").value)*(mode==="walk" ? 146 : 350)*(shift ? 3 : 1);
      move(forward*step,right*step,up*step);
    } else if (!ambient) {last=0;return;}
    atlas.sync();
    draw(dt);
    start();
  }
  function press(code) {
    keys.add(code);
    start();
  }
  window.addEventListener("blur",()=>{keys.clear();drag=null;});
  document.addEventListener("pal3activity",()=>{
    if (!suspended) return resize();
    adjacent.cancel();world?.waterFX.release();stop();
    if (loadingWorld && world && view.clientWidth) draw();
  });
  function nearCamp() {
    if (mode!=="hero" || !world || journey.locked || maze?.busy) return;
    return world.camps.find(t=>t.level===level && t.point.distanceTo(hero.root.position)<65);
  }
  function hitCamp(e) {
    if (!world?.camps.length || mode!=="hero" || journey.locked || maze?.busy) return;
    const ray=new THREE.Raycaster();
    ray.setFromCamera({x:2*e.offsetX/canvas.clientWidth-1,y:1-2*e.offsetY/canvas.clientHeight},camera);
    return world.camps.find(t=>t.level===level && t.prop?.visible && ray.intersectObject(t.prop).length);
  }
  function registerCamps() {
    for (const t of world.camps) {
      t.point=new THREE.Vector3(...t.pos);
      t.level=staticLayer(world.layers,t);
      t.prop=world.scene.children.find(o=>o.userData.objectId===t.id);
      const key="camp"+t.id,layer=world.layers[t.level];
      $("landing").add(new Option("四方四象枢 · "+"东西南北"[t.direction],key));
      journey.placements.set(key,()=>{
        for (const radius of [44,32,54]) for (let i=0;i<16;i++) {
          const heading=i*Math.PI/8;
          const point=t.point.clone().add(new THREE.Vector3(Math.sin(heading)*radius,0,Math.cos(heading)*radius));
          if (ground(layer,point.x,point.z)!==null && placeOnFloor(layer,point) && point.distanceTo(t.point)<65)
            return {level:t.level,point,heading,overview:true};
        }
      });
    }
  }
  async function rest(t) {
    if (t!==nearCamp()) return feedback.notify("请靠近四方四象枢");
    stop();keys.clear();menuButton.disabled=true;
    hero.face(t.point);
    party.alignExplorer(partySlot());
    try {await encamp(game,party,t.direction);}
    catch(e) {feedback.notify(e.message);}
    finally {menuButton.disabled=false;canvas.focus({preventScroll:true});start();}
  }
  function talk() {
    if (loadingWorld || !pickups) return;
    keys.clear();
    if (mode==="hero" && !maze?.busy) {
      if (!journey.locked && journey.service) return openEvents(journey.service);
      if (!journey.locked && flyZone()) return openEvents(681);
      const camp=nearCamp();
      if (camp) return rest(camp);
      const item=!journey.locked && pickups.find(party,level,hero.root.position);
      if (item && (!item.option || !maze?.nearby && !journey.nearby)) pickups.take(party,item,hero.root.position);
      else if (maze?.nearby && !journey.locked) maze.interact();
      else journey.interact(hero);
    }
  }
  $("speak").onclick=$("nextLine").onclick=talk;
  $("endTalk").onclick=()=>journey?.end();
  $("autoExit").onchange=()=>canvas.focus({preventScroll:true});
  window.addEventListener("keydown",e=>{
    if (dialog.open) return;
    if (mode==="hero" && world && view.clientWidth && !e.ctrlKey && !e.metaKey && !e.altKey &&
        !e.target.matches("select,input,textarea") && ["KeyE","Space","Escape","KeyJ"].includes(e.code)) {
      e.preventDefault();
      if (!e.repeat) {
        if (e.code==="Escape") {
          if (journey.talking || $("landing").value==="pick") {
            $("landing").value="";journey.reset();setMode(mode);
          } else if (!journey.locked) menuButton.click();
        }
        else if(e.code==="KeyJ") maze?.jump();
        else talk();
      }
      return;
    }
    if (!view.clientWidth || !world || e.ctrlKey || e.altKey || e.metaKey || e.target.matches("select,input,textarea")) return;
    if (mode==="sail" && gears.key(e)) return;
    if (e.repeat && !keys.has(e.code)) return;
    if (!/^(Key[WASDQE]|ShiftLeft|ShiftRight)$/.test(e.code)) return;
    e.preventDefault();press(e.code);
  });
  window.addEventListener("keyup",e=>keys.delete(e.code));
  $("flySpeed").onchange=()=>canvas.focus({preventScroll:true});
  canvas.onpointerdown=e=>{
    if (loadingWorld || !pickups || drag || mode==="sail") return;
    canvas.focus({preventScroll:true});canvas.setPointerCapture(e.pointerId);
    if (world && mode==="hero" && $("landing").value==="pick") {
      const ray=new THREE.Raycaster();
      ray.setFromCamera({x:2*e.offsetX/canvas.clientWidth-1,y:1-2*e.offsetY/canvas.clientHeight},camera);
      const hit=ray.intersectObject(world.main,true)[0];
      if (hit) preset("hero",{point:hit.point,heading:hero.heading});
      return;
    }
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY};
  };
  canvas.onpointermove=e=>{
    if (!drag && e.pointerType!=="touch" && world?.camps.length)
      canvas.style.cursor=hitCamp(e)?"url("+assetURL("texture/"+game.pack+"/"+game.field["cursor/sb_n"])+") 0 0, pointer":"";
    if (!world || drag?.id!==e.pointerId) return;
    if (e.pointerType==="touch" && !drag.moved && Math.hypot(e.clientX-drag.startX,e.clientY-drag.startY)<=8) return;
    drag.moved=true;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if (mode==="hero") {
      hero.orbit(dx,dy);
      follow();
    } else {
      camera.rotation.y-=dx*.004;
      camera.rotation.x=THREE.MathUtils.clamp(camera.rotation.x-dy*.004,-1.57,1.57);
    }
    drag.x=e.clientX;drag.y=e.clientY;
    // The active animation loop already draws the latest camera pose.
    if (!frame || mode!=="hero" && !pressed("ambient")) draw();
  };
  canvas.onpointerup=e=>{
    if (drag?.id!==e.pointerId) return;
    const start=drag;
    drag=null;
    if (!world || maze?.busy || journey.locked || mode!=="hero" ||
        (e.pointerType==="touch" && start.moved) ||
        Math.hypot(start.startX-e.clientX,start.startY-e.clientY)>(e.pointerType==="touch"?8:4)) return;
    const ray=new THREE.Raycaster();
    ray.setFromCamera({x:2*e.offsetX/canvas.clientWidth-1,y:1-2*e.offsetY/canvas.clientHeight},camera);
    const camp=hitCamp(e);
    if (camp) return rest(camp);
    const item=pickups.find(party,level,hero.root.position,ray);
    if (item) return pickups.take(party,item,hero.root.position);
    const t=maze?.pick(ray);
    if (t) maze.interact(t);
  };
  canvas.onpointercancel=canvas.onlostpointercapture=e=>{if (drag?.id===e.pointerId) drag=null;};
  canvas.addEventListener("wheel",e=>{
    e.preventDefault();
    if (!world || mode==="sail") return;
    if (mode==="hero") {hero.zoom(e.deltaY);follow();}
    else move(-THREE.MathUtils.clamp(e.deltaY,-240,240)*.48*Number($("flySpeed").value),0,0);
    draw();
  },{passive:false});
  function pressed(id) {return $(id).getAttribute("aria-pressed")==="true";}
  function options() {
    if (!world) return;
    world.enabled.value=pressed("lighting");
    world.people.visible=pressed("locals");
    draw();
  }
  for (const id of ["lighting","locals","ambient","sprint"]) $(id).onclick=()=>{
    $(id).setAttribute("aria-pressed",String(!pressed(id)));options();start();
  };
  function switchLayer(n) {
    level=n;
    map=world.layers.length ? chart(world.layers[n],journey.exits.filter(e=>e.level===n)) : null;
    $("hero").disabled=!hero || !map;
    mini.hidden=$("walk").disabled=!map;
    $("layer").hidden=world.layers.length<2;
    $("layer").textContent="导航层 "+(level+1)+" / "+world.layers.length;
  }
  $("layer").onclick=()=>{
    if (maze?.busy) return;
    switchLayer((level+1)%world.layers.length);
    preset(map ? (mode==="hero" ? "hero" : "walk") : "vista");
  };
  $("landing").onchange=()=>{
    if (!world || maze?.busy) {$("landing").value="";return;}
    const id=$("landing").value;
    canvas.focus({preventScroll:true});
    if (id==="pick") {
      $("worldHint").textContent="点击场景选择落点，将在当前导航层寻找附近可站立的位置。按 Esc 取消。";
      return;
    }
    const choice=journey.placements.get(id)?.();
    if (choice) switchLayer(choice.level);
    if (id==="home" || choice) preset("hero",choice);
    $("landing").value="";
  };
  $("sceneStage").onchange=()=>{
    if (!world || maze?.busy || journey.locked) return;
    const value=$("sceneStage").value,key=sceneKey(world.info);
    if (value==="") stageSelection.delete(key);else stageSelection.set(key,Number(value));
    load(hero && {level,position:hero.root.position.clone(),heading:hero.heading});
  };
  $("layout").onchange=()=>{
    if (!world) return;
    const arrival={level,position:hero.root.position.clone(),heading:hero.heading};
    district.value=$("layout").value;
    load(arrival);
  };
  function leave(target) {
    city.value=target.city;
    districts({...target,from:world.info});
  }
  async function load(arrival) {
    const token=++serial;
    refreshReads();
    const info=catalog.find(s=>s.city===city.value && s.code===district.value);
    stop();
    loadingWorld=true;
    $("worldStats").textContent=$("worldCoords").textContent="";
    message.classList.remove("previewing");
    message.textContent="正在组装场景…";
    const active=()=>token===serial;
    try {
      const model=await loadWorld(adjacent.load,{...info,explorer:true},active,s=>{if (active()) message.textContent=s;},
        (scene,bounds)=>{
          if (!active() || !view.clientWidth) return;
          landscapePreview(renderer,scene,bounds,info);
          message.classList.add("previewing");
        },(data,layers)=>previewNpcs(data,layers,info.city,party,
          stageSelection.get(sceneKey(info)),events.get(sceneKey(info)),state.switches));
      if (model && info.maze) model.flightLanding=await mazeLanding(game.flight.regions,info);
      if (!active()) {model?.dispose();return;}
      message.classList.remove("previewing");
      items?.dispose();head.hidden=true;feedback.clear();
      maze?.dispose();maze=null;pickups=null;sounds.reset();
      journey?.reset();
      $("journey").hidden=true;
      seconds=0;
      hero?.root.removeFromParent();
      sailing=null;showHull(null);$("sail").hidden=$("worldGears").hidden=true;
      world?.dispose(); world=null;map=null;mini.hidden=$("layer").hidden=true;
      renderer.clear();
      view.classList.toggle("night",info.night);
      $("placeName").textContent=info.title+" · "+(info.layout==="shushan" ? "外景" : info.label);
      $("placeCode").textContent=info.city+" / "+info.code+(info.night ? "　夜" : "");
      $("worldStats").textContent=$("worldCoords").textContent="";
      // Ding's dialogue and the other event overrides may still be loading.
      // A resize or page resume must not restart the previous journey here.
      world=model;world.rituals.play=sounds.play;insideFly=false;
      sailing=sailingPreview(world,t=>maze?.boatChest(t));
      $("sail").hidden=!sailing;
      exhibit(world,game,party);
      items=fieldItems(api,game,view,world,sounds,feedback.notify);
      // Leizhou CA also has combat NPCs despite being a town exterior.
      moveMonsters=fieldMonsters(world,null,game);
      if (view.clientWidth) music(info.song);
      previewStages(world,catalog,party,stageSelection,$("sceneStage"));
      const key=sceneKey(info),overrides=events.get(key)??new Map();
      eventControls($("npcEvents"),world.npcInit,overrides,(flag,value)=>{
        if (!world || maze?.busy || journey.locked) return;
        if (value==="") overrides.delete(flag);else overrides.set(flag,Number(value));
        events.set(key,overrides);
        load(hero && {level,position:hero.root.position.clone(),heading:hero.heading});
      });
      if ((info.city==="Q01" && /^1N01[A-E]$/.test(info.code)) ||
          [...party.globals.keys()].some(id=>id>=32773 && id<=32812)) {
        const data=await api("campaign/events");
        if (!active()) return;
        await refreshTalks(data,world,party,stageSelection.get(key),overrides);
        if (!active()) return;
      }
      journey=exploration(world,catalog,leave);
      const landing=world.flightLanding;
      if (landing && world.layers[landing.level]) {
        $("landing").add(new Option("御剑返程点","swordReturn"));
        journey.placements.set("swordReturn",()=>({level:landing.level,heading:landing.heading,
          point:tilePoint(world.layers[landing.level],landing.tile)}));
      }
      if (flyRoom()) {
        const [a,b,c,d]=game.fly.rect;
        $("landing").add(new Option("打苍蝇","fly"));
        journey.placements.set("fly",()=>({level:game.fly.level,
          point:tilePoint(world.layers[game.fly.level],[(a+c)/2,(b+d)/2])}));
      }
      pickups=explorerPickups(world,journey,game,sounds,feedback.notify);
      pickups.refresh(party);
      loadingWorld=false;
      canvas.style.cursor="";
      registerCamps();
      const room=(info.city+"_"+info.code).toLowerCase();
      resetArrival(state,room,arrival?.reset);
      sounds.enter(world.ambientSounds??[],room,state);
      if (world.mechanisms?.objects.length) maze=mazeExplorer(world,camera,journey,state,{
        api,renderer,restoring:!!arrival?.restoring,ambient:sounds.activate,
        level:()=>level,layer:switchLayer,follow,hero:()=>hero,role:partySlot,
        count:()=>4,game,notify:feedback.notify,damage:n=>items.damage(n,hero.root.position,camera),party:()=>party,
        sound:(name,count)=>count==null?sounds.play(name):sounds.script(name,count),leave
      });
      if (maze) {
        await maze.initialize();
        if (!active()) return;
      }
      const layer=arrival?.level ?? (info.layout==="shushan" ? 1 : 0);
      switchLayer(world.layers[layer] ? layer : 0);
      const point=arrival?.tile ? tilePoint(world.layers[level],arrival.tile) : arrival?.position;
      $("locals").disabled=!world.people.children.length;
      $("worldStats").textContent=world.stats;
      message.textContent="";
      const spawn=arrival?.bridge ? journey.placements.get("bridge")?.() :
        point && {point,heading:arrival.heading,restoring:arrival.restoring};
      resize();
      preset(wantHero && map && hero ? "hero" : "vista",spawn);
      if (arrival?.restoring && mode==="hero") {
        maze?.restorePlayer();
        if (Array.isArray(arrival.monsters)) for (const m of arrival.monsters) {
          const n=world.people.children.find(n=>n.fieldAI && n.userData.actorId===m?.id);
          if (!n || !Array.isArray(m.position) || m.position.length!==3 || !m.position.every(Number.isFinite) ||
              !Number.isFinite(m.yaw) || !Number.isInteger(m.level)) continue;
          n.userData.level=m.level;n.position.fromArray(m.position);n.rotation.y=m.yaw;
          n.patrol?.reset(m.route);n.fieldAI.restore(m.motion);
        }
        if (Number.isFinite(arrival.facing)) hero.face(hero.root.position.clone().add(
          new THREE.Vector3(Math.sin(arrival.facing),0,Math.cos(arrival.facing))));
        journey.arrive(hero,level);
        follow();
      }
      options();
      if (arrival?.label && mode==="hero") feedback.notify(arrival.label);
      if (arrival?.from && mode==="hero") journey.arrive(hero,level,arrival.from);
      if (view.clientWidth) canvas.focus({preventScroll:true});
      if (arrival?.resume?.length) await maze?.resume(arrival);
    } catch(e) {
      if (active()) {loadingWorld=false;start();message.classList.remove("previewing");message.textContent="无法打开场景 · "+e.message;}
    }
  }
  function districts(arrival) {
    const list=catalog.filter(s=>s.city===city.value);
    if (city.value==="Q01") {
      const priority=["B","BA","Y","YA","D","X","XA","S","SA","1","2","3","4"];
      const rank=s=>priority.includes(s.code) ? priority.indexOf(s.code) : priority.length;
      list.sort((a,b)=>rank(a)-rank(b));
    }
    district.replaceChildren(...list.map(s=>new Option(s.label+(s.night?" · 夜":"")+" · "+s.code,s.code)));
    if (city.value==="Q01") district.value="B";
    if (city.value==="Q08") district.value="Q08";
    if (arrival) district.value=arrival.code;
    load(arrival);
  }
  const cities=new Map(catalog.map(s=>[s.city,s.title]));
  for (const [code,title] of cities) city.add(new Option(title+" · "+code,code));
  if (cities.has("Q01")) city.value="Q01";
  city.onchange=()=>districts();
  district.onchange=()=>load();
  if (location.hash!=="#bridge") districts();
  const enter=(bridge,arrival)=>{
    wantHero=true;
    if (arrival?.tile && cities.has(arrival.city)) {
      if (arrival.flightPreview!=null) {
        previewFlight(party,game.flight.events,arrival.flightPreview);
        party.newRegions=[];
      }
      city.value=arrival.city;
      districts(arrival);
      return;
    }
    if (bridge && cities.has("Q08")) {
      city.value="Q08";
      districts({code:"Q08",level:1,bridge:true});
      return;
    }
    if (!serial) districts();
    if (world && hero && map) preset("hero");
    enter.music();
  };
  enter.music=()=>{if (world && view.clientWidth) music(world.info.song);};
  return enter;
}
