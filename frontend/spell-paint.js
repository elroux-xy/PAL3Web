// One world-space stream for the battle. A single premultiplied blend handles
// both emissive strokes (zero coverage) and occluding dust or crystal facets.
// Keep native screen-space quads, models, atlas flags and depth tests intact.
import * as T from "three";

export function spellPaint(scene,camera) {
  const limit=1024,stride=11;
  const geometry=new T.BufferGeometry();
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.DoubleSide,
    blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneMinusSrcAlphaFactor,
    vertexShader:`attribute vec4 tint;
      attribute vec2 brush;
      varying vec4 ink;
      varying vec2 coord,style;
      void main(){
        coord=uv; ink=tint; style=brush;
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`varying vec4 ink;
      varying vec2 coord,style;
      void main(){
        float x=abs(coord.x),y=abs(coord.y);
        float mask;
        vec3 rgb=ink.rgb;
        if(style.x<.5){
          mask=pow(max(0.,1.-dot(coord,coord)),2.);
        }else if(style.x<1.5){
          mask=1.-smoothstep(.02,1.,x);
        }else{
          // Taper ice to a point. Broader, chipped silhouettes for rocks.
          float edge=style.x<2.5 ? x+y : max(x*.94+y*.47,.46*x+y*.91);
          mask=1.-smoothstep(.88,1.,edge);
          rgb*=coord.x>.24*coord.y ? .64 : 1.;
          if(coord.y>.5+.4*coord.x) rgb=mix(rgb,vec3(1.),.34);
        }
        float alpha=ink.a*mask;
        gl_FragColor=vec4(rgb*alpha,alpha*style.y);
      }`
  });
  material.forceSinglePass=true;
  const mesh=new T.Mesh(geometry,material);
  mesh.frustumCulled=false;
  mesh.renderOrder=11.5;
  mesh.raycast=()=>{};
  mesh.userData.skipWaterPass=true;
  const right=new T.Vector3(),up=new T.Vector3();
  // Constructors use random UUIDs. Create the handle before combat rolls
  // for both presets, but allocate its arrays only on the first stroke.
  const stream=new T.InterleavedBuffer(undefined,stride);
  let count=0;
  function allocate(){
    stream.array=new Float32Array(limit*4*stride);
    stream.count=limit*4;
    stream.setUsage(T.DynamicDrawUsage);
    for(const [name,size,offset] of [["position",3,0],["uv",2,3],["tint",4,5],["brush",2,9]])
      geometry.setAttribute(name,new T.InterleavedBufferAttribute(stream,size,offset));
    const index=[];
    for(let n=0;n<limit*4;n+=4) index.push(n,n+1,n+2,n,n+2,n+3);
    geometry.setIndex(index);
  }
  function vertex(i,pos,u,v,color,alpha,shape,cover){
    const a=stream.array;
    a[i++]=pos.x;a[i++]=pos.y;a[i++]=pos.z;a[i++]=u;a[i++]=v;
    a[i++]=color[0];a[i++]=color[1];a[i++]=color[2];
    a[i++]=alpha;a[i++]=shape;a[i]=cover;
  }
  function quad(a,b,c,d,color,alpha,shape,cover){
    if(count>=limit || alpha<=.001) return;
    if(!stream.array) allocate();
    const i=count++*4*stride;
    vertex(i,a,-1,-1,color,alpha,shape,cover);
    vertex(i+stride,b,1,-1,color,alpha,shape,cover);
    vertex(i+stride*2,c,1,1,color,alpha,shape,cover);
    vertex(i+stride*3,d,-1,1,color,alpha,shape,cover);
  }
  const a=new T.Vector3(),b=a.clone(),c=a.clone(),d=a.clone(),w=a.clone(),h=a.clone();
  // Camera-facing ellipse or faceted fragment. Dimensions are half sizes.
  function card(p,width,height,color,alpha,shape=0,cover=0,angle=0) {
    const co=Math.cos(angle),si=Math.sin(angle);
    w.copy(right).multiplyScalar(width*co).addScaledVector(up,width*si);
    h.copy(up).multiplyScalar(height*co).addScaledVector(right,-height*si);
    a.copy(p).sub(w).sub(h);b.copy(p).add(w).sub(h);
    c.copy(p).add(w).add(h);d.copy(p).sub(w).add(h);
    quad(a,b,c,d,color,alpha,shape,cover);
  }
  function line(p,q,width,color,alpha,floor=false,cover=0){
    w.subVectors(q,p);
    if(floor) w.set(-w.z,0,w.x);
    else {
      const dx=w.dot(right),dy=w.dot(up);
      w.copy(right).multiplyScalar(-dy).addScaledVector(up,dx);
    }
    w.setLength(width);
    a.copy(p).sub(w);b.copy(p).add(w);c.copy(q).add(w);d.copy(q).sub(w);
    quad(a,b,c,d,color,alpha,1,cover);
  }
  function begin(view=camera){
    count=0;
    right.set(1,0,0).applyQuaternion(view.quaternion);
    up.set(0,1,0).applyQuaternion(view.quaternion);
  }
  function flush(){
    if(!count) {mesh.removeFromParent();return;}
    if(!mesh.parent) scene.add(mesh);
    geometry.setDrawRange(0,count*6);
    stream.clearUpdateRanges();
    stream.addUpdateRange(0,count*4*stride);
    stream.needsUpdate=true;
  }
  return {card,line,begin,flush,
    append(draw,ms){
      const start=count;
      try {draw(this,ms);}
      catch(error){count=start;throw error;}
    },
    dispose(){mesh.removeFromParent();geometry.dispose();material.dispose();count=0;}
  };
}
