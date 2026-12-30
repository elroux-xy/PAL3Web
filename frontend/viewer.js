import {requiredTexture,refreshReads} from "./network.js";
import {suspended,watchRenderer} from "./activity.js";
import {assetURL,casualPreviewURL} from "./resources.js";
import {outfitLabels as previewLabels,outfitStyles} from "./resource-profile.js";
import {casualBodyIndex,loadCasual} from "./casual-outfit.js";
import {iphone} from "./touch-pad.js";
import {renderScale} from "./render-scale.js";
import * as THREE from "three";
import {OrbitControls} from "./vendor/three/OrbitControls.js";
import {createClip, keyAt, teleportMotion} from "./motion.js";
import {hdModels,modelSelector} from "./model-quality.js";
import {outfit} from "./hd-models.js";
import {actorShadows} from "./hd-light.js";
import {staticModel, polBrowser} from "./pol.js";
import {bladeTrail, attachSword, socketMotion, swordView} from "./sword.js";

const $ = id => document.getElementById(id);
const defaults={"101":"JT13","102":"WCA1","104":"WXF1","105":"WLF1","106":"WLF1","107":"WZC1"};
const casualNames={"104":"xuejian","105":"longkui-blue","106":"longkui-red","107":"zixuan"};
const poses = {c01:"待机",c02:"行走",c03:"奔跑",c04:"起跳",c05:"攀爬",c052:"向下攀爬",
  c06:"推",c07:"技能",c08:"疲倦",c09:"坐",c10:"调查",c11:"睡觉",c12:"摇头",c13:"点头",c14:"摆手",c15:"后退",
  j01:"招牌",j02:"惊吓",j03:"下蹲",j04:"坐起",j05:"指点",j07:"行礼",j12:"服药",j13:"得意",
  z01:"攻击",z02:"攻击二",z03:"攻击移动",z04:"备战",z05:"受击",z061:"仙术预备",z06:"仙术",
  z09:"特技一",z10:"特技二",z11:"使用恢复物品",z12:"使用攻击物品",z13:"武器技",z14:"开始防御",
  z141:"防御",z142:"格挡",z15:"回避",z16:"眠定",z17:"濒死",z18:"死亡",z19:"逃跑",z20:"胜利"};
const shortcuts=["c01","c02","c03","c04","z04","z01","z141","z06"];
const paired=new Set(["102","106","107"]);
const isAttack=code=>code==="z01" || code==="z02";
const actionCode=item=>file(item).split(".")[0].toLowerCase();
const folder = item => item.path.slice(0,item.path.lastIndexOf("/"));
const file = item => item.path.split("/").pop();

export function makeGroup(data, maps) {
  const clip = createClip(data);
  const group = new THREE.Group();
  for (const part of data.groups) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position",new THREE.Float32BufferAttribute(part.xyz,3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute("uv",new THREE.Float32BufferAttribute(part.uv,2));
    geometry.setIndex(part.indices);
    geometry.computeVertexNormals();
    const map = maps[part.material];
    // The original colors include painted highlights and shadows.
    const material = map ? new THREE.MeshBasicMaterial({map,side:THREE.DoubleSide,alphaTest:.45})
      : new THREE.MeshNormalMaterial({side:THREE.DoubleSide});
    const mesh = new THREE.Mesh(geometry,material);
    mesh.frustumCulled = false; // The first-frame bounding sphere doesn't cover the motion.
    mesh.name = part.name;
    group.add(mesh);
  }
  // Fit the entire clip once, keeping the camera still during jumps and attacks.
  const bounds = new THREE.Box3(new THREE.Vector3(...clip.min),new THREE.Vector3(...clip.max));
  const size = bounds.getSize(new THREE.Vector3());
  const scale = 2 / Math.max(size.x,size.y,size.z,1);
  group.scale.setScalar(scale);
  group.position.copy(bounds.getCenter(new THREE.Vector3())).multiplyScalar(-scale);
  return {group, body:[...group.children], clip, size:size.multiplyScalar(scale)};
}

function prepareTeleport(model) {
  const {timeline,duration,phase}=teleportMotion(model.clip);
  model.clip={...model.clip,timeline,duration};
  model.teleport=phase;
  model.strikePosition=model.group.position.clone();
  // A single-actor preview has no enemy position. Move back one body height
  // along the horizontal axis of the default three-quarter camera.
  model.homeOffset=new THREE.Vector3(-1,0,-.85).setLength(model.size.y);
}

function release(meshes) {
  const maps = new Set();
  for (const mesh of meshes) {
    mesh.geometry.dispose();
    if (mesh.material.map) maps.add(mesh.material.map);
    mesh.material.dispose();
  }
  for (const map of maps) map.dispose();
}

export async function createViewer(api,showTexture,control) {
  const catalog = await api("models");
  if (!catalog.items.length) throw Error("未找到 MV3 文件");
  const folders = new Map();
  for (const item of catalog.items) {
    const key = folder(item);
    if (!folders.has(key)) folders.set(key,[]);
    folders.get(key).push({...item,pack:catalog.pack});
  }
  const initial = [...folders.keys()].find(k=>k.toLowerCase()==="role/101") || folders.keys().next().value;
  const actorList = $("actor"), pose = $("pose"), viewport = $("viewport");
  // PAL3 has no red C04. Offer the other form's jump only while wearing
  // the preview. Never insert a fictional file into the model catalog.
  const red=folders.get("ROLE/106"),jump=folders.get("ROLE/105")?.find(i=>actionCode(i)==="c04");
  const redJump=jump && red && !red.some(i=>actionCode(i)==="c04")
    ? {...jump,path:"ROLE/106/"+file(jump)} : null;
  const jumpOption=new Option(),jumpButton=document.createElement("button");
  function offerJump(show) {
    if(!show) {
      jumpOption.remove();
      jumpButton.remove();
      return;
    }
    if(!redJump || jumpButton.isConnected) return;
    jumpOption.value=jumpButton.value=redJump.id;
    jumpOption.text=jumpButton.title="起跳 · "+file(redJump)+"（借用蓝葵动作）";
    jumpButton.textContent="起跳";
    jumpButton.onclick=()=>{pose.value=redJump.id;load(redJump);};
    const run=red.find(i=>actionCode(i)==="c03");
    for(const [parent,control] of [[pose,jumpOption],[$("actions"),jumpButton]]) {
      const after=run && parent.querySelector('[value="'+run.id+'"]');
      parent.insertBefore(control,after?.nextSibling??null);
    }
    // Switching between red outfits detaches and reattaches the same
    // borrowed option. The browser otherwise selects the first real file.
    if(selected===redJump) pose.value=redJump.id;
    jumpButton.setAttribute("aria-pressed",String(selected===redJump));
  }
  const key = path => path.split("/").pop().toUpperCase();
  const actor = path => catalog.names[key(path)] || (catalog.hints[key(path)] ? "场景人物" : key(path));
  const search=$("actorSearch");
  function listActors() {
    const term=search.value.trim().toLowerCase();
    actorList.replaceChildren();
    for (const path of folders.keys()) {
      const title=actor(path);
      const hint=catalog.hints[key(path)];
      const label=hint ? "场景 · "+hint+" · "+key(path) : title+" · "+path;
      if (label.toLowerCase().includes(term)) actorList.add(new Option(label,path));
    }
    const count=actorList.length;
    actorList.disabled=!count;
    if (term) {
      actorList.add(new Option(count ? "选择角色 · "+count+" 个匹配" : "未找到角色",""),0);
      actorList.options[0].disabled=true;
      actorList.selectedIndex=0;
    } else if (selected) actorList.value=folder(selected);
  }
  search.oninput=listActors;
  search.onkeydown=e=>{
    if (e.key==="Enter" && search.value.trim() && actorList.options[1]) select(actorList.options[1].value);
  };
  const weapon=$("weapon"), status=$("socketStatus");
  const choices={...defaults}, trail=$("trail");
  const byKey=new Map(catalog.swords.map(s=>[s.key,s]));
  const remembered=new Map();
  function remember(id,code) {
    choices[id]=code;
    if (code) remembered.set(id+byKey.get(code).attack,code);
  }
  for (const [id,code] of Object.entries(defaults)) remember(id,code);
  function attackItem(path) {
    const code=byKey.get(choices[key(path)])?.attack ||
      (selected && folder(selected)===path && isAttack(actionCode(selected)) ? actionCode(selected) : "z01");
    return folders.get(path).find(i=>actionCode(i)===code);
  }
  function syncAttack(path) {
    const button=$("actions").querySelector("[data-attack]");
    if (!button) return;
    const item=attackItem(path);
    button.title=file(item);
    button.value=item.id;
    button.textContent=poses[actionCode(item)];
  }
  function listWeapons(id) {
    $("equipment").hidden=!defaults[id];
    if (!defaults[id]) return;
    weapon.replaceChildren(new Option("不装备",""));
    const options=catalog.swords.filter(s=>s.actors.includes(id)).sort((a,b)=>a.number-b.number);
    for (const s of options) {
      const suffix=paired.has(id) ? s.kind+" · "+s.key : s.key;
      weapon.add(new Option(s.name+" · "+suffix,s.key));
    }
    weapon.value=choices[id];
  }
  const canvas = $("modelCanvas");
  const gl = canvas.getContext("webgl2",{antialias:!iphone,alpha:true});
  if (!gl) throw Error("请在浏览器中启用 WebGL 2 硬件加速");
  const renderer = new THREE.WebGLRenderer({canvas,context:gl,alpha:true,antialias:!iphone});
  const resolution=renderScale(renderer,2);
  renderer.setClearColor(0,0);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(31,1,.01,80);
  const controls = new OrbitControls(camera, canvas);
  controls.minDistance = .42;
  controls.maxDistance = 13;
  controls.autoRotateSpeed = 1.5;
  const grid = new THREE.GridHelper(12,48,0x3e7264,0x7a998b);
  grid.material.transparent = true;
  grid.material.opacity = .32;
  grid.visible = false;
  scene.add(grid);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1,1),
    new THREE.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{fade:{value:1}},
      vertexShader:"varying vec2 v; void main(){v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader:"uniform float fade; varying vec2 v; void main(){float a=1.-smoothstep(0.,.5,length(v-.5));gl_FragColor=vec4(.06,.2,.17,a*.33*fade);}"}));
  shadow.rotation.x = -Math.PI/2;
  scene.add(shadow);
  $("scenery").getContext("2d").drawImage($("art"),0,0);

  let selected, model, serial=0, wire=false, frame=0;
  const quality=$("viewerQuality"),models=$("viewerModels");
  // One viewer-local outfit per selected actor. Only the sampler belongs
  // to the current clip. Switching actions reuses the GLB and both maps.
  let preview=null;
  function closePreview() {
    if(!preview) return;
    const {request,mesh,actor,library}=preview;
    preview=null;
    offerJump(false);
    request.abort();
    if(!mesh) return;
    mesh.removeFromParent();
    actor.dispose();
    library.dispose();
    if(model?.casual) {
      model.body[model.previewIndex].visible=true;
      model.casual=null;
    }
  }
  function attachPreview() {
    if(!preview) return;
    // Unsupported actions show the normal model without discarding the
    // outfit. Restore it on the next supported clip of this same form.
    const {mesh,actor,style}=preview;
    if(!model.previews?.[style]) return offerJump(false);
    models.value=style;
    if(!mesh) {
      message.textContent="正在读取"+previewLabels[style]+"…";
      return;
    }
    const {outfitClip,motion,teleport}=model;
    const transparent=!!teleport || !!mesh.material.defines.OUTFIT_ALPHA;
    if(mesh.material.transparent!==transparent) {
      mesh.material.transparent=transparent;
      mesh.material.needsUpdate=true;
    }
    mesh.material.opacity=1;
    model.casual={mesh,style,grip:actor.grip,sample:time=>actor.pose(outfitClip,motion,time)};
    model.body[model.previewIndex].visible=false;
    model.group.add(mesh);
    if(preview.role==="106") offerJump(true);
    message.textContent="";
  }
  function refreshQuality() {
    if(!model?.details || quality.hidden) return;
    placeFloor();
    display(tick);
    model.refreshInfo();
    sync();
  }
  modelSelector(models,refreshQuality);
  const changeGraphics=models.onchange;
  // The viewer previews outfits independently. Never write to the party's
  // shared graphics preferences. Keep the original mesh until decoding ends.
  models.onchange=async()=>{
    const switching=!!model?.casual;
    closePreview();
    message.textContent="";
    const style=models.value,url=model?.previews?.[style];
    if(!url){
      if(selected===redJump) {
        quality.hidden=true;
        if(hdModels!==(models.value==="hd")) changeGraphics();
        select(folder(selected));
        return;
      }
      if(hdModels===(models.value==="hd")) refreshQuality();
      else changeGraphics();
      return;
    }
    // Restore the base pose and texture panel while changing outfits.
    if(switching) refreshQuality();
    const request=new AbortController();
    preview={request,role:model.actor,style};
    const {signal}=request;
    message.textContent="正在读取"+previewLabels[style]+"…";
    try {
      const library=await loadCasual(model.actor,url,signal,style);
      if(signal.aborted) {library.dispose();return;}
      const actor=library.create();
      actor.material.wireframe=wire;
      const mesh=new THREE.Mesh(actor.geometry,actor.material);
      mesh.frustumCulled=false;
      Object.assign(preview,{mesh,actor,library});
      if(!quality.hidden && model.previews?.[style]) {
        const fitted=Math.abs(controls.getDistance()-fitDistance(camera.aspect))<1e-5;
        attachPreview();
        if(fitted && seatedZixuan()) {
          camera.position.sub(controls.target).setLength(fitDistance(camera.aspect)).add(controls.target);
          controls.update();
        }
        refreshQuality();
      }
    } catch(error) {
      if(signal.aborted) return;
      closePreview();
      if(quality.hidden || !model.previews?.[style]) return;
      models.value=hdModels?"hd":"original";
      if(selected===redJump) {
        select(folder(selected));
        return;
      }
      refreshQuality();
      message.textContent=previewLabels[style]+"读取失败，已保留原模型";
      console.warn(message.textContent,error);
    }
  };
  window.addEventListener("pal3-graphics",()=>{
    if(preview && model?.previews?.[preview.style]) models.value=preview.style;
  });
  listActors();
  const message = $("modelMessage");
  const render = () => {
    if (!viewport.clientWidth) return;
    // The viewer fits each clip to two units. Game actors use 1/63.5.
    if ((hdModels || model?.casual) && model?.details) actorShadows(renderer,scene,camera,63.5*model.group.scale.x);
    renderer.render(scene,camera);
  };
  // OrbitControls emits change during auto-rotation. The animation frame
  // already renders the new camera together with the current pose.
  let rotating=false;
  controls.addEventListener("change",()=>{if (!rotating && !frame) render();});
  const seek=$("motionSeek"), speed=$("motionSpeed"), loop=$("motionLoop");
  let playing=false, tick=0, previousTime=null;
  function display(time) {
    const {clip,body}=model;
    tick=time;
    const phase=model.teleport?.(time);
    const local=phase?.time ?? time;
    if (phase) {
      model.group.position.copy(model.strikePosition);
      if (phase.home) model.group.position.add(model.homeOffset);
      for (const mesh of model.group.children) {
        if (mesh.userData.trail) continue;
        mesh.material.opacity=phase.opacity;
        mesh.material.alphaTest=mesh.material.map ? .45*phase.opacity : 0;
      }
      model.group.visible=phase.opacity>0;
    }
    shadow.position.x=phase?.home ? model.homeOffset.x : 0;
    shadow.position.z=phase?.home ? model.homeOffset.z : 0;
    shadow.material.uniforms.fade.value=phase?.opacity ?? 1;
    if (model.casual) model.casual.sample(local);
    body.forEach(({geometry,material},i)=>{
      if(model.casual && i===model.previewIndex) return;
      const detail=model.details?.[i];
      const position=detail?.position ?? geometry.attributes.position;
      clip.sample(i,local,position.array);
      position.needsUpdate=true;
      if (detail) detail.update(hdModels,local/clip.hz);
      else if (!material.map) geometry.computeVertexNormals();
    });
    for (const {socket,weapon,glow} of model.attachments) {
      socket.apply(weapon,local);
      glow?.sample(local,phase?.inTransit ? 0 : Number(trail.value)*clip.hz);
    }
    const index=keyAt(clip.timeline,time);
    $("frameLabel").textContent=(phase ? phase.label+" " : "帧 ")+(index+1)+" / "+clip.timeline.length;
    $("clockLabel").textContent=(time/clip.hz).toFixed(2)+" / "+(clip.duration/clip.hz).toFixed(2)+" 秒";
    seek.value=time;
    seek.style.setProperty("--pct",100*time/seek.max+"%");
    render();
  }
  function setPlaying(on) {
    playing=on;
    control("motionPlay",on?"pause":"play",on?"暂停动作":"播放动作");
    sync();
  }
  function animate(now) {
    frame=0;
    if (!viewport.clientWidth || suspended) return;
    resolution.frame(now);
    const elapsed=previousTime===null ? 0 : (now-previousTime)/1000;
    previousTime=now;
    if (controls.autoRotate) {
      rotating=true;
      controls.update(elapsed);
      rotating=false;
      if (!playing || !model) render();
    }
    if (playing && model) {
      const {duration,hz,timeline}=model.clip;
      const next=tick+elapsed*hz*Number(speed.value);
      if (next>=duration && loop.getAttribute("aria-pressed")==="false") {
        display(timeline.at(-1));
        setPlaying(false);
        return;
      }
      display(next%duration);
    }
    if (playing || controls.autoRotate) frame=requestAnimationFrame(animate);
  }
  function sync() {
    cancelAnimationFrame(frame);
    frame=0;
    previousTime=null;
    if (playing || controls.autoRotate) frame=requestAnimationFrame(animate);
  }
  function step(direction) {
    if (!model) return;
    setPlaying(false);
    const keys=model.clip.timeline;
    const pos=keyAt(keys,tick);
    const target=direction>0 ? pos+1 : (keys[pos]<tick ? pos : pos-1);
    display(keys[(target+keys.length)%keys.length]);
  }
  $("prevFrame").onclick=()=>step(-1);
  $("nextFrame").onclick=()=>step(1);
  $("motionPlay").onclick=()=>{
    if (!model) return;
    if (!playing && tick>=model.clip.timeline.at(-1)) display(0);
    setPlaying(!playing);
  };
  loop.onclick=()=>loop.setAttribute("aria-pressed",String(loop.getAttribute("aria-pressed")!=="true"));
  // Home at the first tick (or End at the last) emits no input event.
  // Stop the clock even when the browser has no slider change to report.
  seek.onkeydown=e=>{
    if (model?.clip && (e.key==="Home" || e.key==="End")) setPlaying(false);
  };
  seek.oninput=()=>{
    if (!model) return;
    setPlaying(false);
    display(Number(seek.value));
  };
  // The folded legs lift the seated costume above the original clip bounds.
  function seatedZixuan() {
    return model.casual && model.actor==="107" && model.motion==="c09";
  }
  function fitDistance(aspect) {
    const {size}=model;
    const slope=Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
    if (!model.clip) return size.length()*.54/Math.sin(Math.atan(slope*Math.min(1,aspect)));
    const extent=Math.max(size.y,Math.hypot(size.x,size.z)/aspect);
    return Math.max(1.6,extent*(seatedZixuan()?.72:.61)/slope);
  }
  function placeFloor() {
    // Fitted footwear and the low Longkui poses rest at MV3 zero.
    // Raw bounds include below-floor toes during take-off or long sleeves.
    const grounded=model.casual && (["104","107"].includes(model.actor) || ["c09","z17","z18"].includes(model.motion));
    grid.position.y=(grounded?model.group.position.y:-model.size.y/2)-.002;
    shadow.position.y=grid.position.y+.001;
  }
  function reset() {
    if (!model || !viewport.clientWidth) return;
    const {size}=model;
    controls.target.set(0,0,0);
    if (model.attachments?.length) swordView(model,camera,controls.target,tick);
    else {
      if (model.casual && model.motion==="z18") camera.position.set(1,1.1,-.43);
      else if (model.clip) camera.position.set(.26,.12,1);
      else camera.position.set(size.z>size.x ? 1 : .42,.56,size.z>size.x ? .42 : 1);
      camera.position.normalize().multiplyScalar(fitDistance(camera.aspect));
    }
    controls.update();
    render();
  }
  function resize() {
    const w=viewport.clientWidth,h=viewport.clientHeight;
    if (w && h) {
      resolution.resize(w,h);
      // Keep the user's zoom relative to the same fit used by reset. A tall
      // actor may already be height-limited in portrait. Sword sweeps have
      // their own framing and cannot be bounded by the body alone.
      if (model && camera.aspect!==w/h) {
        const ratio=model.attachments?.length ? Math.min(1,camera.aspect)/Math.min(1,w/h)
          : fitDistance(w/h)/fitDistance(camera.aspect);
        camera.position.sub(controls.target).multiplyScalar(ratio).add(controls.target);
      }
      camera.aspect=w/h;
      camera.updateProjectionMatrix();
      render();
    }
    sync();
  }
  new ResizeObserver(resize).observe(viewport);
  watchRenderer(renderer,resize);
  document.addEventListener("pal3activity",()=>suspended?sync():resize());
  $("resetView").onclick = reset;
  function toggle(id,fn) {
    $(id).onclick = () => {
      const on = $(id).getAttribute("aria-pressed") !== "true";
      $(id).setAttribute("aria-pressed",String(on));
      fn(on);
      render();
    };
  }
  toggle("auto",on=>{controls.autoRotate=on;sync();});
  toggle("grid",on=>{grid.visible=on;});
  function wireframe(on) {
    wire = on;
    if (!model) return;
    for (const mesh of model.group.children) {
      if (mesh.userData.trail) continue;
      mesh.material.wireframe = on;
      mesh.material.needsUpdate = true;
    }
  }
  toggle("wire",wireframe);

  const loader = new THREE.TextureLoader();
  function textureUrl(pack,mat) { return assetURL("texture/"+pack+"/"+mat.id); }
  async function loadTexture(pack,mat,active) {
    if (mat.id===null) return null;
    try {
      const map = await requiredTexture(loader,textureUrl(pack,mat),active);
      map.colorSpace=THREE.SRGBColorSpace;
      // WebP scanlines start at the top. MV3's v=0 samples the bottom.
      map.flipY=true;
      map.wrapS=map.wrapT=THREE.RepeatWrapping;
      map.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
      return map;
    } catch { return null; }
  }
  let equipSerial=0;
  const swordCache=new Map();
  async function equip(target) {
    const request=++equipSerial;
    const code=weapon.value;
    const path=code+(target.teleport ? "?z02=true" : "");
    const removed=[];
    for (const {weapon,glow} of target.attachments) {
      removed.push(weapon);
      if (glow) removed.push(glow.mesh);
    }
    if (removed.length) {
      target.group.remove(...removed);
      release(removed);
    }
    target.attachments=[];
    $("trailRow").hidden=true;
    if (!code || !target.sockets.length) {
      const hint=target.actor==="105" ? "请选 Z17，其他战斗动作见红衣龙葵" : "切换到备战或攻击可见";
      status.textContent=code ? "该动作无手部挂点，"+hint : "当前未装备武器";
      return;
    }
    status.textContent="正在读取武器…";
    try {
      if (!swordCache.has(path)) swordCache.set(path,api("swords/"+path));
      const info=await swordCache.get(path);
      if (request!==equipSerial) return;
      const map=await loadTexture(info.pack,info.map);
      if (request!==equipSerial) { map?.dispose(); return; }
      if (!map) throw Error("武器贴图读取失败");
      for (const {socket} of target.sockets) {
        const mesh=attachSword(target,info,map);
        if (target.teleport) mesh.material.transparent=true;
        mesh.material.wireframe=wire;
        const glow=bladeTrail(info,socket);
        if (glow) target.group.add(glow.mesh);
        target.attachments.push({weapon:mesh,socket,glow});
      }
      $("trailRow").hidden=!target.attachments[0].glow;
      const hand=["105","106"].includes(target.actor) ? "悬浮"
        : target.sockets.length===2 ? "双手" : target.sockets[0].hand;
      status.textContent=info.name+" · "+hand+"挂载 · "+info.mesh.indices.length/3*target.sockets.length+" 面";
      if (paired.has(target.actor)) status.textContent+=" · "+info.kind+" / "+poses[info.attack];
    } catch(e) {
      swordCache.delete(path);
      if (request===equipSerial) status.textContent=e.message;
    }
  }
  trail.onchange=()=>{if (model?.clip) display(tick);};
  weapon.onchange=async()=>{
    const current=model;
    if (!current?.clip) return;
    remember(current.actor,weapon.value);
    const path=folder(selected);
    syncAttack(path);
    if (paired.has(current.actor) && isAttack(actionCode(selected))) {
      const next=weapon.value ? attackItem(path) : selected;
      if (next.id!==selected.id || !!current.teleport!==usesTeleport(next)) {
        pose.value=next.id;
        await load(next);
        return;
      }
    }
    await equip(current);
    if (current===model) {reset();display(tick);}
  };
  function metadata(item,data,maps) {
    $("stats").replaceChildren();
    const hd=!!model.casual || hdModels && model.details;
    const textures=new Map();
    let vertices=0,faces=0;
    // Static POL models use the source counts and have no animated body.
    if(hd) model.body.forEach((mesh,i)=>{
      const {geometry,material}=model.casual && i===model.previewIndex ? model.casual.mesh : mesh;
      vertices+=geometry.attributes.position.count;
      faces+=geometry.index.count/3;
      if(material.userData.party) textures.set(data.groups[i].material,material.uniforms.atlas.value.image);
    });
    for (const [label,value] of [hd?["渲染顶点",vertices]:["原始顶点",data.vertices],["三角面",hd?faces:data.faces],["网格组",data.groups.length],data.nodes ? ["节点",data.nodes] : ["关键帧",data.frames]]) {
      const dt=document.createElement("dt"),dd=document.createElement("dd");
      dt.textContent=label;
      dd.textContent=value.toLocaleString();
      $("stats").append(dt,dd);
    }
    $("maps").replaceChildren();
    data.materials.forEach((mat,i)=>{
      if(model.casual && i===data.groups[model.previewIndex].material) {
        const {style}=model.casual;
        mat={...mat,path:casualNames[model.actor]+"-"+style+".glb / "+previewLabels[style]};
      }
      const map=maps[i],btn=document.createElement("button");
      if (map) {
        const canvas=textures.get(i);
        const preview=canvas?.dataset?.layer || canvas;
        const img=preview?new Image():map.image;
        const desc=document.createElement("span");
        if(canvas && preview===canvas){
          const thumb=document.createElement("canvas");
          thumb.width=thumb.height=120;
          thumb.getContext("2d").drawImage(canvas,0,0,120,120);
          img.src=thumb.toDataURL();
          desc.textContent=canvas.width+" × "+canvas.height+" px";
        }else if(preview){
          desc.textContent="正在解码…";
          img.onload=()=>{desc.textContent=img.naturalWidth+" × "+img.naturalHeight+" px";};
          img.onerror=()=>{desc.textContent="无法解码该贴图";};
          img.src=preview;
        }else desc.textContent=img.width+" × "+img.height+" px";
        btn.append(img,file(mat),desc);
        btn.title=mat.path;
        btn.onclick=()=>showTexture(item.pack,mat,preview);
      } else {
        btn.textContent=(mat.name || "无贴图")+(mat.whiteDiffuse ? " · 白色底图替代" : " · 法线预览");
        btn.disabled=true;
      }
      $("maps").append(btn);
    });
  }
  function usesTeleport(item) {
    return key(folder(item))==="106" && actionCode(item)==="z02" && !!choices["106"];
  }
  async function load(item,pol=false) {
    const token = ++serial;
    // Keep the selected outfit and any pending download across actions.
    if(preview && (pol || folder(item).toUpperCase()!=="ROLE/"+preview.role)) closePreview();
    for(const style of Object.keys(previewLabels)) models.querySelector('option[value="'+style+'"]')?.remove();
    models.value=hdModels?"hd":"original";
    refreshReads();
    quality.hidden=true;
    if (!pol) {
      selected=item;
      const path=folder(item), id=key(path), code=actionCode(item);
      // An explicit file choice takes priority. Restore the last weapon for
      // that attack, leaving a deliberate unarmed selection untouched.
      if (paired.has(id) && isAttack(code) && choices[id] && byKey.get(choices[id]).attack!==code) {
        const fallback=catalog.swords.find(s=>s.actors.includes(id) && s.attack===code);
        remember(id,remembered.get(id+code) || fallback.key);
      }
      syncAttack(path);
      listWeapons(id);
    }
    ++equipSerial;
    $("trailRow").hidden=true;
    $("polInfo").textContent="";
    weapon.disabled=true;
    status.textContent="";
    setPlaying(false);
    for (const b of $("actions").children) b.setAttribute("aria-pressed",String(b.value===String(item.id)));
    const transport=[$("prevFrame"),$("nextFrame"),$("motionPlay"),seek];
    transport.forEach(el=>el.disabled=true);
    $("frameLabel").textContent="加载中";
    $("clockLabel").textContent="";
    message.textContent="正在读取模型…";
    $("stats").replaceChildren();
    $("maps").replaceChildren();
    $("actorCode").textContent=pol ? item.archive+" / "+item.path : folder(item)+"  /  "+file(item);
    if(item===redJump) $("actorCode").textContent+=" · 借用蓝葵动作";
    $("actorName").textContent=pol ? file(item).slice(0,-4) : actor(folder(item));
    $("actorName").classList.toggle("long", $("actorName").textContent.length>5);
    const hint=catalog.hints[key(folder(item))];
    $("actorHint").textContent=hint ? "场景脚本关联："+hint+"。同一模型可供多人使用。" : "";
    try {
      const raw=await api((pol ? "pol/" : "model/")+item.pack+"/"+item.id+(pol ? "" : "?animation=true"),()=>token===serial);
      if (token!==serial) return;
      let data=raw;
      if(item===redJump) {
        // Always borrow the neutral red atlas, even after B.TGA or a prop.
        const idle=red.find(i=>actionCode(i)==="c01");
        const base=await api("model/"+idle.pack+"/"+idle.id+"?animation=true",()=>token===serial);
        if(token!==serial) return;
        data={...raw,materials:base.materials};
      }
      const maps=[];
      for (let i=0;i<data.materials.length && token===serial;i+=8) {
        maps.push(...await Promise.all(data.materials.slice(i,i+8).map(m=>loadTexture(item.pack,m,()=>token===serial))));
        if (pol && token===serial) message.textContent="正在读取贴图 · "+maps.length+" / "+data.materials.length;
      }
      if (token!==serial) {
        maps.forEach(map=>map?.dispose());
        return;
      }
      const pending=pol ? staticModel(data,maps) : makeGroup(data,maps);
      pending.attachments=[];
      // ROLE/215 has an all-zero alpha channel despite valid RGB artwork.
      if (!pol && folder(item).toUpperCase()==="ROLE/215") {
        for (const mesh of pending.body) mesh.material.alphaTest=0;
      }
      if (pol) {
        const loaded=maps.filter(Boolean).length;
        const white=data.materials.filter(m=>m.whiteDiffuse).length;
        const missing=maps.length-loaded-white;
        $("polInfo").textContent=data.format+" v"+data.version+" · "+loaded+" 张贴图"
          +(white ? " · "+white+" 项使用白色底图" : "")
          +(missing ? " · "+missing+" 项使用法线预览" : "");
      } else if (defaults[key(folder(item))]) {
        pending.actor=key(folder(item));
        const wardrobe=new Map();
        const idle=actionCode(item)==="c01" && pending.body.length===1 ? ()=>{
          if(token!==serial || model?.casual) return;
          if(model!==pending || !hdModels) return;
          display(tick);
          model.refreshInfo();
          render();
        } : null;
        const details=pending.body.map((mesh,i)=>outfit(mesh,pending.clip,i,pending.actor,
          data.materials[data.groups[i].material]?.name,wardrobe,{idle}));
        if (details.some(Boolean)) pending.details=details;
        pending.motion=actionCode(item);
        // Keep the original clock for Z02, and animate props independently
        // of the replacement body (not necessarily group 0 in Z5022–24).
        pending.previewIndex=casualBodyIndex(pending.actor,pending.clip,pending.motion,data.groups);
        if (details[pending.previewIndex]) {
          const previews=outfitStyles[pending.actor];
          pending.previews=Object.fromEntries(previews.map(style=>
            [style,casualPreviewURL(pending.actor,style)]));
          pending.outfitClip=pending.clip;
          if(previews.includes("swim")) {
            // The moving head uses the original UV seams and triangle order.
            pending.outfitClip={...pending.clip,sourceIndex:pending.previewIndex,
              sourceGroup:data.groups[pending.previewIndex]};
          }
        }
        if (usesTeleport(item)) {
          prepareTeleport(pending);
          for (const mesh of pending.body) mesh.material.transparent=true;
        }
        pending.sockets=[];
        for (const [tag,hand] of [["tag_weapon1","右手"],["tag_weapon2","左手"]]) {
          if (!data.sockets[tag]) continue;
          const grip=["104","107"].includes(pending.actor) ?
            (p,t)=>pending.casual?.grip(p,t,tag==="tag_weapon1"?0:1) : null;
          const socket=socketMotion(data.sockets[tag],grip);
          pending.sockets.push({hand,socket});
        }
        await equip(pending);
        if (token!==serial) { release(pending.group.children); return; }
        weapon.disabled=false;
      }
      if (model) {
        scene.remove(model.group);
        model.casual?.mesh.removeFromParent();
        model.details?.forEach(detail=>detail?.dispose());
        release(model.group.children);
        model=null;
      }
      shadow.visible=false;
      render();
      model=pending;
      for(const [style,url] of Object.entries(model.previews??{}))
        if(url) models.add(new Option(previewLabels[style],style));
      message.textContent="";
      attachPreview();
      wireframe(wire);
      scene.add(model.group);
      placeFloor();
      shadow.scale.set(Math.max(.9,model.size.x*1.6),Math.max(.62,model.size.z*1.4),1);
      shadow.visible=!pol;
      if (!pol) {
        const keys=model.clip.timeline;
        seek.max=keys.at(-1) || 1;
        transport.forEach(el=>el.disabled=keys.length<2);
        display(0);
        setPlaying(keys.length>1);
      }
      quality.hidden=!model.details;
      const {vertices,faces,nodes,frames,materials}=data;
      const info={vertices,faces,nodes,frames,materials,groups:data.groups.map(({material})=>({material}))};
      model.refreshInfo=()=>metadata(item,info,maps);
      model.refreshInfo();
      resize();
      reset();
    } catch(e) {
      if (token===serial) {
        message.textContent="无法显示模型 · "+e.message;
        $("frameLabel").textContent="加载失败";
      }
    }
  }
  let battleMode=false, browser, polMode=false;
  function select(path,preferred) {
    if(preferred===redJump && !preview?.mesh) preferred=null;
    if (search.value) {
      search.value="";
      listActors();
    }
    actorList.value=path;
    const items=folders.get(path);
    pose.replaceChildren();
    $("actions").replaceChildren();
    for (const code of ["105","106"].includes(key(path)) ? [...shortcuts,"z17"] : shortcuts) {
      const entry=items.find(i=>file(i).toLowerCase()===code+".mv3");
      if (!entry) continue;
      const button=document.createElement("button");
      button.value=entry.id;
      button.textContent=poses[code];
      button.title=file(entry);
      if (code==="z01" && paired.has(key(path))) button.dataset.attack="";
      button.onclick=()=>{
        const next=button.hasAttribute("data-attack") ? attackItem(path) : entry;
        pose.value=next.id;
        load(next);
      };
      $("actions").append(button);
    }
    for (const item of items) {
      const name=file(item), code=actionCode(item);
      const kind=paired.has(key(path)) && isAttack(code)
        ? catalog.swords.find(s=>s.actors.includes(key(path)) && s.attack===code)?.kind : "";
      const label=kind ? poses[code]+" · "+kind : poses[code];
      pose.add(new Option(label ? label+" · "+name : name,item.id));
    }
    const combat=key(path)==="105" ? "z17.mv3" : "z04.mv3";
    const armed=battleMode && defaults[key(path)] && items.find(i=>file(i).toLowerCase()===combat);
    const item=preferred || armed || items.find(i=>/^c01\.mv3$/i.test(file(i)))
      || items.find(i=>/^z0?1\.mv3$/i.test(file(i))) || items[0];
    pose.value=item.id;
    load(item);
  }
  actorList.onchange=()=>select(actorList.value);
  pose.onchange=()=>load(pose.selectedOptions[0]===jumpOption ? redJump :
    folders.get(folder(selected)).find(i=>i.id===Number(pose.value)));
  return {async show(item,battle,pol) {
    $("actorPanel").hidden=pol;
    document.querySelector(".transport").hidden=pol;
    $("polPanel").hidden=!pol;
    $("actorsMode").setAttribute("aria-pressed",String(!pol));
    $("polMode").setAttribute("aria-pressed",String(pol));
    $("inspector").scrollTop=0;
    resize();
    const changed=polMode!==pol;
    polMode=pol;
    if (pol) {
      closePreview();
      quality.hidden=true;
      if (!changed && !item && model && !model.clip) return;
      setPlaying(false);
      const token=++serial;
      ++equipSerial;
      $("polSearch").disabled=true;
      $("maps").replaceChildren();
      $("stats").replaceChildren();
      message.textContent="正在读取 POL 目录…";
      try {
        if (!browser) {
          const items=await api("pol");
          if (serial!==token) return;
          if (!items.length) throw Error("未找到 POL 模型");
          browser=polBrowser(items,i=>load(i,true));
        }
        $("polSearch").disabled=false;
        browser(item);
      } catch(e) {
        if (serial===token) message.textContent=e.message;
      }
      return;
    }
    if (battle) {
      battleMode=true;
      choices["101"]="JT13";
      select(initial);
    } else if (item) select(folder(item),item);
    else if (!selected) select(initial);
    else if (changed) select(folder(selected),selected);
    else render();
  }};
}
