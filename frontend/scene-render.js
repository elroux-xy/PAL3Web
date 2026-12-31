import {fieldLens} from "./field-depth.js";
import {fieldSurfaces,surfaceShader} from "./field-surfaces.js";
import {requiredTexture} from "./network.js";
import {textureLease,poseBudget,smallDevice} from "./scene-budget.js";
import {sceneRules} from "./scene-packs.js";
import {snowScene,snowShader} from "./scene-snow.js";
import {sceneWildlife} from "./scene-wildlife.js";
import {sceneWoods,starSight} from "./scene-woods.js";
import {cameraPlant} from "./plant-cards.js";
import {scenePlants} from "./field-plants.js";
import {plantBend} from "./plant-motion.js";
import {sceneDetails} from "./scene-details.js";
import {sceneWater} from "./scene-water.js";
import {scenery} from "./scenery.js";
import {scenePath} from "./scene-stream.js";
import {assetURL} from "./resources.js";
import * as THREE from "three";
import {skyFaces} from "./skybox.js";
import {outfit} from "./hd-models.js";
import {casualBodyIndex,fieldCasual} from "./casual-outfit.js";
import {hdModels} from "./model-quality.js";
import {roleNames} from "./resource-profile.js";
import {actorLight} from "./actor-light.js";
import {actorMotion,contactProp,cvdMotion,patrol} from "./scene-motion.js";
import {fieldLight,fillShader} from "./field-light.js";
import {atmosphere} from "./field-atmosphere.js";
import {sceneEffects} from "./scene-effects.js";
import {unpack} from "./pol.js";

// GameBox's fixed-function modulation operates on texture bytes, before any
// conversion to linear color. Both samplers use raw, top-origin WebP channels.
function surface(map, atlas, enabled, blend, cutaway, brightness, part) {
  if (!map) return new THREE.MeshNormalMaterial({side:THREE.DoubleSide});
  return new THREE.ShaderMaterial({
    side:part.frontOnly ? THREE.FrontSide : THREE.DoubleSide,
    uniforms:{base:{value:map}, light:{value:atlas}, enabled, cutout:{value:blend!==0},cutaway,brightness:{value:brightness}},
    transparent:!!part.vertexAlpha,depthWrite:!part.vertexAlpha,
    defines:{...(part.color && {TINT:1}),...(part.vertexAlpha && {SOFT_ALPHA:1}),...(atlas && {BAKED:1}),...(cutaway && {FIELD:1})},
    vertexShader:`
      #ifdef PAL_WATER
        varying vec3 waterPoint;
      #endif
      #ifdef PAL_HERB
        ${plantBend}
        attribute vec4 plantRoot;
      #endif
      #ifdef PAL_WOOD
        uniform float woodClock;
        attribute vec2 woodMotion;
        varying float woodTint;
      #endif
      attribute vec2 uvLight;
      #ifdef TINT
        attribute vec4 tint;
        varying vec4 vertexTint;
      #endif
      varying vec2 diffuseUV, lightUV;
      #if defined(FIELD) || defined(PAL_FILL) || defined(PAL_SNOW) || defined(PAL_STAR) || defined(PAL_SURFACE)
        varying vec3 worldPoint;
      #endif
      void main(){
        vec4 local=vec4(position,1.);
        #ifdef PAL_WOOD
          float breeze=sin(dot(position.xz,vec2(.007,.004))-woodClock*1.41);
          float ripple=sin(dot(position,vec3(.041,.028,.013))-woodClock*2.24);
          local.xz+=woodMotion.x*vec2(2.9*breeze+.75*ripple,1.28*breeze-.71*ripple);
          local.y+=woodMotion.x*.68*ripple;
          woodTint=woodMotion.y;
        #endif
        #ifdef PAL_HERB
          if(plantRoot.w>0.) {
            float weight=fract(plantRoot.w)>0. ? .28 : 1.;
            local.xyz+=plantOffset(plantRoot.xyz,floor(plantRoot.w)-2.,weight);
          }
        #endif
        #ifdef USE_INSTANCING
          local=instanceMatrix*local;
        #endif
        #ifdef TINT
          vertexTint=tint;
        #endif
        #ifdef PAL_WATER
          waterPoint=(modelMatrix*vec4(position,1.)).xyz;
        #endif
        diffuseUV=uv;
        lightUV=uvLight;
        #if defined(FIELD) || defined(PAL_FILL) || defined(PAL_SNOW) || defined(PAL_STAR) || defined(PAL_SURFACE)
          worldPoint=(modelMatrix*local).xyz;
        #endif
        gl_Position=projectionMatrix*modelViewMatrix*local;
      }`,
    fragmentShader:`
      uniform sampler2D base, light;
      #ifdef PAL_SNOW
        ${snowShader}
      #endif
      #ifdef PAL_POND
        uniform float pondPhase,pondAmount;
      #endif
      #ifdef PAL_WOOD
        varying float woodTint;
      #endif
      #ifdef PAL_STAR
        ${starSight}
      #endif
      uniform bool enabled, cutout;
      #ifdef PAL_SURFACE
        ${surfaceShader}
      #endif
      uniform float brightness;
      #ifdef TINT
        varying vec4 vertexTint;
      #endif
      varying vec2 diffuseUV, lightUV;
      #ifdef FIELD
        uniform vec4 cutaway;
      #endif
      #if defined(FIELD) || defined(PAL_FILL) || defined(PAL_SNOW) || defined(PAL_STAR) || defined(PAL_SURFACE)
        varying vec3 worldPoint;
      #endif
      #ifdef PAL_FILL
        ${fillShader}
      #endif
      void main(){
        #ifdef FIELD
          // Only fade raised scenery on the camera side of the hero.
          // Measure the opening perpendicular to the sightline, in world units.
          float slope=abs(normalize(cross(dFdx(worldPoint),dFdy(worldPoint))).y);
          // Story uses its native near plane. Exploration keeps near=1:
          // narrow the opening towards the lens instead of clipping the
          // entire foreground. Keep supporting floors and the far side.
          bool orbit=cutaway.w>1.5;
          vec3 delta=worldPoint-cutaway.xyz;
          // At a closed door the lower panel can project behind the
          // chest plane while still being in front of the player's legs.
          bool upright=slope<.48;
          float minY=orbit?(upright?-49.:-42.):6.;
          if (cutaway.w>0. && delta.y>minY) {
            vec3 view=cameraPosition-cutaway.xyz;
            float distanceToEye=max(length(view),.01);
            vec3 axis=view/distanceToEye;
            float along=dot(delta,axis);
            float forward=dot(delta.xz,axis.xz);
            bool between=upright ? forward>0. : along>1.;
            bool front=orbit ? view.y>0. && between && along<distanceToEye : forward>8.;
            if (front && (slope<.93 || delta.y>(orbit?36.:75.))) {
              float radius=length(cross(delta,axis));
              float width=orbit?max(.08,1.-along/distanceToEye):1.;
              float coverage=smoothstep(orbit?46.:38.,100.,radius/width);
              float threshold=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
              if (coverage<threshold) discard;
            }
          }
        #endif
        #ifdef PAL_POND
          vec2 ripple=vec2(sin(pondPhase+diffuseUV.y*17.),cos(pondPhase*.8+diffuseUV.x*19.));
          vec4 tex=texture2D(base,diffuseUV+ripple*pondAmount);
        #else
          vec4 tex=texture2D(base,diffuseUV);
        #endif
        if(cutout && tex.a<.45) discard;
        #ifdef PAL_SURFACE
          tex.rgb=detail(tex,diffuseUV,worldPoint);
        #endif
        #ifdef PAL_WOOD
          tex.rgb*=woodTint;
        #endif
        #ifdef PAL_STAR
          if(inSight(worldPoint)) discard;
        #endif
        #ifdef TINT
          tex*=vertexTint;
        #endif
        #ifdef PAL_SNOW
          tex.rgb=powder(tex.rgb,worldPoint);
        #endif
        #ifdef BAKED
          if(enabled) tex.rgb*=2.0*texture2D(light,lightUV).rgb;
        #endif
        #ifdef PAL_WATER
          if(waterMode>.5) tex.rgb=shadeWater(tex.rgb,diffuseUV);
        #endif
        #ifdef PAL_FILL
          if(fillCount>0) tex.rgb+=localFill(worldPoint)*max(vec3(0.),1.-tex.rgb);
        #endif
        gl_FragColor=vec4(tex.rgb*brightness,1.);
        #ifdef SOFT_ALPHA
          gl_FragColor.a=tex.a;
        #endif
      }`
  });
}

export function build(groups, maps, atlas, enabled, cutaway, brightness=1) {
  const root=new THREE.Group();
  for (const part of groups) {
    const geometry=new THREE.BufferGeometry();
    for (const [name,field,n] of [["position","xyz",3],["uv","uv",2],["uvLight","uvLight",2]]) {
      if (part[field]) geometry.setAttribute(name,new THREE.BufferAttribute(unpack(part[field],Float32Array),n));
    }
    if(part.color) geometry.setAttribute("tint",new THREE.BufferAttribute(unpack(part.color,Uint8Array),4,true));
    geometry.setIndex(new THREE.BufferAttribute(unpack(part.indices,Uint32Array),1));
    const map=maps[part.material];
    if (!map) geometry.computeVertexNormals();
    const mesh=new THREE.Mesh(geometry,surface(map,atlas,enabled,part.blend,cutaway,brightness,part));
    root.add(mesh);
  }
  return root;
}

// M09/2 has one wall triangle lying flat across the stone bridge at Y=94.35.
// Match the surface and all three corners, not a batch or triangle number.
function fixCanalBridge(main,groups,filenames) {
  const corners=[[-369,681],[419,592],[510,592]];
  groups.forEach(({material},i)=>{
    if (!filenames[material]?.toLowerCase().endsWith("/m09_2-11.dds")) return;
    const geometry=main.children[i].geometry,vertices=geometry.attributes.position;
    const indices=geometry.index.array;
    for (let j=0;j<indices.length;j+=3) {
      if (!corners.every(([x,z],k)=>{
        const v=indices[j+k];
        return Math.round(vertices.getX(v))===x && Math.round(vertices.getZ(v))===z &&
          Math.abs(vertices.getY(v)-94.35)<.01;
      })) continue;
      geometry.setIndex(new THREE.BufferAttribute(indices.filter((_,n)=>n<j || n>=j+3),1));
      break;
    }
  });
}

// A road or water plane can span the view with only a few triangles. Rank
// by surface area, with a smaller weight for the detail of building meshes.
function terrainOrder(main,groups,total,rank) {
  const scores=new Map(),triangle=new THREE.Triangle();
  groups.forEach(({material},i)=>{
    if (!(material>=0 && material<total)) return;
    let score=0;
    if (rank) {
      const {attributes,index}=main.children[i].geometry;
      const ids=index.array;
      for (let j=0;j<ids.length;j+=3) {
        triangle.setFromAttributeAndIndices(attributes.position,ids[j],ids[j+1],ids[j+2]);
        score+=triangle.getArea();
      }
      score*=Math.sqrt(ids.length);
    }
    scores.set(material,(scores.get(material)??0)+score);
  });
  return new Set([...scores.keys()].sort((a,b)=>scores.get(b)-scores.get(a)));
}

// Set on every draw so changing modes, following an item or switching
// heroes cannot leave the previous focus punched into the scenery.
export function exploreFocus(world,root) {
  if(!world.cutaway) return;
  const point=world.cutaway.value;
  if(!root?.visible) point.w=0;
  else point.set(root.position.x,root.position.y+48,root.position.z,2);
}

// Draw the actual baked terrain while the remaining props, actors and effects load.
// Keep this camera independent of the live explorer and scripted cameras.
export function landscapePreview(renderer,scene,bounds,info) {
  const canvas=renderer.domElement;
  const camera=new THREE.PerspectiveCamera(61,canvas.width/canvas.height,1,60000);
  const center=bounds.getCenter(new THREE.Vector3()),size=bounds.getSize(new THREE.Vector3());
  if (info.city==="Q01" && ["B","BA"].includes(info.code)) {
    camera.position.set(800,470,845);
    camera.lookAt(45,120,280);
  } else {
    const span=Math.max(size.x,size.z,1);
    camera.position.copy(center).addScaledVector(new THREE.Vector3(.21,.34,.43),span);
    camera.lookAt(center);
  }
  renderer.render(scene,camera);
}

// NPCs share the scene sampler's geometry. Only dress a visible party body,
// never a prop, the shared pose, or a stand-in hidden by a scripted actor.
function partyPose(root,meshes,motion,files,key,groups) {
  const actor={root,shade:new THREE.Color()};
  const {clip}=motion;
  const [,role,code]=/^role\/(\d+)\/(\w+)\.mv3$/.exec(key)??[];
  const casual=role===root.userData.role?fieldCasual(role,actor.shade):null;
  const bodyIndex=casual?casualBodyIndex(role,clip,code,groups):-1;
  const parts=meshes.map((mesh,index)=>{
    const {geometry,material,name,frustumCulled}=mesh,source=geometry.attributes.position;
    // SCN keeps face indices and top-origin UVs on the shared render mesh,
    // separate from its MV3 track. Restore native UVs on a private copy.
    const group=index===bodyIndex && casual.style==="swim" && code!=="c01" ?
      {...groups[index],indices:geometry.index.array,uv:geometry.attributes.uv.array.map((v,i)=>i%2?1-v:v)} : null;
    let body,detail,version=-1;
    function prepare() {
      const map=material.uniforms?.base.value;
      if (!map) return;
      // The scene packer converts MV3 into world units and top-origin UVs.
      // The costume adapter expects native vertex units and bottom-origin UVs.
      const input=geometry.clone(),uv=input.attributes.uv;
      for (let j=0;j<uv.count;j++) uv.setY(j,1-uv.getY(j));
      const texture=map.clone();
      texture.flipY=true;
      texture.colorSpace=THREE.SRGBColorSpace;
      const base=new THREE.MeshBasicMaterial({map:texture});
      base.color=actor.shade;
      body=new THREE.Mesh(input,base);
      detail=outfit(body,clip,index,root.userData.role,files[index],new Map());
    }
    function restore() {
      mesh.geometry=geometry;
      mesh.material=material;
      mesh.name=name;
      mesh.frustumCulled=frustumCulled;
      mesh.scale.setScalar(1);
    }
    function update() {
      if (!mesh.visible || mesh.parent!==root) return;
      if (!hdModels) {
        if (mesh.geometry!==geometry) restore();
        return;
      }
      if(index===bodyIndex && casual.apply(mesh,clip,code,motion.tick,group,index)) {
        mesh.scale.setScalar(1/63.5);
        mesh.frustumCulled=false;
        return;
      }
      if (!body) prepare();
      if (!detail) return;
      if (version!==source.version) {
        const values=detail.position.array;
        for (let i=0;i<values.length;i++) values[i]=source.array[i]*63.5;
        detail.update(true);
        version=source.version;
      }
      if (mesh.geometry!==body.geometry) {
        mesh.geometry=body.geometry;
        mesh.material=body.material;
        mesh.name=body.name;
        mesh.scale.setScalar(1/63.5);
      }
    }
    function dispose() {
      restore();
      if (!body) return;
      detail?.dispose();
      body.geometry.dispose();
      body.material.map.dispose();
      body.material.dispose();
    }
    return {update,dispose};
  });
  return {
    update(shade) {
      if (!root.visible || meshes[0]?.parent!==root) return;
      if (hdModels) shade(actor);
      for (const part of parts) part.update();
    },
    dispose(){casual?.dispose();for (const part of parts) part.dispose();}
  };
}

export async function loadWorld(api, info, active, progress, preview, prepare) {
  const loader=new THREE.TextureLoader();
  const maps=[],poses=new Map(),partyPoses=[];
  const scene=new THREE.Scene(), people=new THREE.Group(), enabled={value:true};
  const lease=textureLease();
  const lens=fieldLens();
  let atlas,placeholder,waterFX,details,ambient,rituals,snow,plants,woods,wildlife,surfaces,disposed=false;
  function dispose() {
    if(disposed) return;
    disposed=true;
    lens.dispose();
    surfaces?.dispose();
    wildlife?.dispose();
    woods?.dispose();
    plants?.dispose();
    details?.dispose();
    snow?.dispose();
    rituals?.dispose();
    ambient?.dispose();
    waterFX?.release();
    for (const pose of partyPoses) pose.dispose();
    lease.release();
    placeholder?.dispose();
    scene.background?.dispose?.();
    const geometries=new Set(), materials=new Set();
    const collect=o=>{if (o.isMesh) {geometries.add(o.geometry);materials.add(o.material);}};
    scene.traverse(collect);
    for (const pose of poses.values()) pose.traverse(collect);
    for (const resource of [...geometries,...materials]) resource.dispose();
  }
  try {
    progress("正在加载场景和光照…",.12);
    const [model,light]=await Promise.allSettled([
      api(scenePath(info),active),lease.acquire(assetURL(scenePath(info,true)),async()=>{
        const light=await requiredTexture(loader,assetURL(scenePath(info,true)),active);
        light.flipY=false;
        light.generateMipmaps=false;
        light.minFilter=THREE.LinearFilter;
        return light;
      })
    ]);
    atlas=light.value;
    if (!active()) {dispose();return;}
    if (model.status==="rejected") throw model.reason;
    if (light.status==="rejected") throw light.reason;
    let data=model.value;
    const baseLight=actorLight(info,data.actorLights,enabled);
    const lights=fieldLight(info,data.actorLights,enabled);
    function shadeActor(actor) {baseLight(actor);lights.illuminate(actor);}
    // Indoor doorways open onto the clear colour behind the baked jambs.
    if (info.indoor && !info.sky) scene.background=new THREE.Color(0x000000);
    if (!info.sky && info.city==="Q14" && info.code==="Q14") scene.background=new THREE.Color(0x171329);
    // Keep the lazy NPC and broken-chest inputs without retaining the full
    // encoded terrain, NAV, CVD or material payload in the frame callbacks.
    const {water:frames,waterInterval=50}=data;
    const lazyModels=new Map(),lazyMotions=new Map();
    const filenames=data.materials.map(m=>m.path);
    const cutaway=info.explorer || info.journey && !info.indoor ? {value:new THREE.Vector4(0,0,0,0)} : null;
    let failed=0,done=0;
    const total=data.materials.length;
    // Keep the original material slots for water, CVD tracks and cloned objects.
    // Unloaded opaque parts show the original lighting on a neutral surface.
    placeholder=new THREE.DataTexture(new Uint8Array([128,128,128,255]),1,1);
    placeholder.needsUpdate=true;
    // Both shells of Q08's ice coffin use the same DXT3 map. All its
    // alphas are below the POL depth-writing threshold (245/255).
    const terrain=info.city==="Q08" && info.code==="QN10" ? data.groups.map(part=>
      part.blend===1 && filenames[part.material]==="qn10/q08qn10-05.dds" ?
        {...part,blend:0,vertexAlpha:true}:part) : data.groups;
    const main=build(terrain,Array(total).fill(placeholder),atlas,enabled,cutaway);
    if (info.city==="M09" && info.code==="2") fixCanalBridge(main,data.groups,filenames);
    scene.add(main,people);
    const bounds=new THREE.Box3().setFromObject(main);
    const primary=terrainOrder(main,data.groups,total,preview && total>24);
    const order=[...primary,...data.materials.map((_,i)=>i).filter(i=>!primary.has(i))];
    async function texture(i) {
      const m=data.materials[i];
      try {
        const url=m.whiteDiffuse?"white":assetURL("texture/"+m.pack+"/"+m.id);
        maps[i]=await lease.acquire(url,async()=>{
          const tex=m.whiteDiffuse
            ? new THREE.DataTexture(new Uint8Array([255,255,255,255]),1,1)
            : await requiredTexture(loader,url,active);
          if(m.whiteDiffuse) tex.needsUpdate=true;
          tex.flipY=m.path.startsWith("object/") && m.path.endsWith(".tga");
          tex.wrapS=tex.wrapT=THREE.RepeatWrapping;
          tex.anisotropy=smallDevice?2:4;
          return tex;
        });
      } catch { failed++; maps[i]=null; }
      done++;
      if (active() && (done%8===0 || done===total))
        progress("正在加载材质 · "+done+" / "+total,.2+.74*done/total);
    }
    async function sky() {
      if (!data.skybox) return;
      const {pack,faces}=data.skybox;
      try {
        scene.background=await new THREE.CubeTextureLoader().loadAsync(faces.map(id=>assetURL("texture/"+pack+"/"+id)));
        scene.background.images=skyFaces(scene.background.images,info.sky);
        scene.background.colorSpace=THREE.SRGBColorSpace;
      } catch { failed++; }
    }
    function showTerrain() {
      data.groups.forEach((part,i)=>{
        const mesh=main.children[i],base=mesh.material.uniforms?.base;
        if (base?.value!==placeholder) return;
        const tex=maps[part.material];
        mesh.visible=!!tex || !part.blend;
        if (tex) base.value=tex;
        if (tex===null) {
          mesh.visible=true;
          mesh.geometry.computeVertexNormals();
          mesh.material.dispose();
          mesh.material=new THREE.MeshNormalMaterial({side:THREE.DoubleSide});
        }
      });
      if (preview && done<total) preview(scene,bounds,info);
    }
    let cursor=0;
    async function batch(end) {
      async function worker() {
        while (active() && cursor<end) await texture(order[cursor++]);
      }
      await Promise.all(Array.from({length:Math.min(smallDevice?4:8,end-cursor)},worker));
    }
    const first=preview && total>24 ? Math.min(primary.size,24) : total;
    await Promise.all([sky(),batch(first)]);
    if (!active()) {dispose();return;}
    showTerrain();
    if (cursor<primary.size) {
      await batch(primary.size);
      if (!active()) {dispose();return;}
      showTerrain();
    }
    placeholder?.dispose();
    placeholder=null;
    await batch(total);
    if (!active()) {dispose();return;}
    const layers=data.layers.map(l=>({...l,heights:unpack(l.heights,Float32Array)}));
    // BN06 and BN06A share a NAV with the three cushion humps 36 units
    // beyond the POL seats (Z 52 vs 16). Move just their raised samples.
    if (info.city==="Q01" && ["BN06","BN06A"].includes(info.code)) {
      const {heights,w}=layers[0];
      for (let row=13;row<=15;row++) for (let col=12;col<=20;col++) {
        const from=row*w+col,to=from-3*w;
        if (heights[from]>0 && heights[from]<3 && heights[to]>-1 && heights[to]<0)
          [heights[from],heights[to]]=[heights[to],heights[from]];
      }
    }
    // Dadukou has continuous steep ramps. Use PAL3 SceneBase's 2.2 Unity
    // units (20 GameBox units each) on this map, keeping blocked cells intact.
    if (info.city==="M03" && info.code==="1") for (const layer of layers) layer.step=44;
    // M09's drained canal meets the lower bank at a 40.00 / 34.08 unit
    // step. The water mechanism still blocks every submerged soil cell.
    if (info.city==="M09" && ["1","2"].includes(info.code)) layers[0].step=info.code==="1"?41:35;
    // The floating steps on M11/1 have adjacent NAV rises up to 36 units.
    if (info.city==="M11" && info.code==="1") for (const layer of layers) layer.step=37;
    // M15/3's central stair rises 32 units in one NAV cell on both sides.
    if (info.city==="M15" && info.code==="3") layers[0].step=33;
    // M16's open petals and lotus sit above the adjacent NAV branches.
    if (info.city==="M16" && ["1","2","4"].includes(info.code)) layers[0].step=40;
    // M19 NAV has raised stone landings at the handles and pedals.
    // Adjacent walkable samples differ by up to 45.9, 43.8 and 42.6.
    if (info.city==="M19" && ["1","2","3"].includes(info.code))
      layers[0].step=[46,44,43][Number(info.code)-1];
    // The M23/1 central ring is 28.385 GameBox units below its approach.
    if (info.city==="M23" && info.code==="1") layers[0].step=29;
    // Both M23/2 tails rise from Y=148 into an upper NAV portal. Use
    // SceneBase.DefaultWalkingStep (2.2 x 20) only at the two lower lips.
    if (info.city==="M23" && info.code==="2")
      layers[0].ramps=[[132,228,145,237],[252,63,265,73]];
    const models=new Map(), motions=new Map(), routes=[], props=[];
    const rules=sceneRules(info);
    const posesLOD=poseBudget(people,motions,rules.enabled);
    const doors=new Map(), scripted=new Map();
    function openDoor(id,fraction) {
      const track=scripted.get(id);
      if (track) track.pose(fraction*track.duration);
      else doors.get(id)?.(fraction);
    }
    function breakChest(id) {
      const chest=scene.children.find(n=>n.userData.objectId===id);
      if (!chest || chest.userData.broken) return;
      const parts=lazyModels.get(chest.userData.key.replace("wz02_","wz20_"));
      if (!parts) return openDoor(id,1);
      const broken=build(parts,maps,null,enabled);
      parts.forEach((part,i)=>{
        if (!part.transforms) return;
        const clip=cvdMotion(broken.children[i],part);
        if (clip) clip.sample(clip.duration);
      });
      // Keep the original meshes for normal scene disposal, but release the animation.
      doors.delete(id);
      for (const child of chest.children) child.visible=false;
      chest.add(broken);
      chest.userData.broken=true;
    }
    function playObject(id,tween) {
      const track=scripted.get(id);
      if (track) return tween(track.duration,t=>track.pose(t*track.duration),true);
      return tween(.5,t=>openDoor(id,t));
    }
    // Share sampling per action, while each actor can switch independently.
    function addActor(obj) {
      const n=new THREE.Group(),parts=new Map();
      n.userData=obj;
      n.visible=!obj.dormant;
      n.position.fromArray(obj.pos);
      n.rotation.y=THREE.MathUtils.degToRad(obj.yaw);
      let current;
      function pose(key) {
        if (!key || current===key) return;
        // Actors sharing a file can be at different frames of a one-shot
        // greeting. Only those paused SCN poses need a private buffer.
        const paused=obj.loopAction===false && !obj.previewPose && key===obj.key && lazyMotions.has(key);
        const source=paused?n:key;
        let motion=motions.get(key);
        if (!poses.has(source)) {
          const model=build(lazyModels.get(key),maps,null,enabled);
          poses.set(source,model);
          if (lazyMotions.has(key)) {
            motion=actorMotion(model,lazyMotions.get(key));
            if (paused) pauseScenePose(n,motion);
            else motions.set(key,motion);
          }
        }
        if (!parts.has(key)) {
          const meshes=poses.get(source).children.map(mesh=>mesh.clone());
          parts.set(key,meshes);
          if (motion?.clip && Object.hasOwn(roleNames,obj.role)) {
            const files=lazyModels.get(key).map(part=>filenames[part.material]);
            partyPoses.push(partyPose(n,meshes,motion,files,key,lazyMotions.get(key).groups));
          }
        }
        if (current) n.remove(...parts.get(current));
        n.add(...parts.get(key));
        obj.currentKey=current=key;
      }
      pose(obj.key);
      n.moving=walking=>pose(walking?obj.walk:obj.idle);
      if (obj.route.length) {
        n.patrol=patrol(n,layers);
        routes.push(n);
      }
      people.add(n);
    }
    function pauseScenePose(n,sample) {
      sample(0);
      if (n.userData.noTurn || !sample.clip) return;
      const last=(sample.clip.duration-1)/sample.clip.hz;
      let start;
      n.playScenePose=()=>{start=previous;};
      props.push(time=>{
        if (start==null || !n.visible || n.userData.currentKey!==n.userData.key) return;
        sample(Math.min(last,Math.max(0,time-start)));
        if (time-start>=last) start=null;
      });
    }
    const instances=prepare && data.npcInit?await prepare(data,layers):data.instances;
    if (!active()) {dispose();return;}
    for (const obj of instances) {
      if (obj.npc) {
        for(const key of [obj.key,obj.walk,obj.idle]) if(key) {
          lazyModels.set(key,data.models[key]);
          if(data.motions[key]) lazyMotions.set(key,data.motions[key]);
        }
        addActor(obj);continue;
      }
      if(obj.key.includes("wz02_")) {
        const key=obj.key.replace("wz02_","wz20_");
        lazyModels.set(key,data.models[key]);
      }
      let instance=models.get(obj.key);
      if (instance) {
        instance=instance.clone();
        // CVD instances can be at different times, including hidden props.
        data.models[obj.key].forEach((part,i)=>{
          const mesh=instance.children[i];
          if (part.frames) mesh.geometry=mesh.geometry.clone();
        });
      }
      else {
        // Placed SCN props do not sample the room's baked night lightmap.
        const sword=info.city==="Q01" && info.code==="BN06A" && obj.key==="item/jt13/jt13.pol";
        const shade=info.night && obj.objectId!=null && obj.key!=="item/j07/j07.pol" && !sword ? .44 : 1;
        // The spinning star in both Yujian Hall layouts has a graded
        // alpha channel. A foliage-style cutout punches through the disc.
        const parts=data.models[obj.key],star=/^q04p?\/_01\.cvd$/.test(obj.key);
        // Include scenery such as animated gates and tall POL props in
        // exploration. Never cut out pickups, mechanisms underfoot or VFX.
        const cover=obj.door || info.explorer && !star && (obj.general ||
          obj.playback==="ambient" || obj.playback==="loop" || obj.playback==="rest" && !obj.key.startsWith("item/"));
        instance=build(star?parts.map(p=>p.blend===1?{...p,blend:0,vertexAlpha:true}:p):parts,
          maps,null,enabled,cover?cutaway:null,shade);
        models.set(obj.key,instance);
      }
      instance.userData=obj;
      instance.visible=!obj.dormant;
      instance.position.set(...obj.pos);
      instance.rotation.set(THREE.MathUtils.degToRad(obj.pitch),THREE.MathUtils.degToRad(obj.yaw),0,"YXZ");
      const tracks=data.models[obj.key].map((part,i)=>
        part.transforms && cvdMotion(instance.children[i],part)).filter(Boolean);
      if (tracks.length) {
        const duration=Math.max(...tracks.map(t=>t.duration));
        const pose=time=>{for (const t of tracks) t.sample(Math.min(time,t.duration));};
        if (obj.playback==="door") {
          doors.set(obj.objectId,f=>pose(f*duration));
          instance.userData.duration=duration;
        }
        if (obj.playback==="fall" || obj.playback==="shake") {
          const layer=layers[obj.level];
          if (layer) (layer.contacts??=[]).push(contactProp(instance,pose,duration));
        }
        if (obj.playback==="loop") props.push(posesLOD.decorative(instance,seconds=>pose(seconds%duration)));
        if (obj.playback==="ambient") {
          let start=0;
          props.push(posesLOD.decorative(instance,seconds=>{
            if (seconds<start) return;
            const time=(seconds-start)*2;
            if (time<duration) pose(time);
            else {
              pose(0);
              start=seconds+1+Math.floor(Math.random()*10);
            }
          }));
        }
        if (obj.playback==="script") scripted.set(obj.objectId,{pose,duration});
      }
      scene.add(instance);
    }
    // Add per-instance parts only after cloning the unadorned SCN meshes.
    for (const instance of scene.children) {
      const obj=instance.userData;
      if (obj.objectId==null) continue;
      const kind=data.mechanisms?.objects.find(t=>t.id===obj.objectId)?.kind;
      if (kind===13 || kind===3) {
        const parts=data.models[obj.key.slice(0,-4)+"a.pol"];
        if (parts) {
          const head=build(parts,maps,null,enabled);
          head.name=kind===3?"trapArrow":"ramHead";
          instance.add(head);
        }
      }
      const marker="object/g03.cvd";
      if (data.models[marker] && data.mechanisms?.objects.some(t=>t.id===obj.objectId &&
            t.kind===23 && t.params[1]===0 && t.times)) {
        const hint=build(data.models[marker],maps,null,enabled);
        hint.name="switchMarker";
        hint.position.y=new THREE.Box3().setFromObject(instance).max.y-instance.position.y+20;
        instance.add(hint);
        data.models[marker].forEach((part,i)=>{
          const clip=part.transforms && cvdMotion(hint.children[i],part);
          if (clip?.duration) props.push(s=>clip.sample(s%clip.duration));
        });
      }
    }
    const streams=[];
    const names=data.groups.map(g=>data.materials[g.material]?.path.split("/").pop().split(".")[0].toLowerCase()??"");
    // Keep the original obstacle inventory for scene diagnostics and
    // interaction checks. Orbit distance no longer depends on ray hits.
    const obstacles=scene.children.filter(obj=>obj!==people && obj!==main);
    main.children.forEach((mesh,i)=>{
      if (info.indoor || !cameraPlant(names[i],data.groups[i].blend)) obstacles.push(mesh);
    });
    // Companion CVDs are world-space scenery. Keep them out of camera collision
    // and SCN switches, and advance all sections with one shared room clock.
    if (data.environment?.length) {
      const surface=build(data.environment,maps,null,enabled);
      surface.name="sceneCvd";
      const clips=[];
      for (const [i,part] of data.environment.entries()) {
        const mesh=surface.children[i],mat=mesh.material;
        const path=data.materials[part.material]?.path;
        if(mat.uniforms?.base && /\/(?:pobu2?|shui 11|w0001)\.dds$/i.test(path)) streams.push(mesh);
        if (part.blend && mat.uniforms) {
          mat.uniforms.cutout.value=false;
          mat.defines.SOFT_ALPHA=1;
          mat.transparent=true;
          mat.depthWrite=false;
        }
        const clip=cvdMotion(mesh,part);
        if (clip) clips.push(clip);
      }
      if (clips.length) {
        const duration=Math.max(...clips.map(c=>c.duration));
        props.push(seconds=>{
          const time=(seconds*.2)%duration;
          for (const c of clips) c.sample(Math.min(time,c.duration));
        });
      }
      scene.add(surface);
    }
    // SCN water meshes retain their own visibility and transform when drained.
    const water=new Set(),waterMeshes=[],firstFrame=maps[data.water[0]];
    if (firstFrame) scene.traverse(node=>{
      const base=node.material?.uniforms?.base;
      if (node.parent?.name!=="sceneCvd" && base?.value===firstFrame) {water.add(base);waterMeshes.push(node);}
    });
    waterFX=sceneWater(scene,info,waterMeshes,rules.enabled?rules.water:null,streams);
    details=sceneDetails(scene,rules.details);
    const hull=data.hull && build(data.hull,maps,null,enabled);
    if(hull) {hull.visible=false;scene.add(hull);}
    function prepareFrame(renderer,camera,shade) {
      surfaces?.prepare(renderer);
      posesLOD.camera(camera);
      details?.prepare(camera,renderer);
      snow?.prepare(renderer,camera,previous);
      plants?.prepare(renderer,camera,previous);
      woods?.prepare(renderer,camera,previous);
      rituals.prepare(renderer,camera,previous);
      ambient.prepare(renderer,camera,previous);
      shade?.();
      if (people.visible) for (const pose of partyPoses) pose.update(shadeActor);
      wildlife?.prepare(renderer,camera,previous);
      waterFX.prepare(renderer,camera);
    }
    const refreshScenery=scenery(info,layers,scene.children,data.exits??[]);
    ambient=atmosphere(scene,lights);
    rituals=sceneEffects(scene,data.effects,maps,key=>
      data.models[key] && build(data.models[key],maps,null,enabled),ambient);
    lights.bind(main);
    if(rules.enabled) surfaces=fieldSurfaces(main,info,names,assetURL(scenePath(info)),data);
    if(rules.enabled && !info.indoor) {
      plants=scenePlants(info,scene,main,names,layers,data.plants,people,atlas,enabled);
      wildlife=sceneWildlife(info,scene,main,names,layers,people,waterMeshes,waterFX,plants);
      woods=sceneWoods(info,scene,main,names,layers,data,people,atlas,enabled,waterMeshes);
    }
    if(data.winter) {
      const {pack,texture}=data.winter;
      const url=texture==null?null:assetURL("texture/"+pack+"/"+texture);
      snow=snowScene(info,scene,main,names,layers,people,motions,()=>url &&
        lease.acquire(url,()=>requiredTexture(loader,url,active,false)));
    }
    function contacts(dt,layer,player) {
      for (const floor of layers) for (const prop of floor.contacts??[]) {
        if (floor===layer && player) prop.touch(player.x,player.y,player.z);
        prop.tick(dt);
      }
    }
    let previous=0;
    function animate(seconds,player,paused=false) {
      const dt=seconds-previous;
      previous=seconds;
      refreshScenery();
      rituals.animate(seconds);
      if (people.visible) {
        if (dt>0) for (const actor of routes) {
          if (!actor.visible || actor.userData.scripted) continue;
          if (actor.fieldAI || info.journey && actor.userData.hostile) {
            if (paused) actor.moving(false);
            continue;
          }
          const p=actor.position;
          const near=!actor.userData.guard && player && Math.abs(p.y-player.y)<32 && Math.hypot(p.x-player.x,p.z-player.z)<27;
          actor.moving(!paused && !near && !actor.userData.speaking && actor.patrol.step(dt));
        }
        posesLOD.update(seconds);
      }
      for (const sample of props) sample(seconds);
      if (water.size) {
        waterFX.animate(seconds);
        const tex=maps[frames[Math.floor(seconds*1000/waterInterval)%frames.length]];
        if (tex) for (const base of water) base.value=tex;
      }
    }
    animate(0);
    scene.updateMatrixWorld(true);
    const missing=failed+data.missing.length+data.atlas.missing.length;
    const stats=[data.faces.toLocaleString()+" 面",data.atlas.count.toLocaleString()+" 张光照图",
      (instances.filter(o=>!o.npc && !o.dormant).length)+" 件物件",people.children.length+" 个角色"];
    if (missing) stats.push(missing+" 项缺失");
    const world={scene,main,lens,surfaces,ambient,lights,rituals,snow,plants,woods,wildlife,obstacles,contacts,hull,hullBar:data.hullBar,prepareFrame,waterFX,poseStats:posesLOD.stats,npcInit:data.npcInit,camps:data.camps,mechanisms:data.mechanisms,bee:data.bee,earthOrb:data.earthOrb,treasures:data.treasures,pickups:data.pickups.map(t=>({...t,kind:24})),
      shadeActor,ambientSounds:data.ambientSounds,
      fog:data.poisonFog && {file:data.poisonFog,map:maps[data.poisonFog.material]},openDoor,breakChest,playObject,exits:data.exits,allExits:data.exits,info,people,layers,bounds,enabled,cutaway,dispose,animate,stats:stats.join(" · ")};
    data=null;
    return world;
  } catch(e) {dispose();throw e;}
}
