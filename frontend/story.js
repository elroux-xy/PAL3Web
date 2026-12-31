import {fieldAtlas,mapPoints} from "./field-atlas.js";
import {refreshReads,mediaRetry} from "./network.js";
import {updateGuard} from "./updates.js";
import {suspended,watchRenderer,pauseEffect,awaitGesture} from "./activity.js";
import {fieldReach,staticLayer,npcReach} from "./field-reach.js";
import {jumpZones,jumpSafe,jumpPose} from "./maze-jump.js";
import {renderScale} from "./render-scale.js";
import {iphone} from "./touch-pad.js";
import {assetURL,playMovie} from "./resources.js";
import {movieBackdrop,overlayScale} from "./fullscreen.js";
import {hasModels} from "./graphics.js";
import {hdModels,modelSelector} from "./model-quality.js";
import {actorShadows} from "./hd-light.js";
import {restoreFlight} from "./flight-progress.js";
import {mazeLanding,mazeFlightBlock,swordFlight} from "./sword-flight.js";
import {encamp} from "./encamp.js";
import {storyMiniGames} from "./story-minigames.js";
import {mechanisms,mechanismLabel,direct,reachMechanism,resetArrival} from "./maze.js";
import {scriptClimb} from "./maze-traversal.js";
import {fieldSnow} from "./field-snow.js";
import {fieldItems} from "./field-items.js";
import {available,hiddenPickup as antique,pickupLayer,takePickup,stageExits} from "./field-pickups.js";
import {transferPoison} from "./field-use.js";
import {fieldFeedback} from "./field-feedback.js";
import {contactShadow} from "./contact-shadow.js";
import {decorateFrame} from "./native-ui.js";
import * as THREE from "three";
import {loadWorld} from "./scene-render.js";
import {adjacentScenes} from "./scene-stream.js";
import {interactions,inside,grid,findPath,jumpLanding,investigationRange,investigationDistance,nearestInteraction} from "./campaign.js";
import {actorEffects,cast,huayingFlight,mourningFlight,route,StoryWalk} from "./story-actors.js";
import {prepareEffects} from "./ios-effects.js";
import {storySounds} from "./story-sound.js";
import {learners,lesson,teach} from "./crafting.js";
import {craftPanel} from "./craft-view.js";
import {pawnPanel} from "./pawn-panel.js";
import {exhibit} from "./pawnshop.js";
import {flyGame} from "./fly-game.js";
import {eventPanel} from "./event-panel.js";
import {favorPanel} from "./favor-panel.js";
import {favorSound} from "./favor.js";
import {ScriptMachine,zoneReady} from "./sce.js";
import {rehearsals,prepareRehearsal,outcome} from "./side-stories.js";
import {helm,hullMeter} from "./voyage.js";
import {sailingPilot} from "./sailing.js";
import {nightStealth,clothes,goalRect} from "./stealth.js";
import {reactionTimer,dialoguePages} from "./timed-dialogue.js";
import {spellEffects,fieldParticles} from "./combat-spells.js";
import {GameState} from "./game-state.js";
import {playTimer,writeSlot,temporaryWriter,SaveError,RestoreError,validateStorySave} from "./saves.js";
import {gameMenu} from "./game-menu.js";
import {ground,travel,TILE} from "./navigation.js";
import {correctEdge,recoverPlayer,unavailable} from "./player-recovery.js";
import {tilePoint,faceSpeaker,endSpeaker,treeExitOpen} from "./exploration.js";
import {fieldHud} from "./field-hud.js";
import {fieldMonsters} from "./field-monsters.js";
import {battlePreload} from "./battle-preload.js";
import {route as monsterRoute} from "./monster-navigation.js";
import {fieldInput,fieldVector,runSpeed} from "./field-input.js";

const $=id=>document.getElementById(id);
const rad=THREE.MathUtils.degToRad;
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const ease=t=>.5-.5*Math.cos(t*Math.PI);
const pickup=t=>[16,24,26,41].includes(t?.kind);
const sceneEffects=new Set([2,6,12,14,15,25,83,98,175,224,240,251,252,254,255,256,257,259,260,261,262,263,264,265,266,270,276,277,278,290,295,297,314,331,337,339,341,368,369,376,389,400,450,451,452,453,454,455,456,457,458,467,468,515]);
const outdoor={pitch:-39,length:850};
const indoor={pitch:-31,length:560};

export async function createStory(api,music,themeId,encounter,exploreDestination,bootstrap) {
  prepareEffects();
  const firstBattle=battlePreload(bootstrap);
  let preparedWorld;
  const box=$("theater"),canvas=$("storyCanvas"),movie=$("movie");
  const gameMusic=$("gameMusic");
  let campaign=false,audio=$("audio"),favorDialog;
  const offPage=()=>$("story").hidden || location.hash!==(campaign?"#game":"#story");
  movieBackdrop(movie);
  movie.oncontextmenu=e=>e.preventDefault();
  const line=$("storyLine"),intro=$("storyIntro"),actions=$("storyActions"),status=$("storyStatus");
  const poem=$("poem");
  const columnPixels=42,columnSeconds=2,holdSeconds=5,fadeSeconds=3;
  const renderer=new THREE.WebGLRenderer({canvas,antialias:!iphone});
  const scale=renderScale(renderer,1.75,true);
  const camera=new THREE.PerspectiveCamera(18.2,1,1,10000);
  camera.rotation.order="YXZ";
  const [data,catalog,resources,game]=await Promise.all([api("story"),api("scenes"),api("campaign"),
    api("game").catch(e=>({error:e.message}))]);
  const dialog=$("gameDialog");
  const hud=fieldHud(game);
  const stealth=nightStealth($("stealthClock"));
  let guards=[];
  decorateFrame(game,line.querySelector(".lineFrame"),"dlg");
  line.querySelector(".advance").src=assetURL("texture/"+game.pack+"/"+game.field["scene/page0"]);
  let state,song=null;
  const timer=playTimer(),reaction=reactionTimer(game,line);
  const toggles=new Map();
  const updateTimer=()=>timer.run(started && !paused && !suspended && !offPage());
  const initialTriggers=data.triggers;
  for (const [role,clips] of Object.entries(resources.actions))
    Object.assign(data.actions[role]??={},clips);
  Object.assign(data.avatars,resources.avatars);
  Object.assign(data.captions,resources.captions);
  data.skins=resources.skins;
  const actors=await cast(api,data,id=>game.items[state?.members[id]?.equipment[0]]);
  const sceneCast=new Map();
  let followSnow=false,snowfall;
  async function showSnow(active,restore=false) {
    const owner=world;
    if(owner.snow){
      const fx=await owner.snow.control(active,restore);
      if(world===owner) snowfall=fx;
      return;
    }
    if (!active) {
      if (snowfall) snowfall.root.visible=false;
      return;
    }
    if (!snowfall) {
      const map=await fxTexture(texture(resources.snow));
      if (world!==owner) return;
      snowfall=fieldSnow(map);
      world.scene.add(snowfall.root);
    }
    snowfall.root.visible=true;
  }
  const flyPet=huayingFlight(actors.get(5));
  const snowIdle=actors.get(1).motionBounds(),snowHeight=snowIdle.max.y-snowIdle.min.y;
  function followXuejian(dt=0) {
    const snow=actors.get(1),root=snow.root;
    // C07 contains its own Hua Ying mesh.
    flyPet(root,root.rotation.y,snowHeight,dt,root.visible && snow.action!=="c07");
  }
  function setPetMode(mode) {
    followSnow=mode===1;
    if (followSnow) followXuejian();
    else actors.get(5).root.visible=mode===2;
  }
  function restorePet(scene) {
    if (scene.petMode!=null) return setPetMode(scene.petMode);
    // Older ARC imports kept only mode != 0. A hidden pet must stay hidden.
    const visible=actors.get(5).root.visible;
    if (scene.arcHeld && scene.followSnow==null) return setPetMode(visible?1:0);
    // Older web saves reset followSnow to false on map changes. Preserve
    // explicit init overrides and solo actors. A deployed Xuejian can
    // recover her hidden companion even in regions with later cutscenes.
    if (scene.followSnow===false && followSnow) {
      const mayPark=visible && Object.values(vm.programs).some(script=>
        script.ops.some(([,op,args])=>op===89 || op===88 && args[0]===2));
      followSnow=world.info.maze && state.party.includes(1) && !mayPark;
    } else if (scene.followSnow) followSnow=true;
    if (followSnow) followXuejian();
  }
  let moveMonsters,maze;
  const playerRole=()=>Math.max(0,player.root.userData.storyActor);
  // Q10/1501 and 1004–1005 place party actors at conversation points
  // without taking them out of the travelling party.
  function tianmenTalk(a) {
    if (mapKey!=="q10_q10" || !a.root.visible) return false;
    const {storyActor:id,talk}=a.root.userData;
    return id===2 && (talk.script===1219 || talk.script===1007) ||
      id===1 && (talk.script===1005 || talk.script===1008) || id===4 && talk.script===1006;
  }
  // Keep the scripted model at the conversation point even if the same
  // companion leads. Only the walking actor uses the player's form override.
  const waitingModels=new Map();
  let talkPost=null;
  function markTalkPost(actor,saved) {
    const {root,role}=actor;
    if (!waitingModels.has(role)) {
      const model=actors.make(role);
      contactShadow(model.root);
      waitingModels.set(role,model);
    }
    talkPost=waitingModels.get(role);
    talkPost.setHD(hdModels);
    const post=talkPost.root;
    if (saved) post.position.fromArray(saved.position);
    else post.position.copy(root.position);
    post.rotation.y=saved?.yaw??root.rotation.y;
    post.userData.talk=root.userData.talk;
    post.userData.level=root.userData.level;
    world.scene.add(post);
  }
  function clearTalkPost() {
    talkPost?.root.removeFromParent();
    talkPost=null;
  }
  function changeLeader(id) {
    const next=actors.get(id||-1);
    if (!next || next===player) return;
    const previous=talkPost?.root;
    clearTalkPost();
    if (tianmenTalk(next)) markTalkPost(next);
    next.root.position.copy(player.root.position);
    next.root.userData.level=level();
    next.root.rotation.copy(player.root.rotation);
    if (previous) {
      player.root.position.copy(previous.position);
      player.root.rotation.copy(previous.rotation);
      player.root.userData.level=previous.userData.level;
      player.play("c01");
    } else player.root.visible=false;
    player=next;player.root.visible=!voyage;player.play("c01");
    if (followSnow) followXuejian();
    goal=null;
  }
  // Use the SCE 42 appearance during scripts, including town transitions.
  let fieldForm=null,townCast=null;
  function syncForm(field) {
    actors.get(2).setLongkuiMode((field && player===actors.get(2)?fieldForm:null)??state.longkuiMode??0);
  }
  function together() {
    return state.party.includes(0) && player.root.visible &&
      !state.party.some(id=>{const a=actors.get(id||-1);return a!==player && a.root.visible && !tianmenTalk(a);});
  }
  function canChangeLeader() {
    return freeBeforeMenu() && !practice && !stealth.active && !voyage && !rounds.active &&
      !jobs.size && !items?.focus && !feedback.loading && player.action!=="z05" &&
      player===actors.get(state.party[0]||-1) && together();
  }
  const models=$("storyModels");
  function changeModels() {
    for (const actor of actors.values()) actor.setHD(hdModels);
    talkPost?.setHD(hdModels);
    for (const actor of sceneCast.values()) actor.clip.setHD(hdModels);
    render();
  }
  let player=actors.get(-1),cityId,mapKey,area,entries=[],targets=[],fighting=false,grace=0;
  const resetOnArrival=new Set();
  const sounds=storySounds(audio),jobs=new Set();
  const feedback=fieldFeedback(game,box);
  // On the return visit the bedroom needs the dormant SCN sword (actor 12).
  const journeyInfo=(info,party=state,sneaking=stealth.active)=>({...info,
    journey:sneaking || !["YN09A","YN09"].includes(info.code) ||
    info.code==="YN09A" && party.globals.get(32768)>=10900});
  const adjacent=adjacentScenes(api,catalog,info=>
    resources.maps[(info.city+"_"+info.code).toLowerCase()] && journeyInfo(info));
  const canApproach=exit=>entries.some(t=>t.id===exit.id && (inRoom() || allowed(t)));
  const onFavor=(_,delta)=>sounds.play(favorSound(delta));
  let fieldFx,fxTarget,practice,items,waterMagic;
  // SCE 152 is a persistent player effect, separate from the three casts of 297.
  async function syncWaterMagic() {
    if (waterMagic) {
      waterMagic.root.removeFromParent();
      waterMagic.root.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});
      waterMagic=null;
    }
    if (!state.waterMagic) return;
    const owner=world,file=resources.waterMagic,map=await fxTexture(texture(file.map));
    if (owner!==world || !state.waterMagic || waterMagic) return;
    const root=new THREE.Group();
    const update=fieldParticles(root,camera,{file,map,scale:8,size:8});
    owner.scene.add(root);
    waterMagic={root,update};
  }
  const responses=[];
  const sideSelect=$("sideStory");
  rehearsals.forEach((r,i)=>sideSelect.add(new Option(r.name,String(i))));
  sideSelect.onchange=()=>{
    const entry=rehearsals[+sideSelect.value];
    $("beginSide").textContent=entry?.stealth?"开始潜行":entry?.voyage?"开始行船":"试演支线";
  };
  $("sidePractice").hidden=false;
  $("beginEvents").onclick=()=>eventPanel(box,game,sounds.play);
  $("beginFavor").onclick=()=>favorPanel(box,new GameState(),game,sounds.play,true);
  const fxMaps=new Map(),loader=new THREE.TextureLoader();
  function fxTexture(url) {
    if (!fxMaps.has(url)) fxMaps.set(url,loader.loadAsync(url).then(t=>{
      t.colorSpace=THREE.SRGBColorSpace;
      t.wrapS=t.wrapT=THREE.RepeatWrapping;
      return t;
    }));
    return fxMaps.get(url);
  }
  const itemSounds=new Set();
  function inventoryNotice(id,count,loss=false) {
    if (restoringScene) return;
    // Batch identical cues per frame, but keep both sounds for exchanges.
    const cue=loss?"wa007":"wa006";
    if (!itemSounds.has(cue)) {
      if (!itemSounds.size) requestAnimationFrame(()=>itemSounds.clear());
      itemSounds.add(cue);
      sounds.play(cue);
    }
    const label=id==null?count+" 文":(game.items[id]?.name??id)+(count>1?" × "+count:"");
    feedback.notify((loss?"失去":"得到")+label);
  }
  const obtain=(id,count)=>{
    // As in PalScriptPatcher, announce only the equipped sword at the forge.
    if (cityId==="m24" && (vm.script===1005 && id===6324 || vm.script===1006 && id===6323)) return;
    inventoryNotice(id,count);
  };
  for (const [id,a] of actors) if (id!==5) contactShadow(a.root);
  // Keep the same player and checkpoint deadline while a campaign is parked.
  function beginSession(ms=0) {
    campaign=location.hash==="#game";
    if (campaign) {
      writeTemporary=temporaryWriter(validateSave);
      nextTemporary=ms+temporaryInterval;
    }
    audio=campaign?gameMusic:$("audio");
    sounds.setMaster(audio);
    visibility();
  }
  function serviceMusic(track) {
    const id=track && track!=="NONE"?themeId(track):null;
    if (id==null) {
      pauseEffect(audio);resumeAudio=false;
      if (campaign && audio.hasAttribute("src")) {audio.removeAttribute("src");audio.load();}
      return;
    }
    if (!campaign) {
      music(track);audio.loop=true;playback();
      return;
    }
    const url=assetURL("audio/"+id);
    if (audio.getAttribute("src")!==url) {
      pauseEffect(audio);
      audio.src=url;
    }
    resumeAudio=true;
    playback();
  }
  gameMusic.onerror=()=>{
    if (!gameMusic.error || !campaign) return;
    mediaRetry(gameMusic,()=>campaign && !!gameMusic.error,offset=>{
      gameMusic.load();gameMusic.currentTime=offset;resumeAudio=true;playback();
    });
  };
  const ui=interactions(game,resources,sounds,serviceMusic);
  const target=$("fieldTarget"),go=$("fieldGo");
  let portalLock=false;
  const inRoom=()=>!stealth.active && (code==="yn09a" || code==="yn09");
  const object=id=>world.scene.children.find(o=>o.userData.objectId===id);
  const npc=id=>world.people.children.find(n=>n.userData.actorId===id);
  const level=()=>world.layers.indexOf(layer);
  const canalStairs=()=>mapKey==="m09_1" || mapKey==="m09_2";
  const jumpAreas=()=>layer.jumpZones;
  const texture=id=>assetURL("texture/"+data.pack+"/"+id);
  for (const id of [...Object.values(data.emotes)]) new Image().src=texture(id);
  let world,layer,code,vm,serial=0,elapsed=0,paused=false,hidden=false,busy=false;
  const rounds=storyMiniGames(box,api,game,sounds,serviceMusic,()=>paused || hidden);
  let waitLine,nextPage,waitMovie,avatar,shake=0,objective,nearby,lockZone;
  let caption=null;
  const cameraStack=[];
  let shot,allowInput=false,controlled=false,follow=false,autoTime=0,resumeAudio=false;
  const center=new THREE.Vector3(),offset=new THREE.Vector3();
  const worldTurn=new THREE.Euler(),inverseTurn=new THREE.Quaternion();
  const roomCamera=data.programs[1001].ops.find(([,op])=>op===36)[2];
  const freeBeforeMenu=()=>started && !paused && !busy && !fighting && !jumping && allowInput && controlled;
  let voyage=null,dockFocus=null,actorFocus=null,port=false;
  const steering=()=>voyage?.pilot && !busy && !fighting && !paused && !hidden && !dialog.open?voyage:null;
  const wheel=helm($("helm"),steering),showHull=hullMeter(canvas);
  const free=()=>!voyage && started && !hidden && !paused && !busy && !fighting && allowInput && controlled && !dialog.open;
  const controls=fieldInput(canvas,$("storyMovement"),{
    enabled:()=>free() && !atlas.open,
    turn(yaw,pitch) {
      if (controls.pointing() && world.info.indoor) return;
      follow=true;
      shot.yaw+=yaw;
      if (!controls.pointing()) shot.pitch=THREE.MathUtils.clamp(shot.pitch+pitch,-78,-10);
    },
    steer(x,y,held) {walkGround(screenRay(x,y),held);},
    change() {
      goal=null;
      if (free() && controls.pointing() && world.info.indoor) defaultCamera();
      if (started && !busy) $("storyHint").textContent=fieldHelp();
    }
  });
  const {keys}=controls;
  const touch=matchMedia("(pointer:coarse)");
  function fieldHelp() {
    if (touch.matches) return (controls.pointing()?"轻点地面或按住拖动移动":"左侧移动 · 拖动画面转向")+" · 轻点物品或人物互动";
    const mode=controls.pointing()?"单击地面或按住拖动移动 · "+(world.info.indoor?"室内固定视角":"滚轮转向"):
      "WASD 行走 · 双击方向键并按住跑步 · 拖动转向 · 滚轮缩放";
    return mode+" · 单击或空格拾取 · E 互动";
  }
  function resize() {
    const w=box.clientWidth,h=box.clientHeight;
    if (!w || !h) return;
    scale.resize(w,h);
    camera.aspect=w/h;
    const aspect=Math.max(1.33,Math.min(1.85,camera.aspect));
    const lens=voyage?.pilot?Math.tan(rad(25))*.75:port?Math.tan(rad(12.025))*.75:Math.tan(rad(9.1))*aspect/camera.aspect;
    camera.fov=THREE.MathUtils.radToDeg(2*Math.atan(lens));
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(box);
  function orient(yaw,pitch,length=shot.length) {
    return offset.setFromSphericalCoords(length,rad(90+pitch),rad(-yaw));
  }
  function setCamera([yaw,pitch,length,x,y,z]) {
    world?.lens.cut();
    dockFocus=actorFocus=null;
    follow=false;
    shot={yaw,pitch,length};
    center.set(x,y,z).sub(orient(yaw,pitch));
  }
  function defaultCamera() {
    world?.lens.cut();
    dockFocus=actorFocus=null;
    if (!inRoom()) {
      follow=true;
      shot={yaw:-15,...(world.info.indoor?indoor:outdoor)};
    }
    else setCamera(roomCamera);
  }
  function render() {
    if (!world || fighting || !box.clientWidth) return;
    // Only scale the field view. SCE camera commands and saves own shot.length.
    // A mechanism locks input, but a following camera still owns the user's
    // zoom. Explicit SCE shots and actor close-ups keep their authored lens.
    const riding=follow && !actorFocus && maze?.movingPlatform;
    const manual=controlled && allowInput && (!busy || jumping || riding) && !dockFocus && !voyage && !port;
    const distance=shot.length*(manual ? controls.zoom() : 1);
    // Cut away roofs close to the lens without zooming or pitching the camera.
    // M19/4 places a curtain ~9 GameBox units from the scripted lens.
    // Use the PAL3 maze near plane here (2 Unity units, 20 GameBox each).
    const near=follow && world.cutaway && !dockFocus && !voyage?.pilot && !port ? distance*.68 :
      !follow && mapKey==="m19_4" ? 40 : 1;
    if (camera.near!==near) {
      camera.near=near;
      camera.updateProjectionMatrix();
    }
    if (dockFocus) center.copy(dockFocus.position);
    else if (follow) center.copy(actorFocus?.position??player.root.userData.flowerFocus??player.root.position).y+=30-(actorFocus?0:jumpHeight);
    if (items?.focus) center.copy(items.focus).y+=20;
    if (world.cutaway) world.cutaway.value.set(center.x,center.y,center.z,Number(follow && !voyage && !dockFocus));
    camera.position.copy(center).add(orient(shot.yaw,shot.pitch,distance));
    camera.lookAt(center);
    if (worldTurn.x || worldTurn.y || worldTurn.z) {
      inverseTurn.setFromEuler(worldTurn).invert();
      camera.position.applyQuaternion(inverseTurn);
      camera.quaternion.premultiply(inverseTurn);
    }
    voyage?.pilot?.view(camera);
    if (shake) {
      camera.position.x+=shake*Math.sin(elapsed*89);
      camera.position.y+=shake*Math.cos(elapsed*114);
    }
    if(!world.snow) snowfall?.update(camera,elapsed);
    world.wildlife?.conditions(free(),!!snowfall?.root.visible);
    world.woods?.follow(follow?player?.root:null);
    world.plants?.follow(!jumping && !maze?.movingPlatform?player?.root:null,level());
    world.snow?.follow(!jumping && !maze?.movingPlatform?player:null,level());
    world.prepareFrame(renderer,camera,()=>{
      for (const actor of actors.values()) if (actor.root.visible) world.shadeActor(actor);
      if (talkPost) world.shadeActor(talkPost);
    });
    showHull(world,steering()?.pilot,camera);
    if(hdModels) actorShadows(renderer,world.scene,camera);
    world.lens.draw(renderer,camera,()=>{
      if (items) items.draw(renderer,camera,player?.root);
      else renderer.render(world.scene,camera);
    },{boat:steering()?.pilot?.box,hull:world.hull,object:dockFocus,locked:actorFocus,
       speaker:waitLine && !line.hidden?lineActor:null,
       leader:follow && !items?.focus && !waitLine?player?.root:null,
       pivot:items?.focus??(worldTurn.x || worldTurn.y || worldTurn.z?null:center),
       distance,paused:dialog.open || paused || !!waitMovie || !$("fieldPanel").hidden});
  }
  window.addEventListener("pal3-graphics",render);
  let restoringScene=false,entryDoor;
  function tween(duration,update=()=>{},realTime=false) {
    // The load dialog suspends frame(). Resolve init poses (e.g. Q05/1501
    // turning NPCs towards one another) before applying saved transforms.
    if (restoringScene) {update(1);return Promise.resolve();}
    return new Promise(resolve=>{
      const job={t:0,duration,update,resolve,realTime};
      jobs.add(job);
      update(0);
    });
  }
  const {activate,fadeActor,perform,stand,clearActors}=actorEffects(jobs,()=>restoringScene);
  function actor(id) {
    if (id===-1) return player;
    if (id===0) return actors.get(-1);
    if (id===1 || id===5 || id===11 && inRoom() || (id>=2 && id<=4 && !npc(id))) return actors.get(id);
    if (sceneCast.has(id)) return sceneCast.get(id);
    const root=npc(id);
    if (root) return {root,play:name=>{
      if (["c01","c02","c03"].includes(name)) root.moving(name!=="c01");
      return .35;
    }};
    return null;
  }
  function turn(a,target,duration=.16) {
    const yaw=a.root.rotation.y;
    const change=Math.atan2(Math.sin(target-yaw),Math.cos(target-yaw));
    return tween(duration,t=>a.root.rotation.y=yaw+change*ease(t));
  }
  function finishArrivalLook() {
    const root=world.arrivalLook;
    if (!root) return;
    const p=root.position,q=player.root.position;
    if (dist(p,q)>.001) root.rotation.y=Math.atan2(q.x-p.x,q.z-p.z);
    world.arrivalLook=null;
  }
  function actorFloor(a) {
    return a===player?layer:world.layers[a.root.userData.level]??layer;
  }
  function move(a,x,z,mode,direct=false) {
    const floor=actorFloor(a);
    return moveAlong(a,route(floor,a.root.position,x,z,direct),mode,floor);
  }
  function moveAlong(a,steps,mode,floor=layer) {
    const p=a.root.position;
    a.root.patrol?.reset();
    const points=[p.clone(),...steps];
    const path=new THREE.CurvePath();
    for (let i=1;i<points.length;i++) path.add(new StoryWalk(floor,points[i-1],points[i]));
    const length=path.getLength();
    if (length<.01) return;
    const run=mode===1,back=mode===2;
    if (a.root.patrol) a.root.userData.scripted=true;
    a.play(back?"c15":run && a.clip?.role!=="110" ? "c03" : "c02");
    // Retail c15 faces backwards in the mesh itself. Only the return
    // to the forward-facing idle needs an extra half-turn.
    const reversed=back && (a.clip??a).action==="c15";
    const prev=new THREE.Vector3(),duration=length/(run ? 200 : 80);
    let last=0;
    return tween(duration,t=>{
      prev.copy(p);
      path.getPoint(t,p);
      const next=t===0 && back?steps.find(q=>dist(q,prev)>.001):p;
      if (next && dist(prev,next)>.001) {
        const target=Math.atan2(next.x-prev.x,next.z-prev.z);
        if (back) a.root.rotation.y=target+(reversed?0:Math.PI);
        else {
          // GameActor turns along a walking/running route at 20 rad/s.
          const delta=target-a.root.rotation.y,limit=20*duration*(t-last);
          a.root.rotation.y+=THREE.MathUtils.clamp(Math.atan2(Math.sin(delta),Math.cos(delta)),-limit,limit);
        }
      }
      last=t;
      if (t===1) {
        if (reversed) a.root.rotation.y+=Math.PI;
        a.play("c01");
        delete a.root.userData.scripted;
      }
    });
  }
  async function load(city,name) {
    atlas.close(false);
    firstBattle.cancel();preparedWorld=null;
    const token=++serial;
    refreshReads();
    // Retail Q01/312 requests DA. PAL3 only ships D, with a valid landing at (107,40).
    if (city.toLowerCase()==="q01" && name.toLowerCase()==="da" && !resources.maps.q01_da) name="d";
    const active=()=>token===serial;
    feedback.progress(0);
    try {
      const prepared=await prepareWorld(city,name,active);
      await enterWorld(prepared,city,name,active,false);
    } finally {
      if (active()) {
        feedback.progress(1);
        requestAnimationFrame(()=>{if (active()) feedback.progress(null);});
      }
    }
  }
  async function prepareWorld(city,name,active,save) {
    const scene=catalog.find(s=>s.city===city.toUpperCase() && s.code===name.toUpperCase());
    const nextKey=city.toLowerCase()+"_"+name.toLowerCase();
    if (!scene || !resources.maps[nextKey]) throw Error("未开放的场景 "+nextKey);
    // The dream reuses the Sword Grave map, including its original navigation.
    const progress=save?save.state.globals.get(32768):stage();
    const info=nextKey==="m24_6" && [110600,110800].includes(progress) ?
      {...scene,title:"回魂仙梦",label:"姜国"} : scene;
    if (!save) status.textContent="正在进入"+info.title+" · "+info.label+"…";
    const target=save?journeyInfo(info,save.state,["q01","q09"].includes(city) &&
      Number.isFinite(save.scene.stealth)):journeyInfo(info);
    // Only the explorer draws terrain previews. Keep the story canvas
    // covered through landing, actor setup and the scene entry script.
    const next=await loadWorld(adjacent.load,target,active,
      (_,value)=>{if (active()) feedback.progress(value);});
    try {
      if (next && info.maze) next.flightLanding=await mazeLanding(game.flight.regions,info);
      return {next,info,nextKey};
    } catch (e) {
      next?.dispose();
      throw e;
    }
  }
  async function enterWorld({next,info,nextKey},city,name,active,restoring) {
    if (!active()) {next?.dispose();return;}
    worldTurn.set(0,0,0);
    port=(nextKey==="q03_q03" || nextKey==="m06_1") && (voyage?.docking || vm.scope==="q17") ||
      nextKey==="q05_q05" && vm.scope==="m06" && stage()===21500 ||
      nextKey==="q09_c" && vm.scope==="q05" && stage()===70100;
    if (voyage?.pilot) {
      voyage.pilot=null;
      if (voyage.docking) voyage=null;
    }
    resize();
    if (!restoring) resetArrival(state,nextKey,resetOnArrival);
    resetOnArrival.clear();
    clearTalkPost();
    for (const a of actors.values()) a.root.removeFromParent();
    for (const a of sceneCast.values()) {
      a.clip.root.removeFromParent();
      a.clip.disposeOutfit();
    }
    clearActors();
    sceneCast.clear();
    // A fresh PAL3 scene creates Hua Ying in mode 1 before its init script.
    followSnow=true;
    fieldFx?.dispose();fieldFx=null;fxTarget=null;
    waterMagic=null; // The old scene disposes its particle batch.
    items?.dispose();
    stealth.leave();
    if(!world?.snow) snowfall?.dispose();
    snowfall=null;
    world?.dispose();
    items=fieldItems(api,game,box,next,sounds,feedback.notify);
    fieldFx=spellEffects(next.scene,camera,game,api,fxTexture,{prepare:()=>{},play:sounds.play},
      {context:"story",lights:next.lights,renderer,placed:next.rituals.owns});
    next.rituals.play=sounds.play;
    sounds.reset({sceneChange:true});
    sounds.pause(paused || hidden);
    standingOn=null;
    world=next;world.snow?.story();
    world.exits=stageExits(world.exits,stage(),state);layer=world.layers[0];code=name.toLowerCase();toggles.clear();
    world.layers.forEach((l,i)=>l.jumpZones=jumpZones(world,i));
    world.animate(elapsed,null,true);
    exhibit(world,game,state);
    $("storySave").title=info.maze?"迷宫内请点击存档点或靠近按空格":"自由行动时保存进度";
    const previousCity=cityId;
    cityId=city.toLowerCase();mapKey=nextKey;area=resources.maps[mapKey];
    if (started) sounds.enter(area.ambient??data.emitters[code]??[],mapKey,state);
    if (cityId==="m22" && ["1","2","3","4"].includes(code)) await showSnow(true);
    vm.scope=cityId;
    vm.programs=resources.regions[cityId];
    entries=inRoom()?data.triggers[code]:structuredClone(area.objects);
    box.dataset.scene=code;box.dataset.city=cityId;
    go.hidden=target.hidden=true;
    actions.hidden=true;
    for (const t of entries) if ([16,42].includes(t.kind)) t.level=staticLayer(world.layers,t);
    for (const t of entries) if (t.kind===24) {
      t.level=pickupLayer(world.layers,t);
      t.active=state.pickupFlags?.get(keyFor(t))??t.active;
      const prop=object(t.id);
      if (prop) prop.visible=available(state,keyFor(t),t) && !antique(t);
    } else if (t.kind!==26 && t.kind!==41 && state.cleared.has(mapKey+":"+t.id)) {
      t.active=false;
      if (t.kind===29 && object(t.id)) {
        object(t.id).position.y=t.pos[1]-7;
        world.openDoor(t.link,1);
      } else world.openDoor(t.id,1);
    }
    guards=world.people.children.filter(n=>area.guards?.includes(n.userData.actorId));
    for (const guard of guards) guard.userData.guard=true;
    for (const n of world.people.children) {
      const {actorId,role,behaviour,initial,loopAction}=n.userData;
      if (state.cleared.has(mapKey+":n"+actorId)) n.visible=false;
      if (area.sideActors?.[actorId]===role || resources.actions[role]?.z1 && (n.userData.hostile || mapKey==="q01_yn02" || mapKey==="q01_x" && actorId<=13 ||
          mapKey==="q05_q05" && actorId===11)) {
        const clip=actors.make(role);
        clip.setHD(hdModels);
        // Set up dormant stand-ins too. Entry scripts run before saved
        // transforms are restored and may replace this pose (Q07/N02).
        if (behaviour===3 && initial) clip.scenePose(initial,loopAction);
        for (const child of n.children) child.visible=false;
        n.add(clip.root);
        sceneCast.set(actorId,{root:n,clip,play:clip.play,set auto(value){clip.auto=value;}});
        n.moving=walking=>{
          const action=walking?n.userData.walkAction:n.userData.idleAction;
          if (action && clip.action!==action) clip.play(action);
        };
      }
      if (!world.hull) contactShadow(n);
    }
    moveMonsters=fieldMonsters(world,area,game);
    world.scene.background ??=new THREE.Color(code==="yn09a" ? 0x121425 : 0x182322);
    for (const a of actors.values()) {
      a.auto=true;a.root.visible=false;a.root.rotation.set(0,0,0);
      delete a.root.userData.level;
      a.root.userData.talk={script:0,name:a.role};
      a.play("c01");
      world.scene.add(a.root);
    }
    // SCE 431 uses -1 for Jingtian alongside actors 1 and 3, even after a leader change.
    // Q16/1501 also places companions separately. A maze leader must not
    // become their own conversation target on arriving in Anxi.
    if (!restoring && (previousCity==="m06" && cityId==="q04" || mapKey==="q16_q16")) state.setLeader(0);
    // In town arrival scripts, -1 is Jingtian even if the walking leader
    // was a companion. The saved cast is restored separately below.
    const townEntry=!restoring && (!world.info.maze || townCast===vm) && state.party.includes(0);
    player=actors.get(townEntry?-1:state.party[0]||-1);
    const motion={
      current:active,player:()=>player.root,
      face:p=>player.root.rotation.y=Math.atan2(p.x-player.root.position.x,p.z-player.root.position.z),
      action:async(name,wait,move)=>{
        const companion=actors.get(5).root,visible=companion.visible;
        if (name==="c07" && player.role==="104") companion.visible=false;
        const duration=player.play(name,name==="c02" || name.startsWith("c05")?-1:1);
        await tween(wait??duration,move);
        if (active() && !followSnow) companion.visible=visible;
      }
    };
    world.motion=motion;
    maze=world.mechanisms ? mechanisms(world,entries,state,camera,{
      gait:walking=>{
        const action=walking?"c02":"c01";
        if(player.action!==action) player.play(action);
      },
      ...motion,restoring,level,layer:i=>{layer=world.layers[i]??layer;},
      role:playerRole,react:()=>player.play("z05",1),count:()=>state.party.length,tween,game,party:()=>state,
      notify:feedback.notify,sound:name=>sounds.play(name),damage:n=>items.damage(n,player.root.position,camera),
      script:id=>vm.run(id)
    }) : null;
    player.root.visible=true;
    const sleeper=data.actors[code];
    if (sleeper && inRoom()) {
      const bed=actors.get(11);
      bed.root.position.fromArray(sleeper.pos);
      bed.root.rotation.y=rad(sleeper.yaw);
      bed.play(sleeper.action);
    }
    controls.resetZoom();
    defaultCamera();
    $("storyStage").textContent=code==="y" ? "永安当 · 前院" : code==="yn09a" ? "景天卧房 · 夜" : code==="yn09"?"景天卧房 · 晨":info.title+" · "+info.label;
    lockZone=nearby=objective=null;
    if (mapKey==="q01_y" && started) state.beginJourney(game);
    // The warehouse scripts own the music until SCE 134, even when
    // crossing the walls and roof on the otherwise silent YA map.
    if (!restoring && !stealth.active && (voyage || location.hash==="#story" ||
        started && previousCity!==cityId && !inRoom() && code!=="n02" && code!=="q05"))
      dispatch(133,[info.song]);
    // The bedroom has custom triggers but still needs its SCE entry script.
    // YN09A/1511 and YN09/1517 use different IDs for the same shelf props.
    // M15/C's reunion must start after SCE 105 puts the player on NAV 1.
    if (area.init && !(mapKey==="m15_c" && stage()===71800 && !restoring)) {
      restoringScene=restoring;
      try {await vm.run(area.init);}
      finally {restoringScene=false;}
    }
    // Q01/309 activates the dropped sword. The player leaves the temple
    // to fetch clothes before 1015 deactivates it on the cut to daylight.
    if (mapKey==="q01_bn06a" && stage()>=30900 && stage()<=31000) dispatch(85,[2,1]);
    if (state.waterMagic) await syncWaterMagic();
    // M09/500 switches off the water sounds and enables two props. These
    // aren't mechanisms, so replay the SCN toggles on subsequent visits.
    if (mapKey==="m09_2" && state.switches.has("m09_2:15")) await vm.run(500);
    if (mapKey==="m24_1" && state.switches.has("m24_1:14")) dispatch(85,[53,0]);
    if (mapKey==="m24_4" && stage()>=140800) dispatch(85,[28,1]);
    // M23/500 counts the first three pedals and enables 5 on the fourth.
    if (mapKey==="m23_3" && [1,2,3,4].every(id=>state.switches.has("m23_3:"+id))) dispatch(85,[5,1]);
    // 1009 turns on the flight marker. A fresh visit via the world map
    // bypasses that script and SCN marks the prop dormant by default.
    if (mapKey==="m22_5" && stage()>=131001) dispatch(85,[10,1]);
    if (mapKey==="m10_4" && stage()>=41500) dispatch(85,[7,1]);
    if (mapKey==="m10_5" && stage()>=50100) dispatch(85,[18,1]);
    // M17/1501 only restores the exit at 90600. The sword is already
    // taken at 90501, including when returning from the ice maiden.
    if (mapKey==="m17_10" && stage()===90501) {
      dispatch(85,[6,0]);dispatch(85,[2,1]);
    }
    // 1502 also activates actor 11 at the completed value 2, after
    // 1201 has already faded her out and paid for the remains.
    if (mapKey==="m17_4" && vm.globals.get(32812)===2) dispatch(28,[11,0]);
    if (mapKey==="q01_x" && stage()===10402) dispatch(85,[6,1]);
    portalLock=false;
    grace=1;
    status.textContent="";
  }
  function film(name) {
    if (!audio.paused) resumeAudio=true;
    pauseEffect(audio);
    return new Promise(resolve=>{
      const finish=()=>{
        if (waitMovie!==finish) return;
        waitMovie=null;
        sounds.pause(paused || hidden);
        status.textContent="";
        movie.onended=movie.onerror=movie.onplaying=null;
        pauseEffect(movie);movie.hidden=true;
        movie.removeAttribute("src");movie.load();
        if (!vm.cancelled) playback();
        resolve();
      };
      waitMovie=finish;
      sounds.pause(true);
      movie.onended=finish;
      movie.hidden=false;
      movie.volume=audio.volume;movie.muted=audio.muted;
      status.textContent="正在准备原版过场，首次转码可能需要一些时间… 按 Esc 跳过";
      movie.onplaying=()=>status.textContent="";
      playMovie(movie,name.toLowerCase(),{
        paused:()=>hidden || paused,
        blocked:()=>{status.textContent="";awaitGesture(movie);},
        failed:()=>status.textContent="过场解码失败，请按 Esc 跳过"
      });
    });
  }
  let lineActor;
  function speakingRoot(name) {
    if(!name) return;
    for(const [id,a] of actors) {
      const role=id===-1 || id===11?0:id;
      if(a.root.visible && (game.heroes[role]?.name===name || id===5 && name==="花楹")) return a.root;
    }
    return world?.people.children.find(n=>n.visible && n.userData.talk?.name===name);
  }
  function dialogue(text,timed=false) {
    const {speaker,pages}=dialoguePages(text,timed);
    lineActor=speakingRoot(speaker);
    $("who").textContent=speaker;
    const words=$("words");
    let highlight=false,index=0;
    nextPage=()=>{
      if(index===pages.length) return false;
      const content=pages[index++];
      words.replaceChildren();
      for (const s of content.split(/(\\[ir])/)) {
        if (s==="\\i" || s==="\\r") {highlight=s==="\\i";continue;}
        const part=document.createElement(highlight ? "em" : "span");
        part.textContent=s;
        words.append(part);
      }
      words.parentElement.scrollTop=0;
      autoTime=1.35+content.length*.095;
      return true;
    };
    nextPage();
    const portrait=$("portrait"),id=avatar && data.avatars[avatar[1].toLowerCase()];
    portrait.hidden=id==null;
    if (id!=null) portrait.src=texture(id);
    line.classList.toggle("right",avatar?.[2]===1);
    avatar=null;
    line.hidden=false;
    $("storyHint").textContent="点击对白或按空格继续";
    return new Promise(resolve=>{waitLine=resolve;});
  }
  async function showXuejian() {
    const owner=vm,image=document.createElement("img");
    image.src=texture(data.captions.xuejian);
    image.alt="";
    image.style.cssText="position:absolute;inset:0;margin:auto;width:min(256px,100%);max-height:100%;object-fit:contain;pointer-events:none;opacity:0";
    await image.decode();
    if (owner!==vm || owner.cancelled) return;
    box.append(image);
    try {
      // PAL3 CaptionRenderer.PlayPortrait, script command 156.
      await tween(4,t=>image.style.opacity=String(160/255*Math.sin(Math.PI*t)));
    } finally {image.remove();}
  }
  async function showCaption(name,count) {
    if (count<=0) return;
    const owner=vm;
    poem.src=texture(data.captions[name]);
    await poem.decode();
    if (owner!==vm) return;
    // PAL3 stores vertical text on a 42-pixel grid starting at the right edge.
    const columns=Math.min(count,Math.ceil(poem.naturalWidth/columnPixels));
    // The retail 3J frame has a 57px column pitch at 1080p. Crop the
    // transparent left pad, retaining brush strokes beyond the last cell.
    const width=Math.min(poem.naturalWidth,columns*columnPixels+8);
    poem.style.width="min(81cqw,"+(width/8)+"cqh)";
    poem.style.aspectRatio=width+"/"+poem.naturalHeight;
    caption={time:0,duration:columns*columnSeconds,width};
    paintCaption();
    poem.hidden=false;
    $("storyHint").textContent="点击或按空格显示全诗，再次点击继续";
    return new Promise(resolve=>{waitLine=resolve;});
  }
  function paintCaption() {
    const {time,duration}=caption;
    const hold=time-duration;
    if (hold>=0) {
      poem.style.maskImage="none";
      poem.style.opacity=String(1-THREE.MathUtils.clamp((hold-holdSeconds)/fadeSeconds,0,1));
      $("storyHint").textContent="点击或按空格继续";
      if (hold>=holdSeconds+fadeSeconds) nextLine();
      return;
    }
    const progress=time/columnSeconds,step=Math.floor(progress);
    const width=100*columnPixels/caption.width;
    const right=100-step*width;
    // Include the last few pixels of the leftmost column on padded sheets.
    const left=right-width<width/2 ? 0 : right-width;
    poem.style.opacity="1";
    poem.style.maskImage=`linear-gradient(to right,transparent ${left}%,rgba(0,0,0,${progress-step}) ${left}% ${right}%,black ${right}%)`;
  }
  function nextLine() {
    if (paused || !waitLine) return;
    if(nextPage?.()) return;
    nextPage=null;
    if (caption && caption.time<caption.duration) {
      caption.time=caption.duration;
      paintCaption();
      return;
    }
    const response=reaction.active?Number(reaction.update()):undefined;
    if (practice && reaction.active) responses.push(response);
    reaction.close();
    const done=waitLine;
    waitLine=null;
    lineActor=null;
    caption=null;
    line.hidden=poem.hidden=true;
    $("storyHint").textContent="剧情播放中 · 可在顶部调节速度";
    done(response);
  }
  function showEmoji(a,n) {
    // M03/1001 asks for 12. Only PAL3A has that sheet. PAL3 Unity
    // ignores unknown emotes without interrupting the concurrent dialogue.
    if (!a?.root.visible || !data.emotes[n]) return;
    // The original sheets start at the bottom left. EM_02 extends above
    // the documented 39 pixels and the last two sheets are interchanged.
    const [width,height,frames,loops]=[null,[38,54,6,3],[25,57,10,1],[31,43,10,1],
      [82,51,3,3],[54,32,2,3],[31,41,4,3],[16,112,7,1],[64,46,3,3],
      [54,32,2,3],[49,40,8,1],[70,42,6,3]][n];
    // Both sleepy reactions already issue WE046 (identical to WE06) three times.
    if (n===11) sounds.play("we05");
    const el=document.createElement("span");
    $("emotion").append(el);
    el.style.width=width+"px";el.style.height=height+"px";
    el.style.backgroundImage="url("+texture(data.emotes[n])+")";
    const owner=world,point=new THREE.Vector3(),screen=new THREE.Matrix4(),mvp=new THREE.Matrix4();
    el.style.transformOrigin="center bottom";
    return tween(.2*frames*loops,t=>{
      // An old cue must not reappear when the actor returns. Keep the SCE
      // wait intact even if the visual ends early.
      if (world!==owner || !a.root.visible || !el.isConnected) {el.remove();return;}
      // Sample only the current body pose. A raised weapon, shadow or
      // attached effect is not part of the head silhouette.
      a.root.updateWorldMatrix(true,true);
      screen.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      let top=-Infinity,x=0;
      (a.body??a.clip?.body??a.root).traverseVisible(mesh=>{
        if (!mesh.isMesh || mesh.geometry.type==="PlaneGeometry") return;
        const vertices=mesh.geometry.attributes.position;
        mvp.multiplyMatrices(screen,mesh.matrixWorld);
        for (let i=0;i<vertices.count;i++) {
          point.fromBufferAttribute(vertices,i).applyMatrix4(mvp);
          if (point.z>=-1 && point.z<=1 && point.y>top) {top=point.y;x=point.x;}
        }
      });
      const w=box.clientWidth,h=box.clientHeight,size=overlayScale(w,h);
      const available=(1-top)*h/2-6*size;
      el.hidden=!Number.isFinite(top) || available<0;
      const scale=THREE.MathUtils.clamp((available-2)/height,.45*size,size);
      const half=width*scale/2;
      const left=(x+1)*w/2+(available<height*scale?half*1.8:0);
      el.style.left=THREE.MathUtils.clamp(left,half,w-half)+"px";
      el.style.top=Math.max(height*scale,available)+"px";
      el.style.transform="translate(-50%,-100%) scale("+scale+")";
      el.style.backgroundPosition=-(Math.floor(t*frames*loops)%frames)*width+"px bottom";
      if (t===1) el.remove();
    });
  }
  async function stay(owner,path,price) {
    const active=()=>owner===vm && !owner.cancelled;
    if (!active()) return;
    await dispatch(69,[]);
    if (!active()) return;
    state.money-=price;
    for (const id of state.party) {
      // PAL3 HotelManager restores HP and MP, leaving qi and status alone.
      for (const stat of [0,2]) state.partyCommand(game,54,[id,stat]);
    }
    const hotel=path.toLowerCase().replaceAll("\\","/");
    const fengdu=stage()===120301 && hotel==="dealscript/rest/q13rest.txt";
    if (fengdu || stage()===11101 && hotel==="dealscript/rest/q01rest.txt") {
      const position=player.root.position.clone(),yaw=player.root.rotation.y;
      // PAL3 HotelManager advances the night outside the innkeeper's SCE.
      state.globals.set(32768,fengdu?120302:11200);
      if (fengdu) await load("q13","n06");
      else await load("q01","xn01");
      if (!active()) return;
      // Preserve the counter position when the room and its cast reload.
      player.root.position.copy(position);
      player.root.rotation.y=yaw;
      if (fengdu) dispatch(37,[2]);
      else dispatch(134,[]);
    }
    await dispatch(70,[]);
    return active();
  }
  // PAL3 TeamOpen assigns companions in role order, independent of combat slots.
  // TeamManager's offsets are in Unity local axes. GameBox (and our NAV)
  // has the opposite X axis, including the runs in 211/212.
  const offsets=[[-21.59,-37.31],[42.37,-32.08],[25.69,-73.67],[-28.96,-82.99],[-28.96,-122.99]];
  function openTeam() {
    const p=player.root.position,yaw=player.root.rotation.y;
    const assigned=[p];
    stand(player);
    return Promise.all([...state.party].sort((a,b)=>a-b).filter(id=>actor(id)!==player).map(async (id,i)=>{
      const a=actor(id),[x,z]=offsets[i];
      const start=p.clone().addScaledVector(new THREE.Vector3(Math.sin(yaw),0,Math.cos(yaw)),-12);
      start.y=ground(layer,start.x,start.z)??p.y;
      if (ground(layer,start.x,start.z)==null) start.copy(p);
      const target=p.clone().add(new THREE.Vector3(x,0,z).applyAxisAngle(new THREE.Vector3(0,1,0),yaw));
      // Search near the authored offset without crossing a wall or another role.
      for (let r=0;r<=4;r++) for (let dx=-r;dx<=r;dx++) for (let dz=-r;dz<=r;dz++) {
        if (Math.max(Math.abs(dx),Math.abs(dz))!==r) continue;
        const q=target.clone();
        q.x+=dx*TILE;q.z+=dz*TILE;
        const y=ground(layer,q.x,q.z);
        if (y==null || assigned.some(other=>dist(other,q)<25)) continue;
        q.y=y;
        const steps=findPath(layer,start,{level:level(),pos:q.toArray(),direct:true,lineOnly:true},world.people.children,[]);
        if (!steps?.length) continue;
        assigned.push(q);
        a.root.userData.level=level();
        a.root.position.copy(start);
        activate(a,true);
        // PAL3 SpreadFromLeader faces the path immediately. On arrival only
        // TeamOpen reverses the last walking direction, before the next SCE.
        const heading=Math.atan2(q.x-start.x,q.z-start.z);
        a.root.rotation.y=heading;
        await moveAlong(a,[q],0);
        a.root.rotation.y=heading+Math.PI;
        return;
      }
      activate(a,false);
    }));
  }
  // PAL3 TeamClose. Use the same layer and 13 Unity units (260 GameBox)
  // as TeamManager, and hide the companion when the approach is complete.
  function closeTeam() {
    const p=player.root.position;
    const [u,v]=grid(layer,p);
    return Promise.all(state.party.map(async id=>{
      const a=actor(id);
      if (!a || a===player || !a.root.visible) return;
      const q=a.root.position;
      if ((a.root.userData.level??level())===level() && q.distanceTo(p)<=260 &&
          ground(layer,q.x,q.z)!=null && ground(layer,p.x,p.z)!=null) {
        // Scripted exits may walk off the map. Regrouping must stay on the NAV.
        const steps=findPath(layer,q,{level:level(),rect:[u,v,u,v]},world.people.children,[]);
        if (steps?.length) await moveAlong(a,steps,0);
      }
      activate(a,false);
    }));
  }
  // SCE 211/212 use short runs relative to the leader. Do not relocate
  // companions already placed by the destination script (Q15/1501).
  async function teamTransition(arrive) {
    const owner=world,view=shot,length=view.length;
    const p=player.root.position,yaw=player.root.rotation.y;
    const team=[...state.party].sort((a,b)=>a-b).map(id=>actors.get(id||-1))
      .filter(a=>a && a!==player && !a.root.visible);
    view.length=600;
    try {
      await Promise.all(team.map(async (a,i)=>{
        const [x,z]=offsets[i];
        const place=(dx,dz)=>{
          const q=new THREE.Vector3(dx,0,dz).applyAxisAngle(new THREE.Vector3(0,1,0),yaw).add(p);
          q.y=ground(layer,q.x,q.z)??p.y;
          return q;
        };
        a.root.userData.level=level();
        a.root.position.copy(arrive?place(0,-12):place(2*x,2*z));
        activate(a,true);
        await moveAlong(a,[arrive?place(-3*x,-3*z):p.clone()],1);
        if (world===owner) activate(a,false);
      }));
    } finally {view.length=length;}
  }
  function openStoryDoor(id,seconds) {
    const door=entries.find(t=>t.id===id && t.kind===14);
    // Fast-forward can finish the transition before the first WAV frame.
    if (door?.sound && !restoringScene) sounds.play(door.sound,1,{carry:true});
    return tween(seconds,t=>world.openDoor(id,t));
  }
  function atRecoveryPlate() {
    return cityId==="q04" && vm.script===1407 ||
      (cityId==="q10" || mapKey==="q17_n02") && vm.script===1403;
  }
  function dispatch(op,args,battle) {
    const [x,y,z,w]=args;
    // PAL3 Q05/1501 stages Tang Heng and Xuejian for 1302. The stray
    // player approach and look must not commandeer the map entrance.
    if (cityId==="q05" && vm.script===1501 && x===-1 &&
        (vm.offset===1144 && op===20 && y===28 && z===130 && w===0 ||
         vm.offset===1164 && op===209 && y===1)) return;
    // M17/3 authors both key-door responses from the corridor side only.
    // Mirror the approach and facing when interacting from inside the room.
    if (mapKey==="m17_3" && x===-1 && (op===20 || op===210) && (vm.script===500 || vm.script===501)) {
      const east=vm.script===500;
      const door=entries.find(t=>t.id===(east?3:4) && t.script===vm.script);
      const px=player.root.position.x;
      if (door && (east?px>door.pos[0]:px<door.pos[0])) {
        if (op===210 && y===(east?2:6)) return turn(player,(east?6:2)*Math.PI/4);
        if (op===20 && w===0) {
          if (east && z===159 && (y===146 || y===148)) return move(player,y===146?157:155,z,w);
          if (!east && z===13 && y===27) return move(player,17,z,w);
        }
      }
    }
    // Q01/1008 retains the bedroom sword number for the last yard move.
    // YA has just one actor, the same role 110 under number 11.
    if (op===20 && mapKey==="q01_ya" && vm.script===1008 && x===12 && !npc(12) &&
        sceneCast.get(11)?.clip.role==="110") return move(actor(11),y,z,w);
    // Both the Tianmen guard and Fang have one action keyed by model number.
    if (op===22 && mapKey==="q10_q10" && x===285 && sceneCast.get(11)?.clip.role==="285")
      return dispatch(22,[11,y,z]);
    if (op===72 && mapKey==="q03_n03" && vm.script===441 && x===272 && npc(11)?.userData.role==="272")
      return showEmoji(actor(11),y);
    if ([20,21,22,23,24,28,29,71,72,135,136,201,207,208,203,210,214,221].includes(op) && !actor(x)) return;
    // Once the script takes over the speaker's transform, keep its result.
    if (nearby?.talkYaw!=null && [20,21,23,24,28,201,208,209,210,214].includes(op) &&
        actor(x)?.root===nearby) delete nearby.talkYaw;
    // Earth Orb 2101 selects the scene frame after loading the entrance.
    // The inventory has already closed by the time the script runs.
    if (op===102 && x===0) return;
    if (op===102 && x===13) return openExitMap();
    switch(op) {
      case 1:return tween(x);
      case 20:case 214:return move(actor(x),y,z,w,op===214);
      case 201:{
        const a=actor(x);
        return Promise.resolve(move(a,y,z,w)).then(()=>a.root.visible=false);
      }
      case 208:{
        const a=actor(x),p=a.root.position.clone(),yaw=a.root.rotation.y;
        // Slide along the initial facing. Do not overwrite a parallel
        // turn (Q01/1012 issues 209 in the same group) or change the pose.
        const end=new THREE.Vector3(p.x-Math.sin(yaw)*y,p.y,p.z-Math.cos(yaw)*y);
        const slide=new StoryWalk(actorFloor(a),p,end,true);
        return tween(y/70,t=>slide.getPointAt(t,a.root.position));
      }
      case 21:{
        const a=actor(x),floor=actorFloor(a);
        const p=tilePoint(floor,[y,z]);
        p.y=ground(floor,p.x,p.z) ?? floor.poseHeights?.[z*floor.w+y] ?? 0;
        a.root.patrol?.reset();
        a.root.position.copy(p);
        if (a===player) finishArrivalLook();
        break;
      }
      case 22:{
        // Q01/309 requests a missing "03" on the red apparition (298).
        // Keep its current pose without waiting for an unrelated idle loop.
        const role=sceneCast.get(x)?.clip.role,name=y.toLowerCase();
        if (role && !/^c0[123]$/.test(name) && !data.actions[role]?.[name]) return;
        return perform(actor(x),name,z,tween);
      }
      case 23:actor(x).root.rotation.y=y*Math.PI/4;break;
      case 24:return turn(actor(x),actor(x).root.rotation.y+rad(y),.32);
      case 25:return openTeam();
      case 26:return closeTeam();
      case 27:
        allowInput=!!x;
        if (port && (mapKey==="q05_q05" || mapKey==="q09_c")) {port=false;resize();}
        break;
      case 28:activate(actor(x),!!y);break;
      case 29:{
        const root=actor(x).root,talk=root.userData.talk;
        // A party member remaining in a cabin is also a talk target on its NAV layer.
        root.userData.level??=level();
        talk.script=y;
        if (vm.programs[y]) talk.name=vm.programs[y].title;
        break;
      }
      case 30:{
        // Focusing the player must preserve the preceding SCE 250 follow flag.
        // Q12/1001 tracks Longkui as she runs, then releases her with -2.
        const focus=x===-2?player:actor(x);
        actorFocus=focus && focus!==player?focus.root:null;
        if (focus) center.copy(focus.root.position);
        break;
      }
      case 34:case 35:{
        follow=false;
        const {yaw,pitch}=shot,from=center.clone().add(orient(yaw,pitch));
        const to=new THREE.Vector3(x,y,z);
        return tween(op===34?w:z,t=>{
          const u=args.at(-1)?ease(t):t;
          if (op===35) {
            shot.yaw=THREE.MathUtils.lerp(yaw,x,u);
            shot.pitch=THREE.MathUtils.lerp(pitch,y,u);
          }
          center.copy(from);
          if (op===34) center.lerp(to,u);
          center.sub(orient(shot.yaw,shot.pitch));
        });
      }
      case 32:{
        const from=shot.length;
        return tween(y,t=>shot.length=THREE.MathUtils.lerp(from,x,z ? ease(t) : t));
      }
      case 33:{
        const {yaw,pitch}=shot;
        return tween(z,t=>{
          shot.yaw=THREE.MathUtils.lerp(yaw,x,w ? ease(t) : t);
          shot.pitch=THREE.MathUtils.lerp(pitch,y,w ? ease(t) : t);
        });
      }
      case 36:setCamera(args);break;
      case 37:defaultCamera();break;
      case 62:return dialogue(x);
      case 63:{
        // Don't animate a locked door. Only the branch actually transferring
        // the party gets here, including transfers inside SCE subroutines.
        const door=entryDoor,owner=vm;
        entryDoor=null;
        if (door && entries.includes(door))
          return openStoryDoor(door.id,.48).then(()=>{
            if (owner===vm && !owner.cancelled) return load(x,y);
          });
        return load(x,y);
      }
      case 65:return ui.choose("请选择",args);
      case 76:{
        const answer=dialogue(x,true);
        reaction.start(paused || hidden);
        $("storyHint").textContent="点击或按空格回应 · 等待倒计时结束可保持沉默";
        return answer;
      }
      case 100:{
        const owner=vm;
        serviceMusic("PI23");
        return ui.trade(state,x).then(id=>{
          if (vm===owner) dispatch(133,[song||"NONE"]);
          if (vm===owner && id && owner.programs[id]) return owner.run(id);
        });
      }
      case 105:return flyGame(box,game,state,sounds.play);
      case 127:
        voyage={sea:x===1,city:x===1?"m05":"m04",index:0,callback:y};
        return sailTo(0);
      case 113:
        if (!restoringScene) {
          if (!stealth.active) dispatch(133,[world.info.song]);
          stealth.reset(0);
        }
        break;
      case 119:{
        const owner=vm;
        return ui.inn(state,x,args.slice(1),id=>owner===vm && owner.run(id),price=>stay(owner,x,price));
      }
      case 103:case 146:{
        const owner=vm;
        const service=op===103?pawnPanel(box,state,game,sounds.play,x):
          craftPanel(box,state,game,true,x,sounds.play);
        return service.then(id=>{
          if (owner===vm && id && owner.programs[id]) return owner.run(id);
        });
      }
      case 157:feedback.notify(x);break;
      case 106:return encamp(game,state,x);
      case 107:case 129:case 112:{
        const owner=vm;
        controls.cancel();
        return rounds.play(owner,op,x).finally(()=>{
          if (op!==112 && vm===owner && !owner.cancelled) serviceMusic(song??"NONE");
        });
      }
      case 104:{
        const owner=vm;
        return ui.appraise(state).then(result=>{
          if (owner===vm && result!=null) dispatch(133,[song||"NONE"]);
          return result;
        });
      }
      case 42:
        fieldForm=null;
        state.longkuiMode=x;
        actors.get(2).setLongkuiMode(x);
        break;
      case 51:{
        if (state.learn(game,x,y)) {
          feedback.notify("学会"+(game.skills.find(s=>s.id===y)?.name??y));
        }
        break;
      }
      case 111:{
        const roles=learners(state,x),owner=vm;
        if (!roles.length) return feedback.notify("没有可学习的队员");
        const learn=i=>{
          if (owner===vm && teach(state,roles[i],x)) feedback.notify("学会合成"+game.items[x].name);
        };
        if (practice || roles.length===1) return learn(0);
        return ui.choose("学习"+game.items[x].name,roles.map(id=>lesson(id,x))).then(learn);
      }
      case 141:canvas.style.filter=x===0?"hue-rotate(20deg) saturate(1.3)":x===1?"grayscale(1)":"";break;
      case 206:actor(x)?.root.scale.setScalar(y);break;
      case 140:return showSnow(!!x);
      case 142:fxTarget={position:new THREE.Vector3(x,y,z)};break;
      case 150:break; // Actor clips, including Chonglou J27, are prepared by actorFactory.
      case 152:state.waterMagic=!!x;return syncWaterMagic();
      case 147:
        // PAL3 ends the current script after the credits. Reset cancels
        // nested callers too, before they can autosave over the last checkpoint.
        return preview().then(()=>menu.title());
      case 148:if (sceneEffects.has(x)) fieldFx.prepare(-x);break;
      case 144:fxTarget=actor(x)?.root;break;
      case 143:{
        const fx=fieldFx,owner=vm,source=(fxTarget??player.root).position.clone();
        const recovery=x===457 && atRecoveryPlate()?player.root.position.clone():null;
        fxTarget=null;
        if (!sceneEffects.has(x)) throw Error("未支持的场景特效 "+x);
        return fx.prepare(-x).then(data=>{
          if (data && fx===fieldFx && owner===vm && !owner.cancelled) fx.spawn(data,{source,recovery},elapsed*1000);
        });
      }
      case 44:case 202:{
        const present=state.party.includes(x);
        state.partyCommand(game,op,args);
        // PAL3 drops party messages while faded out (temporary cast swaps).
        if (!restoringScene && +$("curtain").style.opacity<1 && present!==state.party.includes(x))
          feedback.notify(game.heroes[x].name+(y?"加入":"离开")+"队伍");
        break;
      }
      case 41:case 45:case 54:case 145:case 153:
        state.partyCommand(game,op,args);break;
      case 155:shot.yaw=x;break;
      case 156:return showXuejian();
      case 135:case 136:return fadeActor(actor(x),op===136);
      case 203:
        if (world.layers[y]) {
          if (actor(x)===player) layer=world.layers[y];
          else actor(x).root.userData.level=y;
        }
        break;
      case 87:
        if (entryDoor?.id===x) entryDoor=null; // explicit SCE door animation
        return openStoryDoor(x,.5);
      case 158:resetOnArrival.add(x);break;
      case 159:
        // Q10/2037 issues this before loading M16. Each room builds its
        // flowers from the saved master switch when mechanisms() runs.
        if (cityId==="m16") maze?.refreshFlowers();
        break;
      case 124:return maze?.has(x)?maze.run(x,true):world.playObject(x,tween);
      case 89:{
        followSnow=false;
        const pet=actors.get(5),a=pet.root,to=new THREE.Vector3(x,y,z);
        a.visible=true;
        if (mapKey==="q08_qn10" && vm.script===121) return mourningFlight(pet,vm.offset,to,tween);
        const from=a.position.clone();
        return tween(Math.min(1.3,from.distanceTo(to)/110),t=>a.position.lerpVectors(from,to,ease(t)));
      }
      case 90:{
        const obj=object(x);
        if (!obj) break;
        const from=obj.position.clone(),delta=new THREE.Vector3(y,z,w);
        // The arrival scripts replay the same bridge offset on load.
        if (cityId==="m15" && vm.script>=1505 && vm.script<=1515) {
          const origin=entries.find(t=>t.id===x)?.origin;
          if (origin) from.fromArray(origin);
        }
        // Dock movement continues alongside SCE waits, camera moves and fades.
        if (mapKey==="m06_1" && x===12 || mapKey==="q05_q05" && x===60) {port=true;resize();}
        // Leizhou first offsets the ship out to sea, then sails it back.
        if (mapKey==="q09_c" && x===30 && args[4]<1)
          return tween(args[4],t=>obj.position.copy(from).addScaledVector(delta,t));
        if ((mapKey==="q03_q03" && x===59) || (mapKey==="m06_1" && (x===10 || x===12)) ||
            (mapKey==="q05_q05" && [43,60].includes(x)) || (mapKey==="q09_c" && x===30) ||
            (mapKey==="q02_q02" && x===51)) {
          tween(args[4],t=>obj.position.copy(from).addScaledVector(delta,t));
          break;
        }
        // M08/1503 replays the displacement from the authored position on
        // every entry. Only persist switch 13, never the four moving pieces.
        if (mapKey==="m08_3" && x>=14 && x<=17)
          return tween(args[4],t=>obj.position.copy(from).addScaledVector(delta,t));
        const owner=maze;
        return tween(args[4],t=>obj.position.copy(from).addScaledVector(delta,ease(t))).then(()=>owner?.save(x));
      }
      case 74:return scriptClimb(object(x),y,world.motion);
      case 211:case 212:
        if (mapKey==="q14_q14" && stage()>=121100 || mapKey==="q15_q15" || cityId==="m22") return teamTransition(op===211);
        break;
      case 38:
        cameraStack.push({shot:{...shot},center:center.clone(),follow,actorFocus,dockFocus});
        break;
      case 39:{
        const view=cameraStack.pop();
        if (view) {
          world?.lens.cut();
          shot=view.shot;center.copy(view.center);follow=view.follow;
          actorFocus=view.actorFocus;dockFocus=view.dockFocus;
        }
        break;
      }
      // Retail 205 targets party actors 1/2. They are already separate
      // from world.people, the set of blocking NPCs during a scripted walk.
      case 205:break;
      case 116:actor(x)?.changeSkin?.(y.toLowerCase());break;
      case 134:dispatch(133,[resources.tracks.scene[mapKey]??resources.tracks.scene[cityId]]);break;
      case 67:avatar=args;break;
      case 68:
        if (atRecoveryPlate() || cityId==="m08" && vm.script===1002 ||
            cityId==="m17" && [500,501,1003].includes(vm.script)) feedback.notify(x);
        else $("storyStage").textContent=x;
        break;
      case 69:case 70:case 81:case 91:{
        // M04 requests a reveal both before and after Q03 positions its
        // camera. Keep the new room covered until the second request.
        if (op===70 && port && mapKey==="q03_q03" && stage()===20800) break;
        // M23/1002 brackets film 14D with white fades (Pal3.Unity CameraManager).
        const white=op===81 || op===91,curtain=$("curtain").style;
        curtain.backgroundColor=white?"white":"";
        return tween(white?3:.7,t=>{curtain.opacity=op===69 || op===81?t:1-t;});
      }
      case 71:stand(actor(x));break;
      case 221:{
        const a=actor(x);
        const tail=(a.clip??a).resumeHold?.();
        if (tail) return tween(tail);
        stand(a);
        break;
      }
      case 72:return showEmoji(actor(x),y);
      case 79:{
        // The Q01 result scripts transfer back to YA before their WAV ends.
        const carry=cityId==="q01" && (vm.script===1701 || vm.script===1702);
        // PAL3 ships only suffixed footsteps. Match AudioManager.Native2D.
        sounds.script(x,y,carry);
        break;
      }
      case 80:return runBattle(args,"normal",battle);
      case 85:{
        toggles.set(x,!!y);
        sounds.activate(x,!!y);
        const prop=world.scene.children.find(o=>o.userData.objectId===x);
        const trigger=entries.find(t=>t.id===x);
        if (trigger) trigger.active=!!y;
        if (trigger?.kind===24) {
          (state.pickupFlags??=new Map()).set(keyFor(trigger),!!y);
          if (prop) prop.visible=available(state,keyFor(trigger),trigger) && !antique(trigger);
        } else if (prop) {
          if(y && !prop.visible) world.rituals.activate(prop);
          prop.visible=!!y;
        }
        maze?.save(x);
        break;
      }
      case 86:return showCaption(x,y);
      case 88:
        if (x===0 || x===1 || x===2) setPetMode(x);
        break;
      case 115:if (!(x==="pal3op" && skipIntro)) return film(x);break;
      case 117:case 128:
        // PAL3 CameraManager rotates the view about the scene origin.
        return tween(5,t=>{
          const k=(1-Math.cos(Math.PI*(op===128?t:1-t)))/2;
          worldTurn.set(rad(x)*k,rad(y)*k,rad(z)*k);
        });
      case 118:return tween(x,t=>shake=y*.25*(1-t));
      case 133:
        song=x;
        serviceMusic(x);break;
      case 204:
        controlled=x===0 || x===1;
        if (controlled) {
          const previous=playerRole();
          if (previous!==x && (cityId==="q07" || cityId==="m10" || cityId==="q08" || cityId==="m17" || cityId==="m18" || cityId==="q11" || cityId==="m19" || cityId==="q12" || cityId==="m24" || cityId==="q13" || cityId==="q14" || cityId==="m20" || cityId==="m02" && vm.script===1001 ||
              cityId==="m03" && [1001,1002].includes(vm.script) ||
              cityId==="m06" && [1201,1202].includes(vm.script))) {
            state.setLeader(x);
            changeLeader(x);
          } else if (previous!==x) transferPoison(state.members[previous],state.members[x]);
          player=actors.get(x===1?1:-1);
        }
        break;
      case 207:actor(x).auto=!!y;break;
      case 209:{
        const a=actor(x),b=actor(y);
        if (!a || !b || a.root===b.root) break;
        // M25/1501 runs before the player has left the previous map's coordinates.
        // 1002 relies on this look, while 1003 also turns Longkui in the shot.
        if (mapKey==="m25_1" && vm.script===area.init && y===-1 && !restoringScene) {
          world.arrivalLook=a.root;
          break;
        }
        const p=a.root.position,q=b.root.position;
        if (dist(p,q)>.001) return turn(a,Math.atan2(q.x-p.x,q.z-p.z));
        break;
      }
      // PAL3 Q05/1006 passes -180 twice. Outside the eight absolute
      // directions Pal3.Unity treats this as a relative rotation (24).
      case 210:return y>=0 && y<8?turn(actor(x),y*Math.PI/4):dispatch(24,args);
      case 250:follow=!!x;break;
      case 251:dockFocus=object(x);break;
      default:throw Error("尚未支持指令 "+op);
    }
  }
  let skipIntro=false,started=false,goal,jumping=false,jumpHeight=0;
  const stage=()=>vm.globals.get(0x8000) || 0;
  function progress() {
    const value=stage();
    box.dataset.story=value;
    box.dataset.script=vm.script;
    box.dataset.offset=vm.offset;
    const block=vm.programs[vm.script];
    $("chapter").textContent=busy ? block?.title || "永安当" : inRoom()?"永安当":world.info.title;
    $("storyProgress").textContent=busy ? "SCE "+vm.script+" · "+(vm.offset ?? 0) : "剧情进度 "+value;
  }
  function fail(e) {
    status.textContent="剧情中断 · "+e.message;
    paused=true;
    console.error(e);
  }
  const keyFor=t=>mapKey+":"+t.id;
  const actorKey=n=>mapKey+":n"+n.userData.actorId;
  function label(t) {
    if (t.portalTitle) return t.portalTitle;
    if (t.stealthGoal) return "潜行目标 · 西侧廊桥";
    if (cityId==="q09" && t.script===1001) return "寻找雪见";
    if (cityId==="q09" && t.script===1002) return "前往云霆卧房外";
    if (cityId==="q09" && t.script===1006) return "进入神魔之井";
    if (cityId==="q10") {
      const title={1001:"通过天兵盘查",1002:"去西北找雪见",1003:"前往天门北侧",1004:"去神树入口会合",
        1005:"找雪见谈谈",1006:"与长卿交谈",1007:"与龙葵交谈",1008:"与雪见交谈",2037:"进入神树"}[t.script];
      if (title) return title;
    }
    if (cityId==="q08") {
      const title={1007:"查看受伤的守真",1008:stage()===90800?"赶往无极阁前":"回无极阁前找花楹",
        1009:"与龙葵交谈",1010:"找紫萱谈谈",1011:"与长卿交谈",2027:"前往草海"}[t.script];
      if (title) return title;
    }
    if (cityId==="q11" && t.script===2041) return "前往灵山仙人洞";
    if (cityId==="m19") {
      if (t.script===1001) return "迎战银眉妖狐";
      if (t.kind===0) {
        const floor=vm.programs[t.script]?.ops.find(([,op])=>op===68)?.[2][0];
        if (floor) return "前往"+floor;
      }
      if (t.kind===23) return "转动石桥 · "+t.id;
      if (t.kind===33) return "踩下踏板 · "+t.id;
    }
    if (cityId==="q12") {
      const title={1001:"走进古城镇",1002:"去找龙葵",1003:"前往祭坛 · 回魂仙梦",1302:"走进农田 · 悯农"}[t.script];
      if (title) return title;
    }
    if (cityId==="q08" && t.script===1022) return "赶往无极阁前";
    if (cityId==="q08" && t.script===1023) return "去找花楹";
    if (cityId==="m24" && t.script===1008) return "追上龙葵";
    if (cityId==="q11" && t.script===1301) return "找紫萱买竹哨";
    if (cityId==="q11" && t.script===1302) return "在赌坊旁找龙葵";
    if (cityId==="q11" && t.script===1303) return "去看花楹和书生";
    if (cityId==="q11" && t.script===1304) return "交谈 · 杜良真";
    if (cityId==="q13") {
      const title={1001:"调查地上的阴差凭证",1005:"交谈 · 赵无延",1007:"交谈 · 紫萱",1407:"住宿 · 麻婶"}[t.script];
      if (title) return title;
    }
    if (cityId==="q14") {
      const title={1001:"去找龙葵",1002:"交谈 · 龙葵",1003:"前往轮回井",1301:"交谈 · 还神丹",1302:"交谈 · 花楹",2047:"前往熔岩地狱"}[t.script];
      if (title) return title;
    }
    if (cityId==="m21") {
      if (t.kind===11) return "推动石块 · 切换两扇门";
      if (t.script===1001 || t.script===1002) return "迎战日游、夜游";
      if (t.script===2056) return "打开御剑地图 · 返回蜀山";
      if (t.script>=1201 && t.script<=1204) return "问路 · "+(t.script%2?"穷鬼":"饿鬼");
    }
    if (mapKey==="q08_q08p" && t.script===1012) return "与长卿会合";
    if (mapKey==="q08_q08p" && t.script===1013) return "前往锁妖塔外决战";
    if (cityId==="m25" && t.script===1004) return "云龙台 · 挑战重楼";
    if (mapKey==="q08_hn01" && t.script===1045 && stage()===131001) return "向长卿打听水灵珠";
    if (cityId==="q16") {
      const title={1001:stage()===131100?"去海边找龙葵":"与龙葵交谈",1301:"青瓷熏炉 · 去客栈旁找雪见",1302:"前世夫妻 · 去墓前找紫萱",
        1002:stage()===140500?"打听剑冢的消息":"回镇中打听消息",1003:"到镇口找守观",
        1303:"调查茶壶",139:stage()===140200?"打开御剑地图 · 前往海底城":stage()===140600?"打开御剑地图 · 前往剑冢":"打开御剑地图"}[t.script];
      if (title) return title;
    }
    if (cityId==="m23") {
      if (t.kind===5) return code==="5"?"乘浮台前往下一座岛":"乘坐浮台 · "+t.id;
      if (t.kind===33 && t.script===500) return "踩下小岛踏板 · "+t.id;
      const title={101:"前往海底城贰层",103:"前往海底城叁层",105:"中央传送点 · 前往肆层",
        107:"前往海底城伍层",108:"离开海底城 · 打开御剑地图",1002:"走近水碧与溪风",2051:"御剑返回安溪"}[t.script];
      if (title) return title;
    }
    if (cityId==="m24" && t.script===121) return stage()===150100?"御剑返回蜀山派":"离开剑冢 · 打开御剑地图";
    if (mapKey==="q15_q15" && t.script===2051) return "前往冰风谷东部";
    if (cityId==="m22") {
      if (t.kind===35) return "沿冰道滑下 · "+t.id;
      const name={500:"触发落雪机关",501:"放下西部雪球",1001:"前往雪坡 · 滑雪",1006:"寻找雪见",1007:"寻找紫萱",103:"前往冰风谷西部",
        104:"返回冰风谷东部",105:"前往冰风谷入口",106:"返回冰风谷西部",1008:"阻止邪剑仙",
        1009:"迎战罗如烈",107:"打开御剑地图 · 返回蜀山派"}[t.script];
      if (name) return name;
    }
    if (mapKey==="q15_q15" && t.script===1301) return "去猎户家旁找紫萱";
    if (cityId==="m20") {
      if (t.kind===5) return "乘坐浮台 · "+t.id;
      if (t.script===1001) return "去找紫萱";
      if (t.script===1002) return "迎战火鬼王";
      if (t.script===2048) return "返回鬼界外围";
    }
    if (cityId==="m18" && t.kind===15) return "攀爬藤蔓 · "+t.id;
    if (cityId==="m18" && t.kind===0) {
      if (t.script===1001) return "山洞初体验";
      return vm.programs[t.script].title.replace("草海--〉蛮洲","前往蛮州");
    }
    if (cityId==="q08" && t.script===1005) return "与龙葵交谈";
    if (cityId==="q08" && t.script===1006) return "找紫萱准备入塔";
    if (cityId==="m17") {
      const title={1001:"迎战天妖皇",1003:"拾取降妖谱",1201:"与冰晶女交谈",196:"传送回蜀山"}[t.script];
      if (title) return title;
      const floor=vm.programs[t.script]?.ops.find(([,op])=>op===68)?.[2][0];
      if (floor && t.kind===0) return "前往"+floor;
    }
    if (cityId==="m16") {
      if (t.kind===38) return t.params[0]?"莲台 · 站立四秒上升":"莲台 · 原地跳跃下降";
      if (t.kind===23) return "切换神树之花";
      if (t.script===1001) return "去见夕瑶";
      if (t.script===2038) return "返回神界天门";
      const floor=vm.programs[t.script]?.ops.find(([,op])=>op===68)?.[2][0];
      if (floor) return "前往"+floor;
    }
    if (cityId==="q10" && t.script===1403) return "回复台 · 回满全队精、神";
    if (t.npc) {
      const {talk,hostile,actorId}=t.npc.userData;
      if (hostile) {
        const m=area.monsters[actorId];
        return "迎战 · "+game.monsters.find(a=>a.id===m.ids[0])?.name+" ×"+m.count;
      }
      if (t.script===1003 && cityId==="q01") return "交谈 · 赵文昌";
      if (mapKey==="q05_n06" && t.script===1006) return "交谈 · 长卿";
      if (mapKey==="q05_q05" && t.script===1012) return "请长卿开船";
      if (mapKey==="q05_q05" && t.script===1013) return "交谈 · 龙葵";
      if (mapKey==="q05_q05" && t.script===1014) return "交谈 · 雪见";
      if (mapKey==="m06_3" && t.script===1202) return "交谈 · 蓬莱弟子";
      if (mapKey==="q04_n03" && t.script===1002) return "交谈 · 商风子";
      if (mapKey==="q01_bn06a" && t.script===1015) return "把衣服交给龙葵";
      if (mapKey==="q06_q06" && t.script===1001) return stage()===40102?"把饼交给女孩":"与画饼女孩交谈";
      if (mapKey==="q06_q06" && t.script===1002 && stage()===40101) return "向小贩买烧饼";
      if (t.service===103) return "新安当 · 丁叔";
      if (t.service===119) return "住宿 · "+talk.name.replace(/住宿.*$/,"");
      return (t.service===100?"商店":"交谈")+" · "+talk.name;
    }
    if (t.kind===42) return "存档点 · "+t.id;
    if (mapKey==="q05_q05" && t.script===1010) return "调查搜魂砂";
    if (mapKey==="q05_q05" && t.script===1005) return "去演武堂外找雪见";
    if (mapKey==="q05_q05" && t.script===1007) return "寻找雪见和花楹";
    if (mapKey==="q05_q05" && t.script===1009) return "去码头与长卿会合";
    if (mapKey==="q06_q06" && t.script===629) return "调查客栈后的井口";
    if (mapKey==="q06_q06" && t.script===2019) return "推开洞内机关进入霹雳堂";
    if (cityId==="m09") {
      const name={101:"进入霹雳堂地牢",103:"去东部上路",105:"去东部中路",106:"回西部中路",
        104:"回西部上路",110:"沿水道返回西部",500:"启动放水开关",1001:"救出紫萱",
        1002:"迎战魔披风",1201:"探望雷啸天",2022:"前往安宁村"}[t.script];
      if (name) return name;
    }
    if (mapKey==="q07_q07a" && t.script===1001) return "走进安宁村";
    if (cityId==="q07" && t.script===655 && stage()===50201) return "再进卧室探望高咏";
    if (cityId==="m10" && t.script===1005) return "拾取土灵珠";
    if (cityId==="m15") {
      if (t.kind===39) return level()?"返回下层":"前往上层";
      const action=t.kind===33 && t.link!==65535?entries.find(o=>o.id===t.link):t;
      if (action?.script) {
        const script=vm.programs[action.script];
        const name=script?.ops.find(([,op])=>op===68)?.[2][0];
        if (name) return "前往"+name;
        if (action.script===500 || action.script===501) return "启动浮桥机关";
        if (action.script===502) return "移开正面的巨石";
        if (action.script===1004) return "与长卿会合";
      }
    }
    if (cityId==="m10" && t.kind===32) return "食人花传送 · "+t.id;
    if (cityId==="m11") {
      if (t.kind===15) return "攀爬藤蔓 · "+t.id;
      if (t.kind===33) return "踩下浮岛踏板 · "+t.id;
      if (t.script===500) return "启动浮岛机关 · "+t.id;
      if (t.script===103) return "返回下方山道";
      if (t.script===101) return "前往蜀山故道贰";
      if (t.script===2030) return "穿过石门前往蜀山派";
    }
    if (cityId==="q08" && t.script===1001) return "到无极阁前查看";
    if (cityId==="m10" && t.kind===15) return (level()?"沿藤蔓下行":"沿藤蔓上行")+" · "+t.id;
    if (mapKey==="q01_x" && t.script===1005 && stage()===31100) return "去竹林与雪见会合";
    if (cityId==="m08") {
      if (t.kind===23 && t.id===13) return "机关开关 · 放下藤梯";
      if (t.kind===15 && t.script===117) return "攀爬藤梯 · 前往山洞叁层";
      if (t.script===1002) return "前往山顶";
      if (t.script===2018) return "前往德阳";
    }
    if (stealth.active && t.kind===41 && clothes.includes(t.params[0]))
      return "宝箱 · "+game.items[t.params[0]].name;
    if (mapKey==="q17_n02" && t.script===1401) return "羁旅行囊 · 买卖";
    if (mapKey==="m02_1" && t.kind===15 && t.id===3) return "攀爬 · 小木屋方向的山壁";
    if (mechanismLabel(t)) return mechanismLabel(t)+" · "+t.id;
    if (t.kind===24) return t.params[1]===1?"搜寻":game.items[t.params[0]]?.name||"拾取文钱";
    const aliases={q01:{119:"大客房",129:"当铺大厅",186:"永安当正门",287:"乘竹筏去渝州西南",288:"乘竹筏去渝州北部",
      195:"永安当大门",196:"永安当大门",292:"返回永安当前院",301:"景天卧房",314:"乘竹筏去渝州北部",397:"逍遥客栈",
      1005:"竹林",1006:"拾取木剑",2001:"前往璧山",2003:"前往九龙坡",208:"离开客栈去渝州西南",
      309:"进入城隍庙",310:"离开城隍庙",1004:"永安当后门",1013:"潜入永安当",1014:"翻墙离开永安当"},
      q05:{1002:"走近花楹",1003:"唐家堡正门",1011:"去南门打听雪见的去向",2015:"返回璧山"},m01:{2016:"前往唐家堡"},
      m02:{1001:"前往九龙坡出口",2004:"返回渝州西南"},
      q02:{322:"仓库后门 · 水边平台",314:"仓库二楼 · 通往宾化街道",339:"上楼进入仓库二楼",
        1003:"在宾化城外寻找雪见",1004:"迎战霹雳堂武士",2007:"前往大渡口"},
      m03:{1001:"走进大渡口",1002:"前往江边",2008:"返回宾化"},
      q17:{408:"离开船舱丁",1005:"前往船头甲板",1403:"回复精、神"},
      q03:{1002:"到山坡找长卿和方总镖头",1602:"返回镇江码头"},
      m06:{101:"进入蓬莱迷宫",104:"返回蓬莱码头",112:"上楼 · 御剑堂方向",2012:"前往蓬莱御剑堂",
        1201:"前往蓬莱宿营地",119:"宿营 · 四方四象枢",1602:"返回船边"},
      q04:{431:"进入御剑堂大殿",436:"离开御剑堂大殿",1407:"回复台 · 回满全队精、神",2013:"前往蓬莱秘道"}};
    return aliases[cityId]?.[t.script]||vm.programs[t.script]?.title||"查看";
  }
  function allowed(t) {return allowedOn(t,level());}
  function allowedOn(t,floor) {
    if (!t.active) return false;
    if (cityId==="m16" && t.kind===0 && !treeExitOpen(t.script,state)) return false;
    // During the dream the player must stay in the palace or Shushan.
    if (stage()===110800 && (cityId==="m24" || cityId==="q08"))
      return t.level===floor && t.script===(cityId==="m24"?1008:1022);
    if (mapKey==="q13_q13" && t.script===1001) return stage()===120100 && t.level===floor;
    // Only the western arrival area and the earlier dream are playable.
    // 1002 ends with an unconditional prop toggle outside the story gate.
    if (mapKey==="m24_4" && t.script===1002) return t.level===floor && zoneReady(vm.programs[t.script],state,true);
    if (mapKey==="q08_q08p" && t.script===2059) return t.level===floor && zoneReady(vm.programs[t.script],state);
    // The other arm of 1013 calls the Xuejian scene unconditionally.
    // The stage check applies to both versions of the confrontation.
    if (mapKey==="q08_q08p" && t.script===1013) return stage()===150200 && t.level===floor;
    if (mapKey==="m25_1" && t.script===1001) return stage()===150900 && t.level===floor;
    if (cityId==="m25" && t.kind===15)
      return direct(t) && maze?.routes.climbs.get(t)?.some(end=>end.level===floor);
    if (mapKey==="m24_1" && t.script===500) return !state.switches.has("m24_1:14");
    if (mapKey==="m24_6" && t.script===121 && stage()<150100) return false;
    if (mapKey==="m23_5" && t.script===2051 && stage()<140500) return false;
    if (mapKey==="q16_n08a" && t.script===1303) return t.level===floor && !state.globals.get(32806);
    if (cityId==="m22" && t.script===107 && stage()<131001) return false;
    if (cityId==="m21" && t.script===2056 && stage()<121200) return false;
    if (mapKey==="m16_6" && t.script===1001)
      return t.kind===0 && t.level===floor && zoneReady(vm.programs[t.script],state);
    if (mapKey==="m15_2" && t.script===105 && !state.switches.has("m15_3:3")) return false;
    if (cityId==="m15" && t.kind===39) return t.level===floor && !!t.times;
    if (mapKey==="m11_2" && t.script===2030 && !state.switches.has("m11_2:13")) return false;
    if (["q08","q09","m15","q10","m17","q11","m19","q12","q13","q14","m20","m21","q15","m22","m23","m24","m25","q16"].includes(cityId) && t.kind===0 && t.script>=1000 && t.script<2000)
      return t.level===floor && zoneReady(vm.programs[t.script],state);
    if (cityId==="m10") {
      if (t.kind===32) return t.level===floor && !!t.times;
      if ([1001,1002,1004,1005].includes(t.script))
        return t.level===floor && zoneReady(vm.programs[t.script],state);
      if (t.script===101 && stage()<41100 || t.script===103 && stage()<41300) return false;
      if (t.kind===15) return direct(t) && maze?.routes.climbs.get(t)?.some(end=>end.level===floor);
    }
    if (mapKey==="m09_3" && [1001,1002,1201].includes(t.script) || mapKey==="q07_q07a" && t.script===1001)
      return t.level===floor && zoneReady(vm.programs[t.script],state);
    if (mapKey==="m09_3" && t.script===2022 && stage()<40400) return false;
    if (cityId==="m08" && t.kind===15 && !t.script) {
      // The adjacent cliff's vines are also drawn in the distance. Their
      // SCN endpoints belong to the other map and must not pull us across it.
      if (code==="1a" && t.id===7 || code==="1b" && [4,5].includes(t.id)) return false;
      return direct(t) && maze?.routes.climbs.get(t)?.some(end=>end.level===floor);
    }
    if (t.level!==floor) return false;
    if (t.kind===24) return available(state,keyFor(t),t);
    if (t.kind===35 || t.kind===0 && t.times!=null) return !!t.times;
    if (t.times!=null) return direct(t);
    if (!t.script) return true;
    if (cityId==="m06" && (t.script===103 && stage()<21500 || t.script===1602 && stage()!==21500)) return false;
    if (mapKey==="q05_q05" && t.script===1003 && stage()>=30200) return false;
    if (mapKey==="q05_q05" && [1005,1007,1009,1010,1011].includes(t.script)) return zoneReady(vm.programs[t.script],state);
    // Keep the front guard and both roads active. Interior doors must not
    // provide a guided shortcut past Tang Jing during the first visit.
    if (mapKey==="q05_q05" && ![1003,2015,2054,1301,1302].includes(t.script)) {
      if (!t.transfer) return false;
      if (zoneReady(vm.programs[1003],state)) return false;
    }
    if (cityId==="q01" && t.script===1005 && stage()>=10600) return stage()===31100;
    if (mapKey==="m08_1b" && t.script===1002 || cityId==="q06" && [1205,1208].includes(t.script))
      return zoneReady(vm.programs[t.script],state);
    if (mapKey==="m08_1b" && t.script===2018 && stage()<40100) return false;
    if (cityId==="m02" && t.script===2006 && stage()===11200) return false;
    if (cityId==="q17" && t.script===1005 || cityId==="q03" && [1001,1002].includes(t.script) ||
        mapKey==="m06_1" && t.script===1201 ||
        cityId==="q02" && [1003,1004].includes(t.script) || cityId==="m03" && [1001,1002].includes(t.script))
      return zoneReady(vm.programs[t.script],state);
    // The ship model and the adjacent walk-on zone share the dock script.
    if (cityId==="q03" && t.script===1602 && t.kind===17) return false;
    // Later quest areas in the same daytime SCN have their own SCE gates.
    if (t.kind===0 && (cityId==="q01" && [1804,1805,1808].includes(t.script) ||
        cityId==="q05" && [1301,1302].includes(t.script) || ["m01","m02"].includes(cityId) && t.script===1001))
      return zoneReady(vm.programs[t.script],state);
    return !!vm.programs[t.script];
  }
  function shipDestination() {
    const met=id=>vm.globals.get(id)===1;
    const ready=stage()===20701;
    const snow=!ready && !met(32769),purple=!ready && !met(32771);
    if (code==="n04") return 408;
    if (code==="n02") return snow || !purple?404:405;
    if (code==="n03") return purple?409:406;
    if (code==="n01") return snow?1002:purple?403:402;
    // The two decks occupy disconnected areas of the same NAV layer.
    const stern=entries.find(t=>t.script===410);
    if (stern && grid(layer,player.root.position)[0]>=stern.rect[0]) return purple?1003:410;
    if (ready || !met(32772)) return 1004;
    return snow || purple?401:1005;
  }
  function jiulongTarget() {
    // The two banks and the path beyond the hut share one NAV layer.
    // Recompute from the actual position, including after loading a save.
    for (const script of [1001,103]) {
      const door=targets.find(t=>t.script===script);
      if (door && findPath(layer,player.root.position,door,[],jumpAreas())) return door;
    }
    return targets.find(t=>t.kind===15 && t.id===3);
  }
  function pilitangTarget() {
    const dry=state.switches.has("m09_2:15");
    const p=player.root.position;
    // M09/1 lower canal has two disconnected halves. Stair 0 reaches
    // only the southern half. Stairs 1–3 lead to the prison after draining.
    function stair(indices) {
      for (const i of indices) {
        const rect=layer.portals[i];
        if (!rect || inside(rect,...grid(layer,p))) continue;
        if (!findPath(layer,p,{rect},[],[])) continue;
        const t={portalTitle:level()?"走下水道阶梯":"返回上层栈道",kind:0,level:level(),rect,portalIndex:i};
        targets.push(t);
        return t;
      }
    }
    function route(...ids) {
      for (const id of ids) for (const t of targets) {
        if (t.script!==id || t.npc) continue;
        if (findPath(layer,p,direct(t)?{accept:q=>maze.near(t,q)}:t,[],jumpAreas())) return t;
      }
    }
    if (code==="3") return route(1001,1002,2022);
    if (!level()) return (dry && (code==="1"?route(101):route(110))) || stair([0,1,2,3,4]);
    if (code==="1") return (dry && stair([1,2,3])) || route(105,103);
    return (dry?route(106,104):route(500)) || route(108);
  }
  function shushanTarget() {
    const p=player.root.position;
    const byId=id=>targets.find(t=>t.id===id);
    const path=t=>t && findPath(layer,p,direct(t)?{accept:q=>maze.near(t,q)}:t,[],[]);
    function offer(title,accept,portalIndex) {
      if (!accept) return;
      const t={portalTitle:title,kind:0,level:level(),accept,portalIndex};
      if (!path(t)) return;
      targets.push(t);
      return t;
    }
    if (code==="1") {
      // Each plate opens the next island (SCE 501–507). Three of the
      // islands have a separate NAV layer. Use the same pair to return.
      const next=[3,9,15,21,27,33,39].find(id=>!state.switches.has(mapKey+":"+id))??1;
      const plate=byId(next);
      if (path(plate)) return plate;
      const stairs={3:0,21:2,33:1};
      for (const i of level()?[stairs[next]]:[0,1,2]) {
        if (i==null) continue;
        const stair=offer(level()?"沿浮砖登岛":"沿浮砖返回山道",q=>!!maze.routes.portalLanding(q,0,0,i),i);
        if (stair) return stair;
      }
      for (let id=51;id>=45;id--) {
        const rock=byId(id);
        if (path(rock)) return rock;
      }
      return;
    }
    if (level()) {
      return targets.find(t=>t.script===500 && path(t)) || targets.find(t=>t.script===103 && path(t));
    }
    if (path(byId(28))) return byId(28);
    // SCN landing tiles lead to switches 9–12. A hit may send us back
    // to the lower road, so recompute from the actual position each time.
    for (const [lever,ram] of [[9,21],[9,17],[9,20],[10,22],[11,25],[12,27]]) {
      if (state.switches.has(mapKey+":"+lever)) continue;
      const approach=offer("借推杆登岛 · "+ram,maze.routes.ramApproach(ram));
      if (approach) {approach.ram=ram;return approach;}
    }
    // The upper ends of 4 and 46 lead to optional branches. If the
    // player took a detour, offer the way back down as well.
    return [3,46,4].map(byId).find(path);
  }
  function gutengTarget() {
    const next={
      1:stage()===40900?1001:101,
      2:stage()===41100?1002:103,
      3:105,4:stage()===41300?1003:107,
      5:stage()===41500?1004:stage()===41600?1005:2053
    }[code];
    const goal=targets.find(t=>t.script===next);
    const p=player.root.position;
    if (code==="1") {
      // Each island has a forward flower and one or more return branches.
      // Use SCN trigger rectangles, including detours from the treasure islands.
      if (goal && findPath(layer,p,goal,[],[])) return goal;
      for (const id of [32,34,36,38,40,42,44,52,50,46,54,57,59,61]) {
        const flower=targets.find(t=>t.id===id);
        if (flower && findPath(layer,p,flower,[],[])) return flower;
      }
    }
    if (code==="2" || code==="5") {
      if (level()) {
        if (code==="5" || goal && findPath(layer,p,goal,[],jumpAreas())) return goal;
        // Drop down through an accessible hole, then climb to Jingjing's bank.
        for (const t of targets) if (t.script>=109 && t.script<=113 &&
            findPath(layer,p,t,[],jumpAreas())) return t;
      } else {
        const vines=targets.filter(t=>t.kind===15);
        vines.sort((a,b)=>Math.hypot(a.pos[0]-p.x,a.pos[2]-p.z)-Math.hypot(b.pos[0]-p.x,b.pos[2]-p.z));
        if (code==="2") return vines.find(t=>t.id===4);
        return vines.find(t=>findPath(layer,p,{accept:q=>maze.near(t,q)},[],[]));
      }
    }
    if (code==="3" && goal && !findPath(layer,p,goal,[],[])) {
      return targets.find(t=>t.kind===29 && findPath(layer,p,{accept:q=>maze.near(t,q)},[],[]));
    }
    return goal;
  }
  function jiudingTarget() {
    // The lower and upper cliffs each have two separate paths. A switch
    // in cave 3 lowers the ladder in cave 2, including across save/load.
    const lowered=state.switches.has("m08_3:13");
    const order={
      "1a":level()?(lowered?[111,109]:[5,6]):[4,3],
      "1b":level()?[1002,2018,1]:lowered?[116,114,105]:[107,103,105],
      "3":lowered?[108,104]:[13,12],
      "2":lowered?[117,9]:[112,110],
      "4":[102,6]
    }[code];
    for (const id of order??[]) {
      const t=targets.find(o=>id>=100?o.script===id:o.id===id);
      if (!t) continue;
      const dest=direct(t)?{accept:q=>maze.near(t,q)}:t;
      const avoid=targets.filter(o=>o!==t && o.kind===0);
      if (findPath(layer,player.root.position,{...dest,avoid},[],jumpAreas())) return t;
    }
  }
  function penglaiTarget() {
    const p=player.root.position;
    // Disconnected islands share a NAV layer. Follow the actual bridge and
    // barrier state, including a return from a save stone or a side passage.
    const reachable=t=>t && findPath(layer,p,direct(t)?{accept:q=>maze.near(t,q)}:t,[],jumpAreas());
    if (code==="1") {
      const ship=targets.find(t=>t.script===1602);
      return reachable(ship)?ship:targets.find(t=>t.kind===15 && t.id===3);
    }
    if (code==="2") {
      for (const script of [2012,109,107]) {
        const door=targets.find(t=>t.script===script);
        if (reachable(door)) return door;
      }
      // Only the north group of loose tiles leads to the switch chamber.
      const pit={portalTitle:"踏落机关 · 下到蓬莱地下迷宫",kind:6,level:level(),enterPit:115,
        accept:q=>layer.trapAt?.(q)?.script===115};
      if (reachable(pit)) {targets.push(pit);return pit;}
    }
    if (code==="3") {
      for (const id of [5,9,13,14,6,7,8]) {
        const t=targets.find(t=>t.id===id);
        if (reachable(t)) return t;
      }
    }
  }
  function warehouseTarget() {
    // The stairwell and the clothes chest can be separated by a solid wall.
    // Check each approach with the same door exclusions as field navigation.
    const scripts={ya:level()?[144,150,160]:[109],yn11:[145],yn12:[148,151],yn14:[139],yn15:[141]};
    const chest=targets.find(t=>t.kind===41 && clothes.includes(t.params[0]));
    const doors=targets.filter(t=>[0,9,14].includes(t.kind) && t.script<1000);
    for (const t of [chest,...(scripts[code]??[]).map(id=>doors.find(o=>o.script===id))]) {
      if (!t) continue;
      const dest=t===chest?{accept:p=>maze.near(t,p)}:t;
      const avoid=doors.filter(d=>d!==t);
      if (findPath(layer,player.root.position,{...dest,avoid},[],jumpAreas())) return t;
    }
  }
  // SCE 126 checks switches in other rooms. Only suggest a reachable
  // plate on this NAV layer, leaving the actual transfer to its SCN link.
  function wellTarget() {
    const rock=state.switches.has("m15_3:3"),bridge=state.switches.has("m15_c:9"),second=state.switches.has("m15_d1:3");
    const order={
      "1":[1],
      "2":level()?[!rock && 4,12,13]:[rock && 5,11,9,7,8],
      "3":[!rock && 3,2],
      c:[!bridge && 9,27,3,28],b:[15],d:[15,14],b1:[3,13],
      a1:[!second && 17,16],d1:[!second && 3,22],
      c1:[28,7,37],a:[1,5,4],
    }[code]??[];
    return reachableTarget(order);
  }
  function treeTarget() {
    // The lotus on 3 reaches a detached branch of 5. Only the entrance
    // from 4 connects to the upper path, the save point and the summit.
    return reachableTarget({
      "1":[21,14,34,19,18,16,33,13,12,32],"2":[15,7,9,10,12,13,24,25,2],"3":[6],
      "4":[state.switches.has("m16_4:22")?22:1,23,8,10,9,12,13,15],"5":[1,9,10,2,13],"6":[2],
    }[code]??[]);
  }
  // Exits in negative/positive push order. Manual interaction uses the
  // actor's position, only pathfinding chooses which side to approach.
  const springGates={1:[101,103],2:[105,107],3:[109,111],4:[115,117],6:[120,121]};
  const springSide=()=>code==="3" || code==="4"?1:-1;
  function yellowSpringTarget() {
    const push=targets.find(t=>t.kind===11);
    // Floor 8 joins the *far* sides of gates on 4 and 6. Go back via
    // the open one. Never send the player to a block behind a closed door.
    if (code==="8") return reachableTarget(state.mechanisms.get("m21_6:4")?.shift===1?[2,1]:[1,2]);
    if (!push) return reachableTarget({5:[1,7,8],7:[9,2,6,7],9:[8,2,6,7]}[code]??[]);
    const gates=springGates[code].map(script=>targets.find(t=>t.script===script));
    for (const [index,exit] of gates.entries()) {
      if (exit && push.shift!==(index?1:-1) && reachableTarget([exit.id])) return exit;
    }
    const open=push.shift && gates[Number(push.shift>0)];
    if (open && ![115,121].includes(open.script)) return open;
    const approach={accept:p=>maze.near(push,p) && maze.canPush(push,p,springSide())};
    if (findPath(layer,player.root.position,approach,[],jumpAreas())) return push;
    return reachableTarget(targets.filter(t=>t.kind===12).map(t=>t.id))??push;
  }
  function lavaTarget() {
    // Object IDs are local to each SCN. Prefer A/B → D → F → the northern
    // hall. On the isolated E/G branches, backtrack to the main route.
    switch (code) {
      case "1":return stage()===120700?reachableTarget([8]):reachableTarget([2,1,3,23,6,24,5,4,25]);
      case "2":return reachableTarget([5,12,10,8,7,3]);
      case "3":return reachableTarget([5,7,17,9,2,8,32,6]);
      case "4":return reachableTarget([23,11,7,6,1,3]);
      case "5":return targets.find(t=>t.script===(stage()===120900?1002:2048));
    }
  }
  function lingshanTarget() {
    const route=(...ids)=>reachableTarget(ids);
    switch (code) {
      // The eastern handle opens the western bank. The western handle
      // turns the bridge towards the stairs, so prefer it once reachable.
      case "1":return route(1,4,5);
      // Work from the entrance back towards the first lift. Pedal 10
      // leads to the optional glove, not the Water Curtain Hall.
      case "2":return route(2,9,8,7);
      case "4":return route(stage()===100500?3:1);
      case "3":return route(7,5,6);
    }
  }
  function grassSeaTarget() {
    // NAV banks connect in the order A → I → B → G. The west vines
    // join I to B on the surface. C, D, H and J are optional detours.
    return reachableTarget(code==="1"?
      [22,2,19,13,14,18,1,11,15,4,12,3,10,17]:
      [8,10,14,15,19,18,12,13,7,6,9]);
  }
  function returningBones() {
    return stage()===90501 && vm.globals.get(32812)===1 && state.inventory.get(6321)>0;
  }
  function demonTowerTarget() {
    // M17 rooms count down from 拾层 (1) to 壹层 (10). Re-evaluate
    // reachability from the current bank after riding or restoring a save.
    const on=id=>state.switches.has(mapKey+":"+id);
    const route=(...ids)=>reachableTarget(ids);
    if (returningBones()) {
      // Approach from below with the saved platforms. Lower the NE
      // span (12) again or carrier 24 has no bank to disembark onto.
      switch (code) {
        case "10":case "9":case "5":return route(1);
        case "8":return route(2);
        case "7":return level()?route(9):on(12)?route(12,26,27):route(1,17,24,26,27);
        case "6":return route(1,10,7);
        case "4":{
          const maiden=targets.find(t=>t.script===1201);
          if (maiden && findPath(layer,player.root.position,{accept:p=>inReach(maiden,p)},[],jumpAreas())) return maiden;
          return route(2);
        }
      }
    }
    switch (code) {
      case "1":return route(1);
      case "2":return on(1)?route(6,4):route(1,2,4);
      case "3":{
        if (level()) return route(5);
        if (!state.switches.has("m17_2:1")) return route(6,7);
        // Only the western entrance reaches the stairs without a key.
        const rect=layer.portals[1];
        if (findPath(layer,player.root.position,{rect},[],[])) {
          const stair={portalTitle:"登上捌层栈桥",level:0,kind:0,rect};
          targets.push(stair);
          return stair;
        }
        return route(16,17,7,6);
      }
      case "4":return route(4,1,12,11,2);
      case "5":return route(2);
      case "6":return route(2,3,6,5,7,8,10);
      case "7":
        // Raise the west and centre spans before returning to the
        // entrance island for the eastern lifts. 9 carries the party up.
        if (level()) return route(2,9);
        if (!on(11)) return route(11,15,16);
        if (!on(14)) return route(14,19,15,16);
        if (!on(13)) return route(13,21,19,15,16);
        if (!on(12)) return route(12,24,17,16,15,19,21);
        return on(10)?route(9,27,26,24,17,16,15,19,21):route(10,26,24,17,16,15,19,21);
      case "8":return route(1);
      case "9":return route(2,3,5,4,6);
      case "10":return route(stage()===90501?2:7);
    }
  }
  // The bridge in M24/3 needs two pushes east and two south, after
  // clearing the blocking crate. Directions refer to NAV, not the camera.
  function gravePush(t) {
    const x=(t.pos[0]-layer.x)/TILE,z=(t.pos[2]-layer.z)/TILE;
    if (t.id===13 && x<147) return [1,0];
    if (t.id===29 && x>=119) return [-1,0];
    if ((t.id===15 || t.id===16) && z<177) return [0,1];
  }
  function heavenTarget() {
    if (code==="1") return reachableTarget([3,2]);
    if (code==="2") {
      // The two carriers lead to treasure islands. The through path uses
      // the north NAV portal, descends vine 5, then ascends vine 4.
      const next=reachableTarget(level()?[2,5,3]:[4]);
      if (next) return next;
      const rect=layer.portals?.[level()?1:0];
      if (rect && findPath(layer,player.root.position,{rect},[],[])) {
        const portal={portalTitle:level()?"返回新仙界岔路":"沿北侧通道前进",kind:0,level:level(),rect};
        targets.push(portal);
        return portal;
      }
      return reachableTarget([7,8]);
    }
    if (code==="3") return reachableTarget([2]);
  }
  function graveTarget() {
    if (stage()===110800) return targets.find(t=>t.script===1008);
    if (code==="1") return reachableTarget([30,52,10,12,19,25]);
    if (code==="2") return reachableTarget([11,3,10]);
    if (code==="3") {
      const next=reachableTarget([28,6,8,9]);
      if (next) return next;
      const p=player.root.position;
      if (p.y<=90) {
        if (state.switches.has("m24_3:6")) {
          for (const id of [13,29,16,15]) {
            const box=targets.find(t=>t.id===id);
            const side=box && gravePush(box);
            if (side && findPath(layer,p,{accept:q=>maze.near(box,q) && maze.canPush(box,q,side)},[],[])) return box;
          }
        }
        const stair={portalTitle:"返回高架栈道",kind:0,level:level(),accept:q=>q.y>100};
        if (findPath(layer,p,stair,[],[])) {targets.push(stair);return stair;}
      }
    }
    if (code==="4") return reachableTarget([8,9,7,13]);
    // The lower east map has two disconnected halves. Cross the west
    // map from its south doorway to the north, then return to the east.
    if (code==="5") return reachableTarget(stage()>=140800?[4,34,5]:[1,2,3,5]);
    if (code==="6") return reachableTarget(stage()>=140800?[29,30,41,1,44,43,3]:[3,2,1]);
  }
  function seaTarget() {
    if (code==="1") return targets.find(t=>t.script===(stage()===140300?101:108));
    if (code==="2") return reachableTarget([2,5,4,3]);
    if (code==="3") {
      // Four single-use island pedals supply the central teleporter.
      // Break only reachable rocks, and prefer a reachable pedal over a detour.
      return reachableTarget([5,1,2,3,4,20,22,23,24,18,17,19,16]);
    }
    if (code==="4") return targets.find(t=>t.script===107);
    if (code==="5") return reachableTarget([12,11,1]);
  }
  function iceTarget() {
    // Portals join the two NAV layers. Walking through another slide's
    // trigger would change the destination before we reach the requested one.
    const p=player.root.position;
    const portal=i=>({portalTitle:level()?"走下冰道":"登上冰道",kind:0,level:level(),rect:layer.portals[i]});
    function next(...order) {
      for (const entry of order) {
        const t=typeof entry==="number"?targets.find(t=>t.id===entry):entry;
        if (!t || t.portalTitle && inside(t.rect,...grid(layer,p))) continue;
        const avoid=targets.filter(o=>o!==t && (o.kind===35 || o.kind===0 && o.script<1000));
        if (!findPath(layer,p,{...t,avoid},[],[])) continue;
        if (t.portalTitle) targets.push(t);
        return t;
      }
    }
    if (code==="3" && stage()>=130900) {
      const blocked=entries.find(t=>t.id===25).active;
      // Slide 2 calls 502 to clear the northern boulder. Return to
      // the central platform and take slide 4 towards the west exit.
      if (level()) return next(blocked?2:4,portal(0),portal(3),portal(2),portal(1),portal(7));
      return next(1,portal(6),portal(5),portal(4));
    }
    // The first avalanche blocks the path to 22 until the detour via slide 3.
    if (code==="4") return level()?next(portal(2),portal(0),3,4):
      next(1,27,22,portal(1),portal(3),portal(4),portal(0));
    const script={"1":1001,"3":stage()===130600?1006:1007,
      "5":stage()===130900?1008:stage()===131000?1009:107}[code];
    return targets.find(t=>t.script===script);
  }
  function reachableTarget(order) {
    for (const id of order) {
      const t=targets.find(t=>t.id===id);
      if (!t) continue;
      const goal=direct(t)?{accept:p=>maze.near(t,p)}:t.kind===20?{accept:p=>inReach(t,p)}:t;
      if (findPath(layer,player.root.position,goal,[],jumpAreas())) return t;
    }
  }
  function refreshTargets() {
    if (inRoom()) {
      $("storyHint").textContent=stage()===10901?"调查床铺休息":fieldHelp();
      return;
    }
    const people=world.people.children.filter(n=>n.visible && n.userData.level===level() &&
      // The first visit uses the contact zone. Talking directly to Du before
      // that scene would take 1304's fallback and skip the introduction.
      !(mapKey==="q11_q11" && n.userData.talk.script===1304 && !state.globals.get(32796)) &&
      !(mapKey==="q03_q03" && n.userData.talk.script===1004 && stage()===20901) &&
      (n.userData.hostile || n.userData.talk.script && vm.programs[n.userData.talk.script]));
    for (const a of actors.values())
      if (a!==player && a.root.visible && (a.root.userData.level??level())===level() && vm.programs[a.root.userData.talk.script])
        people.push(a.root);
    if (talkPost?.root.userData.level===level()) people.push(talkPost.root);
    targets=[...entries.filter(allowed),...people.map(n=>{
      const script=n.userData.talk.script;
      const service=vm.programs[script]?.ops.find(([,op])=>op===100 || op===103 || op===119);
      return {npc:n,level:level(),script,service:service?.[1]};
    })];
    const toBack=[150200,50700,50900,90200,90300,90600,90800,100101,100103,100200,100400,121201,131001].includes(stage());
    const main=cityId==="q17"?shipDestination():{q01_y:stage()<10400?119:129,q01_yn02:stage()<10400?1003:120,q01_yn01:186,
      q01_b:stage()===30500?1004:287,
      q01_x:[10401,31100].includes(stage())?1005:stage()===10402?1006:stage()===11200?2003:stage()===30500?288:2001,
      q01_xn01a:1415,q01_xn01:208,m02_4:106,m02_3:102,q02_n07:339,q02_n08:314,
      q02_q02:stage()===20200?1003:stage()===20201?1004:2007,
      q03_q03:stage()===20901?1002:1602,
      q06_q06:stage()===40101?1002:stage()<40300?1001:629,
      q07_q07a:stage()===40400?1001:stage()===40500?113:stage()===40600?101:stage()===40700?103:2023,
      q07_n07a:114,q07_n01a:stage()===40600?105:102,q07_n02a:106,q07_n03a:108,
      q07_n04a:stage()!==40700?104:!vm.globals.get(32770)?1002:!vm.globals.get(32769)?109:104,
      q07_n11a:stage()===40700 && !vm.globals.get(32769)?1003:110,
      q07_q07:stage()<50300?651:2025,q07_n01:stage()<50300?655:652,q07_n02:656,q07_n10:681,
      q08_q08f:1001,q08_qn05f:211,q08_qn04f:207,q08_hn01:stage()===90300?1006:stage()===100200?1011:stage()===131001?1045:124,q08_qn10:122,q08_qn08:stage()===90202?1005:stage()===121200?133:116,q08_qn07:114,
      q08_qn05:toBack?126:110,q08_qn04:toBack?132:108,
      q08_q08p:!level()?(stage()===121200?121:134):({150100:1012,150200:1013,50800:1003,50801:113,60100:2058,90201:1001,90202:115,
        90600:1007,90800:1008,100101:1009,100102:1010,100103:1008,100400:2027,110800:1022,111000:115,111001:1023,121200:115}[stage()]??123),
      m26_1:2060,q11_q11:stage()===100400?133:stage()<=110400?2041:null,q11_n10:134,
      q12_q12:({110300:1001,110400:1002,110500:119,110600:1003})[stage()],q12_n06:120,
      q16_q16:({131100:1001,140500:1002,140501:1003})[stage()]??139,q16_n06:level()?119:118,q16_n07:120,
      q16_n08a:state.globals.get(32806)?122:1303,
      q15_q15:stage()===130200?2051:null,
      q14_q14:({120400:1001,120401:1002,120500:103,120600:1003,120700:2047,120900:2047,121100:2049,121200:2049})[stage()],
      q14_n01:102,q14_n02:104,q14_n03:106,
      q13_q13:({120100:1001,120101:1005,120102:1005,120103:1005,120300:117,120301:117,120302:117})[stage()],
      q13_n06:stage()===120301?1407:stage()===120302?1007:118,
      m03_1:stage()===20300?1001:1002,
      q01_xa:stage()===11101?397:314,q01_ba:stage()===30900?1013:stage()>=30800?309:195,
      q01_bn06a:stage()===31000?1015:310,q01_bn06:178,q01_yn01a:292,q01_ya:stage()===30902?1014:301,
      m06_1:101,m06_4:104,q04_q04:431,q04_n03:stage()<21500?1002:436,
      q04_q04p:2013,q04_n02a:434,q04_n02b:438,
      q05_n04:1002,q05_n05:510,m01_1:[10800,30400].includes(stage())?2002:2016,
      q05_n06:stage()===60500?1006:512,q05_n08:516,q05_n10:520,
      q09_c:stage()===70800?119:stage()===71402?131:111,
      q09_cn06:stage()===70900?113:112,q09_cn07:stage()===70900?117:114,q09_cn08b:118,
      q09_cn08ba:212,q09_cn07a:[70600,70700].includes(stage())?209:stage()===70601?211:208,
      q09_cn08aa:210,q09_cn06a:stage()===70600?207:206,
      q09_ca:stage()===70500?1001:stage()===71000?131:205,
      q09_cn09:level()?121:120,q09_cn10:stage()===70800?123:122,q09_cn11:124,
      q09_fa:1002,q09_f:1006,q10_q10:({72100:1001,80100:1002,80200:1003,80201:1004,80202:1005,80300:2037})[stage()],
      q05_q05:stage()<10800?1003:({30200:509,30300:1011,60100:1010,60400:1005,60500:511,
        60700:1007,60800:511,60802:519,60900:1009,60901:1012}[stage()]??2015)}[mapKey];
    // The well and its cave are disjoint components of the same NAV layer.
    // SCE 629 owns the story gate. The push panel is only in the cave.
    const caveExit=mapKey==="q06_q06" && stage()>=40200 && targets.find(t=>t.script===630);
    const inCave=caveExit && findPath(layer,player.root.position,caveExit,[],[]);
    if (mapKey==="q06_q06") targets=targets.filter(t=>inCave?t.script!==629:t.script!==2019 && t.script!==630);
    // The two mountain courtyards share a NAV layer but only connect
    // through the towers. Choose from the current bank after a reload.
    function courtyard() {
      const dest=targets.find(t=>t.script===main);
      const request=dest?.npc?{accept:p=>inReach(dest,p)}:dest;
      if (dest && findPath(layer,player.root.position,request,[],[])) return dest;
      const tower=code==="q08f"?208:toBack?109:125;
      return targets.find(t=>t.script===tower);
    }
    const route=inCave?targets.find(t=>t.script===2019):
      mapKey==="q08_q08f" || mapKey==="q08_q08p"?courtyard():
      stealth.active && cityId==="q01"?warehouseTarget():
      cityId==="m09"?pilitangTarget():
      cityId==="m10"?gutengTarget():
      cityId==="m16"?treeTarget():
      cityId==="m17"?demonTowerTarget():
      cityId==="m18"?grassSeaTarget():
      cityId==="m19"?lingshanTarget():
      cityId==="m20"?lavaTarget():
      cityId==="m21"?yellowSpringTarget():
      cityId==="m25"?heavenTarget():
      cityId==="m24"?graveTarget():
      cityId==="m23"?seaTarget():
      cityId==="m22"?iceTarget():
      cityId==="m15"?wellTarget():
      cityId==="m11"?shushanTarget():
      cityId==="m08"?jiudingTarget():
      mapKey==="m02_1" && stage()===11200?jiulongTarget():
      cityId==="m06" && (code==="2" || code==="3" || code==="1" && stage()===21500)?penglaiTarget():
      main && targets.find(t=>t.script===main);
    if (route) targets.unshift(...targets.splice(targets.indexOf(route),1));
    // The warehouse back door opens onto an isolated landing. The street
    // is reached via two paired NAV portals with a room change in between.
    const portalTitle=mapKey==="q09_cn09" && stage()===70800 && !level()?"走上临风楼楼梯":
      mapKey==="q09_cn09" && stage()===70801 && level()?"走下临风楼楼梯":
      mapKey==="q02_n07" && level()===0?"走上仓库楼梯":
      mapKey==="q02_q02" && level()===1?"过连廊到宾化街道":
      mapKey==="q16_n06"?(level()?"走下听潮居楼梯":"走上听潮居楼梯"):
      mapKey==="q16_n09"?(level()?"走下楼梯":"走上楼梯"):
      mapKey==="q17_n04" && level()===0?"走上船舱楼梯":null;
    if (portalTitle) {
      const rect=layer.portals?.[0];
      if (rect && findPath(layer,player.root.position,{rect},[],[])) {
        const stairs={portalTitle,kind:0,level:level(),rect};
        if (cityId==="q16" && level()) targets.push(stairs);
        else targets.unshift(stairs);
      }
    }
    if (stealth.active && mapKey==="q09_fa")
      targets.unshift({stealthGoal:true,kind:0,rect:goalRect,level:0});
    // Keep every SCN contact rectangle, but offer a single route per event.
    const offered=new Set();
    target.replaceChildren(...targets.flatMap((t,i)=>{
      // Keep 2037's walk-back branch live if the player approaches early.
      if (cityId==="m18" && t.script===1001 && !(state.party.includes(1) && state.party.includes(2))) return [];
      if (antique(t) || cityId==="q10" && t.script===2037 && stage()<80300) return [];
      if (t.kind===0 && (mapKey==="q03_q03" && t.script===1002 || mapKey==="m06_1" && t.script===1201 ||
          mapKey==="m09_3" && t.script===1002 || mapKey==="q05_q05" && [1005,1007].includes(t.script) ||
          mapKey==="q08_q08p" && t.script===1008 || mapKey==="q11_q11" && t.script===1302 ||
          mapKey==="q16_q16" && [1003,1301,1302].includes(t.script) ||
          cityId==="m23" && [101,107].includes(t.script) || mapKey==="m24_4" && t.script===1001 ||
          mapKey==="q12_q12" && [1002,1301,1302].includes(t.script) ||
          mapKey==="q14_q14" && t.script===1001 || mapKey==="q08_q08p" && t.script===1022 || mapKey==="m24_6" && t.script===1008 ||
          mapKey==="q09_ca" && t.script===1001 || mapKey==="m16_1" && t.script===2038 ||
          ["q09_c","q10_q10"].includes(mapKey) && t.script===1301)) {
        if (offered.has(t.script)) return [];
        offered.add(t.script);
      }
      return [new Option(label(t),String(i))];
    }));
    go.hidden=target.hidden=!target.options.length;
    $("goDoor").hidden=true;
    $("storyHint").textContent=stage()===10800?"经璧山返回渝州，乘竹筏去北部永安当":
      stage()===10900?"回永安当前院，去景天卧房休息":
      stage()===11101?"雪见已入队 · 去逍遥客栈找掌柜住宿":
      stage()===11200?(cityId!=="m02"?"从渝州西南前往九龙坡":
        route?.script===1001?"前往九龙坡出口 · 建议先在存档点保存":"经小木屋后门下楼，从前门前往九龙坡出口"):
      stage()===20200?(mapKey==="q02_n07"?"雪见已离队 · 从仓库二楼前往宾化街道":"往宾化城南寻找雪见"):
      stage()===20201?"雪见已归队 · 小心霹雳堂追兵":
      stage()===20300?"前往大渡口":
      stage()===20500?"穿过大渡口前往江边 · 建议先存档":
      stage()===20700?(zoneReady(vm.programs[1005],state)?"返回船头甲板":"与船舱甲的雪见、船尾的紫萱和船头的长卿交谈"):
      stage()===20701?"与船头的长卿交谈，准备掌舵 · 建议先存档":
      stage()===20901?"去镇江山坡找长卿和方总镖头":
      stage()===21000?"回镇江码头上船 · 出发前可去虎踞镖局和盐店附近看看":
      stage()===21300?(cityId==="q04"?"进入御剑堂大殿 · 东侧回复台可回满全队精、神":
        code==="1"?"穿过蓬莱迷宫前往御剑堂 · 可先存档或宿营":
        code==="3"?"开启升桥机关 · 在队列中切换紫萱领队解除障碍":
        route?.script===2012?"前往御剑堂 · 可先在出口存档":"经地下迷宫绕到御剑堂出口"):
      stage()===21400?"与商风子交谈":
      stage()===21401?"已得到水境 · 再向商风子询问归路":
      stage()===21500?(cityId==="m06"?"回到码头乘船前往唐家堡":"潮水已退 · 从御剑堂西北的秘道返回码头"):
      stage()===30200?"到唐家堡议事大厅找雪见":
      stage()===30300?"离开议事大厅，到南门打听雪见的去向":
      stage()===30400?"经璧山返回渝州西南":
      stage()===30500?"前往渝州北部的永安当后门":
      stage()===30800?"到城隍庙暂住一晚":
      stage()===30900?"从后墙潜入永安当，给龙葵找一件衣服":
      stage()===30901?"避开守卫 · 经仓库楼梯、墙头或天台寻找衣服宝箱":
      stage()===30902?"衣服到手 · 翻墙离开永安当":
      stage()===31000?"回城隍庙把衣服交给龙葵":
      stage()===31100?"去渝州西南竹林与雪见会合":
      stage()===31400?(state.switches.has("m08_3:13")?"藤梯已放下 · 经山洞壹层前往叁层，再到山顶":"到九顶山山洞贰层放下藤梯"):
      stage()===40100?(cityId==="m08"?"已得到龙精石 · 前往德阳":"在德阳寻找画饼的女孩"):
      stage()===40101?"向小贩买一张烧饼":
      stage()===40102?"把烧饼带给画饼的女孩":
      stage()===40300?(cityId==="q06"?(inCave?"推开洞内机关进入霹雳堂":"到客栈后面的井口"):code==="3"?"在地牢寻找紫萱":
        state.switches.has("m09_2:15")?"水已退去 · 从西部下水道进入地牢":"去霹雳堂东部启动放水开关"):
      stage()===40301?"紫萱已归队 · 寻找地牢出口":
      stage()===40400?(cityId==="q07"?"沿路走进安宁村":"已得到雷觉 · 前往安宁村"):
      stage()===40500?"去黄记车马店借宿":
      stage()===40600?"去万玉枝家 · 从大厅进入卧室":
      stage()===40700?"与龙葵、雪见交谈后从小厅出门":
      stage()===40900?"追往古藤林西北部，寻找万玉枝":
      stage()===41100?"穿过古藤林东北部 · 小心地洞":
      stage()===41300?"经东南部前往风清台，拜访古藤老人":
      stage()===41500?"沿藤蔓前往西南部，寻找古藤精":
      stage()===41600?"调查地上的土灵珠":
      stage()===50100?"带土灵珠回安宁村，去万玉枝家卧室":
      stage()===50201?"回卧室查看高咏的情况":
      stage()===50300?(mapKey==="m11_1"?"龙葵可清除巨石 · 踩下浮岛踏板开路":
        mapKey==="m11_2"?(state.switches.has("m11_2:13")?"石门已开 · 前往蜀山派":"借推杆登上浮岛 · 启动四处机关"):
        "高咏已获救 · 前往蜀山故道"):
      stage()===50500?"蜀山遇袭 · 赶往无极阁":
      stage()===50700?"进入无极阁拜见掌门":
      stage()===50800?"在蜀山派找长卿交谈":
      stage()===50801?"去长卿房间找紫萱":
      stage()===50900?"返回无极阁辞行":
      stage()===60100?(cityId==="q05"?"调查路上的搜魂砂":"下山返回唐家堡"):
      stage()===60400?"去演武堂外寻找雪见":
      stage()===60500?(mapKey==="q05_n06"?"与长卿交谈 · 比武前建议存档":"前往演武堂，找长卿交谈"):
      stage()===60700?(mapKey==="q05_n06"?"离开演武堂，寻找雪见和花楹":"寻找雪见和花楹"):
      stage()===60800?"返回演武堂救人":
      stage()===60802?"前往雪见爷爷的房间":
      stage()===60900 || stage()===60901?"与码头的长卿交谈，乘船前往雷州":
      ({70100:"去吉祥客栈投宿",70200:"离开客房乙，到走廊看看",70300:"出客栈寻找雪见",
        70500:"去雷州西北寻找雪见",70600:"回吉祥客栈客房甲",70601:"回客房乙找长卿",
        70699:"出门去客房甲",70700:"去客房甲看看龙葵",70800:"前往临风楼二楼包厢",
        70801:"返回吉祥客栈客房乙",70900:"返回吉祥客栈客房乙",70901:"出客栈去刺史府",
        71000:"夜探刺史府，避开巡逻守卫",71100:"到云霆卧房外探查",
        71402:"在刺史府踏上传送点，前往神魔之井",71800:"穿过神魔之井正反两面，寻找雪见",
        72000:"利用翻转踏板和升降机关寻找长卿",72100:"前往神界天门，通过天兵盘查",
        80100:"在天门西北找雪见 · 可先去西南找龙葵",80200:"穿过天门北侧的通道",
        80201:"到神树入口与大家会合",80202:"到天门东南找雪见",
        80300:cityId==="q10"?"从北侧进入神树":code==="6"?"前往树顶见夕瑶 · 可返回伍层存档":
          route?.kind===23?"转动机关让花瓣展开，开启通往伍层的出口":
          route?.kind===12?(playerRole()===route.params[0]?"解除":"切换领队，解除")+mechanismLabel(route):
          code==="3" || code==="5" && route?.id===13?"原地跳跃乘莲台返回下层 · 从壹层经贰、肆层前往树顶":
          code==="5"?"前往陆层 · 建议先在伍层存档":
          "从壹层经贰、肆层前往伍层 · 莲台上站立四秒上升",
        90200:"前往无极阁",90201:"出阁后向东走",90202:"经剑楼到前山高级弟子房找龙葵",
        90300:"回后山无极阁找紫萱，准备进入锁妖塔",
        90500:route?.kind===12?(playerRole()===route.params[0]?"解除":"切换领队，解除")+mechanismLabel(route):
          code==="10"?"前往塔底迎战天妖皇":code==="7"?"乘浮台依次升起栈桥 · 再乘升降台上行":"寻找通往下层的路，前往塔底取剑",
        90501:returningBones()?"带骸骨回柒层找冰晶女 · 也可直接从壹层离塔":"已取得镇妖剑 · 由壹层传送阵回蜀山",
        90600:"从后山向东查看守真",90800:"赶往无极阁前",
        100101:"穿过密道和高级弟子房，经剑楼回后山找龙葵",
        100102:"前往前山找紫萱",100103:"回后山无极阁前查看",100200:"进无极阁与长卿交谈",
        100400:cityId==="q11"?"前往蛮州女娲庙":cityId==="q08"?"经后山北侧前往草海":
          cityId==="m26"?"从星森返回草海":route?.kind===12?(playerRole()===route.params[0]?"解除":"切换领队，解除")+mechanismLabel(route):
          "穿过草海前往蛮州 · 留意洞内落石",
        100500:cityId!=="m19"?"从蛮州北侧前往灵山仙人洞":code==="4"?"水幕厅 · 迎战银眉妖狐，建议先存档":
          code==="2"?"踩下踏板升起石台，前往水幕厅":"利用转桥前往灵山仙人洞贰层",
        110300:cityId==="q12"?"走进古城镇":cityId==="q11"?"返回灵山仙人洞":"经水幕厅和叁层前往古城镇",
        110400:cityId==="q12"?"到古城镇东边找龙葵":"返回古城镇",
        110500:"去镇长家",110600:"前往古城镇祭坛",
        110800:cityId==="m24"?"回魂仙梦 · 追上龙葵":"回魂仙梦 · 赶往无极阁前",
        111000:cityId==="q08"?"前往前山高级弟子房":"打开菜单 · 魔剑 · 御剑飞行，返回蜀山派",
        111001:"到蜀山前山找花楹",
        120100:cityId==="q13"?"在酆都街上调查阴差凭证":"打开菜单 · 魔剑 · 御剑飞行，前往酆都",
        120101:"备齐 30000 文，找赵无延购买离魂汤",
        120102:"备齐 24000 文，找赵无延购买离魂汤",
        120103:"备齐 20000 文，找赵无延购买离魂汤",
        120300:"带离魂汤去往生客栈",120301:"找往生客栈的麻婶住宿",120302:"与往生客栈的紫萱交谈，前往鬼界",
        120400:state.globals.get(32796)===1?"找龙葵 · 也可去西边找花楹":"去鬼界外围东北找龙葵",
        120401:"与龙葵交谈，打听雪见下落",120500:"到赵无延家找雪见",120600:"赶往轮回井",
        120700:cityId==="m20"?"去找紫萱":"从鬼界外围西北进入熔岩地狱",
        120900:route?.kind===12?(playerRole()===route.params[0]?"解除":"切换领队，解除")+mechanismLabel(route):
          cityId!=="m20"?"返回熔岩地狱":code==="5"?"火鬼殿 · 迎战火鬼王，建议先存档":"穿过熔岩地狱，前往火鬼殿",
        121100:mapKey==="m20_5"?"从火鬼殿北侧返回鬼界外围":cityId==="m20"?"熔岩地狱 · 自由探索":
          cityId!=="m21"?"从鬼界外围东北进入黄泉路":
          route?.kind===12?"切换雪见领队，解除机关":route?.kind===11?"推动石块开门 · 可选择出口定向推石":
          ["7","9"].includes(code)?"前往出口迎战日游、夜游，建议先存档":"前往黄泉路柒层或玖层",
        121200:cityId==="q14"?"从东北回黄泉路，经柒层或玖层出口御剑":
          cityId==="m21"?"到出口打开御剑地图，飞往蜀山派":cityId==="q08"?"经前山高级弟子房、密道，查看雪见的肉身":"御剑返回蜀山派",
        121201:"回蜀山后山无极阁找长卿",
        130200:cityId==="m22"?"前往雪坡滑雪":cityId==="q15"?"从雪岭镇前往冰风谷":"打开菜单 · 魔剑 · 御剑飞行，前往雪岭镇",
        130600:"在冰风谷东部寻找雪见",130700:"在冰风谷东部寻找紫萱",
        130900:mapKey==="m22_5"?"阻止邪剑仙施法":"穿过冰风谷西部，前往冰风谷入口",
        131000:"走向出口，迎战罗如烈",
        131001:cityId==="q08"?"去后山无极阁找长卿":cityId==="m22"?"到冰风谷出口御剑返回蜀山派":"御剑返回蜀山派",
        131100:cityId==="q16"?"去海边找龙葵":"御剑前往安溪",
        140200:"御剑前往海底城",
        140300:cityId!=="m23"?"御剑前往海底城":route?.kind===12?"由景天领队可解除机关":
          code==="3" && route?.id!==5?"踩下四座小岛的踏板，开启中央传送点":
          code==="5"?"乘浮台寻找水碧和溪风，接近前请先整备":"穿过海底城，寻找水碧和溪风",
        140500:cityId==="q16"?"去镇北打听剑冢的消息":"御剑返回安溪",
        140501:cityId==="q16"?"去镇口找守观":"御剑返回安溪",
        140600:cityId==="m24"?"穿过剑冢上层 · 寻找影壁":"御剑前往剑冢",
        140700:"前往姜国故宫",
        140800:route?.kind===12?"由龙葵领队解除机关":"前往剑冢下层 · 寻找铸剑厅",
        140900:"进入铸剑厅",
        150100:cityId==="q08"?"在前山与长卿会合":"御剑返回蜀山派",
        150200:"前往锁妖塔外迎战邪剑仙",
        150900:"打开菜单 · 魔剑 · 御剑飞行，前往新仙界",
        151100:cityId!=="m25"?"御剑前往新仙界":code==="3"?"云龙台 · 与重楼决斗":"穿过新仙界，前往云龙台"}[stage()]??fieldHelp());
  }
  function seek(t,guided=false) {
    if (!t || paused || busy) return;
    if (t.kind===20 && inRoom()) return interact({guide:true});
    if (t.kind===20 && inReach(t)) return fieldAction(t);
    // A guided push must approach the correct side. Manual interaction
    // still uses the actual side the player stands on.
    const push=guided && cityId==="m21" && targets.find(x=>x.kind===11);
    let direction=guided && mapKey==="m24_3" && t.kind===11?gravePush(t):0;
    if (push) {
      const gate=springGates[code].indexOf(t.script);
      if (gate>=0 && push.shift!==(gate?1:-1) && !reachableTarget([t.id])) {
        t=push;
        direction=gate?1:-1;
      } else if (t===push) direction=push.shift?-push.shift:springSide();
    }
    if (direct(t) && maze?.near(t) && (t.kind!==11 || maze.canPush(t,player.root.position,direction)) ||
        (pickup(t) || t.kind===42) && inReach(t)) return fieldAction(t,guided);
    const zone=t.enterPit || [0,9,14,32,35,39].includes(t.kind);
    const range=direct(t)?reachMechanism(t)/TILE-.45:pickup(t)?70/TILE-.1:t.npc?.userData.hostile?2:t.service?8:t.npc?6:4;
    const request=zone?t:{level:level(),pos:t.npc?.position.toArray()??t.pos,range};
    if (t.kind===20) request.accept=p=>investigationDistance(t,p)<investigationRange;
    if (pickup(t) || t.kind===42) request.accept=p=>inReach(t,p);
    if (t.npc) request.accept=p=>t.npc.userData.hostile?enemyReach(t.npc,24,p):inReach(t,p);
    if (direct(t) && maze) request.accept=p=>maze.near(t,p) && (t.kind!==11 || maze.canPush(t,p,direction));
    // Walk around unrelated doorways, even if their SCE delegates to a
    // subroutine. Story zones on the route still get their normal checks.
    // The Tianmen spring moves Jing Tian back east after healing. Routing
    // west across it would send him straight back to the starting point.
    const avoid=(inRoom()?entries:targets).filter(other=>other!==t && other.rect && [0,9,14,32,35].includes(other.kind) &&
      !(cityId==="m23" && [101,107].includes(t.script) && other.script===t.script) &&
      (other.script<1000 || mapKey==="q10_q10" && other.script===1403 ||
       // Anxi's closed houses push the party back. Don't start an unrelated
       // timed event either when routing to the inn or the waterfront.
       mapKey==="q16_q16" && other.script!==t.script && [1261,1262,1263,1301,1302].includes(other.script)));
    nudge();
    const points=findPath(layer,player.root.position,{...request,avoid},world.people.children,jumpAreas());
    if (!points) {
      goal=null;
      $("storyHint").textContent="此处无法直达，请尝试其他入口或机关";
      return;
    }
    goal={points,entry:t,guided};
    canvas.focus({preventScroll:true});
    $("storyHint").textContent=label(t)+(controls.pointing()?" · 点击地面更改目的地":touch.matches?" · 手动移动取消寻路":" · WASD 取消寻路");
  }
  go.onclick=()=>seek(targets[Number(target.value)],true);
  async function fight(n) {
    const m=area.monsters[n.userData.actorId];
    const foes=Array.from({length:state.effects.has(6405)?6:THREE.MathUtils.clamp(m.count,1,6)},
      ()=>m.ids[Math.floor(Math.random()*m.ids.length)]);
    const behind=(a,b)=>Math.cos(a.rotation.y-Math.atan2(b.position.x-a.position.x,b.position.z-a.position.z))<-.7;
    const orientation=voyage?"normal":behind(n,player.root)?"ally":behind(player.root,n)?"enemy":"normal";
    const result=await runBattle(foes,orientation);
    if (result==="win") {
      n.visible=false;
      if (!m.respawn) state.cleared.add(actorKey(n));
    }
  }
  function battleArena() {
    const [x,y]=grid(layer,player.root.position);
    return area.arenas[atob(layer.floor).charCodeAt(y*layer.w+x)]??area.arenas.default;
  }
  function nearbyBattle() {
    if (!free() || world!==preparedWorld) return null;
    const distance=n=>n.position.distanceToSquared(player.root.position);
    const types=world.people.children.filter(n=>n.visible && n.userData.hostile && n.userData.level===level())
      .sort((a,b)=>distance(a)-distance(b)).flatMap(n=>area.monsters[n.userData.actorId]?.ids??[]);
    const enemies=[...new Set(types)].slice(0,2).map(id=>game.monsters.find(m=>m.id===id))
      .filter(Boolean).map(m=>({model:m.model.toLowerCase(),attackSound:m.attackSound,hurtSound:m.hurtSound}));
    if (!enemies.length) return null;
    const allies=state.party.map(role=>{
      const gear=state.members[role].equipment;
      return {ally:true,role,model:String(game.heroes[role].id),gear,weaponType:game.items[gear[0]]?.weaponType};
    });
    return {arena:battleArena(),allies,enemies};
  }
  async function runBattle(foes,orientation,script) {
    atlas.close(false);
    const arena=battleArena();
    controls.cancel();
    world?.waterFX.release();
    fighting=true;
    feedback.pause(true);
    $("story").classList.add("fighting");
    sounds.pause(true);
    try {
      const track=script?song:resources.tracks.combat[cityId];
      const result=await encounter(state,foes,arena,orientation,track,script,!!voyage,firstBattle.take(),world.info.title);
      if (result==="loss" && !script?.continueOnLoss) {
        await preview();menu.title();return;
      }
      grace=result==="win"?1:4;
      return result;
    } finally {
      fighting=false;
      $("story").classList.remove("fighting");
      feedback.pause(false);
      playback();resize();canvas.focus({preventScroll:true});
    }
  }
  function fieldAction(t,guided=false) {
    if (!t || busy || paused || t.stealthGoal) return;
    if ([32,35,39].includes(t.kind)) return checkField(0);
    if (t.kind===0 && t.times!=null && maze?.has(t.id)) return trigger(t.script,()=>maze.run(t.id));
    if (pickup(t)) {
      if (!entries.includes(t) || !t.active || (!inRoom() && !allowed(t))) return;
      if (!inReach(t)) return seek(t);
    }
    if (t.npc) {
      if (!t.npc.visible || t.npc.userData.hostile && t.npc.userData.level!==level()) return;
      if (!inReach(t)) return seek(t);
      nearby=t.npc;
      if (nearby.userData.hostile) return trigger(null,()=>fight(t.npc));
      const a=nearby.position,b=player.root.position;
      if (dist(a,b)>.001) player.root.rotation.y=Math.atan2(a.x-b.x,a.z-b.z);
      faceSpeaker(nearby,b,sceneCast.get(nearby.userData.actorId)?.clip);
    }
    if (t.kind===42) {
      if (!allowed(t)) return;
      if (!inReach(t)) return seek(t);
      goal=null;player.play("c01");
      // After the save menu closes the red rune is facing outwards.
      const stone=object(t.id)?.getObjectByName("saveStone");
      if (stone) stone.rotation.y=Math.PI/4;
      menu.click();menu.openSlots(false,false,true);
      return;
    }
    if (direct(t) && maze?.near(t)) {
      const owner=maze;
      if (t.kind===29) standingOn=t;
      return trigger(null,()=>owner.run(t.id,false,guided && mapKey==="m23_5"));
    }
    // The cabin shop is a scripted SCN switch outside a maze.
    if (mapKey==="q17_n02" && t.script===1401 && allowed(t)) {
      if (!inReach(t)) return seek(t);
      sounds.play(t.sound);
      return trigger(t.script);
    }
    if (t.times!=null) return;
    if (t.kind===24) return trigger(null,()=>takePickup(state,keyFor(t),t,object(t.id),game,sounds,feedback.notify));
    if (![0,9,14].includes(t.kind)) return trigger(t.script);
    if (!entries.includes(t) || !allowed(t)) return;
    lockZone=t;
    return trigger(t.script,async()=>{
      const owner=vm;
      entryDoor=t.kind===14?t:null;
      try {await owner.run(t.script);}
      finally {
        if (vm===owner) {
          entryDoor=null;
          // A scripted retreat may finish outside the trigger before the next
          // movement tick. Allow another approach, without repeating in place.
          if (lockZone===t && !inside(t.rect,...grid(layer,player.root.position))) lockZone=null;
        }
      }
    });
  }
  let standingOn;
  function enemyReach(n,radius,p=player.root.position) {
    return n.visible && n.userData.hostile && n.userData.level===level() && dist(p,n.position)<=radius &&
      Math.abs(n.position.y-p.y)<35 && !!monsterRoute(layer,n.position,p,true);
  }
  function checkField(dt,dx=0,dz=0,requested) {
    const p=player.root.position,[u,v]=grid(layer,p);
    const portal=layer.portals?.findIndex(rect=>inside(rect,u,v))??-1;
    if (portal<0) portalLock=false;
    if (canalStairs() || mapKey==="m11_1" && portal>=0) {
      const destination=goal?.across;
      if (maze.routes.portal(p,dx,dz,requested)) {
        goal=null;
        if (destination) walkTo(destination);
        refreshTargets();
        return;
      }
    } else if (portal>=0 && world.layers.length===2 &&
        (!portalLock || mapKey==="m23_2" && requested===portal)) {
      // Keep the automatic bounce guard. An explicit return click from
      // the landing tile may cross back before the player has stepped off.
      const other=world.layers[1-level()],landing=other.portals?.[portal];
      if (landing) {
        const [a,b,c,d]=landing;
        const x=THREE.MathUtils.clamp(Math.floor((p.x-other.x)/TILE),a,c);
        const z=THREE.MathUtils.clamp(Math.floor((p.z-other.z)/TILE),b,d);
        const next=tilePoint(other,[x,z]),y=ground(other,next.x,next.z);
        if (y!==null) {
          const destination=goal?.across;
          layer=other;goal=null;portalLock=true;p.copy(next);p.y=y;
          if (destination) walkTo(destination);
          refreshTargets();
          return;
        }
      }
    }
    box.dataset.tile=[u,v,level()].join(",");
    // The shell remains solid after it has dropped and stopped being a target.
    const plate=maze?.shell(p);
    if (standingOn && !plate) {
      p.y=ground(layer,p.x,p.z)??p.y;
      standingOn=null;
    }
    const step=maze?.contact(dt);
    // A guided path can brush the edge of another crate. Only push at
    // the chosen approach point. Manual walking keeps contact pushes.
    const passingBox=cityId==="m24" && goal?.guided && step?.kind===11;
    if (step && !passingBox && (step.kind!==29 || standingOn!==step)) {
      const owner=maze;
      if (step.kind===36) {
        // Replan a guided walk against the landed rock. Do not resume a
        // stale list of tiles that can now cross the blocked passage.
        const resume=goal?.guided && goal.entry;
        return trigger(null,()=>owner.run(step.id)).then(()=>{
          if (!resume || maze!==owner || !free() || !allowed(resume)) return;
          // A sealed passage can now require a party-specific obstacle.
          if (resume.kind===0 && targets[0]?.kind===12 &&
              !findPath(layer,player.root.position,resume,[],jumpAreas())) return;
          seek(resume,true);
        });
      }
      return direct(step)?fieldAction(step):trigger(null,()=>owner.run(step.id));
    }
    if (plate) {
      standingOn=plate;
      p.y=plate.pos[1]+(plate.active?26:19);
    }
    grace=Math.max(0,grace-dt);
    const visible=targets.filter(t=>t.npc?.visible);
    const enemy=visible.find(t=>enemyReach(t.npc,31));
    if (enemy && !grace && !state.effects.has(6402)) {
      const destination=goal?.entry,guided=goal?.guided,owner=vm;
      return fieldAction(enemy).then(()=>{
        if (owner===vm && !paused && destination && !destination.npc && !enemy.npc.visible) seek(destination,guided);
      });
    }
    const zone=targets.find(t=>!t.portalTitle && [0,9,14].includes(t.kind) && inside(t.rect,u,v));
    if (zone && zone!==lockZone) return fieldAction(zone);
    lockZone=zone;
    const near=targets.filter(t=>{
      if (t.enterPit) return false;
      if (mapKey==="q17_n02" && t.script===1401) return inReach(t);
      if (direct(t)) return maze?.near(t);
      return t.npc || pickup(t) || t.kind===42?inReach(t):true;
    })
      .map(t=>[t,t.npc?dist(t.npc.position,p):t.kind===20?investigationDistance(t,p):
        [0,9,14,32].includes(t.kind)?Infinity:Math.hypot(p.x-t.pos[0],p.z-t.pos[2])])
      .filter(([t,d])=>direct(t) || pickup(t) || t.npc || d<(t.kind===20?investigationRange:74))
      .sort((a,b)=>a[1]-b[1]);
    objective=nearestInteraction(near,player.root);
    nearby=objective?.npc;
    const lotus=maze?.lotusAt();
    if (lotus) $("storyHint").textContent="莲台 · "+[lotus.params[0] && "站立四秒上升",
      lotus.params[1] && "按 J 或点击莲台下降"].filter(Boolean).join("，");
    else if (jumpAreas().some(r=>inside(r,u,v))) $("storyHint").textContent=controls.pointing()?
      "可跳跃 · 点击对岸地面，或面向对岸按 J":"可跳跃 · 面向对岸按 J";
    else if (/^(可跳跃|莲台)/.test($("storyHint").textContent)) $("storyHint").textContent=fieldHelp();
    actions.hidden=false;
    $("investigate").hidden=!objective;
    if (objective) $("investigate").textContent="E · "+label(objective);
  }
  async function sailTo(index) {
    const trip=voyage;
    const hp=index===0?1000:trip.pilot.motion.hp;
    wheel.clear();
    controls.cancel();
    goal=null;
    hud.hide();actions.hidden=true;
    await load(trip.city,String(index+1));
    if (voyage!==trip) return;
    trip.index=index;
    trip.pilot=sailingPilot(world,hp,t=>maze.boatChest(t));
    player.root.visible=false;
    player.root.position.copy(trip.pilot.motion.p);
    follow=false;
    resize();
    trip.pilot.view(camera);
    $("storyHint").textContent="A / D 或左右键掌舵 · W / S 或上下键换挡 · 1–4 选挡 · 0 原速 · P 暂停";
  }
  function advanceVoyage(dt) {
    const {pilot}=voyage;
    grace=Math.max(0,grace-dt);
    // Sailing NPCs keep their river routes. Combat uses hull contact, never field pursuit.
    moveMonsters(dt,pilot.motion.p,layer,camera,state.effects,1);
    const event=pilot.step(dt,wheel.input(),camera,!grace && !state.effects.has(6402));
    player.root.position.copy(pilot.motion.p);
    if (event) resolveVoyage(event).catch(fail);
  }
  async function resolveVoyage(event) {
    const trip=voyage,owner=vm;
    wheel.clear();
    if (event==="dock") {
      trip.docking=true;
      const hp=trip.pilot.motion.hp;
      // Keep the last river view during the fade. The sea callback lacks
      // a fade-out and expects M06/1601 to reveal the positioned dock.
      if (trip.sea) $("curtain").style.opacity=1;
      await trigger(trip.callback,async()=>{
        await owner.run(trip.callback);
        if (owner!==vm || owner.cancelled) return;
        port=false;
        resize();
        // Q03/1601 walks directly into the arrival zone. Finish that scene
        // before enabling field input or taking the first town checkpoint.
        if (!practice && mapKey==="q03_q03") {
          const arrival=entries.find(t=>t.kind===0 && t.script===1001 && allowed(t) &&
            inside(t.rect,...grid(layer,player.root.position)));
          if (arrival) await owner.run(arrival.script);
        }
      });
      if (owner!==vm || busy) return;
      if (practice?.voyage) {
        controlled=false;
        hud.hide();actions.hidden=true;
        $("sideResult").textContent=(trip.sea?"抵达蓬莱":"抵达镇江")+" · 船体 "+hp+"/1000";
        $("sideEnding").hidden=false;
        $("storyHint").textContent="行船试演结束 · 不写入存档";
      }
      return;
    }
    busy=true;
    if (event==="transfer" || event==="sunk") {
      await sailTo(event==="sunk"?0:trip.index+1);
      if (owner!==vm) return;
      if (event==="sunk") feedback.notify("船体损坏，已返回本次航行起点");
    } else {
      await fight(event);
      if (owner!==vm) return;
      if (song && song!=="NONE" && audio.paused) dispatch(133,[song]);
    }
    busy=false;
    progress();
  }
  async function endStealth({script,reason}) {
    const owner=vm;
    player.play("c01");
    await trigger(script);
    if (owner!==vm || busy) return;
    if (reason) {
      feedback.notify(reason+" · 重新潜行");
    } else if (practice?.stealth) {
      controlled=false;
      hud.hide();
      actions.hidden=true;
      const item=clothes.find(id=>state.inventory.get(id)>0);
      $("sideResult").textContent=item?"永安当 · 获得"+game.items[item].name:"刺史府 · 成功避开守卫";
      $("sideEnding").hidden=false;
      $("storyHint").textContent="潜行试演结束 · 不写入存档";
    }
  }
  async function trigger(id,execute=null) {
    atlas.close(false);
    if (busy) return;
    showOptions(false);
    // Keep party order (and poison counters) untouched for ordinary town
    // visits. Never take over a split team or a scripted solo Xuejian.
    if (id!=null) {
      syncForm(false);
      if (!world.info.maze && player===actors.get(state.party[0]||-1) && together()) {
        townCast=vm; // Keep -1 stable if this same script continues inside a maze.
        changeLeader(0);
      }
    }
    if (cityId==="m06" && id===1602 || mapKey==="q01_x" && id===1005 && stage()===31100 ||
        mapKey==="m08_1b" && id===1002 || mapKey==="q06_q06" && [1001,1002].includes(id) ||
        mapKey==="m09_3" && [1001,1002,1201].includes(id) ||
        cityId==="q07" && [1001,113,105,1002,1003,104,655,1302].includes(id) ||
        cityId==="m10" && id>=1001 && id<=1005 || cityId==="m11" && id===2030 ||
        cityId==="m19" && [1001,2044].includes(id) || cityId==="q12" && [1001,1002,1003,107,119,1301,1302].includes(id) ||
        cityId==="q13" && [103,117,127,1001,1005,1007,1301].includes(id) || cityId==="q14" && [103,1001,1002,1003,1301,1302].includes(id) ||
        cityId==="m21" && [1001,1002,1201,1202,1203,1204].includes(id) ||
        cityId==="q16" && [101,105,123,124,1001,1002,1003,1301,1302,1303].includes(id) ||
        cityId==="m23" && [1001,1002].includes(id) ||
        cityId==="q15" && [109,113,1301,1302,2051].includes(id) ||
        cityId==="m22" && [1001,1006,1007,1008,1009].includes(id) ||
        cityId==="m20" && [1001,1002].includes(id) || cityId==="m24" && [500,1001,1002,1003,1004,1008].includes(id) ||
        cityId==="q11" && [133,1301,1302,1303,1304,2041].includes(id) || cityId==="m18" && [1001,2028,2040].includes(id) ||
        cityId==="q08" && [1001,1003,1005,1006,1007,1008,1009,1010,1011,1012,1013,1022,1023,1045,113,115,121,123,117,1601,1602,1603].includes(id) ||
        cityId==="q05" && stage()>=60100 && [511,515,519,1005,1006,1007,1009,1010,1012].includes(id) ||
        cityId==="q09" && [111,117,120,123,131,206,209,211,212,1001,1002,1006,1301,1302].includes(id) ||
        cityId==="m15" && [105,1004,2036].includes(id) ||
        cityId==="m16" && id===1001 ||
        cityId==="m17" && [1001,196,1201,500,501].includes(id)) {
      state.setLeader(0);changeLeader(0);
    }
    stealth.hide();
    busy=true;
    atlas.sync();
    hud.hide();controls.cancel();goal=null;
    actions.hidden=true;
    $("storyHint").textContent="剧情播放中 · 可在顶部调节速度";
    const script=vm;
    const speaker=nearby;
    if (speaker) speaker.userData.speaking=true;
    try {
      if (execute) await execute();else await script.run(id);
      if (script!==vm || script.cancelled) return;
      if (mapKey==="m15_c" && stage()===71800 || mapKey==="q08_q08p" && id===1012 && stage()===150200)
        await script.run(area.init);
      if (script!==vm || script.cancelled) return;
      // M10/1005 walks everyone off screen (201), then repositions only the leader.
      if (mapKey==="m10_5" && id===1005 && stage()===50100) player.root.visible=true;
      busy=false;
      if (voyage?.pilot) {
        progress();
        return;
      }
      if (id!=null && player===actors.get(-1) && state.party[0] && allowInput && controlled &&
          !stealth.active && !voyage && together()) changeLeader(state.party[0]);
      syncForm(true);
      player.play("c01");
      progress();
      refreshTargets();
      if (campaign && !world.info.maze) autoPending=true;
    } catch(e) {if (vm===script) fail(e);}
    finally {
      if (townCast===script) townCast=null;
      if (speaker) endSpeaker(speaker);
    }
  }
  function storyMachine() {
    const machine=new ScriptMachine(data.programs,dispatch,Math.random,state,game);
    machine.onObtain=obtain;
    machine.onLoss=(id,count)=>inventoryNotice(id,count,true);
    machine.onFavor=onFavor;
    machine.prepareAction=(id,name)=>{
      const a=actor(id);
      return (a?.clip??a)?.prepareWeapon?.(name.toLowerCase());
    };
    return machine;
  }
  function reset() {
    campaign=false;$("storyTools").hidden=true;
    writeTemporary=null;
    fieldFx?.dispose();fieldFx=null;fxTarget=null;
    worldTurn.set(0,0,0);
    canvas.style.filter="";
    firstBattle.cancel();preparedWorld=null;
    port=false;
    cameraStack.length=0;
    voyage=dockFocus=actorFocus=null;
    showHull(null);
    wheel.update();
    resize();
    stealth.reset();
    guards=[];
    fieldForm=townCast=null;
    actors.get(2).setLongkuiMode(0);
    adjacent.cancel();
    feedback.clear();feedback.progress(null);standingOn=null;
    if (vm) vm.cancelled=true;
    rounds.cancel();
    ui.cancel();
    data.triggers=structuredClone(initialTriggers);
    ++serial;refreshReads();
    clearActors();
    for (const job of jobs) job.resolve();
    jobs.clear();
    practice=null;responses.length=0;
    $("sideEnding").hidden=true;
    reaction.close();
    waitMovie?.();waitLine?.();
    waitLine=nextPage=lineActor=null;avatar=null;caption=null;
    sounds.reset();
    actors.get(5).changeSkin("109");
    if (started) {
      pauseEffect(audio);
      if (audio===gameMusic) {audio.removeAttribute("src");audio.load();}
      else audio.loop=false;
    }
    timer.reset();song=null;
    state=new GameState();
    vm=storyMachine();
    autoPending=false;
    hud.reset();controls.cancel();
    entryDoor=null;
    resetOnArrival.clear();
    busy=paused=started=allowInput=controlled=resumeAudio=jumping=false;
    ui.pause(hidden);
    shake=elapsed=jumpHeight=0;goal=null;
    $("storyPause").textContent="暂停";
    $("storyPause").disabled=true;
    delete box.dataset.story;
    delete box.dataset.pos;
    delete box.dataset.script;
    delete box.dataset.offset;
    $("emotion").replaceChildren();
    poem.hidden=actions.hidden=line.hidden=true;
    $("curtain").style.backgroundColor="";
    $("curtain").style.opacity=0;
    $("storyProgress").textContent="";
    intro.hidden=false;
    status.textContent="";
    $("chapter").textContent="永安当";
    $("storyHint").textContent="原版剧情 · 从本机游戏读取";
  }
  async function preview() {
    reset();
    $("beginSide").disabled=$("beginStory").disabled=$("beginRoom").disabled=true;
    await load("q01","yn09a");
    actor(11).root.visible=true;
    player.root.visible=false;
    $("beginSide").disabled=$("beginStory").disabled=$("beginRoom").disabled=false;
  }
  async function rehearse() {
    if (location.hash!=="#story") return;
    reset();beginSession();
    const owner=vm,entry=practice=rehearsals[Number(sideSelect.value)];
    prepareRehearsal(state,entry,game);
    started=busy=true;
    intro.hidden=true;
    $("sideResult").textContent="";
    $("storyPause").disabled=false;
    $("storyHint").textContent="支线试演 · 不写入存档";
    canvas.focus({preventScroll:true});
    try {
      await load(entry.city,entry.code);
      if (owner!==vm) return;
      const block=vm.programs[entry.id];
      if (block.deckMusic) dispatch(133,[block.deckMusic]);
      const first=block.ops.find(([offset,op,args])=>offset>=(block.departure??0) && op===20 && args[0]===-1);
      if (first && entry.id!==515 && entry.id!==237) dispatch(21,[-1,...first[2].slice(1,3)]);
      await vm.run(entry.id,0,block.departure);
      if (owner!==vm) return;
      if (entry.voyage) {
        if (!voyage) {
          $("sideResult").textContent="暂不出发";
          $("sideEnding").hidden=false;
          return;
        }
        busy=false;
        controlled=allowInput=true;
        progress();
        return;
      }
      if (entry.stealth) {
        controlled=allowInput=true;
        busy=false;
        player.play("c01");
        refreshTargets();progress();
        return;
      }
      $("sideResult").textContent=outcome(state,entry,game,responses);
      $("sideEnding").hidden=false;
      $("storyHint").textContent="支线试演结束 · 不写入存档";
      $("storyProgress").textContent=entry.name;
    } catch(e) {if (owner===vm) fail(e);}
  }
  $("beginSide").onclick=$("sideAgain").onclick=rehearse;
  $("sideBack").onclick=()=>preview().catch(fail);
  function start(shortcut) {
    if (started) return;
    beginSession();
    if (campaign) state.beginJourney(game);
    skipIntro=shortcut;
    pauseEffect(audio);
    intro.hidden=true;
    started=true;updateTimer();
    $("curtain").style.opacity=1;
    $("storyPause").disabled=false;
    canvas.focus({preventScroll:true});
    vm.programs=data.programs;
    trigger(51);
  }
  function recoveryOptions() {
    return {maze,items,entries,get cast(){
      return [...actors.values()].filter(a=>a!==player && !(followSnow && a===actors.get(5))).map(a=>a.root);
    }};
  }
  function nudge() {
    if (free() && !standingOn && !jumping && !items.focus && !jobs.size)
      correctEdge(world,level(),player.root.position,recoveryOptions());
  }
  function walkTo(point,script,held=false) {
    const u=Math.floor((point.x-layer.x)/TILE),v=Math.floor((point.z-layer.z)/TILE);
    if (ground(layer,point.x,point.z)===null) return;
    nudge();
    if (inRoom()) {
      const points=route(layer,player.root.position,u,v);
      if (held && points.length===1) points[0]=point;
      goal={points,script};
    } else {
      const aimed=jumpLanding(layer,player.root.position,0,jumpAreas(),world.people.children,level(),point);
      if (aimed) {goal={points:[aimed],manualJump:true};return;}
      const points=findPath(layer,player.root.position,{level:level(),pos:point.toArray(),range:.72,direct:true,held},world.people.children,jumpAreas());
      if (points) goal={points};
    }
  }
  function interact({guide=false,space=false}={}) {
    if (busy || !started || paused) return;
    if (space && !inRoom()) {
      const p=player.root.position;
      const distance=t=>Math.hypot(t.pos[0]-p.x,t.pos[2]-p.z);
      const save=targets.find(t=>t.kind===42 && allowed(t) && inReach(t));
      if (save) return fieldAction(save);
      if (objective && direct(objective) && maze?.near(objective)) return fieldAction(objective);
      const hiddenItem=targets.find(t=>antique(t) && allowed(t) && inReach(t));
      if (hiddenItem) return fieldAction(hiddenItem);
      const items=targets.filter(t=>pickup(t) && allowed(t) && object(t.id)?.visible);
      items.sort((a,b)=>distance(a)-distance(b));
      const next=items.find(t=>t===goal?.entry)??items[0];
      if (next && (!objective || pickup(objective) || inReach(next))) return seek(next);
    }
    if (!inRoom()) return fieldAction(objective);
    if (!objective) return;
    if (pickup(objective)) return seek(objective);
    if (inReach(objective)) trigger(objective.script);
    else if (guide || space) {
      const anchor=objective.pos;
      const p=new THREE.Vector3(...anchor);
      p.z+=12;
      walkTo(p,objective.script);
    }
  }
  function inReach(t,p=player.root.position) {
    if (t.npc?.userData.hostile) return enemyReach(t.npc,74,p);
    if (t.npc) return npcReach(t.npc,p,level(),t.service?98:74);
    if (t.kind===20) return investigationDistance(t,p)<investigationRange;
    if (t.kind===26 || t.kind===41) return maze?.near(t,p);
    if (pickup(t) || t.kind===42) return fieldReach(world,t,p,level());
    return Math.hypot(p.x-t.pos[0],p.z-t.pos[2])<70;
  }
  function explore(dt) {
    if (player.action==="z05" && player.auto) return;
    if (!inRoom() && !world.info.indoor) follow=true;
    if (controls.pointing()) shot.pitch=inRoom()?roomCamera[1]:(world.info.indoor?indoor:outdoor).pitch;
    controls.tick(dt);
    const p=player.root.position;
    if (moveMonsters(dt,p,layer,camera,state.effects,grace)) refreshTargets();
    const axis=(a,b)=>Number(keys.has(a))-Number(keys.has(b)) || controls.pad.axis(a,b);
    const forward=axis("KeyW","KeyS")||axis("ArrowUp","ArrowDown");
    const right=axis("KeyD","KeyA")||axis("ArrowRight","ArrowLeft");
    if (follow && !controls.pointing()) shot.yaw+=axis("KeyQ","KeyR")*dt*95;
    let [dx,dz]=fieldVector(shot.yaw,right,forward);
    if (dx || dz) nudge();
    if ((dx || dz) && goal && !goal.manualJump) {
      goal=null;
      $("storyHint").textContent=fieldHelp();
    }
    // Keep assisted routes at their original speed. Ground clicks and
    // continuous steering use the same gait as direct keyboard/pad input.
    const running=!!goal?.guided || controls.running();
    const speed=running?runSpeed:90,walkAction=running?"c03":"c02";
    if (goal && (!inRoom() || goal.entry)) {
      const startX=p.x,startZ=p.z;
      let step=speed*dt*(goal.guided?Number($("storySpeed").value):1);
      while (goal.points.length && step>0) {
        const q=goal.points[0],length=dist(p,q);
        if (goal.guided && mapKey==="m11_2" && maze.routes.waitForRam(p,q,goal.entry?.ram)) {
          if (player.action!=="c01") player.play("c01");
          return checkField(dt);
        }
        if (q.jump) {
          if(q.lotus ? !maze?.lotusAt()?.params[1] :
            !jumpSafe(layer,p,q,jumpAreas(),world.people.children,level())) {
            goal=null;
            return checkField(dt);
          }
          const origin=p.clone();
          busy=jumping=true;
          hud.hide();
          player.play("c04",1);
          if (!q.lotus) player.root.rotation.y=Math.atan2(q.x-p.x,q.z-p.z);
          goal.points.shift();
          // C04 includes the crouch and recovery. Move only during the
          // flight interval, keeping the camera on the underlying slope.
          tween(2.5,t=>{
            jumpHeight=jumpPose(p,origin,q,t);
            if (t===1) {busy=jumping=false;player.play("c01");maze?.landed();}
          },true);
          return;
        }
        if (length>.01) player.root.rotation.y=Math.atan2(q.x-p.x,q.z-p.z);
        if (length>step) {p.lerp(q,step/length);break;}
        p.copy(q);step-=length;goal.points.shift();
        for (const prop of layer.contacts??[]) prop.touch(p.x,p.y,p.z);
        if (mapKey==="m18_2" && maze.routes.contact(p,level())?.kind===36) return checkField(dt);
        if (entries.some(t=>allowed(t) && t!==lockZone && [0,9,14].includes(t.kind) && inside(t.rect,...grid(layer,p))) ||
          world.people.children.some(n=>enemyReach(n,30))) break;
      }
      if (!goal.points.length && goal.portalIndex!=null) return checkField(0,0,0,goal.portalIndex);
      if (!goal.points.length && (!goal.across || portalLock)) {
        const {entry:t,guided}=goal;goal=null;player.play("c01");
        if (mapKey==="m24_3" && t?.portalTitle) {maze.elevation(p.y);refreshTargets();}
        if (t?.portalTitle) return checkField(0,0,0,t.portalIndex);
        if (t) return fieldAction(t,guided);
      } else if (player.action!==walkAction) player.play(walkAction);
      const fixedRoute=goal?.entry || goal?.portalIndex!=null;
      if (!inRoom()) return checkField(dt,fixedRoute?0:p.x-startX,fixedRoute?0:p.z-startZ);
      return;
    }
    if (goal) {
      while (goal.points.length && dist(goal.points[0],p)<3) goal.points.shift();
      const target=goal.points[0];
      if (target) {
        dx=target.x-p.x;dz=target.z-p.z;
      } else {
        const script=goal.script;
        goal=null;
        if (script && objective && inReach(objective)) return trigger(script);
      }
    }
    const len=Math.hypot(dx,dz),step=Math.min(dt*speed,goal ? len : Infinity);
    const previousLayer=layer;
    const moved=len>0 && travel(layer,p,step*dx/len,step*dz/len,(x,z)=>world.people.children.some(n=>
      n.visible && !n.userData.hostile && Math.abs(n.position.y-p.y)<30 && Math.hypot(n.position.x-x,n.position.z-z)<22 && dist(p,n.position)>=22),
      mapKey==="m11_1" || canalStairs()?maze.routes.portal:undefined);
    if (layer!==previousLayer) refreshTargets();
    if (moved) player.root.rotation.y=Math.atan2(dx,dz);
    else if (goal && len>=3) goal=null;
    const action=moved ? walkAction : "c01";
    if (player.action!==action) player.play(action);
    box.dataset.pos=[Math.round(p.x),Math.round(p.z)].join(",");
    if (!inRoom()) return checkField(dt);
    const list=data.triggers[code];
    const u=Math.floor((p.x-layer.x)/TILE),v=Math.floor((p.z-layer.z)/TILE);
    const zone=list.find(({active,kind,rect:[a,b,c,d]})=>active && kind===0 && a<=u && u<=c && b<=v && v<=d);
    if (zone && zone!==lockZone) {
      lockZone=zone;
      return trigger(zone.script);
    }
    lockZone=zone;
    objective=list.find(t=>t.active && (t.kind===20 || t.kind===16));
    nearby=world.people.children.filter(a=>a.userData.talk.pages.length && dist(p,a.position)<74)
      .sort((a,b)=>dist(p,a.position)-dist(p,b.position))[0];
    actions.hidden=code==="y" && !nearby;
    $("goDoor").hidden=code==="y";
    $("investigate").hidden=!objective && !nearby;
    $("investigate").textContent=nearby ? "对话 · "+nearby.userData.talk.name :
      objective ? (inReach(objective) ? "E · " : "走近")+(objective.kind===20 ? "上床休息" : "取紫砂壶") : "";
  }
  function advance(space=false) {
    if (voyage && !busy) return;
    if (waitMovie || paused || hidden || jumping || rounds.active || !$("fieldPanel").hidden || fighting) return;
    if (waitLine) nextLine();
    else if (!busy) interact({space});
  }
  function playback() {
    const off=paused || hidden;
    reaction.suspend(off);
    ui.pause(off);
    rounds.pause(off);
    sounds.pause(off || !!waitMovie || fighting);
    if (waitMovie) {
      if (off) movie.pause();
      else movie.play().catch(()=>{});
    }
    const musicOff=paused || suspended || offPage() || (dialog.open && !dialog.classList.contains("gMenu"));
    if (!started) return;
    if (musicOff) {
      if (!audio.paused) resumeAudio=true;
      pauseEffect(audio);
    } else if (resumeAudio && !waitMovie && !fighting) {
      resumeAudio=false;
      const source=audio,url=source.src;
      source.play().catch(error=>{
        if (error.name==="NotAllowedError" && source===audio && source.src===url && !offPage() && !paused) {
          resumeAudio=true;
          awaitGesture(source);
        }
      });
    }
  }
  function pause() {
    controls.cancel();
    stealth.hide();
    paused=!paused;updateTimer();wheel.update();
    $("storyPause").textContent=paused ? "继续" : "暂停";
    playback();
  }
  for (const source of [$("audio"),gameMusic]) source.addEventListener("volumechange",()=>{
    if (source!==audio) return;
    movie.volume=audio.volume;movie.muted=audio.muted;
  });
  $("storyPause").onclick=pause;
  $("storyAuto").onclick=e=>{
    const btn=e.currentTarget;
    btn.setAttribute("aria-pressed",String(btn.getAttribute("aria-pressed")!=="true"));
  };
  const options=$("storyOptions"),extra=$("storyExtra");
  function showOptions(show) {
    extra.hidden=!show;
    options.setAttribute("aria-expanded",String(show));
  }
  options.onclick=()=>showOptions(extra.hidden);
  document.addEventListener("pointerdown",e=>{
    if (!extra.hidden && !extra.contains(e.target) && !options.contains(e.target)) showOptions(false);
  },true);
  extra.addEventListener("change",()=>showOptions(false));
  $("storyReset").onclick=()=>{showOptions(false);returnToStart();};
  function returnToStart() {
    preview().then(()=>{
      if (location.hash==="#game") menu.title();
    }).catch(fail);
  }
  $("beginStory").onclick=()=>start(false);
  $("beginRoom").onclick=()=>start(true);
  line.onclick=poem.onclick=()=>advance();
  $("investigate").onclick=()=>interact({guide:true});
  $("goDoor").onclick=()=>{
    const exit=data.triggers[code].find(t=>t.id===1);
    if (exit && !paused) walkTo(tilePoint(layer,[exit.rect[0],Math.floor((exit.rect[1]+exit.rect[3])/2)]));
  };
  function screenRay(x,y) {
    const rect=canvas.getBoundingClientRect();
    const ray=new THREE.Raycaster();
    ray.setFromCamera({x:2*THREE.MathUtils.clamp((x-rect.left)/rect.width,0,1)-1,
      y:1-2*THREE.MathUtils.clamp((y-rect.top)/rect.height,0,1)},camera);
    ray.near=camera.near/ray.ray.direction.dot(camera.getWorldDirection(new THREE.Vector3()));
    return ray;
  }
  function walkGround(ray,held=false) {
    for (const {point} of ray.intersectObject(world.main,true)) {
      const error=l=>{
        const y=ground(l,point.x,point.z);
        return y===null?Infinity:Math.abs(point.y-y);
      };
      const other=world.layers[1-level()];
      if ((mapKey==="m11_1" || mapKey==="m23_2" || canalStairs()) && other && error(other)<Math.min(26,error(layer))) {
        // Validate the far path first. The two M23/2 dragon backs are
        // disconnected, and M11/1 has overlapping stairs on this side.
        nudge();
        // The drained canals have multiple connected stairs. Prefer the
        // shortest approach, including a click from the landing itself.
        let best;
        for (const [i,rect] of other.portals.entries()) {
          if (!findPath(other,point,{rect},[],[])) continue;
          const accept=q=>!!maze.routes.portalLanding(q,0,0,i);
          const points=findPath(layer,player.root.position,{level:level(),accept},world.people.children,[]);
          if (points && (!best || points.length<best.points.length)) best={points,across:point,portalIndex:i};
          if (best && (!canalStairs() || best.points.length===1)) break;
        }
        if (best) {goal=best;return;}
        continue;
      }
      if (world.info.indoor && other && error(other)<Math.min(26,error(layer))) {
        nudge();
        // NAV floors are independent. Route through a paired portal, then
        // resolve the remaining walk on the landing's own grid.
        let best;
        layer.portals?.forEach((rect,i)=>{
          if (!other.portals?.[i]) return;
          const path=findPath(layer,player.root.position,{level:level(),rect},world.people.children,[]);
          if (path && (!best || path.length<best.length)) best=path;
        });
        if (best && (!portalLock || best.length)) {goal={points:best,across:point};return;}
      }
      if (error(layer)<26) {
        if (goal?.entry) $("storyHint").textContent=fieldHelp();
        return walkTo(point,undefined,held);
      }
    }
  }
  function pickTarget(ray) {
    const choices=inRoom()?entries.filter(t=>t.active && (pickup(t) || t.kind===20)):targets;
    const roots=new Map();
    for (const t of choices) {
      if (t.portalTitle) continue;
      if (t.kind===20) {
        const bed=new THREE.Box3().setFromPoints([new THREE.Vector3().fromArray(t.bounds),
          new THREE.Vector3().fromArray(t.bounds,3)]);
        if (ray.ray.intersectsBox(bed)) return t;
        continue;
      }
      if (antique(t)) {
        // Hidden antiques have no scene mesh or usable SCN bounding box.
        const center=new THREE.Vector3(...t.pos);
        center.y+=4;
        const hit=ray.ray.intersectSphere(new THREE.Sphere(center,12),new THREE.Vector3());
        if (hit && hit.distanceTo(ray.ray.origin)>=ray.near) return t;
        continue;
      }
      const root=t.npc??object(t.id);
      if (root?.visible) roots.set(root,t);
    }
    const selected=ray.intersectObjects([...roots.keys()],true).find(({object})=>{
      for (let n=object;n;n=n.parent) if (!n.visible) return false;
      return true;
    });
    let node=selected?.object;
    while (node && !roots.has(node)) node=node.parent;
    return roots.get(node);
  }
  let pointer,lastHover=0;
  canvas.addEventListener("pointermove",e=>{pointer=e.pointerType==="touch"?null:[e.clientX,e.clientY];});
  canvas.addEventListener("pointerleave",()=>{pointer=null;delete canvas.dataset.cursor;});
  function hover(now) {
    if (!pointer || now-lastHover<60) return;
    lastHover=now;
    const t=free() && pickTarget(screenRay(...pointer));
    if (!t || t.npc?.userData.hostile) delete canvas.dataset.cursor;
    else canvas.dataset.cursor=t.npc?"talk":"check";
  }
  canvas.onclick=e=>{
    if (busy) return advance();
    if (!free()) return;
    const ray=screenRay(e.clientX,e.clientY);
    const t=pickTarget(ray);
    if (t?.kind===38 && maze?.lotusAt()===t) return requestJump();
    if (t) return seek(t);
    if (controls.pointing()) walkGround(ray);
  };
  const atlas=fieldAtlas(box,$("storyAtlas"),$("storyLeader"),{
    canvas,keys,world:()=>world,level,party:()=>state?.party??[],current:playerRole,
    canChange:canChangeLeader,form:$("storyForm"),isRed:()=>player.role==="106",
    toggleForm(){
      fieldForm=player.role==="106"?0:1;
      syncForm(true);
      hud.invalidate();
    },
    ready:()=>free() && !practice && !stealth.active && !rounds.active && !jumping && !feedback.loading &&
      !waitLine && !waitMovie && !jobs.size && !items?.focus && $("fieldPanel").hidden &&
      player.root.visible && player.action!=="z05" && !!layer,
    actor:()=>({position:player.root.position,angle:player.root.rotation.y}),
    points:n=>mapPoints(world,catalog,n,{objects:entries,climbs:maze?.routes.climbs,enabled:e=>{
      const t=entries.find(t=>t.id===e.id);
      return inRoom()?t?.active!==false:!!t && allowedOn(t,n);
    }}),
    cancel() {
      showOptions(false);controls.cancel();
      if (goal) {goal=null;$("storyHint").textContent=fieldHelp();}
    },
    change(id) {
      showOptions(false);
      const gait=!goal && ["c02","c03"].includes(player.action) && player.action;
      if (goal) $("storyHint").textContent=fieldHelp();
      state.setLeader(id);
      session.changeLeader(id);
      if (gait) player.play(gait);
      hud.invalidate();canvas.focus({preventScroll:true});
    }
  });
  function requestJump() {
    const p=player.root.position;
    const q=maze?.lotusAt()?.params[1]?Object.assign(p.clone(),{jump:true,lotus:true}):
      jumpLanding(layer,p,player.root.rotation.y,jumpAreas(),world.people.children,level());
    if (q) goal={points:[q],manualJump:true};
  }
  window.addEventListener("keydown",e=>{
    if (!extra.hidden && !offPage() && !dialog.open && e.code==="Escape") {
      e.preventDefault();showOptions(false);options.focus();return;
    }
    if (fighting || rounds.active || !$("fieldPanel").hidden || offPage() || favorDialog?.open || dialog.open || e.ctrlKey || e.metaKey || e.altKey || e.target.matches("select,input")) return;
    if (e.target.id==="storySprint" && ["Space","Enter"].includes(e.code)) return;
    if (e.code==="Escape") {
      e.preventDefault(); // Do not let the browser dismiss the menu opened by this same key.
      if (e.repeat) return;
      if (waitMovie) waitMovie();
      else $("storyMenu").click();
      return;
    }
    if (!started) return;
    if (wheel.key(e)) return;
    if (e.code.startsWith("Arrow")) e.preventDefault();
    if (e.code==="KeyJ" && !busy && !paused && !e.repeat) {
      if(!free() || inRoom()) return;
      requestJump();
      return;
    }
    if (["Space","KeyE","Enter"].includes(e.code)) {
      e.preventDefault();
      if (!e.repeat) advance(e.code==="Space");
    } else if (e.code==="KeyP" && !e.repeat) pause();
    else controls.keydown(e);
  });
  function visibility(activity=false) {
    updateTimer();
    if (offPage()) feedback.clear();
    hidden=suspended || offPage() || dialog.open || !!favorDialog?.open;
    wheel.update();
    // A background tab may have had no animation frames for minutes.
    if (!hidden) last=performance.now();
    if (hidden) {atlas.close(false);scale.reset();adjacent.cancel();world?.waterFX.release();stealth.hide();}
    if (suspended || $("story").hidden) {firstBattle.cancel();preparedWorld=null;}
    if (started && !offPage()) audio.loop=true;
    controls.cancel();hud.invalidate();
    if (!activity) playback();
  }
  let last=0,autoPending=false;
  const temporaryInterval=15000;
  let nextTemporary,writeTemporary;
  function captureTemporary() {
    const ms=timer.read();
    if (ms<nextTemporary || !state.journey || practice || jumping || standingOn || jobs.size ||
        waitLine || feedback.loading || items?.focus || stealth.active || !player.root.visible ||
        restoringScene || player.action==="z05" || atlas.open || !$("fieldPanel").hidden ||
        document.querySelector("dialog[open]")) return;
    nextTemporary=ms+temporaryInterval;
    try {
      const scene=session.checkpoint();
      if (!scene) return;
      writeTemporary(state,scene,ms,canvas);
      if (status.textContent.startsWith("临时存档失败")) status.textContent="";
    } catch (error) {
      status.textContent="临时存档失败，"+(error instanceof SaveError?error.message:"请检查浏览器存储空间");
    }
  }
  watchRenderer(renderer,()=>{resize();render();});
  document.addEventListener("pal3activity",()=>{
    if (!suspended) resize();
    else {
      if (document.documentElement.classList.contains("waitingResource")) render();
      wheel.clear();
    }
    visibility(true);
  });
  visibility();
  function frame(now) {
    requestAnimationFrame(frame);
    const delta=Math.max(0,(now-last)/1000);
    const dt=Math.min(.1,delta);
    last=now;
    atlas.sync();
    const canMove=!atlas.open && free() && !rounds.active && !feedback.loading && !items?.focus && !jumping &&
      !waitMovie && !waitLine && $("fieldPanel").hidden;
    controls.show(canMove);
    $("storyTools").toggleAttribute("hidden",!campaign || !canMove || !!practice);
    if (suspended || hidden || paused || !world || fighting || rounds.active) return;
    if (waitMovie) return;
    scale.frame(now);
    sounds.tick(delta,camera.position,port || practice?.voyage);
    const seconds=dt*(busy && !jumping ? Number($("storySpeed").value) : 1);
    elapsed+=seconds;
    for (const job of jobs) {
      job.t+=job.realTime?dt:seconds;
      const fraction=job.duration>0 ? Math.min(1,job.t/job.duration) : 1;
      job.update(fraction);
      if (fraction>=1) {jobs.delete(job);job.resolve();}
    }
    if (caption) {
      caption.time+=seconds;
      paintCaption();
    } else if (reaction.active) {
      if (!reaction.update()) nextLine();
    } else if (waitLine && $("storyAuto").getAttribute("aria-pressed")==="true") {
      autoTime-=seconds;
      if (autoTime<=0) nextLine();
    }
    if (steering()) advanceVoyage(dt);
    else if (free()) {
      if (world!==preparedWorld && world.info.maze && !practice && !voyage) {
        preparedWorld=world;
        firstBattle.schedule(nearbyBattle);
      }
      if (!items.focus) {
        adjacent.approach(world,level(),player.root.position,canApproach);
        explore(seconds);
      }
      if (free()) items.tick(dt,state,playerRole(),layer,player.root.position,camera,!jumping);
    } else {
      const running=started && items && !feedback.loading && !dialog.open && !jumping;
      const track=running && controlled && player.root.visible && !!layer;
      items?.hide(track);
      // Scripted movement and dialogue keep field clocks in real time.
      // Loading, movies, the party book, pause and battle stop them.
      if (running) {
        items.advanceTimers(dt,state);
        if (track) items.updatePoison(dt,state,playerRole(),layer,player.root.position,camera);
      }
    }
    if (followSnow) followXuejian(seconds);
    for (const a of actors.values()) if (a.root.visible) a.sample(seconds);
    talkPost?.sample(seconds);
    for (const a of sceneCast.values()) if (a.root.visible) a.clip.sample(seconds);
    fieldFx?.update(elapsed*1000);
    if (waterMagic) {
      waterMagic.root.visible=player.root.visible;
      waterMagic.root.position.copy(player.root.position);
      waterMagic.root.position.y+=40;
      waterMagic.update(seconds);
    }
    maze?.tick(dt,free() && !jumping);
    world.contacts(dt,layer,free() && !jumping ? player.root.position : null);
    const hold=(!free() && !steering()) || jumping;
    if (!hold) for (const n of world.people.children) {
      if (n.userData.scripted) delete n.userData.scripted;
    }
    world.animate(elapsed,player.root.position,hold);
    wheel.update();
    if (stealth.active && !hold && !items.focus) {
      const result=stealth.tick(delta,world,guards,layer,player.root.position,state.inventory);
      if (result) endStealth(result);
    } else if (stealth.active) stealth.hide();
    if (started && vm.offset!==undefined && (box.dataset.offset!==String(vm.offset) || box.dataset.script!==String(vm.script))) progress();
    render();
    $("storySave").disabled=!free() || world.info.maze || !!practice;
    $("storyLoad").disabled=busy || fighting;
    if (free()) {
      if (autoPending && !practice && !world.info.maze && !jobs.size) {
        autoPending=false;
        try {
          const scene=session.checkpoint();
          if (scene) writeSlot(false,"auto",state,scene,timer.read(),canvas,validateSave);
        } catch (error) {
          status.textContent="自动存档失败，"+(error instanceof SaveError?error.message:"请检查浏览器存储空间");
        }
      }
      if (writeTemporary && !offPage()) captureTemporary();
      const tile=grid(layer,player.root.position);
      hud.update(state,playerRole(),world.info,layer,player.root,shot.yaw,dt,
        camera,maze?.lotusAt()?.params[1] || jumpAreas().some(r=>inside(r,...tile)));
    }
    hover(now);
  }
  resize();
  modelSelector(models,changeModels);
  models.addEventListener("change",()=>{if(started) canvas.focus({preventScroll:true});});
  changeModels();
  await preview();
  models.disabled=!hasModels();
  requestAnimationFrame(frame);
  if (game.error) {
    status.textContent="菜单资源读取失败 · "+game.error;
    return;
  }
  const validateSave=save=>validateStorySave(save,resources);
  async function landAt(t) {
    await load(t.city,t.code);
    layer=world.layers[t.level];
    const p=tilePoint(layer,t.tile);
    p.y=ground(layer,p.x,p.z)??0;
    player.root.position.copy(p);
    player.root.rotation.y=t.heading+Math.PI;
    // The BigMap landing at (28,6) overlaps the outbound travel zone.
    // Only suppress its automatic trigger until the player steps away.
    if (mapKey==="m22_5") lockZone=entries.find(o=>o.script===107 && inside(o.rect,...t.tile));
    // M23 and M25 land inside mandatory scenes. Finish it before returning
    // controls to the field, even if the player is holding a movement key.
    if ((mapKey==="m23_1" || mapKey==="m25_1") && entries.some(o=>o.script===1001 && allowed(o) && inside(o.rect,...t.tile))) {
      state.setLeader(0);changeLeader(0);
      await vm.run(1001);
    } else finishArrivalLook(); // A return flight has no reunion script to place the player.
    if (t.teamArrival && ([121200,131001,150100].includes(stage()) && cityId==="q08" ||
        stage()===130200 && cityId==="q15" || stage()===131100 && cityId==="q16"))
      await teamTransition(true);
  }
  async function openExitMap() {
    const owner=vm;
    const target=await swordFlight(game,state,cityId.toUpperCase(),themeId());
    if (!target || vm!==owner || owner.cancelled) return;
    if (!session.canLand(target)) return feedback.notify("当前剧情尚未开放"+target.label+"。");
    await landAt(target);
  }
  // Reloading a live session would discard progress since the last real save.
  updateGuard(()=>!started && !busy && !feedback.loading);
  const session={
    returnToStart,inCampaign:()=>campaign,
    validateSave,
    arcContext:{game,catalog,resources,layout:key=>api("arc/layout/"+key)},
    exploreDestination,
    recover() {
      if (!freeBeforeMenu() || practice || !player.root.visible || jobs.size || items.focus ||
          feedback.loading || waitMovie || waitLine || standingOn || player.action==="z05") return unavailable;
      const options=recoveryOptions();
      options.onMove=()=>{
        goal=nearby=lockZone=null;portalLock=false;
        controls.cancel();player.play("c01");
        follow=true;refreshTargets();
      };
      return recoverPlayer(world,level(),player.root.position,options);
    },
    city:()=>cityId?.toUpperCase(),
    flightBlock:()=>!freeBeforeMenu() || practice || stealth.active || !player.root.visible || jobs.size || items.focus ||
      feedback.loading || waitMovie || waitLine || standingOn || player.action==="z05" ?
      "现在不能御剑飞行。" : mazeFlightBlock(state,world,level(),player.root.position),
    canLand:t=>!!resources.maps[(t.city+"_"+t.code).toLowerCase()],
    land:t=>trigger(0,()=>landAt(t)),
    canGuide:id=>freeBeforeMenu() && items?.canGuide(id),
    returnToEntrance:()=>trigger(2101),
    useGuide:id=>items.useGuide(id,state,player.root.position),
    canChangeLeader,
    changeLeader(id) {
      changeLeader(id);
      syncForm(true);
      if (["q10","m16","m17","m18"].includes(cityId)) refreshTargets();
    },
    inMaze:()=>!!world?.info.maze,session:()=>state,started:()=>started && !practice,visibility,themeId,timer,
    checkpoint() {
      if (practice || voyage || !started || busy || !controlled || !allowInput || jobs.size) return null;
      return {code,city:cityId,level:level(),stealth:stealth.elapsed,
        talkPost:talkPost ? {position:talkPost.root.position.toArray(),yaw:talkPost.root.rotation.y} : undefined,
        controlledRole:playerRole(),fieldForm,petMode:followSnow ? 1 : Number(actors.get(5).root.visible)*2,
        snow:!!snowfall?.root.visible,flowerSkin:actors.get(5).skinName,
        npcs:world.people.children.map(n=>{
          const {actorId,talk,level,behaviour}=n.userData;
          const row=[actorId,n.visible,n.rotation.y,n.position.toArray(),talk.script,level,n.patrol?.save(),n.fieldAI?.save()];
          const pose=n.visible && behaviour===3 && sceneCast.get(actorId)?.clip.savedPose();
          if (pose) row.push(pose);
          return row;
        }),
        stage:$("storyStage").textContent,shot,center:center.toArray(),follow,
        triggers:data.triggers,toggles,roomLoop:sounds.roomLoop,zone:lockZone?.id,elapsed,song,
        script:vm.script,offset:vm.offset,locals:vm.locals,
        cast:[...actors].map(([id,a])=>({id,position:a.root.position.toArray(),
          level:a.root.userData.level,yaw:a.root.rotation.y,visible:a.root.visible,action:a.action,auto:a.auto,talk:a.root.userData.talk}))};
    },
    async restore(save,recheck,rollback=false) {
      const scene=save.scene;
      validateSave(save);
      const city=scene.city??"q01";
      let token=serial,prepared,previous,switched=false;
      const active=()=>token===serial;
      feedback.loadingHost(dialog);
      feedback.progress(0);
      try {
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        // Keep the live world until resources, save-specific data and both
        // slot revisions are ready. A failed request is not a bad save.
        prepared=await prepareWorld(city,scene.code,active,save);
        if (!active() || !prepared.next?.layers.length) throw Error("场景加载未完成");
        if (!prepared.next.layers[scene.level??0]) throw new RestoreError("存档的导航层不存在");
        if (scene.cast.some(a=>a.action!=null && typeof a.action!=="string"))
          throw new RestoreError("存档的角色动作无效");
        if (save.state.members.some(m=>m.equipment.some(id=>id && !game.items[id])))
          throw new RestoreError("存档的装备编号无效");
        if (save.state.journey) save.state.beginJourney(game);
        restoreFlight(save.state,game.flight.events);
        recheck?.();
        const checkpoint=!rollback && session.checkpoint();
        if (checkpoint) previous={scene:structuredClone(checkpoint),state,ms:timer.read(),
          writeTemporary,nextTemporary,autoPending};
        switched=true;
        reset();
        token=serial;
        beginSession(save.ms);
        state=save.state;
        actors.get(2).setLongkuiMode(state.longkuiMode??0);
        vm=storyMachine();
        Object.assign(vm,{locals:scene.locals,script:scene.script,offset:scene.offset});
        if (["q01","q09"].includes(scene.city)) stealth.reset(scene.stealth);
        started=busy=true;
        intro.hidden=true;
        feedback.progress(.95);
        await enterWorld(prepared,city,scene.code,active,true);
        if (stage()===110800) dispatch(141,[1]);
        layer=world.layers[scene.level??0];
        if (scene.snow!=null) await showSnow(scene.snow,true);
        for (const [id,visible] of scene.arcHeld??[]) {
          const n=npc(id);
          if (n) n.visible=visible;
        }
        for (const [id,visible,yaw,xyz,script,floor,route,motion,pose] of scene.npcs??[]) {
          const n=npc(id);
          if (!n) continue;
          n.visible=visible;n.rotation.y=yaw;n.position.fromArray(xyz);
          const spawn=n.userData.pos;
          if(n.userData.oldHeight!=null && xyz[1]===n.userData.oldHeight && xyz[0]===spawn[0] &&
             xyz[2]===spawn[2] && (floor??n.userData.level)===n.userData.level) n.position.y=spawn[1];
          n.userData.talk.script=script;
          n.userData.level=floor??n.userData.level;
          if (scene.arcHeld && world.layers[floor]) n.position.y=ground(world.layers[floor],xyz[0],xyz[2])??xyz[1];
          n.patrol?.reset(route);
          n.fieldAI?.restore(motion);
          if (visible && pose && n.userData.behaviour===3) sceneCast.get(id)?.clip.restorePose(pose);
        }
        data.triggers={...structuredClone(initialTriggers),...scene.triggers};
        if (inRoom()) {
          entries=data.triggers[code];
          for (const t of entries) if (t.kind===16) t.level=staticLayer(world.layers,t);
        }
        for (const [id,visible] of scene.toggles) dispatch(85,[id,visible]);
        if (scene.roomLoop===true) sounds.restoreLoop();
        for (const record of scene.cast) {
          const a=actors.get(record.id);
          a.root.position.fromArray(record.position);
          const floor=world.layers[record.level],p=a.root.position;
          if (scene.arcHeld && record.id!==5 && floor) p.y=ground(floor,p.x,p.z)??p.y;
          // Older saves put the captive at zero on the blocked M25/1 tile.
          if (floor?.poseHeights && (record.id===1 || record.id===2) && p.y===0) {
            const [u,v]=grid(floor,p);
            p.y=floor.poseHeights[v*floor.w+u]??p.y;
          }
          a.root.userData.level=record.level;
          a.root.rotation.y=record.yaw;a.root.visible=record.visible;
          if (record.talk) a.root.userData.talk=record.talk;
          a.auto=record.auto;a.play(record.action);
        }
        // SCE 204 can hand control to Xuejian while the party list still
        // starts with Jingtian. Keep both actors at their saved coordinates.
        if (scene.controlledRole!=null) player=actors.get(scene.controlledRole||-1);
        else if (mapKey==="q05_n04" && stage()===10301 && actors.get(1).root.visible)
          player=actors.get(1); // Older saves predate controlledRole. Q05/1001 ends with 204(1).
        if (scene.talkPost && tianmenTalk(player)) markTalkPost(player,scene.talkPost);
        fieldForm=[0,1].includes(scene.fieldForm)?scene.fieldForm:null;
        syncForm(true);
        restorePet(scene);
        if (scene.flowerSkin) actors.get(5).changeSkin(scene.flowerSkin);
        maze?.restorePlayer();
        // A save made on the last stair has already crossed to this layer.
        portalLock=!!layer.portals?.some(rect=>inside(rect,...grid(layer,player.root.position)));
        lockZone=entries.find(t=>t.id===scene.zone);
        world.lens.cut();
        shot=scene.shot;center.fromArray(scene.center);follow=scene.follow;
        if (controls.pointing() && world.info.indoor) defaultCamera();
        elapsed=scene.elapsed;song=scene.song;
        if (stealth.active && (!song || song==="NONE")) song=world.info.song;
        world.animate(elapsed,null,true);
        serviceMusic(song??world.info.song);
        $("storyStage").textContent=scene.stage;
        $("storyPause").disabled=false;
        $("storyHint").textContent=fieldHelp();
        timer.reset(save.ms);
        busy=false;controlled=allowInput=true;
        refreshTargets();progress();render();playback();
        feedback.progress(1);
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      } catch(error) {
        if (prepared?.next && prepared.next!==world) prepared.next.dispose();
        if (switched && active()) {
          // A late entry-script error can occur after the old scene was disposed.
          // Rebuild its in-memory checkpoint once, without touching any slot.
          if (previous) {
            await session.restore(previous,null,true);
            ({writeTemporary,nextTemporary,autoPending}=previous);
          } else await preview();
        }
        throw error;
      } finally {
        feedback.progress(null);
        feedback.loadingHost(box);
      }
    },
    snapshot(target) {
      if (movie.hidden) render();
      const image=!movie.hidden && movie.readyState>=2 ? movie : canvas;
      target.getContext("2d").drawImage(image,0,0,target.width,target.height);
    },
    async begin(shortcut) {
      try {
        if (started) await preview();
        start(shortcut);
      } catch(e) {fail(e);}
    }
  };
  const menu=gameMenu(game,dialog,session);
  $("storyRecover").onclick=()=>{
    if (!campaign || !free()) return;
    menu.click();feedback.notify(session.recover());
    canvas.focus({preventScroll:true});
  };
  $("storyFavor").onclick=()=>{
    if (!campaign || !free()) return;
    menu.click();
    favorDialog=favorPanel($("story"),state,game,sounds.play);
    visibility();
    favorDialog.addEventListener("close",()=>{
      favorDialog=null;visibility();canvas.focus({preventScroll:true});
    },{once:true});
  };
  $("storyMenu").onclick=$("partyHead").onclick=()=>{if (!rounds.active) {menu.click();menu.open();}};
  $("storySave").onclick=()=>{menu.click();menu.openSlots(false);};
  $("storyLoad").onclick=()=>{menu.click();menu.openSlots(true);};
  $("storyMenu").disabled=false;
  return menu;
}
