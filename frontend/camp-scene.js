import {requiredTexture,jsonAsset} from "./network.js";
import {watchRenderer} from "./activity.js";
import {assetURL} from "./resources.js";
import * as THREE from "three";
import {hdModels} from "./model-quality.js";
import {actorShadows} from "./hd-light.js";
import {actorFactory} from "./story-actors.js";
import {build} from "./scene-render.js";

// World-space seats in the encampment POL. Actor IDs do not depend on party order.
const seats=[[106,-204,256],[4,-167,170],[-89,-196,116],[-86,-276,80],[89,-270,288]];
const radians=THREE.MathUtils.degToRad;
function api(path) {
  return jsonAsset(assetURL(path));
}

export async function campScene(ui,{pack,camp},party,direction) {
  const scene=new THREE.Scene(),loader=new THREE.TextureLoader(),maps=new Map();
  function texture(id) {
    if (!maps.has(id)) maps.set(id,requiredTexture(loader,ui.texture(id)));
    return maps.get(id);
  }
  async function island() {
    const [model,light]=await Promise.all([api("camp"),requiredTexture(loader,assetURL("camp/light.webp"))]);
    light.flipY=false;light.generateMipmaps=false;light.minFilter=THREE.LinearFilter;
    const textures=await Promise.all(model.maps.map(texture));
    for (const t of textures) {
      t.flipY=true;t.wrapS=t.wrapT=THREE.RepeatWrapping;
    }
    const mesh=build(model.groups,textures,light,{value:true});
    // Preserve partial coverage around the moon and tree canopy.
    for (const {material} of mesh.children) {
      if (!material.uniforms?.cutout.value) continue;
      material.uniforms.cutout.value=false;
      material.defines.SOFT_ALPHA=1;
      material.transparent=true;
      material.depthWrite=false;
    }
    scene.add(mesh);
    ui.result.then(()=>light.dispose());
  }
  async function scenery(id) {
    const model=await api("pol/"+pack+"/"+id);
    const textures=await Promise.all(model.materials.map(async m=>{
      const tex=await texture(m.id);
      tex.flipY=true;
      tex.wrapS=tex.wrapT=THREE.RepeatWrapping;
      return tex;
    }));
    scene.add(build(model.groups,textures,null,{value:true},null,.75));
  }
  const roles=party.map(id=>camp.roles[id]);
  const [make,fire]=await Promise.all([
    // The camp maps the seated C09 to the actor's normal idle slot.
    actorFactory(api,{pack,skins:{},idleMotion:"c09",actions:Object.fromEntries(roles.map(r=>[r,camp.actions[r]]))}),
    Promise.all(camp.fire.map(texture)),island(),scenery(camp.flags[direction])
  ]);
  const actors=party.map((id,i)=>{
    const [x,z,yaw]=seats[id],actor=make(roles[i]);
    actor.root.scale.setScalar(63.5/64);
    actor.root.position.set(x,0,z);
    actor.root.rotation.y=radians(yaw);
    scene.add(actor.root);
    return actor;
  });
  for (const t of fire) t.flipY=false;
  const flame=new THREE.Sprite(new THREE.SpriteMaterial({map:fire[0],blending:THREE.AdditiveBlending,depthWrite:false}));
  flame.position.set(-2.6,28,-237);flame.scale.set(70,76,1);scene.add(flame);
  const renderer=new THREE.WebGLRenderer({antialias:true});
  const canvas=renderer.domElement;
  canvas.className="campScene";
  ui.dialog.prepend(canvas);
  const camera=new THREE.PerspectiveCamera(39,1,1,20000);
  const yaw=radians(603),pitch=radians(-12),focus=new THREE.Vector3(0,20,0);
  const forward=new THREE.Vector3(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),-Math.cos(yaw)*Math.cos(pitch));
  camera.position.copy(focus).addScaledVector(forward,-700);camera.lookAt(focus);
  function resize() {
    const w=ui.dialog.clientWidth,h=ui.dialog.clientHeight;
    renderer.setSize(w,h,false);
    camera.aspect=w/h;
    camera.fov=THREE.MathUtils.radToDeg(2*Math.atan(Math.tan(radians(25))/Math.min(4/3,camera.aspect)));
    camera.updateProjectionMatrix();
  }
  resize();
  window.addEventListener("resize",resize);
  const unwatch=watchRenderer(renderer,resize);
  let elapsed=0;
  ui.result.then(()=>{
    window.removeEventListener("resize",resize);
    for (const t of fire) t.dispose();
    scene.traverse(o=>{
      o.geometry?.dispose();
      o.material?.map?.dispose();
      o.material?.uniforms?.base?.value?.dispose();
      o.material?.dispose();
    });
    unwatch();renderer.dispose();
    renderer.forceContextLoss();
  });
  return dt=>{
    elapsed+=dt;
    for (const actor of actors) {
      actor.setHD(hdModels);
      actor.sample(dt);
    }
    flame.material.map=fire[Math.floor(elapsed*10)%fire.length];
    if(hdModels) actorShadows(renderer,scene,camera);
    renderer.render(scene,camera);
  };
}
