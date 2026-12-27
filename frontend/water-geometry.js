import * as T from "three";

// A POL slot may contain several unconnected pools, a lip and a vertical
// sheet. Keep the original draw and UVs, index the level parts separately.
function analyze(mesh,stream) {
  const {index,attributes:{position}}=mesh.geometry;
  const pools=[],sheets=[],byVertex=new Map();
  let slope=0;
  const normal=new T.Vector3();
  for(let i=0;i<index.count;i+=3) {
    const [a,b,c]=[0,1,2].map(j=>new T.Vector3().fromBufferAttribute(position,index.getX(i+j))
      .applyMatrix4(mesh.matrixWorld));
    const face=new T.Triangle(a,b,c),area=face.getArea();
    if(area<1e-5) continue;
    const up=Math.abs(face.getNormal(normal).y);
    const low=Math.min(a.y,b.y,c.y),high=Math.max(a.y,b.y,c.y);
    if(up<.3 || stream && up<.92) {
      if(high-low>.1) sheets.push({face,low,high});
      continue;
    }
    if(stream) continue;
    if(high-low>.4 || up<.999) {slope+=area;continue;}
    const keys=[a,b,c].map(p=>[p.x,p.y,p.z].map(v=>Math.round(v*10)).join(","));
    const adjacent=new Set(keys.map(k=>byVertex.get(k)).filter(Boolean));
    let pool=adjacent.values().next().value;
    if(!pool) {
      pool={box:new T.Box3(),area:0,y:a.y,keys:[],faces:[]};
      pools.push(pool);
    }
    for(const other of adjacent) if(pool!==other) {
      pool.area+=other.area;
      pool.box.union(other.box);
      pool.faces.push(...other.faces);
      pools.splice(pools.indexOf(other),1);
      keys.push(...other.keys);
    }
    pool.area+=area;
    pool.faces.push(face);
    for(const v of [a,b,c]) pool.box.expandByPoint(v);
    for(const key of keys) if(byVertex.get(key)!==pool) {
      pool.keys.push(key);
      byVertex.set(key,pool);
    }
  }
  // A connected inclined channel (e.g. the Yangtze) has no one mirror.
  return {pools,sheets,slope};
}

function contacts(pools,sheets) {
  const lines=[];
  for(const {face,low,high} of sheets) for(const pool of pools) {
    const {y,box,faces}=pool;
    if(y<low-.4 || y>high-1) continue;
    const points=[];
    for(const [a,b] of [[face.a,face.b],[face.b,face.c],[face.c,face.a]]) {
      if(Math.abs(a.y-y)<=.4) points.push(a.clone().setY(y));
      else if((a.y-y)*(b.y-y)<0) points.push(a.clone().lerp(b,(y-a.y)/(b.y-a.y)));
    }
    if(points.length<2) continue;
    const [a,b]=points;
    if(a.distanceToSquared(b)<1) continue;
    // Clip a waterline against the actual receiver, including slivers along
    // a diagonal bank. Never place spray on a cliff within the bounding box.
    const point=new T.Vector3(),near=new T.Vector3();
    const steps=Math.min(128,Math.ceil(a.distanceTo(b)/5));
    let start;
    for(let j=0;j<=steps;j++) {
      point.lerpVectors(a,b,(j+.5)/steps);
      const wet=j<steps && box.distanceToPoint(point)<.6 &&
        faces.some(t=>t.closestPointToPoint(point,near).distanceToSquared(point)<.36);
      if(wet && start==null) start=j;
      if(!wet && start!=null) {
        const from=a.clone().lerp(b,start/steps),to=a.clone().lerp(b,j/steps);
        const bounds=new T.Sphere(from.clone().lerp(to,.5),from.distanceTo(to)*.5+25);
        lines.push({a:from,b:to,y,bounds});
        start=null;
      }
    }
  }
  return lines;
}

export function waterGeometry(meshes,streams) {
  const records=[...meshes,...streams].map(mesh=>({mesh,stream:streams.includes(mesh)}));
  let previous=[],geometry;
  return ()=>{
    const active=[];
    let dirty=!geometry;
    for(const r of records) {
      let root=r.mesh;
      while(root?.visible) root=root.parent;
      if(root) continue;
      const mesh=r.mesh;
      mesh.updateWorldMatrix(true,false);
      const version=mesh.geometry.attributes.position.version;
      if(version!==r.version || !r.matrix.equals(mesh.matrixWorld)) {
        r.version=version;
        r.matrix=mesh.matrixWorld.clone();
        Object.assign(r,analyze(mesh,r.stream));
        dirty=true;
      }
      if(previous[active.length]!==r) dirty=true;
      active.push(r);
    }
    if(dirty || previous.length!==active.length) {
      previous=active;
      const pools=active.flatMap(r=>r.pools);
      const sheets=active.flatMap(r=>r.sheets);
      const curtains=new Set(active.filter(r=>r.stream && r.sheets.length).map(r=>r.mesh));
      geometry={pools,curtains,mirrors:active.flatMap(r=>r.slope?[]:r.pools),sheets,
        slopes:active.filter(r=>r.slope).length,lines:contacts(pools,sheets)};
    }
    return geometry;
  };
}
