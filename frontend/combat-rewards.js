import {battleValue} from "./favor.js";
import {trainedRank} from "./spell-progress.js";
import {attributes,elementIndex,magics} from "./combat-rules.js";
import {round} from "./combat-status.js";

// A corpse is decided at the lethal marker. A subsequent move, revive,
// escape or result-screen click cannot supply a different killing skill.
export function recordDefeat(enemy,killer,cmd,party,tick,rng=Math.random) {
  if (enemy.ally || enemy.hp>0 || enemy.escaped || enemy.defeat) return;
  const death=enemy.defeat={tick,killer};
  const rule=enemy.corpse;
  if (!rule) return;
  if (!killer?.ally || !["skill","cast"].includes(cmd?.kind) || cmd.spell.id!==rule.skill) {
    death.reason="未用指定招式击杀";
  } else if (party.some(a=>a.element===6)) {
    death.reason="阵心有人";
  } else if (Math.floor(rng()*1024)<round(1024*rule.chance/100)) {
    death.item=rule.item;
  } else death.reason="概率未命中";
}

const group=s=>[0,1,3,2,4,5][elementIndex(s)];
export function startingRank(id) {
  return [301,306,311,316,321].includes(id)?1:0;
}

function growMagic(game,a,events) {
  const slots=magics(game,a.role).sort((s,t)=>group(s)-group(t)||s.id-t.id);
  const available=new Map(slots.map(s=>[s.id,s]));
  const rank=id=>a.ranks.get(id)??0;
  function learn(id) {
    if (!available.has(id) || rank(id)) return false;
    a.ranks.set(id,1);
    a.spellUses.set(id,0);
    events.push({type:"learn",role:a.role,spell:available.get(id)});
    return true;
  }
  // BattleSession.SettleSkillGrowth works in native group/slot order.
  // Only a newly learned successor restarts all three passes.
  let changed;
  do {
    changed=false;
    for (const spell of slots) {
      const before=rank(spell.id);
      if (!before) continue;
      const uses=a.spellUses.get(spell.id)??0;
      const value=trainedRank(spell,uses,before);
      if (value>before) {
        a.ranks.set(spell.id,value);
        events.push({type:"improve",role:a.role,spell,value});
      }
    }
    for (const s of slots) {
      if (!rank(s.id)) continue;
      for (const u of s.unlocks) {
        if (rank(s.id)>=u.rank && available.has(u.other) && rank(u.other)>=u.otherRank && a.level>=u.level)
          learn(u.skill);
      }
    }
    for (const s of slots) {
      if (s.nextSkill && rank(s.id) && rank(s.id)>=s.nextRank && a.level>=s.level && learn(s.nextSkill)) changed=true;
    }
  } while (changed);
}

function grow(game,levels,actor,gain,events) {
  // Victory animation eligibility uses pre-settlement HP. Keep that snapshot
  // separate from the recovered actors used for presentation and carry-forward.
  const a={...actor,stats:attributes(game,actor),ranks:new Map(actor.ranks),spellUses:new Map(actor.spellUses),
    before:actor.level,exp:gain,experience:(actor.experience+gain)|0};
  a.uses=Array(6).fill(0);
  for (const s of magics(game,a.role)) a.uses[elementIndex(s)]+=a.spellUses.get(s.id)??0;
  if (!a.hp || a.escaped) {
    // PAL3 victory revives at one HP after rewards. SP and MP stay as they were.
    if (!a.hp) a.hp=1;
    return a;
  }
  while (a.level<100 && (a.experience>>>0)>=levels[a.level+1]) a.level++;
  if (a.level>a.before) {
    a.stats=attributes(game,a);
    [a.hp,a.sp,a.mp]=a.stats;
    events.push({type:"level",role:a.role,value:a.level});
    for (const s of game.skills.filter(s=>s.kind===0 && s.id>4100 && s.id<4600 &&
        s.roles.includes(a.role) && s.level>a.before && s.level<=a.level).sort((a,b)=>a.id-b.id))
      events.push({type:"learn",role:a.role,spell:s});
  }
  growMagic(game,a,events);
  return a;
}

export function settle(game,levels,actors,bag,boost=false) {
  const dead=actors.filter(a=>!a.ally && !a.hp && !a.escaped).sort((a,b)=>a.slot-b.slot);
  const party=actors.filter(a=>a.ally).sort((a,b)=>a.role-b.role);
  const survivors=party.filter(a=>a.hp && !a.escaped);
  const sum=(list,field)=>list.reduce((n,a)=>n+Math.max(0,a[field]),0);
  const shared=Math.floor(sum(dead,"experience")/(survivors.length||1));
  const last=dead.reduce((best,a)=>(a.defeat?.tick??0)>(best?.tick??0)?a.defeat:best,null);
  const finishing=last?.killer?.ally?dead.filter(a=>a.defeat?.tick===last.tick && a.defeat.killer===last.killer):[];
  const extra=Math.floor(sum(finishing,"experience")*3/10);
  const events=[],drops=[],misses=[];
  let moneyBonus=0;
  const heroPresent=party.some(a=>a.role===0);
  const roles=party.map(a=>{
    let bonus=boost?20:0;
    for (const id of a.gear.slice(1)) {
      const effect=game.items[id]?.special;
      bonus+=({20:5,21:15,24:20})[effect]??0;
      if (effect===21) moneyBonus+=5;
    }
    const finisher=last?.killer===a?extra:0;
    const gain=survivors.includes(a)?round((shared+finisher)*(100+bonus)/100):0;
    // BattleRelationRules checks Jing Tian's presence (even when down) and
    // exempts native slot 4. Only the clamped battle delta goes back to SCE.
    const penalized=!a.hp && heroPresent && a.role!==4;
    const favorLoss=penalized?Math.min(2,battleValue(a.favor)):0;
    return {...grow(game,levels,a,gain,events),bonus,finisher,penalized,favorLoss};
  });
  const base=sum(dead,"money"),before=bag.money;
  bag.money=Math.min(2147483647,before+base+Math.trunc(base*moneyBonus/100));
  function receive(id,count,corpse) {
    if (!id || count<=0) return;
    const held=bag.items.get(id)??0;
    const added=Math.min(count,Math.max(0,99-held));
    if (!added) return;
    bag.items.set(id,held+added);
    drops.push({item:game.items[id],count:added,corpse});
  }
  for (const a of dead) {
    receive(a.loot.item,a.loot.count,false);
    receive(a.defeat?.item,1,true);
    if (a.corpse && !a.defeat?.item) {
      misses.push(game.items[a.corpse.item].name+" · "+(a.defeat?.reason??"一键胜利未判定"));
    }
  }
  return {roles,shared,events,money:bag.money-before,balance:bag.money,drops,misses};
}

export function growthMessage(game,{type,role,spell,value}) {
  const name=game.heroes[role].name;
  if (type==="level") return {text:name+"升到 "+value+" 级",panel:"levelup",sound:"wa014"};
  const text=type==="learn"?name+"学会 "+spell.name:name+" "+spell.name+" 升到 "+value+" 级";
  const panel=spell.kind===0?"levelup":["water","fire","wind","thunder","earth","double"][elementIndex(spell)]+"lvup";
  return {text,panel,sound:"wa015"};
}
