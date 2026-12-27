import * as THREE from "three";

// A translucent contact patch, feathered to zero before the edge of the quad.
export function contactShadow(root,radius=24) {
  const shadow=new THREE.Mesh(new THREE.PlaneGeometry(radius*2,radius*1.65),new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
    vertexShader:`varying vec2 coord;
      void main(){coord=2.*uv-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 coord;
      void main(){gl_FragColor=vec4(0.,0.,0.,.53*(1.-smoothstep(.06,1.,length(coord))));}`
  }));
  shadow.name="contactShadow";
  shadow.rotation.x=-Math.PI/2;
  shadow.position.y=.7;
  shadow.raycast=()=>{};
  root.add(shadow);
  return shadow;
}
