import {Box3,Ray,Vector3} from "three";
import {TILE} from "./navigation.js";

// The player's centre line spans .3 to 1.4 Unity units above NAV (20:1).
// Transform the line into POL space so pitched rails do not block other floors.
function collect(layer,{root,box,opening,flower},cells) {
  const {w,h,heights}=layer;
  root.updateMatrix();
  const bounds=box.clone().applyMatrix4(root.matrix);
  if(flower) bounds.expandByScalar(1.25*TILE);
  else if(bounds.max.y-bounds.min.y<=6) return;
  const inverse=root.matrix.clone().invert();
  const ray=new Ray(new Vector3(),new Vector3(0,1,0).transformDirection(inverse)),hit=new Vector3();
  const distance=flower && layer.distance && atob(layer.distance);
  const left=Math.max(0,Math.floor((bounds.min.x-layer.x)/TILE));
  const top=Math.max(0,Math.floor((bounds.min.z-layer.z)/TILE));
  const right=Math.min(w-1,Math.floor((bounds.max.x-layer.x)/TILE));
  const bottom=Math.min(h-1,Math.floor((bounds.max.z-layer.z)/TILE));
  for(let v=top;v<=bottom;v++) for(let u=left;u<=right;u++) {
    const i=u+w*v;
    if(heights[i]===-99999 || opening===i) continue;
    if(flower) {
      // M16/1502 swaps a pair of POL models. FillMapRect pads the rotated
      // footprint by 1.5 tiles overall, sealing the edges at NAV distance 1.
      const pad=TILE*(distance?.charCodeAt(i)===1?1.25:.75);
      const p=ray.origin.set(layer.x+(u+.5)*TILE,root.position.y,layer.z+(v+.5)*TILE).applyMatrix4(inverse);
      if(p.x>=box.min.x-pad && p.x<=box.max.x+pad && p.z>=box.min.z-pad && p.z<=box.max.z+pad) cells.add(i);
      continue;
    }
    ray.origin.set(layer.x+(u+.5)*TILE,heights[i]+6,layer.z+(v+.5)*TILE).applyMatrix4(inverse);
    if(box.containsPoint(ray.origin) || ray.intersectBox(box,hit) && hit.distanceTo(ray.origin)<22) cells.add(i);
  }
}

function neighbors(layer,i) {
  const {w,heights}=layer;
  const steps=[i-w,i+w];
  if(i%w) steps.push(i-1);
  if(i%w<w-1) steps.push(i+1);
  return steps.filter(j=>heights[j]!==-99999 && Math.abs(heights[j]-heights[i])<=(layer.step??26));
}

// Test the union first. Two individually harmless props can seal a corridor.
// Keep authored exits, narrow diagonal crossings and at least one way out.
export function connectedBarriers(layer,candidates,protectedTiles) {
  const seen=new Set(),accepted=new Set(),{w,heights}=layer;
  for(const start of candidates) {
    if(seen.has(start)) continue;
    const part=[start],edge=new Set();
    seen.add(start);
    let keepOpen=false;
    for(const i of part) {
      if(protectedTiles.has(i)) keepOpen=true;
      for(const x of [-1,1]) for(const z of [-w,w]) {
        if(heights[i+x]===-99999 && heights[i+z]===-99999 &&
           Math.abs(heights[i+x+z]-heights[i])<=2) keepOpen=true;
      }
      for(const j of neighbors(layer,i)) {
        if(!candidates.has(j)) edge.add(j);
        else if(!seen.has(j)) {seen.add(j);part.push(j);}
      }
    }
    if(keepOpen || !edge.size) continue;
    const queue=[edge.values().next().value],visited=new Set(queue);
    for(const i of queue) {
      edge.delete(i);
      if(!edge.size) {for(const cell of part) accepted.add(cell);break;}
      if(visited.size>512) break;
      for(const j of neighbors(layer,i)) if(!visited.has(j) && !candidates.has(j)) {
        visited.add(j);queue.push(j);
      }
    }
  }
  return accepted;
}

const openings={"Q01/XN01A/3":[9,23],"Q11/N04/8":[18,2],"Q16/N06/5":[18,21]};
export function scenery(info,layers,roots,exits) {
  const props=[];
  for(const root of roots) {
    const {general,objectId,level}=root.userData;
    if(!general || !layers[level]) continue;
    const key=[info.city,info.code,objectId].join("/");
    if(["M22","M24"].includes(info.city) || ["M10/5/18","M15/2/15"].includes(key)) continue;
    const flower=key==="M16/2/6" || key==="M16/2/27";
    const box=new Box3();
    for(const mesh of root.children) if(mesh.geometry) {
      mesh.geometry.computeBoundingBox();
      box.union(mesh.geometry.boundingBox);
    }
    const tile=openings[key],layer=layers[level];
    props.push({layer,root,box,flower,opening:tile && tile[0]+tile[1]*layer.w});
  }
  function update() {
    const dirty=new Set();
    for(const prop of props) {
      const {root,layer}=prop;
      if(prop.active===root.visible && (!root.visible || prop.pos?.equals(root.position) && prop.rot.equals(root.quaternion))) continue;
      prop.active=root.visible;prop.pos=root.position.clone();prop.rot=root.quaternion.clone();
      dirty.add(layer);
    }
    for(const layer of dirty) {
      const cells=new Set(),keep=new Set(),level=layers.indexOf(layer);
      let flower;
      for(const prop of props) if(prop.layer===layer && prop.active) {
        if(prop.flower) flower=prop;
        else collect(layer,prop,cells);
      }
      const zones=exits.filter(t=>t.level===level).map(t=>t.rect).concat(layer.portals??[]);
      for(const i of cells) {
        const u=i%layer.w,v=Math.floor(i/layer.w);
        if(zones.some(([a,b,c,d])=>u>=a && v>=b && u<=c && v<=d)) keep.add(i);
      }
      layer.scenery=connectedBarriers(layer,cells,keep);
      layer.openFlower=null;
      if(flower) {
        const petals=new Set();
        collect(layer,flower,petals);
        for(const i of petals) layer.scenery.add(i);
        if(flower.root.userData.objectId===6)
          layer.openFlower={petals,row:Math.floor((flower.root.position.z-layer.z)/TILE)};
      }
    }
  }
  update();
  return update;
}
