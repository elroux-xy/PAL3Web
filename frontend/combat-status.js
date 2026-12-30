// Numeric order is BattleState in the retail GDB (different from the five slots).
export const stateNames="风毒 雷毒 水毒 火毒 土毒 武增 武减 防增 防减 运增 运减 速增 速减 定 封 禁 眠 乱 狂 镜 壁 界 隐 濒死 死亡 免毒 任一五毒".split(" ");
export const icons="attackinc attackdec defenceinc defencedec luckinc luckdec speedinc speeddec stable blank forbid sleep chaos mad mirror wall bound hermit".split(" ");
export const statIndex=[3,3,4,4,6,6,5,5];
const durations=[5,2,5,32767,32767,5,5,5,5,5,5,5,5,4,32767,32767,0,32767,32767,3,4,4,5];
// Keep long-lived counters numeric in battle even when their badges read ∞.
export const statusTurns=(id,rounds)=>durations[id]===32767 || rounds===Infinity?"∞":String(rounds);
export const poisonColors=["52b66b","a466ea","399aad","de7531","d6ae5a"];
// Multiply the original portrait channels, retaining the atlas alpha.
export function poisonFilters(prefix,colors=poisonColors) {
  const filters=colors.map((hex,i)=>{
    const [r,g,b]=hex.match(/../g).map(x=>parseInt(x,16)/255);
    return `<filter color-interpolation-filters="sRGB" id="${prefix}${i}"><feColorMatrix values="${r} 0 0 0 0  0 ${g} 0 0 0  0 0 ${b} 0 0  0 0 0 1 0"/></filter>`;
  });
  return `<svg width="0" height="0" aria-hidden="true" style="position:absolute"><defs>${filters.join("")}</defs></svg>`;
}
export function has(a,id) {
  if (id===24) return !a.hp;
  if (id===23) return a.hp>0 && a.hp<Math.floor(a.stats[0]/10);
  if (id===26) return poisonColors.some((_,i)=>has(a,i));
  return !!a.states?.has(id);
}
export function poison(a) {
  return [2,3,1,0,4].find(i=>has(a,i) && a.states.get(i).rounds>0);
}
export function toggleInitial(set,id,on) {
  if (!on) {set.delete(id);return;}
  if (id<5 || id===25) for (const i of [0,1,2,3,4,25]) set.delete(i);
  if (id===23 || id===24) set.delete(47-id);
  if (id>=5 && id<=12) set.delete(id%2?id+1:id-1);
  if (id>=13 && id<=22) for (let i=13;i<=22;i++) set.delete(i);
  set.add(id);
}
export function round(x) {
  x=Math.fround(x);
  const floor=Math.floor(x);
  return x-floor===.5?floor+Math.abs(floor%2):Math.round(x);
}

// BattleRandom.Next returns 15 bits. Magnitude and sign use separate draws.
export const draw=(n,rng)=>Math.floor(rng()*32768)%n;
export function warp(value,fraction,rng) {
  const width=Math.abs(round(value*fraction));
  if (!width) return value;
  const offset=draw(width,rng);
  return value+(draw(1024,rng)>=512?offset:-offset);
}

export const probability=(percent,rng=Math.random)=>percent>0 && Math.floor(rng()*1024)<round(1024*percent/100);
export const resourceCost=(cost,saving=0)=>cost-round(cost*saving/100);

// The complete money set pays for guarded damage before HP is clamped.
export function shieldDamage(a,amount) {
  if (!a.moneyShield || !a.wallet || amount<=0) return amount;
  const paid=Math.min(a.wallet.money,amount);
  a.wallet.money-=paid;
  if (paid) a.onShieldPayment?.(paid);
  return amount-paid;
}

// A speed change during MagicWait replaces the stored casting increment
// with the ordinary gauge rate. Proficiency is applied only at chant entry.
function refreshCastSpeed(a,index) {
  if (index===5 && a.pending?.kind==="cast") a.castSpeed=(20+5*a.stats[5])&255;
}

export function remove(a,id) {
  if (!a.states?.delete(id)) return false;
  const index=statIndex[id-5],buff=a.buffs.get(index);
  if (buff && buff.id===id) {
    a.stats[index]=buff.base;
    a.buffs.delete(index);
    refreshCastSpeed(a,index);
  }
  return true;
}

export function addState(a,id,spellSource) {
  if (id<0 || id>22 && id!==25) return false;
  if (!a.hp && !(a.ally && id<5 && spellSource?.ally===false)) return false;
  a.states??=new Map();
  a.buffs??=new Map();
  if (id!==22 && has(a,22)) return false;
  if (id<5 && (has(a,25) || has(a,26))) return false;
  if (id>=13 && id<=22) {
    for (let i=13;i<=22;i++) remove(a,i);
  }
  if (a.pending && ([13,16,17,18].includes(id) || id===14 && a.pending.kind==="cast" || id===15 && a.pending.kind==="flee")) {
    a.pending=null;
    a.castGauge=a.gauge=0;
  }
  const index=statIndex[id-5];
  if (index!=null) {
    remove(a,id%2?id+1:id-1);
    const base=a.buffs.get(index)?.base??a.stats[index];
    a.buffs.set(index,{base,id});
    a.stats[index]=base+round(base*(id%2 ? .25 : -.25));
    refreshCastSpeed(a,index);
  }
  const rounds=id===16?2+draw(7,Math.random):id===19 && a.ally===false?5:durations[id]??Infinity;
  a.states.set(id,{rounds,latent:id<=1?3:0,earth:Math.fround(a.stats[0]*Math.fround(.02))});
  return true;
}
export function initialize(actor,selected) {
  actor.buffs=new Map();
  actor.states=new Map();
  if (actor.poisonResist) addState(actor,25);
  for (const id of selected??[]) {
    if (id===23) actor.hp=Math.max(1,Math.floor(actor.stats[0]/10)-1);
    else if (id===24) actor.hp=actor.gauge=0;
    else addState(actor,id);
  }
  return actor;
}
function removalCue(id) {
  if (id<5) return "wd006";
  if (id>=19 && id<=22) return "wd020";
}

// Round damage uses the same guard, money shield and sleep rules as a hit.
// The worm pays the full request back even when the target lost less HP.
function roundLoss(a,amount) {
  if (!a.hp || has(a,22)) return 0;
  const loss=shieldDamage(a,a.guard && amount>1?Math.trunc(amount/2):amount);
  if (!loss) return 0;
  remove(a,16);
  const before=a.hp;
  a.hp=a.invincible?a.stats[0]:Math.max(0,before-loss);
  return a.ally || a.invincible?Math.max(0,before-a.hp):loss;
}

export function tickBonuses(a,clear=false,play) {
  if (clear) {
    if (!a.hp) a.deaths=(a.deaths??0)+1;
    a.worm=null;
    for (const id of a.states?.keys()??[]) remove(a,id);
    return;
  }
  // Native ProcessRounds walks numeric state IDs, independent of application order.
  for (const id of [...(a.states?.keys()??[])].sort((x,y)=>x-y)) {
    const state=a.states.get(id);
    if (!state) continue; // poison can wake a sleeping actor
    if (state.latent>0) {state.latent--;continue;}
    if (id<5 && state.rounds>0) {
      const hp=a.stats[0];
      const amount=[Math.trunc(.75*hp),Math.trunc(hp/2),Math.trunc(a.hp/2),Math.trunc(hp*5/100),round(state.earth)][id];
      if (id===4) state.earth=Math.fround(state.earth*1.5);
      a.poisonHit=roundLoss(a,amount);
    }
    // An expired state can be waiting for 隐 to stop blocking its removal.
    if (state.rounds>0) state.rounds--;
    if (!state.rounds && (id===22 || !has(a,22))) {
      remove(a,id);
      const cue=removalCue(id);
      if (cue) play?.(cue);
    }
    if (!a.hp) break;
  }
  if (a.worm) {
    const drain=Math.trunc(a.stats[0]*Math.fround(.05*++a.worm.round));
    const caster=a.worm.source;
    a.wormHit=roundLoss(a,drain);
    if (caster?.hp && !has(caster,22)) caster.hp=Math.min(caster.stats[0],caster.hp+drain);
    if (a.worm.round===3) a.worm=null;
  }
  if (!a.hp) {
    tickBonuses(a,true);
    a.guard=false;
    a.pending=a.protect=null;
    a.castGauge=a.gauge=0;
    return;
  }
  if (a.recovery) {
    for (const [i,key] of ["hp","sp","mp"].entries()) {
      if (a.recovery[i]>0 && a[key]<a.stats[i] && (i || !has(a,22)))
        a[key]=Math.min(a.stats[i],a[key]+Math.trunc(a.stats[i]*a.recovery[i]/100));
    }
  }
}

export function applyStates(a,s,spellSource) {
  const changed=[],sounds=new Set();
  // Cure cues describe the requested set. A full six-ailment cleanse
  // plays one dedicated sound even when some of the states are absent.
  const cures=s.removes??[];
  if ([13,14,15,16,17,18].every(id=>cures.includes(id))) sounds.add("wd019");
  else for (const id of cures) if (id>=13 && id<=18) sounds.add(id<=15?"wd017":"wd018");
  for (const id of cures) {
    if (id!==22 && has(a,22)) continue;
    const cue=removalCue(id);
    if (cue) sounds.add(cue);
    if ((a.hp || a.ally && id<5) && remove(a,id)) changed.push("解"+stateNames[id]);
  }
  for (const id of s.adds??[]) {
    if (id>22 || !addState(a,id,spellSource)) continue;
    changed.push(stateNames[id]);
    const cue=id<5?5:id<=12?(id%2?21:22):[7,8,9,10,12,11,16,13,14,15][id-13];
    sounds.add("wd"+String(cue).padStart(3,"0"));
  }
  return {status:changed.join(""),sounds:[...sounds]};
}

export function randomPoison(a,rng,spellSource) {
  // ApplyRandomPoison must reject immunity and all existing poisons before
  // drawing a type. Items, monster magic and physical mode 915 share this.
  if (has(a,25) || has(a,26)) return {status:"",sounds:[]};
  return applyStates(a,{adds:[draw(5,rng)]},spellSource);
}

// Only fall back to BattlePhysicalAttackModes for the two non-retail IDs.
const extraModes={932:{adds:[0]},933:{adds:[2]}};
export function physicalState(source,target,rng=Math.random,bag,items) {
  const mode=source.attackMode;
  const spec=source.attackModes?.[mode]??extraModes[mode];
  if (!spec && mode!==914) return;
  if (Math.floor(rng()*1024)>=round(1024*(5+source.stats[6]-target.stats[6])/100)) return;
  if (mode===914 && bag) {
    // 饿鬼 takes an entire stack. The simulator's unlimited practice
    // items are not inventory and must not appear in this draw.
    const eligible=[...bag.items.keys()].filter(k=>items[k].kind===1 && bag.items.get(k)>0);
    if (!eligible.length) return;
    const key=eligible[Math.floor(rng()*eligible.length)];
    const stolen=items[key].name+" ×"+bag.items.get(key);
    bag.items.delete(key);
    return {stolen,sounds:[]};
  }
  if (!spec) return;
  const result=spec.randomPoison?randomPoison(target,rng):applyStates(target,spec);
  if (result.status && spec.linked) result.attackEffect=mode;
  return result;
}
