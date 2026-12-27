import {requiredTexture} from "./network.js";
import {assetURL} from "./resources.js";
import {outfit} from "./hd-models.js";
import * as THREE from "three";
import {actorFactory} from "./story-actors.js";
import {createClip} from "./motion.js";
import {placeOnFloor,travel} from "./navigation.js";
import {followDistance,zoomDistance} from "./field-input.js";

export async function loadHero(api,role="101") {
  const {items,pack}=await api("models");
  const actions=await Promise.all(["c01","c02","c03"].map(code=>{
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
  shadow.rotation.x=-Math.PI/2;
  shadow.position.y=.9;
  root.add(shadow);
  const anchor=new THREE.Vector3(),back=new THREE.Vector3();
  const ray=new THREE.Raycaster(),hits=[];
  const feet=new THREE.Vector3(),toCamera=new THREE.Vector3();
  let yaw=0,elevation=.34,distance=followDistance,action=0,elapsed=0,blend=1;
  function pose(next,dt,snap=false) {
    if (next!==action) {
      if(compatible){
        for (const p of parts) p.from.set(p.position.array);
        blend=0;
      }else{
        for(const p of parts) p.mesh.visible=false;
        parts=surfaces[next];
        for(const p of parts) p.mesh.visible=true;
        blend=1;
      }
      action=next;elapsed=0;
    }
    elapsed+=dt;
    blend=snap?1:Math.min(1,blend+dt/.12);
    const clip=clips[action];
    parts.forEach(({position,from,detail},i)=>{
      const values=position.array;
      clip.sample(i,(elapsed*clip.hz)%clip.duration,values);
      if (blend<1) for (let j=0;j<values.length;j++) values[j]=THREE.MathUtils.lerp(from[j],values[j],blend);
      position.needsUpdate=true;
      detail?.update(hd);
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
  function follow(camera,obstacles) {
    anchor.copy(root.position);anchor.y+=48;
    // Include separate door and prop meshes. Raise the lens if there isn't
    // enough room to frame the player between the camera and a wall.
    function visible({object}) {
      for (let n=object;n;n=n.parent) if (!n.visible) return false;
      return true;
    }
    function clearance(angle) {
      back.set(Math.sin(yaw)*Math.cos(angle),Math.sin(angle),Math.cos(yaw)*Math.cos(angle));
      ray.set(anchor,back);ray.near=1;ray.far=distance;
      hits.length=0;
      ray.intersectObjects(obstacles,true,hits);
      const first=hits.find(visible);
      let length=first ? Math.max(5,first.distance-5) : distance;
      if (length<97) return length;
      // A low wall can obscure the legs even with a clear view of the head.
      feet.copy(root.position);feet.y+=8;
      toCamera.copy(anchor).addScaledVector(back,length).sub(feet);
      ray.far=toCamera.length();
      ray.set(feet,toCamera.normalize());
      hits.length=0;
      ray.intersectObjects(obstacles,true,hits);
      // The foot ray can start inside the supporting shell. Only ignore
      // close low hits on a deck. The eye ray still checks every obstacle.
      const low=hits.find(hit=>visible(hit) && !(hit.object.parent?.userData.supportsPlayer &&
        hit.point.y<=root.position.y+34 && hit.distance<90));
      if (low) length=Math.max(5,length*low.distance/ray.far-5);
      return length;
    }
    let angle=elevation,reach=clearance(angle);
    while (reach<Math.min(distance,97) && angle<1.46) {
      angle=Math.min(1.46,angle+.25);
      reach=clearance(angle);
    }
    camera.position.copy(anchor).addScaledVector(back,reach);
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
  return {root,shade,spawn,follow,update,perform,
    stepPose(walking,dt){pose(walking?1:0,dt);},
    setHD(value){
      hd=value;
      for(const p of parts) p.detail?.update(hd);
      special?.setHD(hd);
    },
    face(p){body.rotation.y=Math.atan2(p.x-root.position.x,p.z-root.position.z);},
    get facing(){return body.rotation.y;},
    get gaitClip(){return action?clips[action]:null;},
    get gaitTime(){return elapsed;},
    get heading(){return yaw;},
    get label(){return ["待机","行走","奔跑"][action];},
    orbit(dx,dy){yaw-=dx*.005;elevation=THREE.MathUtils.clamp(elevation+dy*.004,.06,1.24);},
    zoom(delta){distance=zoomDistance(distance,delta);}
  };
}
