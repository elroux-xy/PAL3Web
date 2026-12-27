import * as T from "three";
import {mix,surfaceSites} from "./plant-sites.js";
import {coverMaterial,detailBatches,updateRange} from "./field-plants.js";
import {plantMotion} from "./plant-motion.js";

// Index the original stems, including when only floor detail is enabled.
// Root cells can be blocked; the debris itself must have a real surface.
export function treeRoots(main,groups) {
  const roots=[];
  groups.forEach(({wood},i)=>{
    if(!wood) return;
    const {index,attributes}=main.children[i].geometry;
    const p=attributes.position,box=new T.Box3(),base=new T.Box3(),point=new T.Vector3();
    let end=0;
    for(const n of wood.faces) {
      const start=end;
      end+=3*n;
      if(n<40 && !(wood.kind==="bamboo" && n===9)) continue;
      box.makeEmpty();base.makeEmpty();
      for(let k=start;k<end;k++) box.expandByPoint(point.fromBufferAttribute(p,index.array[k]));
      const size=box.getSize(new T.Vector3());
      if(size.y<50) continue;
      for(let k=start;k<end;k++) {
        point.fromBufferAttribute(p,index.array[k]);
        if(point.y<=box.min.y+.055*size.y) base.expandByPoint(point);
      }
      roots.push({root:base.getCenter(new T.Vector3()),kind:wood.kind,
        radius:wood.kind==="bamboo"?91:Math.max(120,(size.x+size.z)*.39)});
    }
  });
  return roots;
}

function nearby(roots) {
  const cells=new Map();
  for(const tree of roots) {
    const {root,radius}=tree;
    for(let i=Math.floor((root.x-radius)/200);i<=Math.floor((root.x+radius)/200);i++)
      for(let j=Math.floor((root.z-radius)/200);j<=Math.floor((root.z+radius)/200);j++) {
        const id=i*65536+j;
        if(!cells.has(id)) cells.set(id,[]);
        cells.get(id).push(tree);
      }
  }
  return p=>{
    let best=Infinity,kind;
    for(const tree of cells.get(Math.floor(p.x/200)*65536+Math.floor(p.z/200))??[]) {
      const {root,radius}=tree;
      const d=(root.x-p.x)**2+(root.z-p.z)**2;
      if(d<best && d<radius*radius && Math.abs(root.y-p.y)<32) {best=d;kind=tree.kind;}
    }
    return kind;
  };
}

function floorSites(key,main,names,layers,{plants,scatter,groups},water,emit) {
  const nearest=nearby(treeRoots(main,groups));
  const {shore=[],rock=[],soil=[],grove=[]}=scatter??{};
  const rules={ground:[...plants?.ground??[],...shore,...rock,...soil,...grove],
    clear:plants?.clear??scatter.clear,floors:[0,2,3,7,9,11,14],margin:1.8};
  // The same sample sequence on every device; no dependence on camera
  // order, spawn state or the grass density selected in the other menu.
  surfaceSites(key+"-floor",main.children,names,layers,rules,(sites,_,l)=>{
    const types=atob(l.floor);
    for(const p of sites) {
      if(!p) continue;
      const {x,y,z,name,bits}=p;
      const tile=types.charCodeAt(Math.floor((z-l.z)/12)*l.w+Math.floor((x-l.x)/12));
      const k=mix(bits),chance=(k&65535)/65536;
      p.angle=(bits>>>20)*Math.PI/2048;
      p.rank=(k>>>24)/256;
      p.size=.68+.53*((k>>>16)&255)/255;
      if(shore.includes(name)) {
        if(tile===11 && y>water+.65 && y<water+24 && chance<.13) emit("pebble",p);
        continue;
      }
      if(rock.includes(name) || soil.includes(name)) {
        // Keep the centre of dirt trails and exposed walking lanes clear.
        const u=Math.floor((x-l.x)/12),v=Math.floor((z-l.z)/12);
        if(chance<.11 && [-2,2,-l.w*2,l.w*2].some(off=>l.heights[u+v*l.w+off]===-99999))
          emit("stone",p);
        continue;
      }
      if(!grove.includes(name) && tile!==7 && tile!==9) continue;
      const tree=nearest(p);
      if(tree && chance<.19) {
        p.lift=.24;
        if(chance<.025) emit("twig",p);
        else if(tree==="pine" || tree==="cedar") emit("needles",p);
        else if(tree==="bamboo") emit("sheath",p);
        else emit("leaves",p);
      } else if(!grove.includes(name) && chance<.018 && key.startsWith("M")) emit("stone",p);
    }
  });
}

function debris(kind) {
  const xyz=[],colors=[],ix=[];
  const vertex=(x,y,z,c)=>{
    xyz.push(x,y,z);colors.push(c>>16,c>>8&255,c&255,0);
    return xyz.length/3-1;
  };
  function leaf(x,z,a,length,width,color,tip) {
    const s=Math.sin(a),c=Math.cos(a);
    const add=(r,w,y,hue)=>vertex(x+r*c-w*s,y,z+r*s+w*c,hue);
    const k=add(-length*.48,0,.05,color);
    add(0,width,.2,color);add(length*.52,0,.32,tip);add(0,-width,.02,tip);
    add(-length*.08,0,.42,tip);
    for(let i=0;i<4;i++) ix.push(k+i,k+(i+1)%4,k+4);
  }
  function stone(x,z,r,h) {
    const pebble=kind==="pebble";
    const k=vertex(x+.18*r,h,z-.12*r,pebble?0xd3bca0:0x989176);
    for(let j=0;j<6;j++) {
      const a=j*Math.PI/3,s=Math.sin(a)*r,c=Math.cos(a)*r;
      vertex(x+s*.64,h*.7,z+c*.48,j<3?0xa89d83:0x867961);
      vertex(x+s,0,z+c*.76,pebble?0x63594a:0x535142);
      const u=k+1+j*2,v=k+1+(j+1)%6*2;
      ix.push(k,u,v,u,u+1,v,u+1,v+1,v);
    }
  }
  if(kind==="stone") {stone(0,0,4.7,4.1);stone(4,2,2.4,1.9);}
  if(kind==="pebble") {stone(0,0,2.7,1.55);stone(-3,2,1.8,1.1);stone(3,-2,1.25,.91);}
  if(kind==="leaves" || kind==="sheath") {
    const bamboo=kind==="sheath";
    leaf(0,0,.35,6,bamboo?.58:1.6,0x8a5929,bamboo?0xcebf61:0xcf883c);
    leaf(-3,3,2.1,4.8,bamboo?.45:1.3,0x74602b,0xb89a4a);
  }
  if(kind==="needles") for(let j=0;j<6;j++)
    leaf(j-2,Math.sin(j)*2,j*.72,5,.22,0x67462b,0xa27f39);
  if(kind==="twig") {
    leaf(0,0,0,10,.6,0x48321c,0x876441);
    leaf(1,1,.86,4,.37,0x644023,0x976f44);
  }
  const g=new T.BufferGeometry();
  g.setAttribute("position",new T.Float32BufferAttribute(xyz,3));
  g.setAttribute("pigment",new T.Uint8BufferAttribute(colors,4,true));
  g.setAttribute("flex",new T.BufferAttribute(new Uint8Array(xyz.length/3),1,true));
  g.setIndex(ix);
  return g;
}

export function forestFloor(group,key,main,names,layers,data,water,atlas,enabled,stats) {
  const viewer=new T.Vector3(),rangeScale={value:1};
  const material=coverMaterial({...plantMotion().uniforms,viewer:{value:viewer},rangeScale},atlas,enabled);
  const dispose=detailBatches(group,material,stats,debris,
    emit=>floorSites(key,main,names,layers,data,water,emit));
  return {dispose,prepare(camera,quality,now) {
    camera.getWorldPosition(viewer);
    updateRange(group,viewer,quality,rangeScale,now);
  }};
}
