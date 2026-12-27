import {fieldSnow} from "./field-snow.js";
import {graphics,smallDevice} from "./graphics.js";
import {pressure} from "./render-scale.js";
import {snowGround} from "./snow-ground.js";
import {snowTracks} from "./snow-tracks.js";
export {snowShader} from "./snow-ground.js";

// Regional presets follow SceneSnow's PAL3 table, never PAL3A. Admission
// comes from the scene payload, not from guessing at snowy texture names.
function weather({city,code}) {
  if(city==="Q15") return {count:3900,wind:[.38,.12,1.15]};
  if(city==="M08") return {count:4800,wind:[.75,-.32,1.32]};
  return code==="5"?{count:4600,wind:[.62,.22,1.2]}:{count:7600,wind:[1.62,.46,1.64]};
}

export function snowScene(info,scene,main,names,layers,people,motions,load) {
  const region=weather(info);
  // Capture the actual POL shader before relief installs its picking proxy.
  const terrain=main && {children:main.children.map(({geometry,material,visible})=>({geometry,material,visible}))};
  let actor,level,ground,tracks,flakes,ready,disposed=false,failed=false,script=null,automatic=true;
  const enhanced=()=>graphics("environment")==="enhanced";
  const falling=()=>script??(automatic && enhanced());
  function request() {
    if(!falling()) {
      if(flakes) flakes.root.visible=false;
      return;
    }
    if(flakes) flakes.root.visible=true;
    // The scene texture lease owns the map. Never add a late result to a
    // different map or save a cosmetic flurry as script weather.
    ready??=Promise.resolve().then(load).then(map=>{
      if(!map || disposed) return;
      flakes=fieldSnow(map,region);
      flakes.root.visible=falling();
      scene.add(flakes.root);
    }).catch(error=>{
      failed=true;
      if(!disposed) console.warn("雪花贴图未载入",error);
    });
    return ready;
  }
  function retry() {
    if(failed && !disposed) {ready=null;failed=false;}
  }
  window.addEventListener("online",retry);
  function clear() {
    ground?.dispose();tracks?.dispose();
    ground=tracks=null;
  }
  return {
    story(){automatic=info.city!=="M22";},
    async control(on,restore=false) {
      script=restore && automatic && !on?null:on;
      await request();
      return script?flakes:null;
    },
    follow(next,floor){actor=next;level=floor;},
    prepare(renderer,camera,now) {
      const quality=Math.max(pressure(renderer),smallDevice?1:0);
      request();
      if(flakes?.root.visible) flakes.update(camera,now,enhanced(),quality);
      if(!enhanced()) {
        if(ground) clear();
        return;
      }
      if(!ground) {
        tracks=snowTracks();
        ground=snowGround(info.city,terrain,names,layers,tracks);
      }
      tracks.update(now,actor,level,people,motions,[8,3,0,0][quality],ground);
    },
    get ready(){return ready;},
    get stats(){
      return {falling:!!flakes?.root.visible,count:flakes?.root.geometry.drawRange.count??0,
        coverage:ground?.coverage,prints:tracks?.history.length??0};
    },
    dispose(){
      disposed=true;
      window.removeEventListener("online",retry);
      clear();flakes?.dispose();
    }
  };
}
