import {suspended} from "./activity.js";
import {assetURL} from "./resources.js";
import {battleCues} from "./combat-physical.js";

// One encounter owns the speculative requests. No actor, RNG, audio context or
// WebGL objects are created until the real script or collision starts a fight.
export function battlePreload(bootstrap) {
  let pending;
  function cancel() {
    if (!pending) return;
    clearTimeout(pending.timer);
    clearTimeout(pending.deadline);
    pending.controller.abort();
    pending=null;
  }
  function take() {
    const job=pending;
    if (!job) return;
    clearTimeout(job.timer);
    pending=null;
    // In-flight entries can finish. A miss (including a failed speculative
    // request) always falls back to the ordinary, versioned loader.
    const consume=(path,load)=>{
      const hit=job.cache.get(path);
      job.cache.delete(path);
      return hit?hit.then(value=>value??load()):load();
    };
    consume.clear=()=>{
      clearTimeout(job.deadline);
      job.controller.abort();
      job.cache.clear();
    };
    return consume;
  }
  function schedule(snapshot) {
    const net=navigator.connection;
    if (!bootstrap || pending || !navigator.onLine || suspended || net?.saveData ||
        ["slow-2g","2g","3g"].includes(net?.effectiveType)) return;
    const job=pending={controller:new AbortController(),cache:new Map()};
    const active=()=>pending===job && !suspended;
    async function prepare() {
      if (!active()) return;
      const info=snapshot();
      if (!info) return;
      const {arena,allies,enemies}=info;
      const {catalog,swords}=await bootstrap();
      if (!active()) return;
      job.deadline=setTimeout(()=>job.controller.abort(),12000);
      const queue=[];
      const seen=new Set();
      function add(path,type="json",then) {
        if (seen.has(path)) return;
        seen.add(path);
        queue.push(async()=>{
          const request=fetch(assetURL(path),{signal:job.controller.signal,priority:"low"})
            .then(response=>{
              if (!response.ok) return null;
              return type==="sound"?response.arrayBuffer():response.json();
            }).catch(()=>null);
          job.cache.set(path,request);
          const result=await request;
          if (result && active()) then?.(result);
        });
      }
      // Keep only the entry floor, the active party and up to two enemy types.
      // Warm the image cache without constructing textures or retaining images.
      let images=0;
      function image(path) {
        if (images>=16 || seen.has(path)) return;
        seen.add(path);images++;
        queue.push(async()=>{
          const img=new Image();
          img.fetchPriority="low";
          const stop=()=>img.removeAttribute("src");
          job.controller.signal.addEventListener("abort",stop,{once:true});
          img.src=assetURL(path);
          try {await img.decode();} catch {} finally {job.controller.signal.removeEventListener("abort",stop);}
        });
      }
      const texture=id=>{if (id!=null) image("texture/"+catalog.pack+"/"+id);};
      add("combat/"+arena,"json",data=>{
        image("combat/"+arena+"/light.webp");
        data.maps.forEach(texture);
      });
      for (const a of [...allies,...enemies]) {
        const actions=catalog.actions[a.model];
        const poses=a.ally?["z04","z16","z17"]:["z1"];
        for (const pose of poses) {
          const id=actions?.[pose];
          if (id!=null) add("model/"+catalog.pack+"/"+id+"?animation=true","json",data=>{
            for (const m of data.materials) if (m.id!=null) texture(m.id);
          });
        }
        const sword=a.ally && swords.find(w=>w.number===a.gear[0]);
        if (sword) add("swords/"+sword.key,"json",data=>image("texture/"+data.pack+"/"+data.map.id));
      }
      texture(catalog.lineup.ring);
      texture(catalog.lineup.center);
      for (const key of battleCues([...allies,...enemies])) if (key) add("story/sound/"+key,"sound");
      async function worker() {
        while (active() && !job.controller.signal.aborted && queue.length) await queue.shift()();
      }
      await Promise.all([worker(),worker(),worker()]);
      clearTimeout(job.deadline);
    }
    job.timer=setTimeout(()=>prepare().catch(()=>{if (active()) cancel();}),350);
  }
  return {schedule,take,cancel};
}
