// Decode once, then start a fresh source on the accepted click. Never play
// on touchstart: the gesture may become a scroll or be cancelled.
import {suspended,watchAudioContext} from "./activity.js";
import {assetURL} from "./resources.js";
import {iphone} from "./touch-pad.js";

const buffers=new Map(),pending=new Map(),feedback=new Set();
let context,generation=0;
function unlock() {
  if (!suspended && context.state!=="running") context.resume().catch(()=>{});
}
function load(name) {
  if (buffers.has(name)) return Promise.resolve(buffers.get(name));
  if (!pending.has(name)) {
    const request=fetch(assetURL("story/sound/"+name),{redirect:"error",signal:AbortSignal.timeout?.(10000)})
      .then(response=>{
        if (!response.ok) throw Error("音效不可用");
        return response.arrayBuffer();
      })
      .then(bytes=>context.decodeAudioData(bytes))
      .then(buffer=>{buffers.set(name,buffer);return buffer;})
      .finally(()=>pending.delete(name));
    pending.set(name,request);
  }
  return pending.get(name);
}
export function prepareEnvironment() {
  if (!iphone || context) return;
  const AudioEngine=window.AudioContext || window.webkitAudioContext;
  if (!AudioEngine) return;
  try {context=new AudioEngine({latencyHint:"interactive"});} catch {return;}
  watchAudioContext(context);
  for (const type of ["touchend","click","keydown"]) document.addEventListener(type,unlock,true);
  document.addEventListener("pal3activity",()=>{
    if (!suspended) return;
    generation++;
    for (const source of feedback) source.stop();
  });
}

export function prepareEffects() {
  prepareEnvironment();
  if (!context) return;
  // Only enter this path when starting the story/menu, never on the music home.
  for (const name of ["wa001","wa002","wa003","wa004"]) warmEffect(name);
}

export function warmEffect(name) {
  if (context && !buffers.has(name)) load(name).catch(()=>{});
}

export function menuEffect(name,volume) {
  if (!context || context.state==="closed") return false;
  if (!volume() || suspended) return true;
  const deadline=performance.now()+150,session=generation;
  function start(buffer) {
    if (session!==generation || suspended || !volume() || performance.now()>deadline || context.state!=="running") return;
    const source=context.createBufferSource(),gain=context.createGain();
    source.buffer=buffer;
    gain.gain.value=volume();
    source.connect(gain).connect(context.destination);
    feedback.add(source);
    source.onended=()=>{feedback.delete(source);source.disconnect();gain.disconnect();};
    source.start();
  }
  const buffer=buffers.get(name);
  if (buffer && context.state==="running") start(buffer);
  else Promise.all([load(name),context.resume()]).then(([clip])=>start(clip)).catch(()=>{});
  return true;
}

// Use a gain node for SCN sources and script loops on iPhone. A silent, distant
// emitter still advances on its own clock and can move into audible range.
export function bufferedEffect(name) {
  if (!context || context.state==="closed") return null;
  const gain=context.createGain();
  let source,offset=0,started=0,serial=0,level=0,muted=false;
  function update() {gain.gain.value=muted?0:level;}
  return {
    set volume(value) {level=value;update();},
    set muted(value) {muted=value;update();},
    async play() {
      if (source) return;
      const token=++serial,buffer=await load(name);
      if (token!==serial) return;
      source=context.createBufferSource();
      source.buffer=buffer;
      source.loop=!!this.loop;
      source.connect(gain).connect(context.destination);
      source.onended=()=>{
        source.disconnect();source=null;gain.disconnect();offset=0;
        this.onended?.();
      };
      started=context.currentTime;
      source.start(0,offset);
    },
    pause() {
      serial++;
      if (!source) return;
      const elapsed=offset+context.currentTime-started,duration=source.buffer.duration;
      offset=this.loop ? elapsed%duration : Math.min(duration,elapsed);
      source.onended=null;
      source.stop();source.disconnect();source=null;gain.disconnect();
    }
  };
}
