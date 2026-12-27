// POL decides what can grow. NAV supplies the layer, walkable rim and
// gameplay exclusions. This scratch grid is never used for navigation.
const cliffs={
  M01_1:"m02_1_41 m02_1_42 m02_1_43 m02_1_45 m02_1_55",
  M02_1:"m02_1_13 m02_1_14", M10_2:"po-1 po-3 po-4", M10_3:"po-1 po-3 po-4",
  M11_1:"m11-1-02 m11-1-22"
};
const canopy=new Set("s1 s2 m02_1_02 m02_1_03 m02_1_03_2 kuoyeshu-1 shugan shugan2 shugan3 tieshu".split(" "));

export function mix(x) {
  x=Math.imul(x^(x>>>16),0x7feb352d);
  x=Math.imul(x^(x>>>15),0x846ca68b);
  return (x^(x>>>16))>>>0;
}

function grid(layer,layers,zones,floors) {
  const {w,h,heights:y}=layer,kind=atob(layer.floor),valid=new Uint8Array(w*h);
  for(let v=1;v<h-1;v++) for(let u=1;u<w-1;u++) {
    const i=w*v+u,f=kind.charCodeAt(i);
    if((floors?!floors.includes(f):f!==7 && f!==9) || y[i]===-99999 || y[i-1]===-99999 || y[i+1]===-99999 ||
        y[i-w]===-99999 || y[i+w]===-99999) continue;
    const x=layer.x+12*u+6,z=layer.z+12*v+6;
    if(layers.some(l=>{
      if(l===layer) return false;
      const a=Math.floor((x-l.x)/12),b=Math.floor((z-l.z)/12);
      return a>=0 && b>=0 && a<l.w && b<l.h && Math.abs(l.heights[a+b*l.w]-y[i])<30;
    })) continue;
    valid[i]=1;
  }
  for(const [a,b,c,d] of zones) {
    for(let v=Math.max(0,b-4);v<=Math.min(h-1,d+4);v++)
      valid.fill(0,v*w+Math.max(0,a-4),v*w+Math.min(w,c+5));
  }
  return valid;
}

// An impassable cell at a cliff is normal. Use the actual lower POL edge
// and a nearby walkable cell only to choose the side and verify the layer.
function border(a,b,c,layer,level,zones,seed,used,emit) {
  if(b.y<a.y) [a,b]=[b,a];
  if(c.y<a.y) [a,c]=[c,a];
  if(b.y>c.y) [b,c]=[c,b];
  const dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz);
  if(len<18 || b.y-a.y>9.6 || c.y-b.y<36) return;
  const {x:x0,z:z0,w,h,heights}=layer;
  const count=Math.ceil(len/42);
  for(let j=0;j<count;j++) {
    const bits=mix(seed^Math.round(a.x*17)^Math.imul(Math.round(a.z*17),32771)^j);
    const t=(j+.32+.36*(bits&255)/255)/count;
    const x=a.x+dx*t,y=a.y+(b.y-a.y)*t,z=a.z+dz*t;
    const u=Math.floor((x-x0)/12),v=Math.floor((z-z0)/12);
    if(zones.some(([l,r,m,n])=>u>=l-4 && u<=m+4 && v>=r-4 && v<=n+4)) continue;
    let side=0,dist=32;
    for(let row=Math.max(0,v-3);row<=Math.min(v+3,h-1);row++)
      for(let col=Math.max(0,u-3);col<=Math.min(u+3,w-1);col++) {
        const px=x0+(col+.5)*12-x,pz=z0+(row+.5)*12-z;
        const d=Math.hypot(px,pz,(heights[row*w+col]-y)*2);
        if(d<dist) {side=Math.sign(px*dz-pz*dx);dist=d;}
      }
    const cell=u+v*w;
    if(!side || used.has(cell)) continue;
    const nx=side*dz/len,nz=-side*dx/len;
    const lean=((c.x-x)*nx+(c.z-z)*nz)/(c.y-y);
    if(Math.abs(lean)>.51) continue;
    used.add(cell);
    const p={x:x+nx*1.8,y,z:z+nz*1.8,level,s:a.s+(b.s-a.s)*t,t:a.t+(b.t-a.t)*t,
      slopeX:0,slopeZ:0,angle:Math.atan2(nx,nz),size:.72+.45*((bits>>>8)&255)/255,rank:(bits>>>24)/256};
    emit("edge",p);
    // The tip must fit within the narrowing triangle, including its leaves.
    const ratio=24*p.size/(c.y-y),along=((c.x-x)*dx+(c.z-z)*dz)*ratio/len;
    if((bits&256) && Math.abs(lean)<.4 && t*len*(1-ratio)>along+5 && (1-t)*len*(1-ratio)>5-along)
      emit("ivy",{...p,lean});
  }
}

function triangles(mesh,visit) {
  const {attributes,index}=mesh.geometry,xyz=attributes.position,uv=attributes.uvLight;
  const points=[{},{},{}];
  for(let j=0;j<index.count;j+=3) {
    for(let k=0;k<3;k++) {
      const i=index.array[j+k],p=points[k];
      p.x=xyz.getX(i);p.y=xyz.getY(i);p.z=xyz.getZ(i);
      p.s=uv?.getX(i)??0;p.t=uv?.getY(i)??0;
    }
    visit(points[0],points[1],points[2]);
  }
}

export function surfaceSites(key,meshes,names,layers,rules,visit) {
  let seed=17;
  for(const ch of key) seed=mix(seed^ch.charCodeAt(0));
  layers.forEach((layer,level)=>{
    if(!layer.floor) return;
    const valid=grid(layer,layers,rules.clear[level],rules.floors),sites=new Array(valid.length);
    const {w,h,x:x0,z:z0,heights}=layer;
    function cells(a,b,c,margin,visit) {
      const left=Math.max(1,Math.floor((Math.min(a.x,b.x,c.x)-margin-x0)/12));
      const right=Math.min(w-2,Math.floor((Math.max(a.x,b.x,c.x)+margin-x0)/12));
      const top=Math.max(1,Math.floor((Math.min(a.z,b.z,c.z)-margin-z0)/12));
      const bottom=Math.min(h-2,Math.floor((Math.max(a.z,b.z,c.z)+margin-z0)/12));
      for(let v=top;v<=bottom;v++) for(let u=left;u<=right;u++) {
        const i=v*w+u;
        if(valid[i]) visit(i,u,v);
      }
    }
    for(const [j,name] of names.entries()) {
      if(!rules.ground.includes(name)) continue;
      triangles(meshes[j],(a,b,c)=>{
        const dx=b.x-a.x,dz=b.z-a.z,ex=c.x-a.x,ez=c.z-a.z,det=dx*ez-ex*dz;
        if(Math.abs(det)<.001) return;
        const slopeX=((b.y-a.y)*ez-(c.y-a.y)*dz)/det,slopeZ=((c.y-a.y)*dx-(b.y-a.y)*ex)/det;
        if(1/Math.hypot(1,slopeX,slopeZ)<.95) return;
        cells(a,b,c,0,(i,u,v)=>{
          const bits=mix(seed^Math.imul(level+1,0x9e3779b9)^i);
          const x=x0+u*12+1+10*(bits&1023)/1024,z=z0+v*12+1+10*((bits>>>10)&1023)/1024;
          const s=((x-a.x)*ez-(z-a.z)*ex)/det,t=((z-a.z)*dx-(x-a.x)*dz)/det,r=1-s-t;
          if(s<0 || t<0 || r<0) return;
          const y=a.y*r+b.y*s+c.y*t,err=Math.abs(y-heights[i]);
          if(err>4.6 || sites[i]?.err<=err) return;
          // Debris needs support on all sides. Reject points too close to
          // a cliff edge even if the centre alone would have passed.
          if(rules.margin && Math.abs(det)*Math.min(r/Math.hypot(dx-ex,dz-ez),
            s/Math.hypot(ex,ez),t/Math.hypot(dx,dz))<rules.margin) return;
          sites[i]={x,y,z,level,err,bits,name,slopeX,slopeZ,s:a.s*r+b.s*s+c.s*t,t:a.t*r+b.t*s+c.t*t};
        });
      });
    }
    visit(sites,cells,layer,level,seed);
  });
}

export function plantSites(key,meshes,names,layers,rules,emit) {
  const walls=cliffs[key]?.split(" ")??[],forest=key.startsWith("M10");
  surfaceSites(key,meshes,names,layers,rules,(sites,cells,layer,level,seed)=>{
    const used=new Set();
    for(const [j,name] of names.entries()) {
      const cliff=walls.includes(name);
      if(!cliff && !canopy.has(name)) continue;
      triangles(meshes[j],(a,b,c)=>{
        const high=Math.max(a.y,b.y,c.y);
        if(cliff) return border(a,b,c,layer,level,rules.clear[level],seed,used,emit);
        cells(a,b,c,12,i=>{
          const p=sites[i];
          if(p && high>p.y+65 && high<p.y+380) p.shade=true;
        });
      });
    }
    for(const p of sites) {
      if(!p) continue;
      const {x,z,bits}=p,rank=mix(bits),kind=(rank>>>16)/65536;
      const patch=.5+.25*Math.sin(x*.043+Math.sin(z*.037))+.25*Math.cos(z*.061-x*.02);
      p.size=.51+.46*patch+.47*(rank&255)/255;
      p.angle=(bits>>>20)*Math.PI/2048;
      p.rank=((rank>>>8)&255)/256;
      if(p.shade || forest) {
        if(kind<.019) emit("mushroom",p);
        else if(kind<.055) emit("shrub",p);
        else if(kind<.163) emit("fern",p);
        else if(kind<.175+patch*.045) emit("bloom",p);
        else if(kind<.75+patch*.25) emit("grass",p);
      } else if(kind<.015+patch**4*.26) emit("bloom",p);
      else if(kind<.72+patch*.38) emit("grass",p);
    }
  });
}
