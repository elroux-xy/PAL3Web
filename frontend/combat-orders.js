import {orb,battleItem} from "./field-use.js";
import {has} from "./combat-status.js";
import {magics,spellCommand,attackRange,candidates,groupTargets} from "./combat-rules.js";
import {commandDenial,itemDenial,skillDenial,techniques} from "./combat-techniques.js";

// PAL3 bits: normal, magic, skill, item, support first, personal auto.
// Older slots stored five lineup buttons (skill before magic, attack = AI).
export const automaticBit=32;
export function profileOf(member) {
  const old=member.ai;
  if (!Array.isArray(old)) return (old??0)&63;
  return (old[0]?33:0)|(old[1]?4:0)|(old[2]?2:0)|(old[3]?8:0)|(old[4]?16:0);
}
export function toggleProfile(flags,bit) {
  if (bit===5) return flags&32?flags&16:flags|33;
  if (!(flags&32)) return flags;
  return bit===0?flags&16:flags^(1<<bit);
}
export const globalProfile=flags=>flags|32|(flags&15?1:15);
export const costsTurn=(before,after)=>!!((before^after)&32 || after&32 && (before^after)&30);

export const attack=a=>({kind:"attack",range:attackRange(a),label:"攻击"});
export function abilityOrder(kind,s,rank=1) {
  if (kind==="magic") return spellCommand(s,rank);
  const item=kind==="item";
  return {kind,spell:s,rank,label:s.name,own:s.target<=2,summon:item && orb(s.id),
    revive:item?s.removes.includes(24):s.revive,range:[2,4].includes(s.target)?"all":"single"};
}
// Only choose the initial cursor. Keep the full candidate list for manual
// overrides, including blocked spells and revivals on living teammates.
export function manualTarget(source,cmd,valid) {
  if (!cmd.own || cmd.range!=="single") return valid[0];
  const open=cmd.kind==="cast"?valid.filter(a=>!has(a,21)):valid;
  const pool=open.length?open:valid;
  const fallen=cmd.revive && pool.find(a=>!a.hp);
  if (fallen) return fallen;
  const s=cmd.spell;
  // Healing herbs remove Dying (23) as part of HP recovery.
  const cure=pool.find(a=>s.removes.some(id=>id!==23 && has(a,id)));
  if (cure) return cure;
  const gains=cmd.kind==="item"?s.bonus:[s.hp,0,0];
  for (const [key,i] of [["hp",0],["mp",2],["sp",1]]) {
    if (!(gains[i]>0)) continue;
    let lowest;
    for (const a of pool)
      if (a[key]<a.stats[i] && (!lowest || a[key]<lowest[key])) lowest=a;
    if (lowest) return lowest;
  }
  return pool.includes(source)?source:pool[0];
}
export function aimed(order,valid,first) {
  if (!first) return null;
  const targets=groupTargets(valid,first,order.range);
  if (order.kind==="skill" && order.range==="all")
    targets.sort((a,b)=>(a.role??a.slot)-(b.role??b.slot));
  else targets.unshift(...targets.splice(targets.indexOf(first),1));
  return {...order,targets};
}
const nativeIndex=a=>a.ally?a.role:a.slot;
function lowest(pool,ratio=false) {
  const value=a=>ratio?a.hp/a.stats[0]:a.hp;
  return pool.slice().sort((a,b)=>value(a)-value(b) || nativeIndex(a)-nativeIndex(b))[0];
}

// Persist just the action and ability. Actor references and the target mask
// are meaningful only within the current encounter.
export function rememberOrder(a,cmd) {
  if (!a.ally || !["attack","guard","flee","cast","skill","item"].includes(cmd.kind)) return;
  a.lastOrder={kind:cmd.kind,id:cmd.spell?.id};
  a.lastTargets=cmd.targets.slice();
}

export function battleOrders(game,actors,bag) {
  const team=actors.filter(a=>a.ally);
  function allowed(a,key) {
    if (commandDenial(key,a,team,game)) return [];
    if (key==="magic") return magics(game,a.role).filter(s=>(a.trial || a.ranks.get(s.id)!==0) && a.mp>=s.shen);
    if (key==="skill") return techniques(game,a).filter(s=>!skillDenial(a,s,team,bag));
    return Object.values(game.items).filter(s=>battleItem(s) && !itemDenial(s,bag));
  }
  function normal(a) {
    const cmd=attack(a),valid=candidates(actors,a,cmd);
    return aimed(cmd,valid,lowest(valid.filter(t=>!t.away),true)??lowest(valid,true));
  }
  function repeat(a) {
    const last=a.lastOrder;
    if (!last) return normal(a);
    const key=last.kind==="cast"?"magic":last.kind;
    if (key==="guard" || key==="flee")
      return commandDenial(key,a,team,game)?null:{kind:key,targets:[]};
    let cmd=attack(a);
    if (["magic","skill","item"].includes(key)) {
      const s=allowed(a,key).find(s=>s.id===last.id);
      if (!s) return normal(a);
      cmd=abilityOrder(key,s,a.ranks.get(s.id)||1);
    }
    const valid=candidates(actors,a,cmd);
    const surviving=a.lastTargets?.filter(t=>valid.includes(t));
    if (surviving?.some(t=>t.hp)) return {...cmd,targets:surviving};
    const first=cmd.revive && valid.find(t=>!t.hp) || lowest(valid.filter(t=>t.hp));
    return aimed(cmd,valid,first)??normal(a);
  }
  function automatic(a,flags) {
    const available=new Map();
    function choose(keys,test,target=null) {
      for (const key of keys) {
        if (!(flags&({magic:2,skill:4,item:8})[key])) continue;
        if (!available.has(key)) available.set(key,allowed(a,key));
        for (const s of available.get(key)) {
          const cmd=abilityOrder(key,s,a.ranks.get(s.id)||1);
          if (!test(cmd,s)) continue;
          const valid=candidates(actors,a,cmd);
          const first=target??lowest(valid.filter(t=>t.hp && !t.away));
          if (valid.includes(first)) return aimed(cmd,valid,first);
        }
      }
    }
    const actions=["magic","skill","item"];
    const healing=(c,s)=>c.own && !c.revive && (s.bonus?.[0]??s.hp)>0;
    const damage=(c,s)=>!c.own && !c.summon && (s.bonus?.[0]??s.hp)<0;
    if (flags&16) {
      const fallen=team.find(t=>!t.hp && !t.escaped);
      const hurt=team.filter(t=>t.hp>0 && t.hp<t.stats[0]/2 && !t.escaped);
      const support=fallen && choose(["skill","magic","item"],c=>c.own && c.revive,fallen) ||
        hurt.length>=2 && choose(actions,(c,s)=>c.range==="all" && healing(c,s)) ||
        hurt.length && choose(actions,healing,lowest(hurt,true)) ||
        team.map(t=>t.hp && choose(actions,(c,s)=>c.own && s.removes?.some(id=>has(t,id)),t)).find(Boolean);
      if (support) return support;
    }
    const hit=normal(a);
    if (actors.filter(t=>!t.ally && t.hp && !t.escaped).length>1) {
      const group=choose(actions,(c,s)=>c.range==="all" && damage(c,s));
      if (group) return group;
    }
    const first=hit?.targets[0];
    if (first && !first.away && !has(first,20) && !has(first,19) && a.stats[3]>first.stats[4]) return hit;
    return choose(actions,damage) || hit;
  }
  return {normal,repeat,automatic};
}
