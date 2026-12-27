import * as T from "three";
import {graphics,smallDevice} from "./graphics.js";
import {pressure} from "./render-scale.js";

// Field units. Actor roots are at the feet. Reject hidden or off-screen
// subjects without moving the authored camera or its orbit pivot.
export function fieldFocus() {
  const point=new T.Vector3(),screen=point.clone(),previous=point.clone(),rotation=new T.Quaternion();
  let last=0,focus=0;
  function depth(camera,p,framed=true) {
    if(!p) return 0;
    const eye=screen.copy(p).applyMatrix4(camera.matrixWorldInverse);
    const z=-eye.z;
    if(!(z>camera.near && z<camera.far)) return 0;
    screen.applyMatrix4(camera.projectionMatrix);
    return !framed || Math.max(Math.abs(screen.x),Math.abs(screen.y))<.98?z:0;
  }
  function subject(camera,root,height) {
    if(!root) return 0;
    for(let n=root;n;n=n.parent) if(!n.visible) return 0;
    root.getWorldPosition(point);
    point.y+=height;
    return depth(camera,point);
  }
  function update(camera,{boat,hull,object,locked,speaker,leader,pivot,distance},now) {
    camera.updateMatrixWorld();
    const ship=boat && hull?.visible && depth(camera,hull.localToWorld(boat.getCenter(point)));
    const z=ship || subject(camera,object,0) ||
      subject(camera,locked,30) || subject(camera,speaker,32) || subject(camera,leader,34) ||
      depth(camera,pivot,false) || (distance>camera.near && distance<camera.far?distance:0);
    if(!z) {focus=0;return 0;}
    const dt=now-last;
    if(!focus || dt<0 || dt>400 || previous.distanceTo(camera.position)>Math.max(90,focus*.42) ||
        rotation.angleTo(camera.quaternion)>.62) focus=z;
    else if(Math.abs(z-focus)>3) focus+=(z-focus)*(1-Math.exp(-dt/115));
    previous.copy(camera.position);
    rotation.copy(camera.quaternion);
    last=now;
    return focus;
  }
  return {update,reset(){focus=0;}};
}

const vertexShader=`
  varying vec2 coord;
  void main(){ coord=uv;gl_Position=vec4(position.xy,0.,1.); }`;
const shared=`
  varying vec2 coord;
  uniform sampler2D image,depthMap;
  uniform vec2 clip,pixel;
  uniform float focus;
  float eye(vec2 p) {
    float d=texture2D(depthMap,p).x;
    return clip.x*clip.y/(clip.y-(clip.y-clip.x)*d);
  }
  float blur(float z) {
    float delta=(z-focus)/max(60.,focus);
    return smoothstep(.12,.74,abs(delta))*sign(delta);
  }`;
const reduce=shared+`
  uniform float side;
  void main() {
    float z=eye(coord),amount=blur(z);
    if(abs(amount)<.01 || side*amount<0.) {
      gl_FragColor=vec4(texture2D(image,coord).rgb,0.);
      return;
    }
    // Half-resolution taps reject depth jumps and the opposite side of focus.
    vec3 center=texture2D(image,coord).rgb;
    vec3 sum=center;
    float weight=1.;
    #ifdef FINE
      const int taps=12;
    #else
      const int taps=6;
    #endif
    for(int i=0;i<taps;i++) {
      float t=float(i)+.5,angle=2.39996*t;
      vec2 p=coord+pixel*vec2(cos(angle),sin(angle))*sqrt(t/float(taps))*abs(amount);
      float sampleZ=eye(p);
      float w=1.-smoothstep(.08,.32,abs(z-sampleZ)/max(z,1.));
      if(side!=0. && (sampleZ-focus)*side<=0.) w=0.;
      sum+=min(texture2D(image,p).rgb,center+.46)*w;
      weight+=w;
    }
    gl_FragColor=vec4(sum/weight,abs(amount));
  }`;
const combine=shared+`
  uniform sampler2D distant;
  #ifdef FINE
    uniform sampler2D foreground;
  #endif
  void main() {
    vec4 source=texture2D(image,coord);
    float z=eye(coord),amount=blur(z);
    // A filtered half-res texel can span two surfaces even after the taps
    // rejected the other one. Keep a narrow sharp rim across these edges.
    vec2 k=2./vec2(textureSize(depthMap,0));
    float gap=max(max(abs(eye(coord+k)-z),abs(eye(coord-k)-z)),
                  max(abs(eye(coord+vec2(k.x,-k.y))-z),abs(eye(coord+vec2(-k.x,k.y))-z)));
    vec4 soft=texture2D(distant,coord);
    #ifdef FINE
      if(amount<0.) soft=texture2D(foreground,coord);
    #endif
    float weight=min(abs(amount),soft.a)*(1.-smoothstep(.12,.35,gap/z));
    gl_FragColor=vec4(mix(source.rgb,soft.rgb,weight),source.a);
  }`;

function pipeline(w,h,fine,space) {
  const color=new T.WebGLRenderTarget(w,h,{depthTexture:new T.DepthTexture(w,h)});
  // The pinned Three renderer converts built-in actor shaders only on screen
  // and display targets. Keep their sRGB output alongside POL's raw bytes.
  // Explicit RGBA8 prevents a second conversion in the framebuffer/sampler.
  color.isXRRenderTarget=true;
  color.texture.colorSpace=space;
  color.texture.internalFormat="RGBA8";
  // Each tap must see exactly the texel whose depth passed the rejection.
  color.texture.minFilter=color.texture.magFilter=T.NearestFilter;
  const half=()=>new T.WebGLRenderTarget(Math.ceil(w/2),Math.ceil(h/2),{depthBuffer:false});
  const far=half(),near=fine?half():null;
  const uniforms={
    image:{value:color.texture},depthMap:{value:color.depthTexture},
    clip:{value:new T.Vector2()},focus:{value:0},side:{value:0},
    pixel:{value:new T.Vector2(1/w,1/h).multiplyScalar(T.MathUtils.clamp(h/110,2,9)*(fine?1:.7))},
    distant:{value:far.texture},foreground:{value:near?.texture}
  };
  const material=fragmentShader=>new T.ShaderMaterial({vertexShader,fragmentShader,uniforms,
    defines:fine?{FINE:1}:{},depthTest:false,depthWrite:false,toneMapped:false});
  const blur=material(reduce),output=material(combine);
  const quad=new T.Mesh(new T.PlaneGeometry(2,2),blur),camera=new T.OrthographicCamera();
  quad.frustumCulled=false;
  let ready=false;
  function render(r,c,draw,z) {
    if(!ready) {
      const gl=r.getContext();
      for(const target of [far,near,color]) if(target) {
        r.setRenderTarget(target);
        if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE) throw Error("framebuffer");
      }
      ready=true;
    }
    uniforms.focus.value=z;
    uniforms.clip.value.set(c.near,c.far);
    r.setRenderTarget(color);
    draw();
    quad.material=blur;
    r.setRenderTarget(far);
    uniforms.side.value=fine?1:0;
    r.render(quad,camera);
    if(near) {
      r.setRenderTarget(near);
      uniforms.side.value=-1;
      r.render(quad,camera);
    }
    r.setRenderTarget(null);
    quad.material=output;
    r.render(quad,camera);
  }
  function dispose() {
    color.dispose();far.dispose();near?.dispose();
    quad.geometry.dispose();blur.dispose();output.dispose();
  }
  return {w,h,fine,render,dispose};
}

// One owner per map. The reflected camera, preview, DOM overlays and combat
// renderer never enter this path. A rejected framebuffer is not retried per frame.
export function fieldLens() {
  const focus=fieldFocus(),stats={mode:"off",targets:0,focus:0};
  let pass,failed=false;
  function dispose() {
    pass?.dispose();
    pass=null;
    focus.reset();
    Object.assign(stats,{mode:"off",targets:0,focus:0});
  }
  function draw(r,c,paint,context) {
    const quality=graphics("depth"),load=pressure(r);
    const {width:w,height:h}=r.domElement;
    const blocked=quality==="off" || context.paused || document.querySelector(".graphicsPanel[open]") || load>=2 || failed ||
      !c.isPerspectiveCamera || !r.capabilities.isWebGL2 || r.getRenderTarget() ||
      !w || !h || w*h>(smallDevice?1450000:3400000) || w>r.capabilities.maxTextureSize ||
      h>r.capabilities.maxTextureSize || r.getContext().isContextLost();
    if(blocked) {
      if(pass) dispose();
      if(quality==="off") failed=false;
      return paint();
    }
    const fine=quality==="enhanced" && !smallDevice && !load;
    if(pass && (pass.w!==w || pass.h!==h || pass.fine!==fine)) dispose();
    const z=focus.update(c,context,performance.now());
    if(!z) {dispose();return paint();}
    try {
      pass??=pipeline(w,h,fine,r.outputColorSpace);
      pass.render(r,c,paint,z);
      stats.mode=fine?"enhanced":"light";
      stats.targets=fine?3:2;
      stats.focus=z;
      return;
    } catch(error) {
      failed=true;
      dispose();
      console.warn("景深不可用，恢复清晰画面",error);
    } finally {
      if(r.getRenderTarget()) r.setRenderTarget(null);
    }
    paint();
  }
  return {draw,dispose,stats,cut:focus.reset};
}
