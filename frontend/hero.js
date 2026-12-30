import {requiredTexture} from "./network.js";
import {assetURL} from "./resources.js";
import {outfit} from "./hd-models.js";
import {fieldCasual} from "./casual-outfit.js";
import * as THREE from "three";
import {actorFactory,huayingFlight} from "./story-actors.js";
import {createClip} from "./motion.js";
import {placeOnFloor,travel} from "./navigation.js";
import {followDistance,zoomDistance} from "./field-input.js";

export async function loadHero(api,role="101") {
  const {items,pack}=await api("models");
  const codes=["c01","c02","c03"];
  const actions=await Promise.all(codes.map(code=>{
    const item=items.find(i=>i.path.toLowerCase()==="role/"+role+"/"+code+".mv3");
    if (!item) throw Error("找不到角色的 "+code+" 动作");
    return api("model/"+pack+"/"+item.id+"?animation=true");
  }));
  const clips=actions.map(createClip);
  const idle=actions[0];
  const tex=await requiredTexture(new THREE.TextureLoader(),assetURL("texture/"+pack+"/"+idle.materials[0].id));
  tex.colorSpace=THREE.SRGBColorSpace;
  tex.anisotropy=4;
  const root=new THREE.Group(), body=new THREE.Group();
  const shade=new THREE.Color();
  const casual=fieldCasual(role,shade);
  const sources=casual?.style==="swim" ? actions.map(a=>a.groups[0]) : null;
  root.add(body);
  body.scale.setScalar(1/63.5);
  // Most bodies blend C01/C02/C03 on a shared surface. Red Longkui
  // changes both topology and UVs, so mount each of her original meshes.
  const compatible=actions.every(a=>a.groups.length===idle.groups.length &&
    a.groups.every((g,i)=>g.source.length===idle.groups[i].source.length &&
      g.source.every((v,j)=>v===idle.groups[i].source[j])));
  const wardrobe=new Map();
  let hd=false;
  const surfaces=(compatible?[idle]:actions).map((model,k)=>model.groups.map((g,i)=>{
    const geometry=new THREE.BufferGeometry();
    const position=new THREE.Float32BufferAttribute(g.xyz,3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute("position",position);
    geometry.setAttribute("uv",new THREE.Float32BufferAttribute(g.uv,2));
    geometry.setIndex(g.indices);
    const mesh=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({map:tex,side:THREE.DoubleSide,alphaTest:.45}));
    mesh.material.color=shade;
    mesh.frustumCulled=false;
    body.add(mesh);
    mesh.visible=k===0;
    return {mesh,position,from:position.array.slice(),detail:outfit(mesh,clips[k],i,role,model.materials[g.material].name,wardrobe)};
  }));
  let parts=surfaces[0];
  const shadow=new THREE.Mesh(new THREE.PlaneGeometry(54,40),new THREE.ShaderMaterial({
    depthWrite:false,transparent:true,
    vertexShader:"varying vec2 p;void main(){p=uv-.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader:"varying vec2 p;void main(){gl_FragColor=vec4(.09,.07,.05,.48*(1.-smoothstep(.06,.5,length(p))));}"
  }));
  shadow.name="contactShadow";
  shadow.rotation.x=-Math.PI/2;
  shadow.position.y=.9;
  root.add(shadow);
  const anchor=new THREE.Vector3(),back=new THREE.Vector3();
  let yaw=0,elevation=.34,distance=followDistance,action=0,elapsed=0,blend=1;
  function dress({mesh,detail},clip,tick) {
    if(hd && detail && parts.length===1 && casual?.apply(mesh,clip,codes[action],tick,sources?.[action],0,blend)) return;
    detail?.update(hd);
  }
  function pose(next,dt,snap=false) {
    if (next!==action) {
      if(compatible){
        for (const p of parts) p.from.set(p.position.array);
        blend=0;
      }else{
        for(const p of parts) p.mesh.visible=false;
        parts=surfaces[next];
        for(const p of parts) p.mesh.visible=true;
        // Red's MV3 meshes differ, but each outfit uses a single mesh.
        blend=hd && casual?0:1;
      }
      action=next;elapsed=0;
    }
    elapsed+=dt;
    blend=snap?1:Math.min(1,blend+dt/.12);
    const clip=clips[action],tick=(elapsed*clip.hz)%clip.duration;
    parts.forEach((part,i)=>{
      const {position,from}=part;
      const values=position.array;
      clip.sample(i,tick,values);
      if (compatible && blend<1) for (let j=0;j<values.length;j++) values[j]=THREE.MathUtils.lerp(from[j],values[j],blend);
      position.needsUpdate=true;
      dress(part,clip,tick);
    });
  }
  function spawn(layer,point,heading=0,restoring=false) {
    const next=point.clone();
    // Restoring a save must not run a map-wide, height-blind spawn search.
    if (!restoring && !placeOnFloor(layer,next)) return false;
    root.position.copy(next);
    yaw=heading;elevation=.34;distance=followDistance;
    body.rotation.y=Math.PI+yaw;
    elapsed=0;
    pose(0,0,true);
    return true;
  }
  function follow(camera) {
    // Keep the exact user orbit. Foreground walls are handled in the same
    // field shader as the story camera, including while riding a platform.
    anchor.copy(root.userData.flowerFocus??root.position);anchor.y+=48;
    back.set(Math.sin(yaw)*Math.cos(elevation),Math.sin(elevation),Math.cos(yaw)*Math.cos(elevation));
    camera.position.copy(anchor).addScaledVector(back,distance);
    camera.lookAt(anchor);
  }
  function update(layer,forward,right,running,dt,blocked,portal) {
    const length=Math.hypot(forward,right);
    let moved=0;
    if (length) {
      const step=dt*(running ? 200 : 80)/length;
      const dx=(right*Math.cos(yaw)-forward*Math.sin(yaw))*step;
      const dz=(-right*Math.sin(yaw)-forward*Math.cos(yaw))*step;
      const x=root.position.x,z=root.position.z;
      moved=travel(layer,root.position,dx,dz,blocked,portal);
      if (moved>.001) {
        const target=Math.atan2(root.position.x-x,root.position.z-z);
        const delta=target-body.rotation.y;
        body.rotation.y+=Math.atan2(Math.sin(delta),Math.cos(delta))*Math.min(1,dt*16);
      }
    }
    pose(moved>.001 ? (running ? 2 : 1) : 0,dt);
    return moved>.001;
  }
  // Skill C07 can contain extra meshes (notably Hua Ying) and its own UVs.
  let special;
  async function perform(name,tween,wait,move) {
    if (!special) {
      const ids={};
      for(const code of ["c01","c02","c04","c06","c07","c10","c05","c052","z05"]){
        const find=r=>items.find(i=>i.path.toLowerCase()==="role/"+r+"/"+code+".mv3");
        const item=find(role) ?? (role==="106"?find("105"):null);
        if(item) ids[code]=item.id;
      }
      async function load(path){
        const data=await api(path);
        if(role!=="106") return data;
        // Borrow blue's missing traversal motions but keep the red atlas.
        return {...data,materials:data.materials.map(m=>
          m.name.toLowerCase()==="105.tga"?idle.materials[0]:m)};
      }
      const make=await actorFactory(load,{pack,skins:{},actions:{[role]:ids},shade});
      special=make(role);
      special.setHD(hd);
      root.add(special.root);
    }
    special.root.rotation.copy(body.rotation);
    special.root.visible=true;body.visible=false;
    const duration=special.play(name,name==="c02" || name.startsWith("c05")?-1:1);
    let time=0;
    try {
      await tween(wait??duration,f=>{
        const next=f*(wait??duration);
        move?.(f);
        special.sample(next-time);time=next;
      });
    } finally {special.root.visible=false;body.visible=true;}
  }
  let companion;
  if (role==="104") {
    const ids={};
    for (const code of ["c01","c02","c03"]) {
      const item=items.find(i=>i.path.toLowerCase()==="role/109/"+code+".mv3");
      if (!item) throw Error("找不到花楹的 "+code+" 动作");
      ids[code]=item.id;
    }
    const make=await actorFactory(api,{pack,skins:{},actions:{109:ids},shade});
    const pet=make("109"),fly=huayingFlight(pet);
    pet.root.name="HuaYing";
    pet.root.visible=false;
    root.add(pet.root);
    const height=(clips[0].max[1]-clips[0].min[1])/63.5;
    companion=(maze,dt)=>{
      fly(root,body.rotation.y,height,dt,maze && !(special?.root.visible && special.action==="c07"));
      if (pet.root.visible) pet.sample(dt);
    };
  }
  return {root,shade,spawn,follow,update,perform,companion,
    stepPose(walking,dt){pose(walking?1:0,dt);},
    setHD(value){
      hd=value;
      const clip=clips[action];
      for(const part of parts) dress(part,clip,(elapsed*clip.hz)%clip.duration);
      special?.setHD(hd);
    },
    face(p){body.rotation.y=Math.atan2(p.x-root.position.x,p.z-root.position.z);},
    takeOver(previous){
      const {position,heading,pitch,zoom,facing,gait}=previous.pose;
      root.position.copy(position);
      yaw=heading;elevation=pitch;distance=zoom;body.rotation.y=facing;
      elapsed=0;
      pose(gait,0,true);
    },
    get pose(){return {position:root.position,heading:yaw,pitch:elevation,zoom:distance,facing:body.rotation.y,gait:action};},
    get facing(){return body.rotation.y;},
    get gaitClip(){return action?clips[action]:null;},
    get gaitTime(){return elapsed;},
    get heading(){return yaw;},
    get label(){return ["待机","行走","奔跑"][action];},
    orbit(dx,dy){yaw-=dx*.005;elevation=THREE.MathUtils.clamp(elevation+dy*.004,.06,1.24);},
    zoom(delta){distance=zoomDistance(distance,delta);}
  };
}
