import {suspended} from "./activity.js";
import {assetURL} from "./resources.js";
import {TILE} from "./navigation.js";

export function scenePath(info, light=false) {
  return "scene/"+info.pack+"/"+info.id+(light?"/light.webp":"")+(info.journey?"?journey=true":"");
}

export function exitGap(exit,layer,p) {
  const [a,b,c,d]=exit.rect;
  const x=p.x-layer.x,z=p.z-layer.z;
  return Math.hypot(Math.max(0,a*TILE-x,x-(c+1)*TILE),Math.max(0,b*TILE-z,z-(d+1)*TILE));
}

// Hold at most one speculative document. A real transition can take over a fetch
// already in progress. Do not assemble a second Three.js world or run any SCE.
export function adjacentScenes(api,catalog,resolve=info=>info) {
  const destinations=new Map(catalog.map(info=>[info.city+"_"+info.code,info]));
  let pending, candidate, since, previous=Infinity;
  function cancel() {
    pending?.controller.abort();
    pending=candidate=null;
    previous=Infinity;
  }
  async function load(path,active) {
    const match=pending?.path===path ? pending : null;
    if (match) pending=null;
    cancel();
    return (match && await match.result) || api(path,active);
  }
  function approach(world,level,position,allowed) {
    const net=navigator.connection;
    if (!navigator.onLine || suspended || net?.saveData || ["slow-2g","2g","3g"].includes(net?.effectiveType)) {
      cancel();
      return;
    }
    let nearest, distance=9*TILE;
    for (const exit of world.exits) {
      if (exit.level!==level) continue;
      const gap=exitGap(exit,world.layers[level],position);
      if (gap>=distance || (allowed && !allowed(exit))) continue;
      const target=destinations.get(exit.target.city+"_"+exit.target.code);
      if (!target || (target.pack===world.info.pack && target.id===world.info.id)) continue;
      const info=resolve(target);
      if (info) {nearest=scenePath(info);distance=gap;}
    }
    if (nearest!==candidate) {
      cancel();
      candidate=nearest;
      since=performance.now();
      previous=distance;
    }
    // Require an actual approach. Spawning by the return door must not download
    // a different room, and walking parallel to several doors must not fan out.
    if (!nearest || pending || previous-distance<6 || performance.now()-since<120) return;
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),12000);
    const result=fetch(assetURL(nearest),{priority:"low",signal:controller.signal})
      .then(r=>r.ok?r.json():null).catch(()=>null).finally(()=>clearTimeout(timeout));
    pending={path:nearest,controller,result};
  }
  return {load,approach,cancel};
}
