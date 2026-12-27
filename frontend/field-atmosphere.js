import * as T from "three";
import {graphics} from "./graphics.js";
import {pressure} from "./render-scale.js";

// Decorative particles use a deterministic phase, independent of combat rolls.
// One bounded, non-pickable batch per visible room. No extra CPK requests.
function lightMotes(group) {
  const geometry=new T.BufferGeometry();
  const pos=new T.Float32BufferAttribute(new Float32Array(384*3),3);
  const rgba=new T.Float32BufferAttribute(new Float32Array(384*4),4);
  geometry.setAttribute("position",pos);
  geometry.setAttribute("rgba",rgba);
  const material=new T.ShaderMaterial({
    depthWrite:false,transparent:true,blending:T.AdditiveBlending,
    uniforms:{screen:{value:0}},
    vertexShader:`attribute vec4 rgba;
      uniform float screen;varying vec4 tint;
      void main(){
        tint=rgba;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_PointSize=clamp(screen*projectionMatrix[1][1]/gl_Position.w,1.,12.);
      }`,
    fragmentShader:`varying vec4 tint;
      void main(){
        float d=length(gl_PointCoord-.5);
        gl_FragColor=vec4(tint.rgb,tint.a*(1.-smoothstep(.0,.5,d)));
      }`
  });
  const mesh=new T.Points(geometry,material);
  mesh.frustumCulled=false;
  mesh.raycast=()=>{};
  group.add(mesh);
  function update(renderer,list,time,level) {
    let n=0;
    for(const {center:p,kind,height,color,seed} of list) {
      const fire=kind===3;
      const count=(fire?4:14)>>(level>=2?1:0);
      for(let i=0;i<count && n<pos.count;i++) {
        const age=(time*(fire?.74:.32)+i*.618+seed)%1;
        const angle=i*2.4+time*(fire?1.6:.7)+seed;
        const radius=fire?age*height*.24:(kind===2?25:39)*(.72+.27*Math.cos(i*3.7));
        pos.setXYZ(n,p.x+radius*Math.cos(angle),p.y+age*height,p.z+radius*Math.sin(angle));
        rgba.setXYZW(n,...color,.77*Math.sin(Math.PI*age));
        n++;
      }
    }
    material.uniforms.screen.value=renderer.domElement.height*1.25;
    geometry.setDrawRange(0,n);
    pos.needsUpdate=rgba.needsUpdate=true;
    return n;
  }
  return {update,dispose(){mesh.removeFromParent();material.dispose();geometry.dispose();}};
}

// The mechanism still owns the original poisonfog.par emitter and collisions.
function mist(group,{root,map}) {
  const layers=[0,1].map(i=>{
    const material=new T.SpriteMaterial({map,color:0x92c76e,transparent:true,depthWrite:false,
      blending:T.AdditiveBlending});
    const sprite=new T.Sprite(material);
    sprite.raycast=()=>{};
    group.add(sprite);
    return sprite;
  });
  return {update(t,eye,level){
    const distance=eye.distanceTo(root.position);
    layers.forEach((s,i)=>{
      s.visible=root.visible && distance>38 && distance<620 && (level<2 || !i);
      if(!s.visible) return;
      const phase=t*(i?.56:.31)+i*3;
      s.position.copy(root.position).add(new T.Vector3(12*Math.sin(phase),14+12*i+4*Math.cos(phase),7*Math.cos(phase)));
      s.scale.set(82+i*35,52+i*18,1);
      s.material.rotation=.14*Math.sin(phase);
      s.material.opacity=(.115+.025*Math.sin(phase))*T.MathUtils.smoothstep(distance,38,126);
    });
  },dispose(){for(const s of layers){s.removeFromParent();s.material.dispose();}}};
}

export function atmosphere(scene,lights) {
  const group=new T.Group(),sources=[],fogs=[],visible=[];
  const frustum=new T.Frustum(),matrix=new T.Matrix4();
  let particles;
  const stats={particles:0,fog:0};
  group.name="fieldAtmosphere";
  group.userData.skipWaterPass=true;
  scene.add(group);
  function add(root,item,offset=[0,0,0],surface) {
    const {kind,objectId}=item,fire=kind===3;
    const color=fire?[1,.53,.18]:kind===2?[1,.82,.34]:kind===4?[.55,.92,1]:[.52,.82,1];
    const height=fire?item.height:kind===2?52:36;
    const anchor=new T.Vector3(...offset);
    // The portal mesh is scaled and lies flat. Raise the light in world units.
    lights.add(root,offset,color,fire?58+height:100,fire?.14:.076,{
      phase:objectId,rise:fire?height*.4:9,flameHeight:fire?height:0
    });
    const bounds=new T.Sphere(new T.Vector3(),height+45);
    sources.push({root,kind,color,height,anchor,center:bounds.center,bounds,surface,seed:objectId*.37});
  }
  function fog(root,map){fogs.push({root,map});}
  function clear() {
    particles?.dispose();particles=null;
    for(const f of fogs) {f.layer?.dispose();f.layer=null;}
    stats.particles=stats.fog=0;
  }
  function prepare(renderer,camera,t) {
    camera.updateMatrixWorld();
    lights.prepare(renderer,camera,t);
    const on=graphics("environment")==="enhanced";
    const level=pressure(renderer);
    group.visible=on;
    visible.length=0;
    if(on) frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    for(const e of sources) {
      if(e.surface) e.surface.material.opacity=on?.94+.06*Math.sin(t*6+e.seed):1;
      if(!on || !e.root.visible) continue;
      e.root.localToWorld(e.center.copy(e.anchor));
      e.distance=e.center.distanceToSquared(camera.position);
      if(e.distance<(level>=2?360:820)**2 && frustum.intersectsSphere(e.bounds)) visible.push(e);
    }
    if(!on || level>=3) {clear();return;}
    visible.sort((a,b)=>a.distance-b.distance);
    stats.particles=visible.length?(particles??=lightMotes(group)).update(renderer,visible,t,level):0;
    if(!visible.length && particles) {particles.dispose();particles=null;}
    stats.fog=0;
    for(const f of fogs) {
      if(!f.root.visible || f.root.position.distanceToSquared(camera.position)>620**2) {
        f.layer?.dispose();f.layer=null;
      } else {
        (f.layer??=mist(group,f)).update(t,camera.position,level);
        stats.fog++;
      }
    }
  }
  function dispose() {
    clear();lights.dispose();
    group.removeFromParent();
    sources.length=fogs.length=0;
  }
  return {add,fog,prepare,dispose,stats};
}
