import * as T from "three";

// The POL exporter repeats vertices at UV seams. The native section counts
// let us find each stem and crown without joining neighbouring trees.
// The same triangle count can mean a leafy crown in one atlas and
// a bare stem with separately exported leaf fans in another.
const atlas={
  broad:  {faces:[88,106],bark:u=>u>=.75},
  oak:    {faces:[88,12,24],bark:(_,n)=>n===88},
  grove:  {faces:[136,116,4],bark:u=>u<.39},
  forest: {faces:[116,111,4],bark:(_,n)=>n!==4},
  pine:   {faces:[40,4],bark:(_,n)=>n===40},
  cedar:  {faces:[70,60,18],bark:(_,n)=>n!==18},
  bamboo: {faces:[9,4],bark:()=>false},
  leaf:   {faces:[4,12],bark:()=>false},
  vine:   {faces:[8],bark:()=>false}
};

function builder() {
  const positions=[],uv=[],light=[],tint=[],wind=[],index=[];
  function vertex(p) {
    if(p.id!==undefined) return p.id;
    p.id=positions.length/3;
    positions.push(p.x,p.y,p.z);
    uv.push(p.u,p.v);
    light.push(p.s,p.t);
    tint.push(...p.rgba);
    wind.push(p.flex,p.shade);
    return p.id;
  }
  return {
    face(a,b,c){index.push(vertex(a),vertex(b),vertex(c));},
    finish() {
      const g=new T.BufferGeometry();
      g.setAttribute("position",new T.Float32BufferAttribute(positions,3));
      g.setAttribute("uv",new T.Float32BufferAttribute(uv,2));
      g.setAttribute("uvLight",new T.Float32BufferAttribute(light,2));
      g.setAttribute("tint",new T.Uint8BufferAttribute(tint,4,true));
      g.setAttribute("woodMotion",new T.Float32BufferAttribute(wind,2));
      g.setIndex(index);
      g.computeBoundingSphere();g.boundingSphere.radius+=8;
      return g;
    }
  };
}

function point(attributes,i) {
  const {position:p,uv,uvLight:light,tint}=attributes;
  return {x:p.getX(i),y:p.getY(i),z:p.getZ(i),u:uv.getX(i),v:uv.getY(i),
    s:light?.getX(i)??0,t:light?.getY(i)??0,flex:0,shade:1,
    rgba:tint?Array.from(tint.array.subarray(i*4,i*4+4)):[255,255,255,255]};
}

function lerp(a,b,t=.5) {
  const p={rgba:a.rgba.map((v,i)=>Math.round(v+(b.rgba[i]-v)*t))};
  for(const key of ["x","y","z","u","v","s","t","flex","shade"]) p[key]=a[key]+(b[key]-a[key])*t;
  return p;
}

function bounds(points) {
  const box=new T.Box3();
  for(const p of points) box.expandByPoint(p);
  const size=box.getSize(new T.Vector3()),center=box.getCenter(new T.Vector3());
  const base=new T.Box3();
  for(const p of points) if(p.y<=box.min.y+.055*size.y) base.expandByPoint(p);
  const root=base.getCenter(new T.Vector3());
  root.y=box.min.y;
  return {size,root,center};
}

// Nine native triangles describe a triangular foot, a leaning middle
// ring and one tip. Keep all three centres; round the shaft and flare
// the two most prominent joints in the original zhuzi atlas.
function bamboo(batch,points,{root,size}) {
  const byHeight=points.slice().sort((a,b)=>a.y-b.y);
  const low=byHeight.slice(0,6),middle=byHeight.slice(6,12),tip=byHeight.at(-1);
  if(points.length!==15 || size.y<60 || low[5].y>root.y+size.y*.12 ||
      middle[0].y<root.y+size.y*.32 || middle[5].y>root.y+size.y*.7) return false;
  const mid=bounds(middle).center;
  const radius=(ring,center)=>ring.reduce((s,p)=>s+Math.hypot(p.x-center.x,p.z-center.z),0)/ring.length;
  const r=radius(low,root),r2=radius(middle,mid);
  if(r<.5 || r>12 || r2<.5 || r2>12) return false;
  const yaw=Math.atan2(low[0].z-root.z,low[0].x-root.x);
  const base=low[0],waist=middle[0];
  let last;
  for(const [h,flare] of [[0,1],[.26,1],[.277,1.19],[.294,1],[.5,1],[.517,1.16],[.534,1],[.81,1],[1,0]]) {
    const bottom=h<=.5,f=bottom?h*2:h*2-1;
    const anchor=lerp(bottom?base:waist,bottom?waist:tip,f);
    const a=bottom?root:mid,b=bottom?mid:tip;
    const width=(bottom?r+(r2-r)*f:r2*(1-f))*flare;
    const ring=[];
    for(let j=0;j<=6;j++) {
      const angle=yaw+j*Math.PI/3;
      const p={...anchor,x:a.x+(b.x-a.x)*f+Math.cos(angle)*width,
        y:a.y+(b.y-a.y)*f,z:a.z+(b.z-a.z)*f+Math.sin(angle)*width,
        u:.012+.112*(j%3)/2,v:.016+h*.95,shade:(.89+.14*Math.cos(angle+.65))*(flare>1?.88:1),
        flex:h*h*.64};
      ring.push(p);
      if(last && j) {
        batch.face(last[j-1],last[j],p);
        if(width) batch.face(last[j-1],p,ring[j-1]);
      }
    }
    last=ring;
  }
  return true;
}

// Round only the horizontal edges of a verified shaft. Compute the
// midpoint about the local ring centre so a bent trunk keeps its lean.
function bark(batch,faces,height) {
  // Pines use five tilted pentagons (40 triangles). A rounded Y key
  // splits a single ring and occasionally joins unrelated branches.
  const pine=faces.length===40;
  const rows=[],byPoint=new Map();
  const points=[...new Set(faces.flat())].sort((a,b)=>a.y-b.y);
  for(const p of points) {
    let ring=rows.at(-1);
    if(!ring || p.y-ring.y>(pine?height*.05:.35)) {
      ring={y:p.y,points:new Map()};
      rows.push(ring);
    }
    ring.points.set(p.x+","+p.z,p);
    byPoint.set(p,ring);
  }
  for(const ring of rows) {
    const count=ring.points.size;
    if(pine?count!==5:count!==3 && count!==4) continue;
    const pts=[...ring.points.values()];
    const x=pts.reduce((s,p)=>s+p.x,0)/count,z=pts.reduce((s,p)=>s+p.z,0)/count;
    const radii=pts.map(p=>Math.hypot(p.x-x,p.z-z));
    if(Math.max(...radii)>Math.min(height*.35,Math.min(...radii)*1.8)) continue;
    ring.center={x,z};
    ring.flare=.76*(1/Math.cos(Math.PI/count)-1);
  }
  for(const tri of faces) {
    const i=tri.findIndex((p,i)=>byPoint.get(p)===byPoint.get(tri[(i+1)%3]));
    const a=tri[i],b=tri[(i+1)%3],c=tri[(i+2)%3];
    const ring=byPoint.get(a);
    if(!ring?.center || byPoint.get(c)===ring) {batch.face(...tri);continue;}
    const p=lerp(a,b);
    p.x+=(p.x-ring.center.x)*ring.flare;p.z+=(p.z-ring.center.z)*ring.flare;
    p.shade=.93+.09*Math.sin(p.x*.4+p.z*.21);
    batch.face(a,p,c);batch.face(p,b,c);
  }
}

function crown(batch,faces,kind,shape) {
  const {size,root,center}=shape;
  const span=Math.max(size.x,size.z),small=faces.length<=12;
  const droop=kind==="vine" || kind==="bamboo";
  const second=new Map(),barkFaces=[],leaves=[];
  function layer(p,axis,width) {
    if(second.has(p)) return second.get(p);
    const dx=p.x-axis.x,dz=p.z-axis.z;
    const q={...p,id:undefined,x:axis.x+.69*dx-.4*dz,z:axis.z+.4*dx+.69*dz,
      y:axis.y+(p.y-axis.y)*.82+Math.min(12,width*.15)-Math.hypot(dx,dz)*(droop?.27:.24),
      flex:p.flex*1.25,shade:1.06};
    second.set(p,q);
    return q;
  }
  for(const tri of faces) {
    if(tri.some(p=>atlas[kind].bark(p.u,faces.length))) {barkFaces.push(tri);continue;}
    for(const p of tri) {
      const radial=Math.hypot(p.x-center.x,p.z-center.z)/Math.max(span,1);
      const high=(p.y-root.y)/Math.max(1,size.y);
      p.flex=small?.21+.84*radial:Math.max(0,high-.26)*(.42+radial);
      p.shade=.9+.11*high;
    }
    leaves.push(tri);
    batch.face(...tri);
  }
  // A broadleaf POL node contains several independent rosettes. Fold
  // around each fan's own junction, not around the trunk or the atlas.
  if(small && span>12) {
    for(const tri of leaves) batch.face(...tri.map(p=>layer(p,center,span)));
  } else if(leaves.length) {
    const fans=new Map();
    for(const tri of leaves) for(const p of tri) {
      if(!fans.has(p)) fans.set(p,[]);
      fans.get(p).push(tri);
    }
    for(const [axis,fan] of fans) {
      if(fan.length!==4 || fan.some(tri=>tri.some(p=>second.has(p)))) continue;
      const {size}=bounds(fan.flat()),width=Math.max(size.x,size.z);
      if(width<18 || width>210) continue;
      for(const tri of fan) batch.face(...tri.map(p=>layer(p,axis,width)));
    }
  }
  if(barkFaces.length) bark(batch,barkFaces,size.y);
}

export function treeGeometry(source,rule) {
  const {attributes,index}=source.geometry;
  if(!atlas[rule.kind] || !source.visible || !source.material.visible || !source.material.uniforms?.base?.value ||
      !attributes.uv || !rule.faces.length || rule.faces.reduce((sum,n)=>sum+3*n,0)!==index.count) return;
  const batches=new Map();
  let cursor=0,changed=0;
  for(const n of rule.faces) {
    const points=new Map(),faces=[];
    for(let i=0;i<n;i++) {
      const tri=[];
      for(let j=0;j<3;j++) {
        const id=index.array[cursor++];
        if(!points.has(id)) points.set(id,point(attributes,id));
        tri.push(points.get(id));
      }
      faces.push(tri);
    }
    const vertices=[...points.values()],shape=bounds(vertices),{center}=shape;
    const cell=Math.floor(center.x/650)+"/"+Math.floor(center.z/650);
    if(!batches.has(cell)) batches.set(cell,builder());
    const batch=batches.get(cell),kind=rule.kind;
    if(!atlas[kind].faces.includes(n)) {
      for(const tri of faces) batch.face(...tri);
      continue;
    }
    if(kind==="bamboo" && n===9) {
      if(!bamboo(batch,vertices,shape)) return;
    } else crown(batch,faces,kind,shape);
    changed++;
  }
  if(!changed) return;
  return {changed,geometry:[...batches.values()].map(b=>b.finish())};
}
