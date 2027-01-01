import {watchAudioContext,suspended} from "./activity.js";
import {assetURL} from "./resources.js";
import {swordId} from "./magic-sword.js";

// Use the same weapon and movement rules for field prefetch and live combat.
export function battleClips(a,weapon) {
  return a.ally ? {idle:"z04",run:"z03",attack:weapon?.attack||"z01",hurt:"z05",guardHurt:"z142",
    dodge:"z15",charge:"z061",guard:"z141",dead:"z18",win:"z20",flee:"z19"} :
    {idle:"z1",run:"z3",attack:"g",hurt:"b"};
}
export function attackMovement(a) {
  if (a.weaponType===5 || a.id===7366) return "ranged";
  return a.weaponType===7?"flash":"run";
}

// PAL3 BattleAnimationCatalog.AbilityClip. Recovery is specific to HP,
// not the target side. Summon movies and combo control tracks own the body.
export function abilityClip(actor,cmd) {
  const {kind,spell}=cmd;
  if (kind==="combo" || cmd.summon) return "idle";
  if (kind==="sword") return "z13";
  if (kind==="skill") return spell.id===4101?"z10":"z09";
  if (kind==="item") {
    const mode=spell.modes[0];
    return spell.kind===1 && (mode===2 || mode<=1 && spell.bonus[0]>0)?"z11":"z12";
  }
  if (kind!=="cast") return kind;
  if (actor.ally) return "z06";
  const slot=actor.casts.find(entry=>entry.id===spell.id)?.slot;
  return slot===2 || slot===3?"x"+slot:"x1";
}

// GameBox advances the 4800 Hz actor clock in integer steps. For PAL3,
// the active body rate of 1.3 yields 124 ticks in a 20 ms simulation step.
const step=20,delta=Math.trunc(4800*1.3*step/1000);
export const bodyTime=ticks=>Math.ceil(ticks/delta)*step;
export const bodyTick=ms=>Math.max(0,ms)*delta/step;

// Equivalent Euler rotations from lookAt can contain X and Z half-turns.
// Always replace the complete orientation, including on return and revival.
export function face(root,homeAngle,target) {
  const p=root.position;
  const yaw=target && !target.equals(p)?Math.atan2(target.x-p.x,target.z-p.z):homeAngle*Math.PI/180;
  root.rotation.set(0,yaw,0);
}

// BattlePhysicalGeometry.Anchor uses the selected mask, even if the center
// of a row is vacant. The enemy formation uses native slot numbers 5..10.
function enemyAnchor(slots) {
  const has=n=>slots.includes(n);
  if (has(8) && has(9)) return [8,9];
  if (has(5) && has(7)) return [10];
  if (has(6) && !has(10)) return [6];
  if (has(5) && has(10)) return [5,10];
  if (has(7) && has(10)) return [10,7];
  if (has(8) && has(5)) return [8];
  if (has(9) && has(7)) return [9];
  if (has(10) && has(6)) return [10];
  return [Math.min(...slots)];
}

export function approach(source,targets,views,positions,swingDepth) {
  const v=views.get(source),flash=source.weaponType===7;
  const multi=targets.length>1;
  const [slot,second]=source.ally?enemyAnchor(targets.map(t=>t.slot)):[targets[0].slot];
  const first=targets.find(t=>t.slot===slot);
  const at=n=>v.home.clone().set(positions[n][0],0,positions[n][1]);
  const point=first?views.get(first).home.clone():at(slot);
  if (second!=null) point.lerp(at(second),.5);
  const radius=a=>Math.max(0,views.get(a).idle.halfDepth-(a.ally && a.role===1?10:0));
  const dir=v.home.clone().sub(point),limit=dir.length();
  dir.normalize();
  let distance=second!=null?40:radius(source)+(first?radius(first):0)+(source.weaponType===1?80:0);
  if (!multi && [7364,7381].includes(source.id)) distance*=2;
  if (flash) {
    // Z02 moves the body as well as the weapon. If the landing point falls
    // inside another monster, slide out along the approach ray to its edge.
    const intervals=[];
    for (const [actor,other] of views) {
      if (actor.ally || !actor.hp || actor.escaped) continue;
      const delta=other.home.clone().sub(point),along=delta.dot(dir);
      const reach=Math.max(radius(source),swingDepth)+radius(actor)+13;
      const square=reach*reach-delta.lengthSq()+along*along;
      if (square>0) intervals.push([along-Math.sqrt(square),along+Math.sqrt(square)]);
    }
    for (const [near,far] of intervals.sort((a,b)=>a[0]-b[0])) {
      if (distance>near && distance<far) distance=far;
    }
  }
  return {point,dest:point.clone().addScaledVector(dir,Math.min(limit,distance))};
}

export function attackSound(a) {
  if (!a.ally) return a.attackSound;
  switch (a.role) {
    case 0:return a.gear[0]===swordId?"wd023":"wd025";
    case 1:return "wd028";
    case 2:return a.weaponType===7?"wd030":"wd024";
    case 3:return a.weaponType===4?"wd027":"wd026";
    case 4:return a.weaponType===2?"wd025":"wd029";
  }
}
export function hurtSound(a,guard=a.guard) {
  if (!a.ally) return a.hurtSound;
  return guard?"we020":"we0"+(15+a.role);
}

// BattlePhysicalStageProfile.DamageCount and BattleBodyAudioRules.Attack
// filter the same MV3 messages independently. Some enemies have an extra
// sound on work1, while Longkui's bow does nothing at the first marker.
export function attackCues(a,events) {
  const cues=[];
  for (const {tick,name} of events) {
    if (name!=="work" && name!=="work1") continue;
    const longkui=a.ally && a.role===2;
    if (longkui && a.weaponType===5 && name==="work") continue;
    const sound=longkui && a.weaponType!==7 && name==="work"?null:attackSound(a);
    const hits=!a.ally && name==="work1"?0:longkui?a.attackCount:1;
    cues.push({at:bodyTime(tick),sound,hits});
  }
  return cues.sort((a,b)=>a.at-b.at);
}

export function battleCues(actors) {
  const keys=new Set(["we020","wa001","wa002","wa003","wa004","wa006","wa010"]);
  for (let n=1;n<=22;n++) keys.add("wd"+String(n).padStart(3,"0"));
  for (const a of actors) {
    keys.add(attackSound(a));
    keys.add(hurtSound(a));
  }
  return keys;
}

// One buffer per file, one voice per event. Multi-target hits must not
// replace the attack sound or another actor's reaction in a shared <audio>.
export function battleSounds(actors,volume,muted,preload) {
  const context=window.AudioContext && new AudioContext({latencyHint:"interactive"});
  if (!context) return {ready:Promise.resolve(),prepare(){},play(){},mute(){},close(){}};
  const unwatch=watchAudioContext(context);
  const bus=context.createGain(),buffers=new Map();
  bus.connect(context.destination);
  const mute=quiet=>{bus.gain.value=quiet?0:volume;};
  mute(muted);
  if (!suspended && context.state==="suspended") context.resume().catch(()=>{});
  const requests=new Map();
  async function load(key) {
    try {
      const path="story/sound/"+key;
      const read=async()=>{
        const response=await fetch(assetURL(path));
        if (!response.ok) throw Error(response.status);
        return response.arrayBuffer();
      };
      const buffer=await context.decodeAudioData(await (preload?preload(path,read):read()));
      if (context.state!=="closed") buffers.set(key,buffer);
    } catch(e) {
      if (context.state!=="closed") console.warn("战斗音效加载失败",key,e);
    }
  }
  function prepare(keys) {
    if (context.state==="closed") return;
    return Promise.all([...keys].filter(Boolean).map(key=>{
      if (!requests.has(key)) requests.set(key,load(key));
      return requests.get(key);
    }));
  }
  const ready=prepare(battleCues(actors));
  function play(key) {
    const buffer=buffers.get(key);
    if (!buffer || !bus.gain.value || context.state==="closed") return;
    const voice=context.createBufferSource();
    voice.buffer=buffer;
    voice.connect(bus);
    voice.onended=()=>voice.disconnect();
    voice.start();
  }
  function close() {
    unwatch();buffers.clear();
    if (context.state!=="closed") context.close().catch(()=>{});
  }
  return {ready,prepare,play,mute,close};
}
