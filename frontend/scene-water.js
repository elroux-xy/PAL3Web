import {suspended} from "./activity.js";
import {pressure} from "./render-scale.js";
import {waterGeometry} from "./water-geometry.js";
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
#ifdef PAL_WATER
varying vec3 waterPoint;
uniform vec3 waterTint;
uniform vec4 bow,travel;
uniform float waveTime,glint,waterMode,mirrorY;
uniform mat4 reflectedVP;
uniform sampler2D reflectedMap,belowWater,waterDepth;
uniform vec2 screenSize,nearFar;
uniform bool refractWater;
uniform int impactCount;
uniform vec4 impacts[12];
uniform float impactY[12];
float thickness(vec2 uv,float depth) {
  float d=texture2D(waterDepth,uv).r;
  if(d>=1.) return -1.;
  return nearFar.x*nearFar.y/(nearFar.y-d*(nearFar.y-nearFar.x))-depth;
}
vec3 shadeWater(vec3 nativeColor,vec2 originalUV) {
  vec2 p=waterPoint.xz;
  float t=waveTime;
  vec3 plane=cross(dFdx(waterPoint),dFdy(waterPoint));
  float up=abs(plane.y)/max(length(plane),.000001);
  if(waterMode>2.5 || up<.3) {
    // Follow the native animated UV across the sheet, falling in world Y.
    float streak=sin(originalUV.x*49.+sin(originalUV.x*31.)+.18*waterPoint.y+t*5.);
    return nativeColor*(.98+.045*streak)+vec3(.035,.05,.055)*glint*(.5+.5*streak);
  }
  vec2 slope=sin(mat2(.066,.032,-.024,.108)*p+vec2(t*1.6,-t*1.3))
            +.55*cos(mat2(.11,.053,.063,-.042)*p+t*2.4);
  vec3 n=normalize(vec3(slope.x*.066,1.,slope.y*.066));
  vec3 v=normalize(cameraPosition-waterPoint);
  float edge=pow(1.-clamp(dot(n,v),0.,1.),3.);
  vec3 color=mix(nativeColor,waterTint*(.68+.35*n.y),.19);
  color+=.022*slope.x+.012*slope.y;
  vec3 sky=mix(waterTint,vec3(.73,.85,.92)*glint,.42);
  bool mirror=waterMode>1.5 && abs(waterPoint.y-mirrorY)<.6 && up>.999;
  if(mirror) {
    vec4 q=reflectedVP*vec4(waterPoint,1.);
    vec2 st=q.xy/max(q.w,.001)*.5+.5+slope*.007;
    vec2 margin=min(st,1.-st);
    float cover=smoothstep(.0,.045,min(margin.x,margin.y))*step(.0,q.w);
    vec4 image=texture2D(reflectedMap,clamp(st,.001,.999));
    sky=mix(sky,image.rgb,cover*image.a);
  }
  if(refractWater && up>.85) {
    vec2 st=gl_FragCoord.xy/screenSize;
    float depth=1./gl_FragCoord.w;
    float h=thickness(st,depth);
    if(h>0.) {
      vec2 margin=min(st,1.-st);
      vec2 tap=st+slope*.004*smoothstep(.0,.04,min(margin.x,margin.y))*smoothstep(.0,6.,h);
      float adjacent=thickness(tap,depth);
      // Reject foreground silhouettes and abrupt changes in bottom depth.
      if(adjacent>1. && abs(h-adjacent)<max(6.,.25*h)) {
        float shallow=exp(-h*.023);
        float caustic=pow(max(0.,1.-abs(slope.x+slope.y)),6.);
        vec3 floorColor=texture2D(belowWater,tap).rgb+.1*glint*caustic;
        color=mix(color,floorColor,shallow*.42);
        color=mix(color,waterTint*.68,.28*(1.-shallow));
      }
      color+=vec3(.18,.2,.2)*glint*(1.-smoothstep(.1,6.,h))*(.7+.18*slope.y);
    }
  }
  color=mix(color,sky,(mirror ? .24 : .08)+.43*edge);
  float shine=max(0.,dot(reflect(-v,n),normalize(vec3(.31,.73,-.57))));
  color+=vec3(1.,.94,.79)*pow(shine,96.)*.45*glint;
  float foamLine=0.;
  for(int i=0;i<12;i++) {
    if(i>=impactCount) break;
    if(abs(waterPoint.y-impactY[i])>.6) continue;
    vec2 a=impacts[i].xy,b=impacts[i].zw-a;
    float d=length(p-a-b*clamp(dot(p-a,b)/max(dot(b,b),.01),0.,1.));
    foamLine=max(foamLine,exp(-d*.11)*(.64+.26*sin(d*.62-t*4.+slope.y)+.14*slope.x));
  }
  color=mix(color,vec3(.89,.98,1.)*glint,foamLine);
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
}
#endif
`;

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

// Sample the decoded first frame once. No new requests or permanent canvases.
function palette(texture,tint) {
  if(!texture?.image || texture.isDataTexture) return;
  try {
    const canvas=document.createElement("canvas");
    canvas.width=canvas.height=8;
    const ctx=canvas.getContext("2d");
    ctx.drawImage(texture.image,0,0,8,8);
    const bytes=ctx.getImageData(0,0,8,8).data;
    const rgb=new T.Color(0,0,0);
    let count=0;
    for(let i=0;i<bytes.length;i+=4) if(bytes[i+3]>32) {
      rgb.r+=bytes[i];rgb.g+=bytes[i+1];rgb.b+=bytes[i+2];count++;
    }
    if(count) tint.lerp(rgb.multiplyScalar(1/(255*count)),.48);
  } catch {} // Optional for headless textures and restricted canvas readback.
}

function spray(scene) {
  const geometry=new T.BufferGeometry();
  const positions=new T.Float32BufferAttribute(new Float32Array(12*6*3),3);
  geometry.setAttribute("position",positions);
  const fade=new T.Float32BufferAttribute(new Float32Array(positions.count),1);
  geometry.setAttribute("fade",fade);
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{height:{value:0}},
    vertexShader:`attribute float fade;
      uniform float height;
      varying float opacity;
      void main() {
        opacity=fade;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_PointSize=clamp(height*projectionMatrix[1][1]/gl_Position.w,1.5,8.);
      }`,
    fragmentShader:`varying float opacity;
      void main() {
        float r=length(gl_PointCoord-.5);
        gl_FragColor=vec4(.88,.98,1.,opacity*(1.-smoothstep(.05,.5,r)));
      }`
  });
  const points=new T.Points(geometry,material);
  points.frustumCulled=false;
  points.raycast=()=>{};
  points.name="waterSpray";
  scene.add(points);
  return {
    draw(lines,t,height) {
      let n=0;
      material.uniforms.height.value=height;
      for(const {a,b} of lines) {
        // Seed from the waterline so reordering by camera distance never
        // moves a whole row of drops. Short contacts emit fewer drops.
        const count=Math.min(6,Math.ceil(a.distanceTo(b)/3));
        for(let i=0;i<count;i++) {
          const seed=Math.abs(a.x*.31+b.z*.79+i*2.4);
          const age=(t*(1.7+.35*Math.sin(seed))+seed)%1;
          const f=(i+.5+.43*Math.sin(seed*17))/count;
          const lift=age*(1-age);
          positions.setXYZ(n,a.x+(b.x-a.x)*f+Math.cos(seed)*age*7,
            a.y+lift*(21+8*Math.sin(seed*4)),a.z+(b.z-a.z)*f+Math.sin(seed)*age*7);
          fade.setX(n,lift*2.6);
          n++;
        }
      }
      geometry.setDrawRange(0,n);
      positions.needsUpdate=fade.needsUpdate=true;
      points.visible=n>0;
    },
    points,
    dispose(){points.removeFromParent();geometry.dispose();points.material.dispose();}
  };
}

export function sceneWater(scene,info,meshes,style={},streams=[]) {
  // Only an identified ordinary water slot can supply a receiver.
  const allowed=style && meshes.length && !["M17","M20","M24","Q14"].includes(info.city);
  const surfaces=allowed?[...meshes,...streams]:[];
  const geometry=waterGeometry(meshes,streams);
  const room=info.city+"_"+info.code;
  const [rgb,rate]=styles[room]??styles[room.replace(/A$/,"")]??styles[info.city]??[0x4d948d,1];
  const speed=style?.speed??rate;
  const light=info.night ? .46 : info.indoor || info.city==="M09" ? .66 : 1;
  const tint=new T.Color().setHex(style?.tint?parseInt(style.tint.slice(1),16):rgb,T.LinearSRGBColorSpace);
  const mirror=new T.PerspectiveCamera(),matrix=new T.Matrix4(),frustum=new T.Frustum();
  const bow=new T.Vector4(),travel=new T.Vector4(0,0,0,1);
  if(room==="Q17_Q17") {bow.set(-460,-11.6,-1,0);travel.set(.86,0,0,6);}
  const uniform={waveTime:{value:0},waterTint:{value:tint},glint:{value:light},
    reflectedMap:{value:null},reflectedVP:{value:matrix},bow:{value:bow},travel:{value:travel},
    mirrorY:{value:0},belowWater:{value:null},waterDepth:{value:null},refractWater:{value:false},
    screenSize:{value:new T.Vector2()},nearFar:{value:new T.Vector2()},impactCount:{value:0},
    impacts:{value:Array.from({length:12},()=>new T.Vector4())},impactY:{value:new Float32Array(12)}};
  const stats={surfaces:allowed?meshes.length:0,passes:0,depthPasses:0,targets:0,mode:"original",pixels:0,contacts:0};
  const modes=[],materials=[];
  for(const mesh of surfaces) {
    const mat=mesh.material;
    if(!mat.uniforms.waterMode) {
      Object.assign(mat.uniforms,uniform,{waterMode:{value:0}});
      materials.push(mat);
      mat.fragmentShader=waterShader+mat.fragmentShader;
    }
    modes.push(mat.uniforms.waterMode);
  }
  let target,bottom,particles,last=-Infinity,plane=Infinity,failed=false,previous=0,slow=0;
  let throttled=false,sampled=false,canvas;
  function dropDepth() {
    bottom?.dispose();bottom=null;
    uniform.refractWater.value=false;
    uniform.belowWater.value=uniform.waterDepth.value=null;
    stats.targets=Number(!!target);
  }
  function dropMirror() {
    target?.dispose();target=null;
    uniform.reflectedMap.value=null;
    stats.pixels=0;stats.targets=Number(!!bottom);
    last=-Infinity;plane=Infinity;
  }
  function suspend(){if(suspended) release();}
  function release() {
    if(canvas) for(const mat of materials) {
      delete mat.defines.PAL_WATER;
      mat.needsUpdate=true;
    }
    for(const u of modes) u.value=0;
    stats.mode="original";
    dropDepth();dropMirror();
    particles?.dispose();particles=null;
    uniform.impactCount.value=stats.contacts=0;
    previous=slow=0;throttled=failed=false;
    document.removeEventListener("pal3activity",suspend);
    canvas?.removeEventListener("webglcontextlost",release);
    canvas?.removeEventListener("webglcontextrestored",release);
    canvas=null;
  }
  function animate(seconds) {
    uniform.waveTime.value=seconds*speed;
    if(room==="Q17_Q17") travel.y=seconds*85;
  }
  function prepare(renderer,camera,now=performance.now(),quality=waterPreference()) {
    if(!allowed || suspended) return;
    if(quality==="original") {if(stats.mode!=="original") release();return;}
    if(!canvas) {
      // Compile the extra water path only when selected. Native playback
      // still owns the same animated DDS slot with or without this define.
      for(const mat of materials) {
        mat.defines.PAL_WATER=1;
        mat.needsUpdate=true;
      }
      canvas=renderer.domElement;
      document.addEventListener("pal3activity",suspend);
      canvas.addEventListener("webglcontextlost",release);
      canvas.addEventListener("webglcontextrestored",release);
    }
    if(!sampled) {
      if(!style.tint) palette(meshes[0].material.uniforms.base.value,tint);
      tint.multiplyScalar(light);
      sampled=true;
    }
    const dt=now-previous,level=pressure(renderer);
    previous=now;
    if(dt>0 && dt<=250) slow=T.MathUtils.clamp(slow+(dt>39?2:-1),0,40);
    if(slow>=24) throttled=true;
    else if(slow===0) throttled=false;
    const advanced=quality==="advanced" && !failed && level===0;
    const full=!failed && level<2 && (quality==="mirror" || quality==="advanced" ||
      quality==="auto" && !smallDevice && !throttled);
    stats.mode="light";
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    const g=geometry();
    modes.forEach((u,i)=>u.value=i<meshes.length?1:g.curtains.has(surfaces[i])?3:0);
    stats.pools=g.pools.length;stats.sheets=g.sheets.length;stats.rapids=g.slopes;
    const lines=g.lines.filter(l=>frustum.intersectsSphere(l.bounds));
    lines.sort((a,b)=>a.a.distanceToSquared(camera.position)-b.a.distanceToSquared(camera.position));
    lines.length=Math.min(lines.length,level>=2?3:12);
    stats.contacts=uniform.impactCount.value=lines.length;
    lines.forEach(({a,b,y},i)=>{
      uniform.impacts.value[i].set(a.x,a.z,b.x,b.z);
      uniform.impactY.value[i]=y;
    });
    if(!advanced || !lines.length) {particles?.dispose();particles=null;}
    if(!full || !camera.isPerspectiveCamera) {dropDepth();dropMirror();return;}
    let best=0,height;
    for(const {box,area,y} of g.mirrors) {
      if(y>=camera.position.y-1 || !frustum.intersectsBox(box)) continue;
      // Prefer the active plane when visible areas are almost tied.
      const score=area*(Math.abs(y-plane)<.5?1.2:1)/(1+box.distanceToPoint(camera.position)**2);
      if(score>best) {best=score;height=y;}
    }
    const depth=advanced && g.pools.some(p=>frustum.intersectsBox(p.box));
    if(!depth) {
      dropDepth();
      particles?.dispose();particles=null;
    }
    if(height==null) dropMirror();
    if(!depth && height==null) return;
    const width=smallDevice?320:576,h=Math.max(96,Math.min(width,Math.round(width/camera.aspect)));
    const refresh=height!=null && (!target || target.height!==h || Math.abs(height-plane)>.5 ||
      now-last>=(smallDevice?125:66)*(level?2:1));
    if(refresh || depth) {
      const saved=renderer.getRenderTarget(),xr=renderer.xr.enabled,shadows=renderer.shadowMap.autoUpdate;
      const hidden=[],clear=renderer.autoClear;
      const hide=m=>{if(m.visible){hidden.push(m);m.visible=false;}};
      try {
        surfaces.forEach((m,i)=>{if(modes[i].value) hide(m);});
        if(particles) hide(particles.points);
        for(const node of scene.children) {
          if(node.isPoints || node.isSprite || node.userData.skipWaterPass) hide(node);
        }
        renderer.xr.enabled=false;renderer.shadowMap.autoUpdate=false;renderer.autoClear=true;
        if(refresh && reflect(camera,height,mirror,matrix)) {
          if(target?.height!==h) {
            dropMirror();
            target=new T.WebGLRenderTarget(width,h,{stencilBuffer:false});
            stats.pixels=width*h;
          }
          renderer.setRenderTarget(target);
          renderer.render(scene,mirror);
          uniform.reflectedMap.value=target.texture;
          stats.passes++;last=now;plane=uniform.mirrorY.value=height;
        }
        if(depth) {
          const size=renderer.getDrawingBufferSize(uniform.screenSize.value);
          const w=Math.min(size.x,smallDevice?640:1024),bh=Math.max(1,Math.round(w/camera.aspect));
          const creating=!bottom || bottom.width!==w || bottom.height!==bh;
          if(creating) {
            dropDepth();
            bottom=new T.WebGLRenderTarget(w,bh,{depthTexture:new T.DepthTexture(w,bh),stencilBuffer:false});
          }
          renderer.setRenderTarget(bottom);
          const gl=renderer.getContext();
          if(creating && gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE) throw Error("深度缓冲不可用");
          renderer.render(scene,camera);
          uniform.nearFar.value.set(camera.near,camera.far);
          uniform.belowWater.value=bottom.texture;
          uniform.waterDepth.value=bottom.depthTexture;
          uniform.refractWater.value=true;
          stats.depthPasses++;
        }
      } catch(error) {
        failed=true;
        console.warn("水面已降为轻量波纹",error);
      } finally {
        hidden.forEach(m=>m.visible=true);
        renderer.setRenderTarget(saved);
        renderer.xr.enabled=xr;renderer.shadowMap.autoUpdate=shadows;renderer.autoClear=clear;
      }
      if(failed) {
        dropDepth();dropMirror();
        particles?.dispose();particles=null;
        return;
      }
    }
    if(target) for(let i=0;i<meshes.length;i++) modes[i].value=2;
    if(bottom && lines.length) (particles??=spray(scene)).draw(lines,uniform.waveTime.value,renderer.domElement.height);
    stats.targets=Number(!!bottom)+Number(!!target);
    stats.mode=bottom?"advanced":target?"mirror":"light";
  }
  return {animate,prepare,release,stats,bow,travel,geometry};
}
