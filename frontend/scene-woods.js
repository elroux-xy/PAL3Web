import * as T from "three";
import {graphics,smallDevice} from "./graphics.js";
import {pressure} from "./render-scale.js";
import {treeGeometry} from "./tree-geometry.js";
import {forestFloor} from "./forest-floor.js";

// In M26 the original cards already render from either side. Dither only
// fragments between a tracked actor and the camera, never its background.
export const starSight=`
  uniform vec3 starFeet[11];
  uniform int starCount;
  bool inSight(vec3 world) {
    float mask=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
    for(int i=0;i<11;i++) {
      if(i>=starCount) break;
      vec3 chest=starFeet[i]+vec3(0.,30.,0.);
      vec3 axis=cameraPosition-chest,offset=world-chest;
      float t=dot(axis,offset)/max(1.,dot(axis,axis));
      if(t<=0. || t>=1.) continue;
      vec3 gap=offset-axis*t;
      gap.y*=.64;
      if(mask>=smoothstep(29.,58.,length(gap))) return true;
    }
    return false;
  }
`;

function watchStars(people,uniforms) {
  const feet=Array.from({length:11},()=>new T.Vector3());
  const count={value:0},history=new Map();
  uniforms.starFeet={value:feet};uniforms.starCount=count;
  return (leader,now)=>{
    count.value=0;
    if(!leader?.visible) {history.clear();return 0;}
    feet[count.value++].copy(leader.position);
    for(const n of people.children) {
      const role=Number(n.userData.role);
      if(!Number.isInteger(role) || role<415 || role>424) continue;
      if(!people.visible || !n.visible) {history.delete(n);continue;}
      const h=history.get(n)??{last:n.position.clone(),until:-1};
      const d=h.last.distanceToSquared(n.position);
      if(d>2500 || now<h.time) h.until=-1;
      else if(d>.0001) h.until=now+.18;
      h.time=now;h.last.copy(n.position);history.set(n,h);
      if((n.userData.isEscaping || h.until>=now) && count.value<feet.length)
        feet[count.value++].copy(n.position);
    }
    return count.value;
  };
}

function replacement(mat,uniforms,star) {
  return new T.ShaderMaterial({
    vertexShader:mat.vertexShader,fragmentShader:mat.fragmentShader,
    uniforms:{...mat.uniforms,...uniforms},defines:{...mat.defines,[star?"PAL_STAR":"PAL_WOOD"]:1},
    side:mat.side,transparent:mat.transparent,depthWrite:mat.depthWrite
  });
}

export function sceneWoods(info,scene,main,names,layers,{groups,plants,scatter},people,atlas,enabled,waterMeshes) {
  const key=info.city+"_"+info.code,star=key==="M26_1";
  const ground=!!(plants || scatter);
  if(!ground && !star && !groups.some(g=>g.wood)) return;
  // Retain the small placement rules, not the base64 POL buffers.
  const data={plants,scatter,groups:groups.map(({wood})=>({wood}))};
  const stats={count:0,batches:0,species:{},sections:0,targets:0};
  const uniforms={woodClock:{value:0}},watch=star?watchStars(people,uniforms):null;
  const canopy=new T.Group(),floor=new T.Group();
  canopy.visible=floor.visible=false;
  scene.add(canopy,floor);
  let leader,debris;
  const originals=[],materials=[];
  function grow() {
    data.groups.forEach(({wood},i)=>{
      const source=main.children[i];
      const screen=star && ["m26-01","m26-05","m26-06"].includes(names[i]);
      if(!wood && !screen || !source.visible || !source.material.visible || !source.material.uniforms?.base?.value) return;
      const part=screen?{geometry:[source.geometry],changed:0}:treeGeometry(source,wood);
      if(!part) return;
      const mat=replacement(source.material,uniforms,screen);
      materials.push(mat);
      for(const geometry of part.geometry) {
        const mesh=new T.Mesh(geometry,mat);
        mesh.name=names[i];mesh.raycast=()=>{};
        canopy.add(mesh);
      }
      stats.sections+=part.changed;
      originals.push(source.material);
    });
    // Each successful replacement includes the entire source batch.
    // Original objects, their raycasts and their bounds stay in place.
    for(const mat of originals) mat.visible=false;
    canopy.visible=true;
  }
  function clear() {
    for(const mat of originals) mat.visible=true;
    if(!star) for(const mesh of canopy.children) mesh.geometry.dispose();
    for(const mat of materials) mat.dispose();
    originals.length=materials.length=stats.sections=stats.targets=0;
    canopy.clear();canopy.visible=false;
    watch?.(null,0);
  }
  function clearFloor() {
    debris?.dispose();debris=null;
    floor.clear();floor.visible=false;
    stats.count=stats.batches=0;stats.species={};
  }
  return {
    stats,canopy,floor,
    follow(root){leader=root;},
    prepare(renderer,camera,now) {
      const mode=graphics("woods"),trees=mode==="enhanced" || mode==="trees";
      if(trees!==canopy.visible) {
        if(trees) grow();
        else clear();
      }
      if(trees) {
        uniforms.woodClock.value=now;
        if(star) stats.targets=watch(leader,now);
      }
      const show=ground && (mode==="enhanced" || mode==="ground");
      if(!show) {if(debris) clearFloor();return;}
      if(!debris) {
        const water=waterMeshes[0]?.geometry.attributes.position.getY(0)??-Infinity;
        debris=forestFloor(floor,key,main,names,layers,data,water,atlas,enabled,stats);
        floor.visible=true;
      }
      debris.prepare(camera,Math.max(pressure(renderer),smallDevice?1:0),now);
    },
    dispose() {
      clear();clearFloor();
      canopy.removeFromParent();floor.removeFromParent();
    }
  };
}
