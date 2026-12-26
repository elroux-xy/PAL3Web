import * as T from "three";

// Each UV vertex references a geometric point. Keep seam vertices separate
// for texture sampling but use the same position and normal on both sides.
function topology(geometry,weld,prepare) {
  const src=geometry.attributes.uv,indices=geometry.index.array;
  const points=[],uv=[],triangles=[],inputs=[],vertices=new Map(),faces=new Set();
  weld.forEach((p,i)=>{inputs[p]=i;});
  // Correct split UVs on a private copy before indexing the seams.
  const coords=prepare?src.array.slice():src.array;
  const smoothing=prepare?.({inputs,points:weld,uv:coords,triangles:indices});
  function vertex(i){
    const p=weld[i],u=coords[2*i],v=coords[2*i+1],id=[p,u,v].join();
    if(!vertices.has(id)){
      vertices.set(id,points.length);
      points.push(p);
      uv.push(u,v);
    }
    return vertices.get(id);
  }
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i],b=indices[i+1],c=indices[i+2];
    // Some seams coincide throughout the clip. A collapsed triangle
    // would otherwise register a self-edge in the subdivision stencil.
    if(weld[a]===weld[b] || weld[a]===weld[c] || weld[b]===weld[c]) continue;
    const key=[weld[a],weld[b],weld[c]].sort((x,y)=>x-y).join();
    // The authored back faces of sleeves and ribbons are coincident.
    // Retain one sheet and shade it from both sides.
    if(faces.has(key)) continue;
    faces.add(key);
    triangles.push(vertex(a),vertex(b),vertex(c));
  }
  return {points,uv,triangles,inputs,smoothing};
}

// Precompute the Loop subdivision stencils once per topology. Boundaries
// and edges shared by three or more sheets act as creases.
function refine(mesh,first){
  const {uv,points,triangles}=mesh;
  const count=mesh.count??mesh.inputs.length;
  const neighbors=Array.from({length:count},()=>[]);
  const creases=Array.from({length:count},()=>[]);
  const edges=new Map(),seams=new Map();
  const edgeKey=(a,b)=>a<b?a*count+b:b*count+a;
  const next={uv:uv.slice(),points:points.slice(),triangles:[]};
  const smooth=i=>mesh.smoothing?.[i]??1;
  if(mesh.smoothing) next.smoothing=mesh.smoothing.slice();
  const uvRing=points.map(()=>new Set());
  const strength=first?.73:1;
  const beta=n=>strength*(.625-(.375+.25*Math.cos(2*Math.PI/n))**2)/n;
  const portrait=i=>uv[2*i]>144/256 && uv[2*i+1]<78/256;
  function edge(i,j,k){
    const a=points[i],b=points[j],key=edgeKey(a,b);
    if(!edges.has(key)){
      edges.set(key,{a,b,mid:count+edges.size,other:[]});
      neighbors[a].push(b);neighbors[b].push(a);
    }
    const record=edges.get(key);
    record.other.push(points[k]);
    const seam=i<j?i*points.length+j:j*points.length+i;
    uvRing[i].add(j);uvRing[j].add(i);
    if(!seams.has(seam)){
      seams.set(seam,{index:next.points.length,opposite:k});
      next.points.push(record.mid);
      next.uv.push((uv[2*i]+uv[2*j])*.5,(uv[2*i+1]+uv[2*j+1])*.5);
    }else if(portrait(i)&&portrait(j)){
      // Transport the portrait with the surface to prevent a sharp bend
      // through the iris where four long triangles meet.
      const {index,opposite}=seams.get(seam);
      for(let d=0;d<2;d++){
        next.uv[2*index+d]+=strength*.125*(uv[2*k+d]+uv[2*opposite+d]-uv[2*i+d]-uv[2*j+d]);
      }
    }
    return seams.get(seam).index;
  }
  for(let i=0;i<triangles.length;i+=3){
    const a=triangles[i],b=triangles[i+1],c=triangles[i+2];
    const ab=edge(a,b,c),bc=edge(b,c,a),ca=edge(c,a,b);
    next.triangles.push(a,ab,ca, b,bc,ab, c,ca,bc, ab,bc,ca);
  }
  for(const {a,b,other} of edges.values()){
    if(other.length===2) continue;
    creases[a].push(b);creases[b].push(a);
  }
  const offset=[0],columns=[],weights=[];
  function row(indices,coeffs){
    columns.push(...indices);weights.push(...coeffs);offset.push(columns.length);
  }
  // Dampen the first pass to keep small features such as the nose,
  // cuffs and boot tips from collapsing toward their neighbours.
  for(let i=0;i<points.length;i++){
    const ring=uvRing[i],p=points[i];
    if(!portrait(i)||ring.size!==neighbors[p].length||creases[p].length) continue;
    const weight=beta(ring.size);
    for(const j of ring) for(let d=0;d<2;d++)
      next.uv[2*i+d]+=weight*(uv[2*j+d]-uv[2*i+d]);
  }
  for(let i=0;i<count;i++){
    const border=creases[i],adj=neighbors[i],n=adj.length;
    if(border.length===2) {
      // Preserve the tips of the fringe, cuffs and bow on open edges.
      const b=(first?.048:.1)*smooth(i);
      row([i,...border],[1-2*b,b,b]);
    }else if(border.length || n<3) row([i],[1]);
    else{
      const b=beta(n)*smooth(i);
      row([i,...adj],[1-n*b,...adj.map(()=>b)]);
    }
  }
  for(const {a,b,other} of edges.values()){
    // Interpolate the mask on new points for the next subdivision pass.
    next.smoothing?.push((smooth(a)+smooth(b))*.5);
    if(other.length===2){
      const t=.125*strength*Math.min(smooth(a),smooth(b));
      row([a,b,...other],[.5-t,.5-t,t,t]);
    }else row([a,b],[.5,.5]);
  }
  next.count=count+edges.size;
  return {mesh:next,offset:Uint32Array.from(offset),columns:Uint32Array.from(columns),
    weights:Float32Array.from(weights),out:new Float32Array(3*next.count)};
}

function applyStep(input,{offset,columns,weights,out}){
  for(let i=0;i<offset.length-1;i++){
    let x=0,y=0,z=0;
    for(let j=offset[i];j<offset[i+1];j++){
      const k=columns[j]*3,w=weights[j];
      x+=w*input[k];y+=w*input[k+1];z+=w*input[k+2];
    }
    out[3*i]=x;out[3*i+1]=y;out[3*i+2]=z;
  }
  return out;
}

export function subdividedMesh(source,weld,levels,adjust,prepare){
  let net=topology(source,weld,prepare);
  const inputs=net.inputs,base=new Float32Array(inputs.length*3),steps=[];
  for(let i=0;i<levels;i++){
    const {mesh,...step}=refine(net,i===0);
    net=mesh;
    steps.push(step);
  }
  const {points,uv,triangles}=net;
  const smooth=new T.BufferGeometry(),geometry=new T.BufferGeometry();
  smooth.setAttribute("position",new T.BufferAttribute(steps.at(-1).out,3));
  smooth.setIndex(triangles.map(i=>points[i]));
  geometry.setIndex(triangles);
  geometry.setAttribute("uv",new T.Float32BufferAttribute(uv,2));
  for(const name of ["position","normal"]){
    geometry.setAttribute(name,new T.BufferAttribute(new Float32Array(3*points.length),3)
      .setUsage(T.DynamicDrawUsage));
  }
  const {position,normal}=geometry.attributes;
  function sample(src){
    for(let i=0;i<inputs.length;i++){
      const j=3*inputs[i];
      base[i*3]=src[j];base[i*3+1]=src[j+1];base[i*3+2]=src[j+2];
    }
    adjust?.(base);
    const xyz=steps.reduce(applyStep,base);
    smooth.computeVertexNormals();
    const normals=smooth.attributes.normal.array;
    for(let i=0;i<points.length;i++){
      const j=3*points[i];
      position.setXYZ(i,xyz[j],xyz[j+1],xyz[j+2]);
      if(normals[j] || normals[j+1] || normals[j+2]) normal.setXYZ(i,normals[j],normals[j+1],normals[j+2]);
      else normal.setXYZ(i,0,1,0);
    }
    position.needsUpdate=normal.needsUpdate=true;
  }
  return {geometry,sample};
}
