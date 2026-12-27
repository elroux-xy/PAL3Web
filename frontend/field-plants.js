import * as T from "three";
import {graphics,smallDevice} from "./graphics.js";
import {pressure} from "./render-scale.js";
import {detailInstances} from "./scene-details.js";
import {plantSites} from "./plant-sites.js";
import {herbNames,curvedCards} from "./plant-cards.js";
import {plantGeometry} from "./plant-geometry.js";
import {plantMotion,plantBend} from "./plant-motion.js";

export function coverMaterial(uniforms,atlas,enabled) {
  return new T.ShaderMaterial({
    uniforms:{...uniforms,light:{value:atlas},enabled},defines:atlas?{BAKED:1}:{},side:T.DoubleSide,
    vertexShader:`
      ${plantBend}
      uniform vec3 viewer;
      uniform float rangeScale;
      attribute vec4 pigment;
      attribute float flex;
      varying vec3 shade;
      varying vec2 lightUV;
      void main(){
        vec3 root=instanceMatrix[3].xyz;
        float level=floor(instanceColor.z);
        float rank=fract(instanceColor.z);
        float radius=(305.+rank*305.)*rangeScale;
        float amount=1.-smoothstep(radius-84.,radius,distance(root,viewer));
        if(amount<=0.) {gl_Position=vec4(2.,2.,2.,1.);return;}
        vec3 point=(instanceMatrix*vec4(position,1.)).xyz;
        point+=plantOffset(root,level,flex);
        lightUV=instanceColor.xy;
        float region=sin(root.x*.078)+cos(root.z*.061);
        vec3 petals=region>.6?vec3(1.,.72,.27):region<-.45?vec3(1.,.65,.75):vec3(1.);
        shade=pigment.rgb*mix(vec3(1.),petals,pigment.a)*(.81+.21*rank);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(mix(root,point,amount),1.);
      }`,
    fragmentShader:`
      uniform sampler2D light;
      uniform bool enabled;
      varying vec3 shade;
      varying vec2 lightUV;
      void main(){
        vec3 c=shade;
        #ifdef BAKED
          if(enabled) c*=2.*texture2D(light,lightUV).rgb;
        #endif
        gl_FragColor=vec4(c,1.);
      }`
  });
}

// Shared prototype buffers, per-cell transforms and atlas coordinates.
// The main camera selects the population once, before the reflection pass.
export function detailBatches(group,material,stats,prototype,generate) {
  const batches=new Map(),geometry=new Map();
  generate((kind,p)=>{
    const size=kind==="grass"?252:420;
    const id=[kind,Math.floor(p.x/size),Math.floor(p.z/size),p.level].join("/");
    if(!batches.has(id)) batches.set(id,{kind,sites:[]});
    batches.get(id).sites.push(p);
    stats.count++;
    stats.species[kind]=(stats.species[kind]??0)+1;
  });
  const m=new T.Matrix4(),uv=new T.Color(),box=new T.Box3(),point=new T.Vector3();
  for(const {kind,sites} of batches.values()) {
    if(!geometry.has(kind)) geometry.set(kind,prototype(kind));
    const mesh=detailInstances(geometry.get(kind),material,sites.length);
    mesh.name=kind;
    box.makeEmpty();
    sites.sort((a,b)=>b.rank-a.rank);
    sites.forEach(({x,y,z,angle,size,slopeX,slopeZ,lean=0,s,t,level,rank,lift=-.36},i)=>{
      point.setScalar(size);
      if(kind==="ivy" && rank<.5) point.x=-size;
      m.makeRotationY(angle).scale(point);
      const e=m.elements;
      e[4]=e[8]*lean;e[6]=e[10]*lean;
      e[1]=e[0]*slopeX+e[2]*slopeZ;
      e[9]=e[8]*slopeX+e[10]*slopeZ;
      m.setPosition(x,y+lift,z);
      mesh.setMatrixAt(i,m);
      mesh.setColorAt(i,uv.setRGB(s,t,level+rank));
      box.expandByPoint(point.set(x,y,z));
    });
    mesh.boundingSphere=box.getBoundingSphere(new T.Sphere());
    mesh.boundingSphere.radius+=44;
    group.add(mesh);
  }
  stats.batches=group.children.length;
  return ()=>{
    for(const g of geometry.values()) g.dispose();
    for(const mesh of group.children) mesh.dispose();
    material.dispose();
  };
}

export function updateRange(cover,viewer,quality,rangeScale,now) {
  const clock=rangeScale.clock;
  const target=[1,.86,.74,.62][quality];
  rangeScale.value=clock==null?target:T.MathUtils.damp(rangeScale.value,target,3,Math.max(0,now-clock));
  rangeScale.clock=now;
  for(const mesh of cover.children) {
    const d=mesh.boundingSphere.distanceToPoint(viewer)/rangeScale.value;
    mesh.visible=d<610;
    if(!mesh.visible) continue;
    // The unused suffix is already fully faded in the vertex shader.
    const ranks=mesh.instanceColor;
    let lo=0,hi=ranks.count;
    while(lo<hi) {
      const i=(lo+hi)>>1;
      if(305+(ranks.getZ(i)%1)*305>d) lo=i+1;
      else hi=i;
    }
    mesh.count=lo;
  }
}

export function scenePlants(info,scene,main,names,layers,rules,people,atlas,enabled) {
  const key=info.city+"_"+info.code,allowed=herbNames(key);
  if(!rules && !allowed.length) return;
  const motion=plantMotion(),viewer=new T.Vector3();
  const cover=new T.Group(),herbs=new T.Group(),rangeScale={value:1};
  const stats={count:0,batches:0,cards:0,species:{},walkers:0};
  let leader,level,release,cards;
  function switchCards(on) {
    if(on && !cards) {
      cards=[];
      names.forEach((name,i)=>{
        if(!allowed.includes(name)) return;
        const card=curvedCards(main.children[i],layers,motion.uniforms);
        if(!card) return;
        cards.push(card);herbs.add(card.mesh);
        stats.cards+=card.count;
      });
    }
    if(cards && herbs.visible!==on) {
      herbs.visible=on;
      for(const {source} of cards) source.material.visible=!on;
    }
  }
  herbs.visible=cover.visible=false;
  scene.add(cover,herbs);
  return {
    stats,cover,herbs,
    follow(root,floor){leader=root;level=floor;},
    prepare(renderer,camera,now) {
      const mode=graphics("plants");
      switchCards(mode==="motion" || mode==="full");
      cover.visible=!!rules && (mode==="wild" || mode==="full");
      if(cover.visible && !release) {
        const material=coverMaterial({...motion.uniforms,viewer:{value:viewer},rangeScale},atlas,enabled);
        release=detailBatches(cover,material,stats,plantGeometry,
          emit=>plantSites(key,main.children,names,layers,rules,emit));
      }
      if(!cover.visible && !herbs.visible) return;
      camera.getWorldPosition(viewer);
      const quality=Math.max(pressure(renderer),smallDevice?1:0);
      motion.update(now,leader,level,people,viewer,quality?1:4);
      stats.walkers=motion.uniforms.plantCount.value;
      if(!cover.visible) return;
      updateRange(cover,viewer,quality,rangeScale,now);
    },
    dispose() {
      cover.removeFromParent();herbs.removeFromParent();
      switchCards(false);
      for(const mesh of herbs.children) {mesh.material.dispose();mesh.geometry.dispose();}
      release?.();
    }
  };
}
