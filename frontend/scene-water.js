import * as T from "three";
import {smallDevice,waterPreference} from "./scene-budget.js";

// Only PAL3 SCN addresses. The underlying animated DDS stays the dominant
// pigment. These tints and phase speeds distinguish sea, river and pond.
const styles={
  M01:[0x389f92,.86],M03:[0x779577,1.15],M04:[0x698f84,1.28],M05:[0x216c9c,1.05],
  M06:[0x347f91,.84],M09:[0x002675,.64],M10:[0x408f81,.88],M16:[0x7ebec9,.8],
  M18:[0x658358,.81],M19:[0x35678c,.9],M22:[0x83b8cf,.57],M23:[0x376ca1,.76],
  M24:[0x415b68,.82],M26:[0x5488a2,.78],Q01:[0x619a80,1],Q02:[0x698e79,.78],
  Q03:[0x407f91,1.15],Q05:[0x448c7d,.8],Q06:[0x6a997b,.9],Q07:[0x5b9b78,.83],
  Q09:[0x408c9d,1],Q10:[0x85bad4,.92],Q11:[0x73a366,.65],Q12:[0x53897d,.81],
  Q13:[0x44606b,.77],Q15:[0x7da8b8,.76],Q16:[0x3095a4,.84],Q17:[0x00649a,.96],
  M05_1:[0x227c95,.95],M05_2:[0x225884,1.14],M06_1:[0x298fad,.91],
  M10_3:[0x51ac87,1.09],M19_4:[0x478ba6,.76],Q01_D:[0x58958b,.94],
  Q01_X:[0x568f76,1.04],Q01_Y:[0x6c9b77,.78],Q09_F:[0x558c70,.84]
};

const waterShader=`
varying vec3 waterPoint;
uniform vec3 waterTint;
uniform vec4 bow,travel;
uniform float waveTime,glint,waterMode;
uniform mat4 reflectedVP;
uniform sampler2D reflectedMap;
vec3 shadeWater(vec3 nativeColor) {
  vec2 p=waterPoint.xz;
  float t=waveTime;
  vec2 slope=sin(mat2(.066,.032,-.024,.108)*p+vec2(t*1.6,-t*1.3))
            +.55*cos(mat2(.11,.053,.063,-.042)*p+t*2.4);
  vec3 n=normalize(vec3(slope.x*.066,1.,slope.y*.066));
  vec3 v=normalize(cameraPosition-waterPoint);
  float edge=pow(1.-clamp(dot(n,v),0.,1.),3.);
  vec3 color=mix(nativeColor,waterTint*(.68+.35*n.y),.19);
  color+=.022*slope.x+.012*slope.y;
  vec3 sky=mix(waterTint,vec3(.73,.85,.92)*glint,.42);
  if(waterMode>1.5) {
    vec4 q=reflectedVP*vec4(waterPoint,1.);
    vec2 st=q.xy/max(q.w,.001)*.5+.5+slope*.007;
    vec2 margin=min(st,1.-st);
    float cover=smoothstep(.0,.045,min(margin.x,margin.y))*step(.0,q.w);
    vec4 image=texture2D(reflectedMap,clamp(st,.001,.999));
    sky=mix(sky,image.rgb,cover*image.a);
  }
  color=mix(color,sky,(waterMode>1.5 ? .24 : .08)+.43*edge);
  float shine=max(0.,dot(reflect(-v,n),normalize(vec3(.31,.73,-.57))));
  color+=vec3(1.,.94,.79)*pow(shine,96.)*.45*glint;
  if(travel.x>0.) {
    vec2 d=p-bow.xy;
    float aft=-dot(d,bow.zw);
    float side=abs(dot(d,vec2(-bow.w,bow.z))-travel.z*aft*.4);
    float scale=travel.w;
    float crest=side-(scale*12.+max(aft,0.)*.27);
    float foam=exp(-abs(crest)*.23/scale)+.24*exp(-side/(22.*scale));
    foam*=smoothstep(-10.,10.,aft)*(1.-smoothstep(48.*scale,210.*scale,aft));
    foam*=.6+.16*sin((aft+travel.y)*.31+slope.y)+.14*slope.x;
    color=mix(color,vec3(.93,.99,1.)*glint,clamp(foam*travel.x,0.,.88));
  }
  return color;
}`;

function analyze(mesh) {
  const g=mesh.geometry,points=g.attributes.position,index=g.index;
  let area=0,flat=0;
  const a=new T.Vector3(),b=a.clone(),c=a.clone();
  for(let j=0;j<index.count;j+=3) {
    a.fromBufferAttribute(points,index.getX(j));
    b.fromBufferAttribute(points,index.getX(j+1)).sub(a);
    c.fromBufferAttribute(points,index.getX(j+2)).sub(a);
    const normal=b.cross(c),weight=normal.length();
    area+=weight;
    if(Math.abs(normal.y)>=.85*weight) flat+=weight;
  }
  if(!area || flat<.7*area) return;
  g.computeBoundingBox();
  return {mesh,area:flat*.5,box:new T.Box3()};
}

// Mirror the eye, forward and up vectors. Clip everything below this surface
// using the near plane of the reflected camera, including custom shaders.
function reflect(camera,y,mirror,matrix) {
  const direction=camera.getWorldDirection(new T.Vector3());
  direction.y*=-1;
  mirror.position.copy(camera.position);
  mirror.position.y=2*y-camera.position.y;
  mirror.up.set(0,1,0).applyQuaternion(camera.quaternion);
  mirror.up.y*=-1;
  mirror.lookAt(direction.add(mirror.position));
  mirror.updateMatrixWorld();
  const plane=new T.Plane(new T.Vector3(0,1,0),-y-.25).applyMatrix4(mirror.matrixWorldInverse);
  const v=new T.Vector4(...plane.normal.toArray(),plane.constant);
  const projection=mirror.projectionMatrix.copy(camera.projectionMatrix),e=projection.elements;
  const corner=new T.Vector4(Math.sign(v.x),Math.sign(v.y),1,1).applyMatrix4(camera.projectionMatrixInverse);
  const dot=v.dot(corner);
  if(dot<1e-6) return false;
  v.multiplyScalar(2/dot);
  e[2]=v.x;e[6]=v.y;e[10]=v.z+1;e[14]=v.w;
  mirror.projectionMatrixInverse.copy(projection).invert();
  matrix.multiplyMatrices(projection,mirror.matrixWorldInverse);
  return true;
}

export function sceneWater(scene,info,meshes,style={}) {
  const candidates=style ? meshes.map(analyze).filter(Boolean) : [];
  const room=info.city+"_"+info.code;
  const [rgb,rate]=styles[room]??styles[room.replace(/A$/,"")]??styles[info.city]??[0x4d948d,1];
  const speed=style?.speed??rate;
  const light=info.night ? .46 : info.indoor || info.city==="M09" ? .66 : 1;
  const tint=new T.Color().setHex(style?.tint?parseInt(style.tint.slice(1),16):rgb,T.LinearSRGBColorSpace).multiplyScalar(light);
  const mirror=new T.PerspectiveCamera(),matrix=new T.Matrix4(),frustum=new T.Frustum();
  const bow=new T.Vector4(0,0,0,0),travel=new T.Vector4(0,0,0,1);
  // GameBox X is the inverse of Unity X. On the fixed Q17 set only the sea moves.
  if(room==="Q17_Q17") {bow.set(-460,-11.6,-1,0);travel.set(.86,0,0,6);}
  const uniform={waveTime:{value:0},waterTint:{value:tint},glint:{value:light},
    reflectedMap:{value:null},reflectedVP:{value:matrix},bow:{value:bow},travel:{value:travel}};
  const stats={surfaces:candidates.length,passes:0,mode:"original",pixels:0};
  for(const c of candidates) {
    const mat=c.mesh.material;
    if(!mat.uniforms.waterMode) {
      Object.assign(mat.uniforms,uniform,{waterMode:{value:0}});
      mat.defines.PAL_WATER=1;
      mat.fragmentShader=waterShader+mat.fragmentShader;
      mat.needsUpdate=true;
    }
    c.mode=mat.uniforms.waterMode;
  }
  let target,last=-Infinity,plane=Infinity,failed=false,previous=0,slow=0,throttled=false;
  function release() {
    for(const c of candidates) c.mode.value=0;
    stats.mode="original";
    target?.dispose();target=null;
    uniform.reflectedMap.value=null;
    stats.pixels=0;last=-Infinity;plane=Infinity;
  }
  function animate(seconds) {
    uniform.waveTime.value=seconds*speed;
    if(room==="Q17_Q17") travel.y=seconds*85;
  }
  function prepare(renderer,camera,now=performance.now(),quality=waterPreference()) {
    if(!candidates.length) return;
    const dt=now-previous;
    previous=now;
    if(dt>0 && dt<1000) slow=T.MathUtils.clamp(slow+(dt>39?2:-1),0,40);
    if(slow>=24) throttled=true;
    else if(slow===0) throttled=false;
    const full=!failed && (quality==="mirror" || quality==="auto" && !smallDevice && !throttled);
    function fallback() {
      stats.mode=quality==="original"?"original":"light";
      for(const c of candidates) c.mode.value=quality==="original"?0:1;
    }
    if(!full && target) release();
    fallback();
    if(!full || !camera.isPerspectiveCamera) return;
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    let best=0,height;
    for(const c of candidates) {
      c.y=undefined;
      const {mesh,box,area}=c;
      let parent=mesh;
      while(parent?.visible) parent=parent.parent;
      if(parent) continue;
      mesh.updateWorldMatrix(true,false);
      box.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
      // Rapids with multiple levels have no single physically valid reflection plane.
      if(box.max.y-box.min.y>2 || box.max.y>=camera.position.y-1 || !frustum.intersectsBox(box)) continue;
      const score=area/(1+box.distanceToPoint(camera.position)**2);
      c.y=(box.min.y+box.max.y)*.5;
      if(score>best) {best=score;height=c.y;}
    }
    if(height==null) {if(target && now-last>1500) {release();fallback();}return;}
    const width=smallDevice?320:576,h=Math.max(96,Math.min(width,Math.round(width/camera.aspect)));
    if(!target || target.height!==h) {
      release();fallback();
      target=new T.WebGLRenderTarget(width,h,{depthBuffer:true,stencilBuffer:false});
      stats.pixels=width*h;
    }
    if(Math.abs(height-plane)>.5 || now-last>=(smallDevice?125:66)) {
      if(!reflect(camera,height,mirror,matrix)) return;
      const saved=renderer.getRenderTarget(),xr=renderer.xr.enabled,shadows=renderer.shadowMap.autoUpdate;
      const visible=meshes.map(m=>m.visible),clear=renderer.autoClear;
      try {
        for(const m of meshes) m.visible=false;
        renderer.xr.enabled=false;renderer.shadowMap.autoUpdate=false;renderer.autoClear=true;
        renderer.setRenderTarget(target);
        renderer.render(scene,mirror);
        uniform.reflectedMap.value=target.texture;
        stats.passes++;last=now;plane=height;
      } catch(error) {
        failed=true;
        console.warn("水面倒影已降级",error);
      } finally {
        meshes.forEach((m,i)=>m.visible=visible[i]);
        renderer.setRenderTarget(saved);
        renderer.xr.enabled=xr;renderer.shadowMap.autoUpdate=shadows;renderer.autoClear=clear;
      }
      if(failed) {release();fallback();return;}
    }
    stats.mode="mirror";
    for(const c of candidates) if(Math.abs(c.y-plane)<=.5) c.mode.value=2;
  }
  return {animate,prepare,release,stats,bow,travel};
}
