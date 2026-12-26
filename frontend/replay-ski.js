import {requiredTexture} from "./network.js";
import {assetURL} from "./resources.js";
import * as THREE from "three";
import {staticModel} from "./pol.js";
import {rect} from "./field-panel.js";
import {node,decorateFrame} from "./native-ui.js";

const rate=46.68,base=10.86*rate,max=28.86*rate,accel=.12*rate*rate;
const up=new THREE.Vector3(0,1,0);

function course(vertices) {
  const points=vertices.map(v=>new THREE.Vector3(...v)),dist=[0];
  for (let i=1;i<points.length;i++) dist.push(dist[i-1]+points[i].distanceTo(points[i-1]));
  const length=dist.at(-1);
  function sample(d) {
    let lo=0,hi=dist.length-1;
    while (hi-lo>1) {
      const mid=(lo+hi)>>1;
      if (dist[mid]<d) lo=mid;
      else hi=mid;
    }
    const t=THREE.MathUtils.clamp((d-dist[lo])/(dist[hi]-dist[lo]||1),0,1);
    return points[lo].clone().lerp(points[hi],t);
  }
  return {points,dist,length,sample};
}

async function scenery(api,pack,meshes,scene) {
  const loader=new THREE.TextureLoader(),maps=new Map(),objects={};
  function texture(id) {
    if (!maps.has(id)) maps.set(id,requiredTexture(loader,assetURL("texture/"+pack+"/"+id)));
    return maps.get(id);
  }
  await Promise.all(Object.entries(meshes).map(async ([key,id])=>{
    const data=await api("pol/"+pack+"/"+id);
    const textures=await Promise.all(data.materials.map(m=>m.id==null?null:texture(m.id)));
    const obj=objects[key]=staticModel(data,textures).group;
    obj.scale.setScalar(1);obj.position.setScalar(0);
    for (const part of obj.children) {
      const tex=part.material.map;
      if (!tex) {part.visible=false;continue;}
      tex.flipY=true;tex.colorSpace=THREE.SRGBColorSpace;
      tex.wrapS=tex.wrapT=THREE.RepeatWrapping;
    }
    scene.add(obj);
  }));
  return objects;
}

// The same POL batch contains both the overpass and the snow under the skis.
// Keep depth testing on the lower track. Draw just the obstructing pixels in
// a second transparent pass so the nearer road cannot hide the rider.
function fadeOverpasses(course) {
  const focus=new THREE.Vector3();
  for (const mesh of [...course.children]) {
    if (!mesh.visible || mesh.material.alphaTest) continue;
    const overlay=mesh.clone();
    overlay.material=mesh.material.clone();
    overlay.material.transparent=true;
    overlay.material.depthWrite=false;
    overlay.material.forceSinglePass=true;
    course.add(overlay);
    for (const layer of [mesh,overlay]) {
      const translucent=layer===overlay;
      layer.material.customProgramCacheKey=()=>translucent?"skiOverpass":"skiGround";
      layer.material.onBeforeCompile=shader=>{
        shader.uniforms.rider={value:focus};
        shader.vertexShader="varying vec3 snowPoint;\n"+shader.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nsnowPoint=(modelMatrix*vec4(position,1.0)).xyz;"
        );
        shader.fragmentShader="varying vec3 snowPoint; uniform vec3 rider;\n"+shader.fragmentShader.replace(
          "#include <opaque_fragment>",`
          vec3 axis=normalize(cameraPosition-rider);
          vec3 relative=snowPoint-rider;
          float above=dot(relative,axis);
          float radius=length(relative-axis*above);
          float cover=smoothstep(55.0,110.0,above)*(1.0-smoothstep(60.0,155.0,radius));
          ${translucent?"if(cover<=0.0) discard; diffuseColor.a*=1.0-0.88*cover;":"if(cover>0.0) discard;"}
          #include <opaque_fragment>`
        );
      };
    }
  }
  return focus;
}

export async function skiRound({api,data,actor,camera,game,story}) {
  const scene=new THREE.Scene(),route=course(data.points);
  // The reference camera uses a horizontal 26° lens on the original 4:3 frame.
  camera.fov=THREE.MathUtils.radToDeg(2*Math.atan(Math.tan(13*Math.PI/180)*.75));
  camera.near=50;
  camera.updateProjectionMatrix();
  scene.background=new THREE.Color(0xd6e2ee);
  const objects=await scenery(api,game.pack,data.meshes,scene);
  const focusPoint=fadeOverpasses(objects.course);
  const slider=actor("101"),rig=new THREE.Group();
  scene.add(rig);rig.add(slider.root,objects.board);
  slider.weapon=objects.board;
  // GameBox colliders stay axis-aligned in the unscaled route coordinates.
  // Never cache a rendered pose: it already includes the moving rig's world transform.
  const bounds=new Map(Object.entries(data.bounds).map(([key,box])=>[key,
    new THREE.Box3(new THREE.Vector3().fromArray(box),new THREE.Vector3().fromArray(box,3))]));
  const body=new THREE.Box3();
  const height=bounds.get("z01").getSize(new THREE.Vector3()).y;
  const ball=objects.ball;
  ball.visible=false;
  const radius=bounds.get("ball").getSize(new THREE.Vector3()).length()/2;
  const rocks=Array.from({length:6},(_,i)=>{
    const obj=objects["rock"+i],index=300+(i+1)*Math.floor((route.points.length-1560)/6);
    obj.position.copy(route.points[index]);
    return {obj,box:bounds.get("rock"+i).translate(obj.position)};
  });
  const prizes=data.prizes.map(id=>{
    const obj=objects[id],index=100+Math.floor(Math.random()*(route.points.length-100));
    obj.position.copy(route.points[index]);obj.position.y+=height*4/3;
    return {obj,id,box:bounds.get(String(id)).translate(obj.position)};
  });
  const collected=[];
  let distance=0,speed=base,elapsed=0,warning=null,ballDistance=0,jump=0,velocity=0;
  let tumble=false,delay=1,age=0,result=null,showPickup,play;
  function pose(name) {
    if (slider.action===name) return;
    slider.play(name);
  }
  pose("h02");
  function render(dt) {
    const ground=route.sample(distance);
    const direction=route.sample(Math.min(distance+80,route.length)).sub(route.sample(Math.min(distance,route.length-5))).normalize();
    const yaw=Math.atan2(direction.x,direction.z);
    rig.position.copy(ground);rig.position.y+=jump;
    focusPoint.copy(rig.position);focusPoint.y+=height/2;
    rig.rotation.set(-Math.asin(direction.y),yaw,0,"YXZ");
    objects.board.visible=slider.action!=="c01";
    slider.sample(dt);
    for (const {obj} of prizes) obj.rotation.y+=dt*rate*Math.PI/30;
    if (ball.visible) {
      ball.position.copy(route.sample(ballDistance));ball.position.y+=65;
      ball.rotateX(dt*12);
    }
    // SkiWarningCamera turns 1° per reference frame, holds 2.6 s, then returns.
    // Three's X axis is opposite Unity's. The pursuer enters from screen right.
    const time=warning==null?0:elapsed-warning;
    const angle=Math.max(0,Math.min(80,time*60,80-(time-80/60-2.6)*60));
    const back=direction.clone().setY(0).normalize().multiplyScalar(-1).applyAxisAngle(up,-angle*Math.PI/180);
    const focus=ground.clone();focus.y+=200;
    camera.position.copy(focus).addScaledVector(back,436);camera.position.y+=647;
    camera.lookAt(focus);
  }
  render(0);
  function finish(win) {
    result=win;
    velocity=jump=0;
    pose("c01");
  }
  function tick(dt) {
    elapsed+=dt;
    if (elapsed>=59) return finish(false);
    const previous=route.sample(distance);
    distance+=speed*dt;
    if (distance>=route.length) {distance=route.length;return finish(true);}
    const pos=route.sample(distance);
    if (tumble) {
      speed=Math.max(0,speed-accel*dt);
      if (!speed) {tumble=false;pose("h01");}
    } else if (velocity) {
      jump+=velocity*dt;
      if (velocity>0 && jump>=height*4/3) velocity=-velocity;
      if (velocity<0) {
        jump+=previous.y-pos.y;
        velocity-=.03*rate*rate*dt;
        if (jump<=0) {velocity=jump=0;pose("h02");}
      }
    } else {
      delay-=dt;
      if (delay<=0) {delay=1+Math.random()*2.6;pose(["h02","h03","h04"][Math.floor(Math.random()*3)]);}
    }
    if (!tumble && speed<base) speed=Math.min(base,speed+accel*dt);
    if (!tumble) {
      pos.y+=jump;
      body.copy(bounds.get(slider.action)).translate(pos);
      for (const rock of rocks) {
        if (!rock.hit && body.intersectsBox(rock.box)) {
          rock.hit=true;tumble=true;velocity=jump=0;pose("h06");break;
        }
      }
      for (const {obj,box,id} of prizes) if (obj.visible && body.intersectsBox(box)) {
        obj.visible=false;collected.push(id);play("wa006");showPickup(id);
      }
    }
    if (warning==null && distance>=route.length/2) {warning=elapsed;ballDistance=distance;}
    if (warning!=null && elapsed-warning>=.3) {
      ball.visible=true;ballDistance+=base*dt;
      if (distance-ballDistance<=radius) finish(false);
    }
  }
  function input(right) {
    if (result!=null || tumble || velocity) return;
    if (right) {velocity=6*rate;pose("h05");}
    else if (warning!=null) speed=Math.min(max,speed+.2*rate);
  }
  function bind(ui) {
    const {picture,root,label}=ui;
    play=ui.play;
    const fade=label("",0,0,800,600,"roundFade");
    root.classList.remove("skiIntro");
    const timer=label("",681,0,119,92,"skiClock roundClock");
    picture("subgame/skee/skeetimebk",0,0,119,92,timer);
    const warningArt=[0,1].map(i=>picture("subgame/skee/sb"+i,644,200,56,64));
    const digits=rect(node(timer,"div"),48,16,32,48);
    let pickupAge=0;
    const pickup=label("",250,5,300,49,"skiPickup");
    pickup.hidden=true;
    decorateFrame(game,node(pickup,"span","nativeFrame"),"note");
    const name=node(pickup,"span","noteText");
    showPickup=id=>{pickup.hidden=false;pickupAge=4;name.textContent="得到"+game.items[id].name;};
    return (dt,keys,settle)=>{
      // Keep collisions independent of display refresh rate, including low frame rates.
      for (let left=dt;left>0 && result==null;left-=1/120) tick(Math.min(left,1/120));
      render(dt);
      const seconds=Math.ceil(59-elapsed);
      if (digits.dataset.seconds!==String(seconds)) {
        digits.dataset.seconds=seconds;digits.replaceChildren();
        [...String(seconds).padStart(2,"0")].forEach((n,i)=>picture("subgame/appraise/number/"+n,0,i*24,32,24,digits));
      }
      pickupAge-=dt;pickup.style.opacity=Math.min(1,Math.max(0,pickupAge/2.5));
      warningArt.forEach((el,i)=>el.style.display=warning!=null && result==null && Math.floor((elapsed-warning)/.16)%2===i?"":"none");
      if (result!=null) {
        age+=dt;fade.style.opacity=Math.min(1,age/2.5);
        if (age>=2.5) {
          const score=result?seconds*30+collected.length*100:0;
          const items=result?collected.slice():[];
          const names=(story?items:collected).map(id=>game.items[id].name);
          settle(["游戏"+(result?"成功":"失败"),"","得到物品",...(names.length?names:["无"]),"得分 "+score].join("\n"),180,184+names.length*20,{won:result,items});
        }
      } else fade.style.opacity=Math.max(0,1-elapsed/2.5);
    };
  }
  function dispose() {
    scene.traverse(o=>{o.geometry?.dispose();o.material?.map?.dispose();o.material?.dispose();});
  }
  return {scene,bind,dispose,press:e=>input(e.button===2),key:k=>{if (k==="Space" || k==="KeyE") input(k==="Space");}};
}
