import {menuEffect,bufferedEffect,prepareEnvironment} from "./ios-effects.js";
import {gameAudio,pauseEffect,awaitGesture} from "./activity.js";
import {assetURL} from "./resources.js";
// SCE effects, menu feedback and SCN type 43 emitters share one effects slider. Silence
// between repetitions uses real seconds, independent of cutscene speed.
export let effectsVolume=.5;
try {
  const saved=localStorage.getItem("pal3.effects");
  if (saved!==null && +saved>=0 && +saved<=1) effectsVolume=+saved;
} catch {}
export function setEffectsVolume(value) {
  effectsVolume=value;
  try {localStorage.setItem("pal3.effects",String(value));} catch {}
  window.dispatchEvent(new Event("pal3effects"));
}
// Q17/402 and 409 start the deck loop. 1006 starts the departure cue
// after switching to Q03. Never take a media path from an imported save.
const roomLoops={q17_q17:"wc002",q03_q03:"wc006"};
export function storySounds(master) {
  const voices=new Set(),sources=new Map();
  let paused=false,room,progress;
  const emitters=new Map();
  function volume(v) {
    v.audio.volume=effectsVolume*v.gain;
    v.audio.muted=master.muted;
  }
  const syncVolume=()=>voices.forEach(volume);
  master.addEventListener("volumechange",syncVolume);
  function setMaster(next) {
    if (master===next) return;
    master.removeEventListener("volumechange",syncVolume);
    master=next;
    master.addEventListener("volumechange",syncVolume);
    syncVolume();
  }
  window.addEventListener("pal3effects",()=>voices.forEach(volume));
  function stop(v) {
    voices.delete(v);
    v.audio.onended=v.audio.onerror=null;
    pauseEffect(v.audio);
    if (v.id!=null) sources.delete(v.id);
  }
  function resume(v) {
    if (paused || v.held || v.delay>0) return;
    v.audio.play().catch(e=>{
      if (!voices.has(v) || e.name==="AbortError") return;
      if (v.pos && e.name==="NotAllowedError") {
        if (!paused && !v.held) awaitGesture(v.audio);
      } else stop(v);
    });
  }
  // SCE 79 counts complete plays. A negative count cancels a prior cue,
  // including a one-shot still playing. SCN positional sources are independent.
  function script(key,count,carry=false) {
    const raw=key.toLowerCase();
    const name=raw==="we021" || raw==="we022"?raw+"a":raw;
    if (count<0) {
      for (const v of voices) if (v.cue===name) stop(v);
    } else if (!count) {
      toggle({id:"script:"+name,name,immediate:true,cue:name},true);
    } else play(name,count,{cue:name,carry});
  }
  function play(name,count=1,{source=null,carry=false,cue=source?.cue}={}) {
    if (carry) for (const v of voices) if (v.carry) stop(v);
    if (!source && !cue && count===1 && /^wa00[1-4]$/.test(name) &&
        menuEffect(name,()=>master.muted?0:effectsVolume)) return;
    // Only SCN objects have numeric ids. SCE 79 can play the same file independently.
    const pos=typeof source?.id==="number"?source.pos:null;
    const audio=(source && bufferedEffect(name)) ?? gameAudio(assetURL("story/sound/"+name.toLowerCase()));
    if (source) audio.loop=!source.gap;
    const v={audio,carry,cue,name,id:source?.id,gap:source?.gap,pos,gain:pos?0:1,delay:source && !source.immediate ? Math.random() : 0};
    volume(v);
    voices.add(v);
    if (source) sources.set(v.id,v);
    audio.onerror=()=>stop(v);
    audio.onended=()=>{
      if (!source && --count<=0) return stop(v);
      v.delay=v.gap || 0;
      resume(v);
    };
    resume(v);
  }
  function toggle(source,on) {
    if (!source) return;
    const v=sources.get(source.id);
    if (v && !on) stop(v);
    if (!v && on) play(source.name,Infinity,{source});
  }
  // Keep a clock per object, even when two objects reference the same WAV.
  function enter(list,roomKey,state) {
    for (const v of voices) if (v.pos) stop(v);
    emitters.clear();
    room=roomKey;
    progress=state;
    if (list.length) prepareEnvironment();
    for (const source of list) {
      emitters.set(source.id,source);
      toggle(source,state.ambientFlags?.get(room+":"+source.id)??source.active);
    }
  }
  function activate(id,on) {
    const source=emitters.get(id);
    if (!source) return;
    (progress.ambientFlags??=new Map()).set(room+":"+id,on);
    toggle(source,on);
  }
  function reset({sceneChange=false}={}) {
    for (const v of voices) if (!sceneChange || !v.carry) stop(v);
    emitters.clear();
    progress=null;
    if (!sceneChange) paused=false;
  }
  function pause(off) {
    if (paused===off) return;
    paused=off;
    for (const v of voices) {
      if (off) pauseEffect(v.audio);
      else resume(v);
    }
  }
  function tick(dt,listener,scriptedDock=false) {
    if (paused) return;
    for (const v of voices) {
      if (v.pos) {
        // The scripted arrival plays its own wc017. Hold only that SCN sample.
        if (!listener || (scriptedDock && v.name==="wc017")) {
          if (!v.held) pauseEffect(v.audio);
          v.held=true;
          continue;
        }
        const [x,y,z]=v.pos;
        // Pal3.Unity GameCamera listener, linear rolloff from 1 to 75
        // Unity units. Each unit corresponds to 20 PAL3 coordinates.
        const distance=Math.hypot(listener.x-x,listener.y-y,listener.z-z);
        const gain=.4*Math.max(0,Math.min(1,(1500-distance)/1480));
        if (gain!==v.gain) {v.gain=gain;volume(v);}
        if (v.held) {v.held=false;resume(v);}
      }
      if (v.delay<=0) continue;
      v.delay-=dt;
      if (v.delay<=0) resume(v);
    }
  }
  return {play,script,toggle,pause,tick,reset,enter,activate,setMaster,
    get roomLoop() {return sources.has("script:"+roomLoops[room]);},
    restoreLoop() {if (roomLoops[room]) script(roomLoops[room],0);}
  };
}
