import {assetURL} from "./resources.js";
import * as THREE from "three";
import {staticModel} from "./pol.js";
import {createClip} from "./motion.js";
import {swordMotion} from "./sword-motion.js";
import {positions} from "./game-state.js";

// One offscreen WebGL context serves every slot, including the four party members.
// Canvas copies keep the last frame visible without keeping a scene per menu open.
let renderer;
const loader=new THREE.TextureLoader();
const cache=new Map();

async function load(pack,kind,id,override,inscription) {
  const path=kind==="idle"?"model":kind;
  const response=await fetch(assetURL(path+"/"+pack+"/"+id+(kind==="idle"?"?animation=true":"")));
  if (!response.ok) throw Error("模型读取失败 "+id);
  const data=await response.json();
  const maps=await Promise.all(data.materials.map(async m=>{
    const textureId=override??m.id;
    if (textureId==null) return null;
    const url=i=>assetURL("texture/"+pack+"/"+i);
    const texture=await loader.loadAsync(url(textureId));
    if (inscription!=null) {
      const runes=await loader.loadAsync(url(inscription));
      texture.userData.strip=runes.image;
      runes.dispose();
    }
    texture.colorSpace=THREE.SRGBColorSpace;
    texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
    return texture;
  }));
  if (kind==="pol") {
    const group=staticModel(data,maps).group;
    maps.forEach((map,i)=>{
      if (map && /\.tga$/i.test(data.materials[i].path)) map.flipY=true;
    });
    return group;
  }
  const group=new THREE.Group();
  if (kind==="idle") group.clip=createClip(data);
  for (const part of data.groups) {
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute("position",new THREE.Float32BufferAttribute(part.xyz,3));
    geometry.setAttribute("uv",new THREE.Float32BufferAttribute(part.uv,2));
    geometry.setIndex(part.indices);
    const material=new THREE.MeshBasicMaterial({map:maps[part.material],alphaTest:.45,side:THREE.DoubleSide});
    group.add(new THREE.Mesh(geometry,material));
  }
  return group;
}

function dispose(group) {
  const textures=new Set();
  for (const mesh of group.children) {
    mesh.geometry.dispose();
    if (mesh.material.map) textures.add(mesh.material.map);
    mesh.material.dispose();
  }
  textures.forEach(t=>t.dispose());
}

function cached(pack,kind,id,override=null,inscription=null) {
  const key=pack+"/"+kind+"/"+id+"/"+override;
  if (!cache.has(key)) {
    cache.set(key,load(pack,kind,id,override,inscription).catch(error=>{cache.delete(key);throw error;}));
    if (cache.size>20) {
      const first=cache.keys().next().value;
      cache.get(first).then(dispose,()=>{});
      cache.delete(first);
    }
  }
  return cache.get(key);
}

export async function previewModel(canvas,pack,kind,id,yaw=0,pitch=0,spin=false,override=null,inscription=null,view=null) {
  if (id==null) return;
  const context=canvas.getContext("2d");
  const key=pack+"/"+kind+"/"+id+"/"+override;
  try {
    const model=await cached(pack,kind,id,override,inscription);
    if (!canvas.isConnected || !cache.has(key)) return;
    renderer??=new THREE.WebGLRenderer({alpha:true,antialias:true});
    const scene=new THREE.Scene(),pivot=new THREE.Group();
    const clone=model.clone();
    // Frame the complete idle cycle, including the widest wing span.
    const bounds=model.clip
      ? new THREE.Box3(new THREE.Vector3(...model.clip.min),new THREE.Vector3(...model.clip.max))
      : new THREE.Box3().setFromObject(clone);
    clone.position.sub(bounds.getCenter(new THREE.Vector3()));
    pivot.add(clone);
    scene.add(pivot);
    const aspect=canvas.width/canvas.height;
    pivot.rotation.set(pitch,yaw,0);
    pivot.updateMatrixWorld(true);
    const size=(model.clip?bounds.applyMatrix4(clone.matrixWorld):new THREE.Box3().setFromObject(pivot,true))
      .getSize(new THREE.Vector3());
    // Fit the widest view around the rotation axis, including outstretched wings.
    let widthFit=size.x;
    if (spin) {
      pivot.rotation.set(0,0,0);
      pivot.updateMatrixWorld(true);
      const point=new THREE.Vector3();
      for (const mesh of clone.children) {
        const positions=mesh.geometry.attributes.position;
        for (let i=0;i<positions.count;i++) {
          point.fromBufferAttribute(positions,i).applyMatrix4(mesh.matrixWorld);
          widthFit=Math.max(widthFit,2*Math.hypot(point.x,point.z));
        }
      }
      pivot.rotation.set(pitch,yaw,0);
    }
    const half=Math.max(size.y,widthFit/aspect)*.54,dist=size.length()*2;
    const camera=inscription!=null
      ? new THREE.PerspectiveCamera(24,aspect,half*.01,half*160)
      : new THREE.OrthographicCamera(-half*aspect,half*aspect,half,-half,.001,dist*3);
    camera.position.z=inscription!=null?half/Math.tan(Math.PI/15):dist;
    const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
    const blade=inscription!=null?swordMotion(canvas,pivot,camera,reduced):null;
    const idle=kind==="idle" && !reduced;
    if (idle) for (const part of clone.children) {
      part.geometry=part.geometry.clone();
      part.frustumCulled=false;
    }
    const animate=spin && !reduced;
    const start=performance.now();
    let last=-Infinity,stillFrame=null;
    function paint(now) {
      if (!canvas.isConnected || !canvas.closest("dialog[open],#fieldPanel:not([hidden])") || !cache.has(key)) {
        blade?.dispose();
        if (idle) clone.children.forEach(part=>part.geometry.dispose());
        return;
      }
      let motion;
      if (blade) {
        if (!reduced) requestAnimationFrame(paint);
        if (now-last<(stillFrame?32:16)) return;
        motion=blade.move(now);
      } else if (view) {
        requestAnimationFrame(paint);
        if (now-last<33) return;
        pivot.rotation.set(view.pitch,view.yaw+(reduced?0:(now-view.start)*view.speed),0,view.order??"YXZ");
        camera.zoom=view.zoom;
        camera.updateProjectionMatrix();
      } else if (idle || animate) {
        requestAnimationFrame(paint);
        if (now-last<32) return;
        if (idle) clone.children.forEach((part,i)=>{
          const attr=part.geometry.attributes.position;
          model.clip.sample(i,((now-start)/1000*model.clip.hz)%model.clip.duration,attr.array);
          attr.needsUpdate=true;
        });
        else if (Number.isFinite(last)) pivot.rotation.y+=(now-last)*.0008;
      }
      last=now;
      const {width,height}=canvas;
      // Once the sword settles only the sparks move. Avoid resizing the
      // shared WebGL buffer back and forth for the spinning crystal.
      if (stillFrame && motion.still) {
        context.clearRect(0,0,width,height);
        context.drawImage(stillFrame,0,0);
        blade.draw(context,motion.seconds);
        return;
      }
      if (renderer.domElement.width!==width || renderer.domElement.height!==height)
        renderer.setSize(width,height,false);
      renderer.render(scene,camera);
      context.clearRect(0,0,width,height);
      context.drawImage(renderer.domElement,0,0);
      if (motion?.still && !reduced) {
        stillFrame=document.createElement("canvas");
        stillFrame.width=width;stillFrame.height=height;
        stillFrame.getContext("2d").drawImage(canvas,0,0);
      }
      if (blade) blade.draw(context,motion.seconds);
      canvas.dataset.model=String(id);
    }
    if (blade) for (const event of ["turnblade","resize"]) canvas.addEventListener(event,()=>{
      stillFrame=null;last=-Infinity;
      if (reduced) paint(performance.now());
    });
    paint(performance.now());
  } catch(error) {
    cache.delete(key);
    canvas.title="模型预览暂不可用";
    console.warn(error);
  }
}

// All members share the same floor transform and depth buffer. Project the hit
// regions after each turn so a moving actor always remains clickable.
export async function formationScene(canvas,data,ids,position,selection,actors,tiles) {
  const [floor,...models]=await Promise.all([
    loader.loadAsync(assetURL("texture/"+data.pack+"/"+data.assets["lineup/wl.tga"])),
    ...ids.map(id=>Promise.all([data.heroes[id].mesh,data.heroes[id].signature]
      .map(mesh=>cached(data.pack,"idle",mesh))))
  ]);
  const live=()=>canvas.isConnected && !!canvas.closest("dialog[open]");
  if (!live()) {floor.dispose();return;}
  renderer??=new THREE.WebGLRenderer({alpha:true,antialias:true});
  const scene=new THREE.Scene(),wheel=new THREE.Group();
  const camera=new THREE.OrthographicCamera(-3.12,3.12,2.45,-2.45,.01,24);
  camera.position.set(0,6.9,8.5);
  camera.lookAt(0,0,0);
  camera.updateMatrixWorld();
  scene.add(wheel);
  floor.colorSpace=THREE.SRGBColorSpace;
  const disc=new THREE.Mesh(new THREE.PlaneGeometry(6.05,6.05),
    new THREE.MeshBasicMaterial({map:floor,transparent:true,depthWrite:false,side:THREE.DoubleSide}));
  disc.rotation.x=-Math.PI/2;
  disc.renderOrder=-1;
  wheel.add(disc);
  const arrow=new THREE.Mesh(new THREE.OctahedronGeometry(.13),
    new THREE.MeshStandardMaterial({color:0xffcb04,emissive:0x916500,roughness:.55,flatShading:true}));
  arrow.scale.y=1.85;
  const light=new THREE.DirectionalLight(0xfff1cf,2.3);
  light.position.set(3,6,5);
  scene.add(new THREE.AmbientLight(0xffffff,.85),light,arrow);
  // Centers measured in wl.tga's 1024px coordinate system (water to center).
  const points=[[516,305],[727,461],[646,709],[383,709],[310,461],[513,531]]
    .map(([x,y])=>new THREE.Vector3(x-512,0,y-512).multiplyScalar(6.05/1024));
  const slot=id=>positions.indexOf(position(id));
  const cast=models.map(([idle,signature],i)=>{
    const id=ids[i],root=new THREE.Group();
    const scale=1.33/(idle.clip.max[1]-idle.clip.min[1]);
    // The two MV3 files may use different vertex layouts. Keep a common
    // origin and scale so neither feet nor costume jump when changing clips.
    const poses=[idle,signature].map(model=>{
      const body=model.clone();
      for (const part of body.children) {
        part.geometry=part.geometry.clone();
        part.geometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
        part.frustumCulled=false;
      }
      body.scale.setScalar(scale);
      body.position.y=-idle.clip.min[1]*scale;
      root.add(body);
      return {body,clip:model.clip};
    });
    root.position.copy(points[slot(id)]);
    wheel.add(root);
    const loop=idle.clip.duration/idle.clip.hz;
    const rest=loop*Math.round((9.5+i*.5)/loop);
    return {id,root,poses,rest,cycle:rest+signature.clip.duration/signature.clip.hz};
  });
  const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
  const shortest=angle=>Math.atan2(Math.sin(angle),Math.cos(angle));
  const projected=new THREE.Vector3(),ctx=canvas.getContext("2d");
  function project(el,point,height) {
    projected.copy(point);projected.y+=height;
    projected.applyMatrix4(wheel.matrixWorld).project(camera);
    el.style.left=canvas.offsetLeft+(1+projected.x)*canvas.offsetWidth/2+"px";
    el.style.top=canvas.offsetTop+(1-projected.y)*canvas.offsetHeight/2+"px";
    el.style.zIndex=String(Math.round(30-projected.z*10));
  }
  const start=performance.now();
  let last=start-45,target=0,previous=null;
  function tick(now) {
    if (!live()) {
      floor.dispose();
      for (const mesh of [disc,arrow]) {mesh.geometry.dispose();mesh.material.dispose();}
      for (const {poses} of cast) for (const {body} of poses)
        body.children.forEach(mesh=>mesh.geometry.dispose());
      return;
    }
    requestAnimationFrame(tick);
    if (now-last<30) return;
    const seconds=(now-start)/1000,dt=Math.min(.1,(now-last)/1000);
    last=now;
    const active=selection();
    if (active!==previous && active!=null) {
      const index=slot(active);
      // The floor's local +X points right. Rotate the chosen radial vector to +Z.
      target=index===5?wheel.rotation.y:-Math.atan2(points[index].x,points[index].z);
    }
    previous=active;
    const mix=reduced?1:1-Math.exp(-7*dt);
    wheel.rotation.y+=shortest(target-wheel.rotation.y)*mix;
    wheel.updateMatrixWorld(true);
    arrow.visible=active!=null;
    for (const [i,point] of points.entries()) {
      tiles[i].hidden=ids.some(id=>slot(id)===i);
      project(tiles[i],point,0);
    }
    for (const {id,root,poses,rest,cycle} of cast) {
      const index=slot(id),point=points[index];
      root.position.lerp(point,mix);
      root.rotation.y=index===5?-wheel.rotation.y:Math.atan2(point.x,point.z);
      const phase=seconds%cycle,signature=phase>=rest;
      poses[0].body.visible=!signature;
      poses[1].body.visible=signature;
      const {body,clip}=poses[Number(signature)];
      const time=((signature?phase-rest:phase)*clip.hz)%clip.duration;
      const action=signature?"j01":"c01";
      if (actors.get(id).dataset.action!==action) actors.get(id).dataset.action=action;
      body.children.forEach((part,i)=>{
        const attribute=part.geometry.attributes.position;
        clip.sample(i,time,attribute.array);
        attribute.needsUpdate=true;
      });
      const hit=actors.get(id);
      if (hit.hidden) hit.hidden=false;
      project(hit,root.position,.67);
      if (active===id) {
        arrow.position.copy(root.position).applyMatrix4(wheel.matrixWorld);
        arrow.position.y=1.65+.05*Math.sin(seconds*4);
        arrow.rotation.y=seconds*2;
      }
    }
    if (renderer.domElement.width!==canvas.width || renderer.domElement.height!==canvas.height)
      renderer.setSize(canvas.width,canvas.height,false);
    renderer.render(scene,camera);
    ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(renderer.domElement,0,0);
    canvas.dataset.angle=wheel.rotation.y.toFixed(3);
    canvas.dataset.frame=Math.floor(seconds*24);
    canvas.dataset.members=ids.length;
    canvas.dataset.selected=active??"";
  }
  tick(start);
}
