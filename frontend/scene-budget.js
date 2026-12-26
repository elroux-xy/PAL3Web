import {iphone} from "./touch-pad.js";

const mobile=iphone || matchMedia("(pointer:coarse)").matches || navigator.deviceMemory<=4;
const choices=["auto","original","light","mirror"];
let preference="auto";
try {
  const saved=localStorage.getItem("pal3.water");
  if(choices.includes(saved)) preference=saved;
} catch {}
export const waterPreference=()=>preference;
export const smallDevice=mobile;

// This pool owns only scene textures. Actor wardrobes, movies, saves and the
// persistent HTTP cache have separate lifetimes. The URL includes the CPK revision.
const pool=new Map();
const MiB=1024*1024;
let bytes=0,hits=0,evictions=0;
const budget=()=>preference==="light"?0:(mobile?24:96)*MiB;
export function trimTextures(limit=budget()) {
  for(const [url,entry] of pool) {
    if(bytes<=limit) break;
    if(entry.users || !entry.map) continue;
    entry.map.dispose();
    bytes-=entry.size;
    pool.delete(url);
    evictions++;
  }
}
export function textureStats() {
  return {count:pool.size,bytes,hits,evictions,budget:budget(),
    active:[...pool.values()].filter(entry=>entry.users>0).length};
}

export function textureLease() {
  const owned=new Set();
  let closed=false;
  function acquire(url,create) {
    if(closed) throw Error("场景已关闭");
    let entry=pool.get(url);
    if(!entry) {
      entry={users:0};
      pool.set(url,entry);
      entry.ready=Promise.resolve().then(create).then(map=>{
        const image=map.image;
        entry.size=image ? Math.ceil(image.width*image.height*4*(map.generateMipmaps?4/3:1)) : 1;
        entry.map=map;
        bytes+=entry.size;
        trimTextures(document.hidden?0:budget());
        return map;
      }).catch(error=>{
        pool.delete(url);
        throw error;
      });
    } else {
      hits++;
      pool.delete(url);pool.set(url,entry);
    }
    if(!owned.has(entry)) {owned.add(entry);entry.users++;}
    return entry.ready;
  }
  function release(){
    closed=true;
    for(const entry of owned) entry.users--;
    owned.clear();
    trimTextures(document.hidden?0:budget());
  }
  return {acquire,release};
}
document.addEventListener("visibilitychange",()=>{if(document.hidden) trimTextures(0);});
window.addEventListener("pagehide",()=>trimTextures(0));

export function waterSelector(element,draw) {
  element.value=preference;
  element.onchange=()=>{
    if(!choices.includes(element.value)) return;
    preference=element.value;
    try {localStorage.setItem("pal3.water",preference);} catch {}
    trimTextures();
    // The other controller may still be lazy (the system menu clones its select).
    for(const select of document.querySelectorAll("#worldWater,#storyWater")) select.value=preference;
    window.dispatchEvent(new Event("pal3-water"));
  };
  window.addEventListener("pal3-water",draw);
}

// Sample shared pose buffers at the nearest visible user's rate. NPC routes,
// combat contact and SCE commands keep their original clock at every distance.
export function poseBudget(people,motions,enabled=true) {
  const tiers=new Map(),last=new Map();
  let eye;
  const stats={near:0,medium:0,far:0,skipped:0};
  function tierAt(position) {
    if(!enabled || !eye) return 0;
    const scale=mobile || preference==="light" ? .7 : 1;
    const d=position.distanceToSquared(eye);
    return d<(600*scale)**2 ? 0 : d<(1500*scale)**2 ? 1 : 2;
  }
  const intervals=[0,1/15,1/6];
  function decorative(instance,sample) {
    let previous=-Infinity;
    return time=>{
      const elapsed=time-previous;
      if(!instance.visible || elapsed>=0 && elapsed<intervals[tierAt(instance.position)]) return;
      previous=time;
      sample(time);
    };
  }
  function update(time) {
    tiers.clear();
    stats.near=stats.medium=stats.far=stats.skipped=0;
    for(const actor of people.children) {
      const key=actor.userData.currentKey;
      if(!actor.visible || !motions.has(key)) continue;
      const tier=actor.userData.scripted || actor.userData.speaking ? 0 : tierAt(actor.position);
      tiers.set(key,Math.min(tier,tiers.get(key)??2));
    }
    for(const [key,sample] of motions) {
      const tier=tiers.get(key);
      const age=time-(last.get(key)??-Infinity);
      if(tier==null || age>=0 && age<intervals[tier]) {stats.skipped++;continue;}
      last.set(key,time);
      stats[["near","medium","far"][tier]]++;
      sample(time);
    }
  }
  return {camera(camera){eye=camera.position;},update,decorative,stats};
}
