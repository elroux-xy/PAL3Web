import * as T from "three";
import {iphone} from "/touch-pad.js";
import {surfaceMap} from "./hd-maps.js";

export function studio(role){
  const size=iphone?512:1024,pcf=iphone?1:2;
  let target,light,depth;
  const projection=new T.Matrix4(),sun=new T.Vector3(-.64,.83,.73).normalize();
  const surface=role ? surfaceMap(role) : null;
  const material=new T.ShaderMaterial({
    name:"HD "+role,side:T.DoubleSide,
    uniforms:{shade:{value:new T.Color()},fade:{value:1},atlas:{value:null},surface:{value:surface},shadowDepth:{value:null},
      sun:{value:sun},lightVP:{value:projection}},
    vertexShader:`
      varying vec2 st;
      varying vec3 eye, N;
      varying vec4 shadowPos;
      uniform mat4 lightVP;
      void main(){
        st=uv;
        vec4 world=modelMatrix*vec4(position,1.);
        vec4 mv=viewMatrix*world;
        shadowPos=lightVP*world;
        eye=-mv.xyz;
        N=normalMatrix*normal;
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader:`
      uniform sampler2D atlas,surface,shadowDepth;
      uniform vec3 sun,shade;
      uniform float fade;
      varying vec2 st;
      varying vec3 eye,N;
      varying vec4 shadowPos;
      float visibility(float nl){
        vec3 q=.5+.5*shadowPos.xyz/shadowPos.w;
        if(any(lessThan(q,vec3(0.)))||any(greaterThan(q,vec3(1.)))) return 1.;
        float z=q.z-.00091-.00135*(1.-max(0.,nl)),v=0.;
        for(int i=-${pcf};i<=${pcf};i++) for(int j=-${pcf};j<=${pcf};j++){
          float d=texture2D(shadowDepth,q.xy+vec2(float(i),float(j))*(1.25/${size}.0)).r;
          v+=smoothstep(-.0007,.0007,d-z);
        }
        return v/${(2*pcf+1)**2}.0;
      }
      void main(){
        vec4 albedo=texture2D(atlas,st);
        if(albedo.a<.45) discard;
        vec3 color=albedo.rgb;
        vec3 orm=texture2D(surface,st).rgb;
        vec2 texel=vec2(st.x,1.-st.y)*256.;
        ${role==="105"?`bool face=texel.x>144.&&texel.y>178.;
        bool skin=face || (texel.x>223.&&texel.y<125.&&orm.g>.89) ||
          (texel.y<42.&&texel.x<174.&&color.r>color.b);`:`
        bool face=texel.x>149. && texel.y>185. && orm.b<.04;
        bool skin=face || orm.g>.89;`}
        vec3 v=normalize(eye),n=N/max(length(N),.00001);
        if(dot(n,v)<0.) n=-n;
        vec3 l=sun,h=normalize(l+v);
        float nl=dot(n,l),nv=clamp(dot(n,v),0.,1.);
        float lit=visibility(nl);
        float metallic=orm.b,rough=orm.g;
        float key=smoothstep(-.36,.93,nl)*mix(.37,1.,lit);
        vec3 fill=mix(vec3(.25,.21,.33),vec3(.51,.59,.77),n.y*.5+.5);
        if(skin) fill=mix(fill,vec3(.69,.46,.49),.54);
        vec3 diffuse=(fill+key*vec3(.72,.64,.56))*orm.r;
        if(face) diffuse=mix(diffuse,vec3(.98,.94,.99),.44*smoothstep(185.,207.,texel.y));
        // Reflect the dyed surface, not a white light layer. In particular
        // a dark lock of hair stays dark even at grazing angles.
        float nh=clamp(dot(h,n),0.,1.);
        float rim=pow(1.-nv,3.)*smoothstep(-.2,.85,dot(n,vec3(.94,.45,.0)));
        float polish=1.-smoothstep(.48,.92,rough);
        float sheen=pow(nh, mix(16.,62.,polish))*polish*.14;
        vec3 rgb=color*(diffuse+lit*(sheen+rim*(skin?.025:.085)));
        // Keep a small catchlight in the eye and a tinted glint on fittings.
        float eyeGloss=face ? 1.-smoothstep(.36,.48,rough) : 0.;
        rgb+=lit*pow(nh,112.)*(vec3(.09)*eyeGloss+metallic*.48*sqrt(color));
        gl_FragColor=vec4(rgb*shade,fade);
        #ifdef OUTFIT_ALPHA
          gl_FragColor.a*=albedo.a;
        #endif
        #include <colorspace_fragment>
      }`
  });
  material.color=material.uniforms.shade.value;
  material.onBeforeRender=()=>{material.uniforms.fade.value=material.opacity;};
  // The shadow camera follows the viewer's key light. Only the actor casts.
  function shadow(renderer,scene,camera,center,radius=47,unit=1){
    if(!target){
      target=new T.WebGLRenderTarget(size,size,{depthTexture:new T.DepthTexture(size,size)});
      material.uniforms.shadowDepth.value=target.depthTexture;
      light=new T.OrthographicCamera(-47,47,47,-47,5,215);
      depth=new T.MeshDepthMaterial({side:T.DoubleSide});
    }
    const previous=renderer.getRenderTarget();
    light.left=light.bottom=-radius;light.right=light.top=radius;
    light.near=5*unit;
    light.far=radius*2+121*unit;
    light.updateProjectionMatrix();
    light.position.copy(center).addScaledVector(sun.clone().applyQuaternion(camera.getWorldQuaternion(new T.Quaternion())),radius+63*unit);
    light.lookAt(center);
    light.updateMatrixWorld();
    projection.multiplyMatrices(light.projectionMatrix,light.matrixWorldInverse);
    renderer.setRenderTarget(target);
    const saved=scene.overrideMaterial;
    try{
      scene.overrideMaterial=depth;
      renderer.clear();
      renderer.render(scene,light);
    }finally{
      scene.overrideMaterial=saved;
      renderer.setRenderTarget(previous);
    }
  }
  return {material,shadow};
}

// One depth pass per viewport. Only remastered bodies participate, so the
// scene's baked lighting, particles and transparent props remain untouched.
const stages=new WeakMap();
export function actorShadows(renderer,scene,camera,unit=1){
  const bodies=[];
  scene.traverseVisible(o=>{if(o.material?.userData.party && o.material.opacity>0) bodies.push(o);});
  if(!bodies.length) return;
  if(!stages.has(renderer)) stages.set(renderer,{...studio(),scene:new T.Scene(),proxies:new WeakMap()});
  const pass=stages.get(renderer),bounds=new T.Box3();
  for(const mesh of bodies){
    mesh.updateWorldMatrix(true,false);
    mesh.geometry.computeBoundingBox();
    bounds.union(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld));
    let proxy=pass.proxies.get(mesh);
    if(!proxy){
      proxy=new T.Mesh(mesh.geometry,pass.material);
      proxy.matrixAutoUpdate=proxy.frustumCulled=false;
      pass.proxies.set(mesh,proxy);
    }
    proxy.geometry=mesh.geometry;
    proxy.matrix.copy(mesh.matrixWorld);
    proxy.matrixWorldNeedsUpdate=true;
    pass.scene.add(proxy);
    const {shadowDepth,lightVP}=pass.material.uniforms;
    Object.assign(mesh.material.uniforms,{shadowDepth,lightVP});
  }
  const sphere=bounds.getBoundingSphere(new T.Sphere());
  pass.shadow(renderer,pass.scene,camera,sphere.center,Math.max(47*unit,sphere.radius+unit),unit);
  pass.scene.clear();
}
