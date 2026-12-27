import * as THREE from "three";

// PAL3 POL groups can contain cliffs and roads using the same material as
// snow. Resolve the *closest* face at each NAV centre before classifying it.
function strength(city,name) {
  switch(city) {
    case "Q15":return /^di-/.test(name) ? .98 : /^lu-[2356]$/.test(name) ? .76 : 0;
    case "M08":return /^m08_1-/.test(name) ? .93 : 0;
    case "M22":return /^(03|di-2|16|18|19|2[0-3])$/.test(name) ? .96 : 0;
    default:return 0;
  }
}

function raster(layer,meshes,weights) {
  const {x,z,w,h,heights}=layer, floor=atob(layer.floor);
  const coverage=new Uint8Array(w*h), roof=new Uint8Array(w*h);
  const nearest=new Float32Array(w*h).fill(4);
  const groups=new Int32Array(w*h).fill(-1);
  for(const [group,mesh] of meshes.entries()) {
    if(!mesh.visible || mesh.material.transparent || mesh.material.uniforms?.cutout?.value) continue;
    const p=mesh.geometry.attributes.position.array,ids=mesh.geometry.index.array;
    for(let k=0;k<ids.length;k+=3) {
      const a=ids[k]*3,b=ids[k+1]*3,c=ids[k+2]*3;
      const ax=p[a],ay=p[a+1],az=p[a+2];
      const bx=p[b]-ax,by=p[b+1]-ay,bz=p[b+2]-az;
      const cx=p[c]-ax,cy=p[c+1]-ay,cz=p[c+2]-az;
      const det=bx*cz-bz*cx;
      if(Math.abs(det)<.01) continue;
      const flat=Math.abs(det)>=.72*Math.hypot(det,by*cz-bz*cy,bx*cy-by*cx);
      const left=Math.max(0,Math.ceil((ax+Math.min(0,bx,cx)-x-6)/12));
      const right=Math.min(w-1,Math.floor((ax+Math.max(0,bx,cx)-x-6)/12));
      const top=Math.max(0,Math.ceil((az+Math.min(0,bz,cz)-z-6)/12));
      const bottom=Math.min(h-1,Math.floor((az+Math.max(0,bz,cz)-z-6)/12));
      for(let v=top;v<=bottom;v++) for(let u=left;u<=right;u++) {
        const i=v*w+u;
        if(floor.charCodeAt(i)!==5 || heights[i]<-99000) continue;
        const dx=x+6+u*12-ax,dz=z+6+v*12-az;
        const s=(dx*cz-dz*cx)/det,t=(dz*bx-dx*bz)/det;
        if(s<-.00001 || t<-.00001 || s+t>1.00001) continue;
        const dy=ay+by*s+cy*t-heights[i];
        if(dy>20 && dy<320) roof[i]=1;
        if(Math.abs(dy)>=nearest[i]) continue;
        nearest[i]=Math.abs(dy);
        groups[i]=flat?group:-1;
      }
    }
  }
  const used=new Set();
  let count=0;
  for(let i=0;i<coverage.length;i++) {
    if(roof[i] || !weights[groups[i]]) continue;
    used.add(groups[i]);
    coverage[i]=Math.round(weights[groups[i]]*255);
    count++;
  }
  return {coverage,used,count};
}

// RGBA8 nearest taps keep a layer's height separate from empty cells. The
// track texture is linear, with independent depression and rim for each floor.
export const snowShader=`
  uniform sampler2D snowMask, snowTracks;
  uniform vec4 snowFloor0,snowFloor1;
  uniform vec2 snowSize;
  uniform vec3 snowWindow;
  float snowAt(vec3 p,vec4 layer,float offset) {
    vec2 cell=(p.xz-layer.xy)/12.;
    if(any(lessThan(cell,vec2(0.))) || any(greaterThanEqual(cell,layer.zw))) return 0.;
    vec4 m=texture2D(snowMask,(floor(cell)+vec2(.5,offset+.5))/snowSize);
    vec4 border=mod(floor((m.a*255.+.5)/vec4(1.,2.,4.,8.)),2.);
    vec2 f=fract(cell);
    vec4 ramp=1.-border*(1.-smoothstep(0.,.48,vec4(f,1.-f)));
    float edge=ramp.x*ramp.y*ramp.z*ramp.w;
    float y=dot(m.gb,vec2(256.,1.)*127.5)-8192.;
    return m.r*edge*(1.-smoothstep(3.,7.,abs(p.y-y)));
  }
  vec3 powder(vec3 rgb,vec3 p) {
    float slope=abs(normalize(cross(dFdx(p),dFdy(p))).y);
    vec2 weights=vec2(snowAt(p,snowFloor0,0.),snowAt(p,snowFloor1,snowFloor0.w));
    float amount=max(weights.x,weights.y)*smoothstep(.72,.85,slope);
    float frost=smoothstep(.09,.51,dot(rgb,vec3(.24,.64,.12)))*amount;
    vec2 uv=(p.xz-snowWindow.xy)/snowWindow.z;
    vec4 sole=texture2D(snowTracks,uv);
    vec2 relief=weights.x>=weights.y?sole.rb:sole.ga;
    vec2 edge=min(uv,1.-uv);
    relief*=smoothstep(0.,.045,min(edge.x,edge.y));
    float fleck=sin(p.x*.54+p.z*.8)*sin(p.z*.47-p.x*.12);
    vec3 dust=mix(rgb,vec3(.86,.93,.99),frost*(.17+.026*fleck));
    return dust*(1.-frost*relief.x*vec3(.42,.34,.26))+frost*relief.y*.14;
  }`;

export function snowGround(city,main,names,layers,tracks) {
  const meshes=main.children,weights=names.map(name=>strength(city,name.toLowerCase()));
  const width=Math.max(...layers.map(l=>l.w)),height=layers.reduce((h,l)=>h+l.h,0);
  const pixels=new Uint8Array(width*height*4), materials=new Set();
  let offset=0;
  const maps=layers.map(l=>{
    const map=raster(l,meshes,weights);
    for(const group of map.used) materials.add(meshes[group].material);
    for(let i=0;i<map.coverage.length;i++) {
      if(!map.coverage[i]) continue;
      const k=4*((offset+Math.floor(i/l.w))*width+i%l.w);
      const y=Math.round((l.heights[i]+8192)*2);
      pixels[k]=map.coverage[i];pixels[k+1]=y>>8;pixels[k+2]=y&255;
      // Four edge bits soften exposed snow boundaries without filtering
      // the height or bleeding a neighbouring floor onto rock and ice.
      const u=i%l.w;
      pixels[k+3]=(u===0 || !map.coverage[i-1]?1:0) |
        (!map.coverage[i-l.w]?2:0) | (u===l.w-1 || !map.coverage[i+1]?4:0) |
        (!map.coverage[i+l.w]?8:0);
    }
    offset+=l.h;
    return map;
  });
  const mask=new THREE.DataTexture(pixels,width,height);
  mask.needsUpdate=true;
  const bounds=l=>({value:l?new THREE.Vector4(l.x,l.z,l.w,l.h):new THREE.Vector4(0,0,0,0)});
  const uniforms={
    snowMask:{value:mask},snowSize:{value:new THREE.Vector2(width,height)},
    snowFloor0:bounds(layers[0]),snowFloor1:bounds(layers[1]),
    snowWindow:{value:tracks.window},snowTracks:{value:tracks.texture}
  };
  for(const mat of materials) {
    Object.assign(mat.uniforms,uniforms);
    mat.defines.PAL_SNOW=1;
    mat.needsUpdate=true;
  }
  function accepts(level,x,y,z) {
    const l=layers[level];
    if(!l) return false;
    const u=Math.floor((x-l.x)/12),v=Math.floor((z-l.z)/12),i=v*l.w+u;
    return u>=0 && v>=0 && u<l.w && v<l.h && maps[level].coverage[i]>=48 && Math.abs(l.heights[i]-y)<9;
  }
  return {accepts,coverage:maps.map(m=>m.count),dispose(){
    for(const mat of materials) {
      for(const key of Object.keys(uniforms)) delete mat.uniforms[key];
      delete mat.defines.PAL_SNOW;
      mat.needsUpdate=true;
    }
    mask.dispose();
  }};
}
