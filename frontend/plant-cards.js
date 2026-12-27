import * as T from "three";

// Exact PAL3 base-flowers material scopes. No filename prefix heuristics.
const herbs={
  M01_1:"cao m02_1_50 m02_1_51",M01_2:"cao m02_1_50 m02_1_51",M02_1:"m02_1_08",
  M08_1A:"m08_1-32 m08_1-09",M08_1B:"m08_1-32 m08_1-09",
  M11_1:"m13-06 m11-1-19 m13-05",M11_2:"m11-1-19 m13-05",M18_1:"m18-39",
  Q15_Q15:"cao"
};
for(let i=1;i<=5;i++) herbs["M10_"+i]="cao3 cao4 cao5"+(i===5?" luwei":"");
for(let i=1;i<=6;i++) herbs["M22_"+i]="cao";
for(const key of "Q01_B Q01_S Q01_X Q01_Y Q02_Q02 Q03_Q03 Q05_Q05 Q08_Q08 Q08_Q08P Q12_Q12 Q16_Q16".split(" "))
  herbs[key]="cao-1";

export function herbNames(key) {return herbs[key]?.split(" ")??[];}

// The original cutout cards still exist when wind replaces their drawing.
// Keep their geometry for picking, but neither follow ray should hit the
// invisible part of a flower, frond or patch of seaweed. Some story layouts
// share the same POL without enabling the wind effect.
const groundCover=new Set([
  ...Object.values(herbs).flatMap(names=>names.split(" ")),
  "cao-2","cao-a","gaocao","gaocao-2","dao","mogu",
  "m02_1_01","m18-33","m18_2-15","m23-3-09","m23-5-04"
]);
export function cameraPlant(name,blend) {
  return !!blend && groundCover.has(name);
}

// Keep the POL triangles used for picking intact. Add a bend row only
// to paired, upright textured cards. Preserve all other faces verbatim,
// including their UV seams, vertex colours and winding.
export function curvedCards(source,layers,uniforms) {
  const {material,geometry}=source;
  if(!source.visible || !material.uniforms?.cutout?.value || !material.uniforms.base.value || !material.visible) return;
  const p=geometry.attributes.position,ix=geometry.index.array;
  const indices=[],edges=[],roots=new Float32Array(4*p.count);
  const mids=new Map(),fixed=new Uint8Array(p.count);
  function midpoint(a,b) {
    const key=Math.min(a,b)*p.count+Math.max(a,b);
    if(!mids.has(key)) {
      mids.set(key,p.count+edges.length);
      edges.push([a,b]);
    }
    return mids.get(key);
  }
  function triangle(a,b,c) {
    // Rotate until a is alone on one side of the bend row.
    if(roots[4*b+3]!==roots[4*c+3]) {
      if(roots[4*a+3]===roots[4*b+3]) [a,b,c]=[c,a,b];
      else [a,b,c]=[b,c,a];
    }
    const u=midpoint(a,b),v=midpoint(a,c);
    indices.push(a,u,v,u,b,c,u,c,v);
  }
  let count=0;
  for(let j=0;j<ix.length;j+=6) {
    const pair=ix.subarray(j,j+6),ids=[...new Set(pair)].sort((a,b)=>p.getY(a)-p.getY(b));
    const [a,b,c,d]=ids;
    if(pair.length!==6 || ids.length!==4 || p.getY(c)-p.getY(b)<6 || p.getY(d)-p.getY(a)>85 ||
       Math.abs(p.getX(a)+p.getX(b)-p.getX(c)-p.getX(d))>20 ||
       Math.abs(p.getZ(a)+p.getZ(b)-p.getZ(c)-p.getZ(d))>20) {
      for(const i of pair) fixed[i]=1;
      indices.push(...pair);continue;
    }
    const x=(p.getX(a)+p.getX(b))*.5,z=(p.getZ(a)+p.getZ(b))*.5,y=(p.getY(a)+p.getY(b))*.5;
    let level=-1,dist=15;
    layers.forEach((l,k)=>{
      const u=Math.floor((x-l.x)/12),v=Math.floor((z-l.z)/12);
      if(u<0 || u>=l.w || v<0 || v>=l.h) return;
      const err=Math.abs(l.heights[u+v*l.w]-y);
      if(err<dist){level=k;dist=err;}
    });
    for(const i of ids) roots.set([x,y,z,(i===c || i===d?1:-1)*(level+2)],i*4);
    // Short cutouts only need their two tips. Long fronds need an
    // intermediate row, otherwise the entire sprite tips like a board.
    if(p.getY(d)-p.getY(a)>25) {
      triangle(pair[0],pair[1],pair[2]);triangle(pair[3],pair[4],pair[5]);
    } else indices.push(...pair);
    count++;
  }
  if(!count) return;
  const g=new T.BufferGeometry(),n=p.count+edges.length;
  for(const [name,attr] of Object.entries(geometry.attributes)) {
    const size=attr.itemSize,values=new attr.array.constructor(n*size);
    values.set(attr.array);
    edges.forEach(([a,b],i)=>{
      for(let k=0;k<size;k++) values[(p.count+i)*size+k]=.5*(values[a*size+k]+values[b*size+k]);
    });
    g.setAttribute(name,new T.BufferAttribute(values,size,attr.normalized));
  }
  const anchors=new Float32Array(n*4);
  anchors.set(roots);
  for(let i=0;i<p.count;i++) if(fixed[i]) anchors[i*4+3]=0;
  edges.forEach(([a],i)=>{
    anchors.set(roots.subarray(a*4,a*4+3),(p.count+i)*4);
    anchors[(p.count+i)*4+3]=Math.abs(roots[4*a+3])+.5;
  });
  g.setAttribute("plantRoot",new T.BufferAttribute(anchors,4));
  g.setIndex(indices);
  g.computeBoundingSphere();g.boundingSphere.radius+=10;
  const mat=new T.ShaderMaterial({
    vertexShader:material.vertexShader,fragmentShader:material.fragmentShader,
    uniforms:{...material.uniforms,...uniforms},defines:{...material.defines,PAL_HERB:1},
    side:material.side,transparent:material.transparent,depthWrite:material.depthWrite
  });
  const mesh=new T.Mesh(g,mat);
  mesh.raycast=()=>{};
  return {source,mesh,count};
}
