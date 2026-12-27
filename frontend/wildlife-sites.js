import * as T from "three";
import {mix} from "./plant-sites.js";

// PAL3 scene models, including SCN variants that share the same POL.
// Habitats only. Positions and routes come from this installation's meshes.
const habitats={
  M01_1:["egret","amber azure sulphur tiger white swallowtail","crucian minnow bitterling","cao m02_1_50 m02_1_51"],
  M02_1:["magpie","ringlet sulphur white amber swallowtail azure","","m02_1_08"],
  M03_1:["egret","white amber tiger sulphur","barbel minnow grasscarp","m03-47 m03-48 m03-50"],
  M06_1:["gull","","barbel minnow"],
  M06_2:["swallow","white sulphur azure","","m06_2-21 m06_2-27 m06_2-28"],
  M06_3:["","","crucian minnow"],
  M10_1:["magpie","ringlet emperor tiger amber azure sulphur"],
  M10_2:["sparrow","azure tiger emperor white swallowtail ringlet"],
  M10_3:["egret","swallowtail tiger emperor azure amber white","minnow bitterling"],
  M10_4:["magpie","white amber emperor sulphur azure"],
  M10_5:["sparrow","ringlet emperor swallowtail sulphur azure white","minnow crucian bitterling"],
  M11_1:["kite","white sulphur ringlet amber azure","","m13-05 m13-06 m11-1-19"],
  M11_2:["kite"],
  M18_1:["egret","azure amber white swallowtail sulphur tiger","bitterling grasscarp crucian","m18-39 m18-36"],
  M19_4:["","","minnow crucian"],
  Q01_1:["sparrow"],Q01_2:["sparrow"],Q01_3:["dove"],Q01_4:["swallow"],
  Q01_B:["gull","white azure ringlet sulphur","barbel minnow blackcarp crucian"],
  Q01_D:["egret","sulphur white amber","crucian grasscarp minnow"],
  Q01_S:["swallow","amber white sulphur"],
  Q01_X:["swallow","azure white tiger sulphur","blackcarp minnow barbel"],
  Q01_Y:["swallow","white azure","koi gold"],
  Q02_Q02:["swallow","white amber azure tiger","blackcarp crucian grasscarp"],
  Q03_Q03:["gull","ringlet white sulphur","barbel grasscarp minnow"],
  Q04_Q04:["crane"],
  Q05_Q05:["magpie","swallowtail sulphur white ringlet azure","koi gold","cao-1 cao-2 cao-3 cao"],
  Q06_Q06:["dove","ringlet white","crucian grasscarp minnow","cao-a cao-1 cao-2 cao"],
  Q07_Q07:["swallow","azure white sulphur amber tiger","grasscarp minnow","cao-1 cao-2"],
  Q08_Q08:["crane","sulphur white azure ringlet"],
  Q09_C:["sparrow","ringlet white","grasscarp barbel minnow crucian","cao cao-1 cao-2"],
  Q09_F:["magpie","white sulphur","koi gold","cao cao-1 gaocao"],
  Q11_Q11:["sparrow","","crucian bitterling minnow"],
  Q12_Q12:["swallow","amber white ringlet","barbel grasscarp crucian minnow"],
  Q16_Q16:["egret","white azure tiger sulphur swallowtail","minnow barbel grasscarp"]
};

export function habitat(info) {
  if(info.indoor || !info.path) return;
  const key=info.city+"_"+info.path.split("/")[0].toUpperCase();
  if(!Object.hasOwn(habitats,key)) return;
  const [bird,flowers,fish,plants=key.startsWith("M10")?"cao3 cao4 cao5":"cao-1"]=habitats[key];
  return {key,birds:bird?[bird]:[],butterflies:flowers?flowers.split(" "):[],fish:fish?fish.split(" "):[],
    plants:plants.split(" "),night:info.scnNight??info.night};
}

const step=12;
const distance=(a,b)=>(a.x-b.x)**2+(a.z-b.z)**2;

// Project triangles conservatively: include a cell if its square can
// intersect the triangle. Never infer water from an unwalkable NAV cell.
function raster(grid,a,b,c,put) {
  const {x,z,w,h}=grid;
  const l=Math.max(0,Math.floor((Math.min(a.x,b.x,c.x)-x)/step));
  const r=Math.min(w-1,Math.floor((Math.max(a.x,b.x,c.x)-x)/step));
  const t=Math.max(0,Math.floor((Math.min(a.z,b.z,c.z)-z)/step));
  const d=Math.min(h-1,Math.floor((Math.max(a.z,b.z,c.z)-z)/step));
  const sign=(b.x-a.x)*(c.z-a.z)>(c.x-a.x)*(b.z-a.z)?1:-1;
  const ax=(a.z-b.z)*sign,az=(b.x-a.x)*sign,bx=(b.z-c.z)*sign,bz=(c.x-b.x)*sign;
  const cx=(c.z-a.z)*sign,cz=(a.x-c.x)*sign;
  const u=ax*a.x+az*a.z-(Math.abs(ax)+Math.abs(az))*step/2;
  const v=bx*b.x+bz*b.z-(Math.abs(bx)+Math.abs(bz))*step/2;
  const k=cx*c.x+cz*c.z-(Math.abs(cx)+Math.abs(cz))*step/2;
  for(let j=t;j<=d;j++) {
    const pz=z+step*(j+.5);
    for(let i=l;i<=r;i++) {
      const px=x+step*(i+.5);
      if(ax*px+az*pz>=u && bx*px+bz*pz>=v && cx*px+cz*pz>=k) put(j*w+i,px,pz);
    }
  }
}

// A temporary height field includes the original canopy even if the
// display mesh is enhanced. Hard surfaces alone constrain flower visits.
export function survey(main,names,layers,water,habitat,scene) {
  const x=Math.min(...layers.map(l=>l.x))-360,z=Math.min(...layers.map(l=>l.z))-360;
  const w=Math.ceil((Math.max(...layers.map(l=>l.x+l.w*step))+360-x)/step);
  const h=Math.ceil((Math.max(...layers.map(l=>l.z+l.h*step))+360-z)/step);
  if(!w || !h || w*h>1500000) return;
  const top=new Float32Array(w*h).fill(-Infinity),solid=top.slice(),sites=[],walk=[];
  function cell(px,pz) {
    const u=Math.floor((px-x)/step),v=Math.floor((pz-z)/step);
    return u>=0 && v>=0 && u<w && v<h?u+w*v:-1;
  }
  const grid={x,z,w,h,cell,top,solid,sites,walk};
  for(const l of layers) for(let j=1;j<l.h;j+=5) for(let i=1;i<l.w;i+=5) {
    const y=l.heights[j*l.w+i];
    if(y!==-99999) walk.push(new T.Vector3(l.x+(i+.5)*step,y,l.z+(j+.5)*step));
  }
  const a=new T.Vector3(),b=a.clone(),c=a.clone();
  let height,block;
  function mark(i) {
    if(height>top[i]) top[i]=height;
    if(block && height>solid[i]) solid[i]=height;
  }
  for(const [j,mesh] of main.children.entries()) {
    if(water.includes(mesh)) continue;
    const {index,attributes:{position:p}}=mesh.geometry;
    const herb=habitat.plants.includes(names[j]);
    block=!herb && !mesh.material.uniforms?.cutout?.value;
    for(let i=0;i<index.count;i+=3) {
      a.fromBufferAttribute(p,index.getX(i));
      b.fromBufferAttribute(p,index.getX(i+1));
      c.fromBufferAttribute(p,index.getX(i+2));
      height=Math.max(a.y,b.y,c.y);
      raster(grid,a,b,c,mark);
      if(!herb) continue;
      // In east Yuzhou cao-1 is turf, not the upright herb atlas used
      // in the neighbouring quarter. Alight on a flat patch of turf.
      if(habitat.key==="Q01_D") {
        if(height-Math.min(a.y,b.y,c.y)<3)
          sites.push(a.clone().add(b).add(c).divideScalar(3).add(new T.Vector3(0,2,0)));
        continue;
      }
      if(i%6) continue;
      const span=height-Math.min(a.y,b.y,c.y);
      if(span<5 || span>86) continue;
      const px=(a.x+b.x+c.x)/3,pz=(a.z+b.z+c.z)/3;
      sites.push(new T.Vector3(px,height-span*.18,pz));
    }
  }
  // Fixed props, including bridges and gates, are not part of main.
  const box=new T.Box3();
  for(const obj of scene.children) {
    if(!obj.visible || obj.userData.objectId==null || obj.children.some(m=>water.includes(m))) continue;
    box.setFromObject(obj);
    if(box.isEmpty()) continue;
    height=box.max.y;block=true;
    a.set(box.min.x,0,box.max.z);b.set(box.max.x,0,box.min.z);
    raster(grid,box.min,a,box.max,mark);raster(grid,box.min,b,box.max,mark);
  }
  return grid;
}

function separated(result,p,spacing) {
  return !result.some(r=>distance(r.center,p)<spacing*spacing);
}

const tau=2*Math.PI;
export function flights(grid,kind) {
  const {walk,top,cell,w}=grid,result=[];
  const wide=["kite","crane","gull","egret"].includes(kind);
  const stepCount=40,dx=wide?350:244,dz=wide?160:107;
  const candidates=[];
  for(let n=0;n<walk.length;n+=5) {
    const base=walk[n],yaw=(mix(n+47)%8)*Math.PI/8;
    const cos=Math.cos(yaw),sin=Math.sin(yaw);
    const points=[];
    let penalty=0;
    for(let i=0;i<stepCount;i++) {
      const u=tau*i/stepCount,along=dx*Math.sin(u),across=dz*Math.cos(u);
      const x=base.x+along*cos-across*sin,z=base.z+along*sin+across*cos;
      const k=cell(x,z);
      let high=base.y+(wide?93:70);
      if(k<4*w || k>=top.length-4*w || k%w<4 || k%w>=w-4) break;
      for(let j=-4;j<=4;j++) for(let a=-4;a<=4;a++)
        high=Math.max(high,top[k+a+j*w]+37);
      penalty+=high-base.y;
      points.push(new T.Vector3(x,high,z));
    }
    if(points.length===stepCount) candidates.push({points,center:base,score:penalty/stepCount+mix(n)%110});
  }
  for(const {points,center} of candidates.sort((a,b)=>a.score-b.score)) {
    if(!separated(result,center,wide?1030:810)) continue;
    // A climb begins before the roof. Limit descent symmetrically, also
    // across the loop seam. Extra clearance covers wing tips and banking.
    const heights=points.map(p=>p.y);
    points.forEach((p,i)=>{
      for(let j=0;j<stepCount;j++) {
        const gap=Math.abs(i-j);
        p.y=Math.max(p.y,heights[j]-13*Math.min(gap,stepCount-gap));
      }
    });
    const curve=new T.CatmullRomCurve3(points,true,"catmullrom");
    result.push({center,curve,points,period:curve.getLength()/(wide?100:127)});
    if(result.length===6) break;
  }
  return result;
}

export function visits(grid,cover) {
  const {cell,sites,solid,walk}=grid,result=[];
  // The first flower on P3.2's bloom prototype is at (0,13,2).
  const blooms=[],matrix=new T.Matrix4();
  if(cover?.visible) for(const m of cover.children) if(m.name==="bloom") {
    for(let j=0;j<m.instanceMatrix.count;j++) {
      m.getMatrixAt(j,matrix);
      blooms.push(new T.Vector3(0,13,2).applyMatrix4(matrix));
    }
  }
  const picks=blooms.concat(sites).filter(p=>p.y>=solid[cell(p.x,p.z)] &&
    walk.some(s=>distance(s,p)<180*180 && Math.abs(s.y-p.y)<104));
  function clear(p,q) {
    // Check the entire sway, including both landings. The centre line
    // alone can miss the next cell at a cliff or a bridge (M10/5).
    const n=Math.max(36,Math.ceil(Math.sqrt(distance(p,q))/3));
    for(let j=0;j<=n;j++) {
      const t=j/n,x=p.x+t*(q.x-p.x),z=p.z+t*(q.z-p.z);
      const y=p.y+t*(q.y-p.y)+17*Math.sin(Math.PI*t);
      if(Math.max(solid[cell(x-4,z-4)],solid[cell(x-4,z+4)],
                  solid[cell(x+4,z-4)],solid[cell(x+4,z+4)])>y) return false;
    }
    return true;
  }
  // Out-and-back visits: both legs have the same verified line of flight.
  for(let i=0;i<picks.length;i++) {
    const p=picks[i];
    if(!separated(result,p,228)) continue;
    let best,error=1e6;
    for(const q of picks) {
      const d=distance(p,q);
      if(d<19*19 || d>156*156 || Math.abs(p.y-q.y)>40) continue;
      const cost=Math.abs(d-4900);
      if(cost<error && clear(p,q)) {error=cost;best=q;}
    }
    if(!best) continue;
    result.push({center:p,points:[p,best],period:Math.sqrt(distance(p,best))/36+1.75});
    if(result.length===16) break;
  }
  return result;
}

// Require the *whole* shoal ellipse, tail sweep and projected image to
// fit in a single pool. The clearance transform also cuts dry islands out
// of large native water quads. Re-evaluate when the water mesh moves.
export function shoals(grid,pools) {
  const {x,z,w,h,top,walk,cell}=grid,result=[];
  const depth=new Uint16Array(w*h);
  const p=new T.Vector3(),near=p.clone();
  for(const pool of pools) {
    if(pool.area<4400) continue;
    depth.fill(0);
    const {y}=pool;
    for(const f of pool.faces) raster(grid,f.a,f.b,f.c,(k,u,v)=>{
      if(top[k]>y-10) return;
      p.set(u,y,v);
      if(f.closestPointToPoint(p,near).distanceToSquared(p)<.25) depth[k]=999;
    });
    for(let j=0;j<h;j++) for(let i=0;i<w;i++) {
      const k=j*w+i;
      if(!i || !j || i===w-1 || j===h-1) depth[k]=0;
      else if(depth[k]) depth[k]=1+Math.min(depth[k-1],depth[k-w],depth[k-w-1],depth[k-w+1]);
    }
    for(let k=w*(h-1)-2;k>w;k--) if(depth[k])
      depth[k]=Math.min(depth[k],1+Math.min(depth[k+1],depth[k+w],depth[k+w+1],depth[k+w-1]));
    const spots=[];
    for(const s of walk) {
      if(Math.abs(s.y-y)>200) continue;
      for(let j=0;j<12;j++) {
        const angle=tau*j/12;
        for(const d of [90,150,220,295]) {
          const k=cell(s.x+d*Math.cos(angle),s.z+d*Math.sin(angle));
          if(depth[k]>=4) spots.push({k,size:Math.min(13,depth[k]),d});
        }
      }
    }
    spots.sort((a,b)=>b.size-a.size+(a.d-b.d)*.035);
    let count=0;
    for(const {k,size} of spots) {
      const center=new T.Vector3(x+(k%w+.5)*step,y,z+(Math.floor(k/w)+.5)*step);
      if(!separated(result,center,390)) continue;
      const radius=(size-1)*step-24;
      result.push({center,radius,pool,period:radius*.23+6,angle:mix(k)%314*.01});
      if(++count===6 || result.length===10) break;
    }
    if(result.length===10) break;
  }
  return result;
}
