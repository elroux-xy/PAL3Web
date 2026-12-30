import {battleValue} from "./favor.js";
import {memberRank,recordUse} from "./spell-progress.js";
import {draw,probability,resourceCost,shieldDamage,addState,applyStates,randomPoison,has,initialize,remove,round,warp,tickBonuses} from "./combat-status.js";
import {equipmentBonus,equippedEffects} from "./equipment.js";
import {swordId,swordSkill,swordStats} from "./magic-sword.js";

// GDB uses water, fire, wind, thunder, earth. The physical RolePos order
// exchanges thunder and wind. Center is not part of the rotating chain.
export const elements="水火风雷土";
const ring=[1,2,4,3,5],greater=[0,5,1,4,2,3];
function formationOffset(field) {
  return field?(ring.indexOf(greater[field])+1)%5:0;
}

export function allySlot(element,field) {
  if (element===6) return 11; // the ally center has its own FiveLineup origin
  return (ring.indexOf(element)-formationOffset(field)+5)%5;
}
export function home(catalog,slot) {
  const {x,z}=catalog.lineup.ally;
  return slot===11?[x,z]:catalog.positions[slot];
}

export function allyRoll(base,field) {
  return base+formationOffset(field)*2*Math.PI/5;
}

// The lineup submits the previous 20 ms simulation step's opacity.
export function lineupAlpha(elapsed,duration) {
  if (elapsed<0 || elapsed>duration) return 0;
  const t=Math.max(0,Math.floor(elapsed/20)*20-20)/duration;
  return round(255*(t<.75?t/.75:(1-t)*4))/255;
}


// PAL3 BattlePlayerGrowth and absolute equipment bonuses.
export function attributes(game,member) {
  const {role:r,level:l,gear}=member;
  const a=game.heroes[r].stats.slice();
  a[0]+=l*[8,7,9,7,9][r];
  a[1]=round(Math.sqrt(l)*9+a[1]);
  a[2]+=l*[4,5,4,6,4][r];
  a[3]=round(l*[4.5,4,4.5,4,5][r]+a[3]);
  a[4]=round(l*[3.3,3,3.5,3,3][r]+[17,13,16,16,18][r]);
  member.boosts?.forEach((bonus,i)=>a[i]+=bonus);
  for (const id of gear) {
    if (!id) continue;
    equipmentBonus(game.items[id],member.cultivation).forEach((value,i)=>a[i]+=value);
  }
  return a.map((v,i)=>Math.max(i===0?1:0,v));
}

export function magics(game,role) {
  return game.skills.filter(s=>s.id>=301 && s.id<=333 && s.roles.includes(role)).sort((a,b)=>a.id-b.id);
}

export function monsterActor(game,catalog,id,slot,index,preferred=0) {
  const m=game.monsters.find(m=>m.id===id);
  const spells=m.casts.map(({id,slot,rank})=>({spell:game.skills.find(s=>s.id===id),slot,rank}))
    .filter(entry=>entry.spell);
  const [x,z]=home(catalog,slot);
  return initialize({...m,attackModes:game.attackModes,poisonResist:/^b/i.test(m.model) || m.initial.includes(25),spells,preferred,steal:{...m.steal},level:Math.max(1,m.level),model:m.model.toLowerCase(),
    slot,index,x,z,ally:false,stats:m.stats.slice(),angle:-135,gauge:0,turns:0,
    hp:m.stats[0],sp:m.stats[1],mp:m.stats[2],guard:false},m.initial);
}

// Field entry snapshots gear, not derived stats or temporary battle states.
export function fieldMember(game,state,role) {
  const m=state.members[role];
  const cultivation=role===0?{purified:new Set(state.purified),sword:state.sword,energy:state.swordEnergy??0}:null;
  return {role,level:game.heroes[role].level+m.levels,element:(elements+"中").indexOf(state.formation.get(role))+1,
    ai:m.ai,lastOrder:m.lastOrder,learned:m.learned,progress:m.progress??0,initial:m.conditions,gear:m.equipment.map(id=>id||0),cultivation,
    ranks:new Map(magics(game,role).map(s=>[s.id,memberRank(m,s)])),
    practice:m.spellUses,boosts:m.boost,current:state.vitals(game,role)};
}

export function roster(game,catalog,options) {
  const {members,foes,arena,encounter}=options;
  if (!members.length || members.length>4 || new Set(members.map(m=>m.role)).size!==members.length ||
      new Set(members.map(m=>m.element)).size!==members.length) throw Error("请选择 1～4 位不同的角色，阵位不能重复。");
  if (!foes.some(Boolean) || foes.length>6) throw Error("请选择 1～6 个敌人。");
  const party=members.map(m=>{
    const hero=game.heroes[m.role],weapon=game.items[m.gear[0]];
    const state=m.cultivation??{purified:new Set()};
    const sword=m.role===0 && weapon?.id===swordId?{...swordStats(state),spell:swordSkill(game,state.purified),
      energy:Math.fround(state.energy??0),preview:!!state.preview}:null;
    const ranks=new Map(m.ranks),spellUses=new Map(m.practice);
    return {...m,...equippedEffects(game,m.gear),sword,ranks,spellUses,trial:options.trial,
      experience:catalog.experience[m.level]+(m.progress??0),limitSkills:options.limitSkills,
      name:hero.name,model:String(hero.id),stats:attributes(game,m),weaponType:weapon?.weaponType,
      attackCount:Math.max(1,weapon?.attackCount??1),
      slot:allySlot(m.element,arena.element),ally:true,buffs:new Map()};
  });
  // Center, then the two wings and the remaining combat.ini positions.
  const enemies=[];
  foes.forEach((id,i)=>{
    if (!id) return;
    // SCE 80 supplies native slots 5..10. Field encounters fill the center first.
    const slot=options.script?5+i:[10,5,7,8,9,6][i];
    const enemy=monsterActor(game,catalog,id,slot,party.length+enemies.length,options.moves?.[i]);
    if (options.script?.mustFail && slot===10) enemy.invincible=true;
    enemies.push(enemy);
  });
  const actors=party.concat(enemies).map((a,i)=>{
    const surprised=encounter===(a.ally?"enemy":"ally");
    const gauge=encounter==="normal"?Math.min(11500,638*a.stats[5]+Math.floor(Math.random()*638)):surprised?0:11500;
    if (!a.ally) return Object.assign(a,{angle:surprised?45:-135,gauge});
    const [x,z]=home(catalog,a.slot);
    const [hp,sp,mp]=a.stats.slice(0,3).map((max,j)=>Math.min(max,a.current?.[j]??max));
    return initialize({...a,stats:a.stats.slice(),index:i,x,z,angle:45+(surprised?180:0),gauge,
      hp,sp,mp,guard:false},a.initial);
  });
  for (const a of actors.filter(a=>a.startHidden).sort((a,b)=>a.role-b.role))
    if (a.hp && probability(10)) a.entrySounds=applyStates(a,{adds:[22]}).sounds;
  return actors;
}

export const full=11500;
const rows=[[8,9],[5,10,7],[6]],columns=[[5,8],[6,10],[7,9]];
export function attackRange(a) {
  if (a.ally) {
    if (a.role===0 || [1,3].includes(a.weaponType)) return "column";
    return [4,7].includes(a.weaponType)?"row":"single";
  }
  if ([916,917,921,922,926,927,933].includes(a.attackMode)) return "row";
  return [918,919,920,923,928,930,931,932].includes(a.attackMode)?"column":"single";
}

// Group logical ally slots after rotating them into combat.ini positions.
function line(a,range) {
  if (!a.ally) return (range==="row"?rows:columns).findIndex(group=>group.includes(a.slot));
  if (a.element===6) return 1;
  return (range==="row"?[1,2,2,1,0]:[0,0,2,2,1])[a.slot];
}
export function candidates(actors,source,command) {
  const own=command.own;
  // A spell with resurrection may also target a living teammate. The
  // confirmed actor stays locked even if it falls before the effect frame.
  const live=actors.filter(a=>(a.ally===source.ally)===!!own && !a.escaped &&
    (a.hp>0 || own && command.revive) &&
    (own || !has(a,22) || command.spell?.id===4401));
  if (command.kind!=="attack" || command.range==="column") return live;
  // Only the center screens the rearmost slot. A row cannot select it
  // directly either. The two side lanes are not covered by this rule.
  const center=source.ally?10:11,back=source.ally?6:4;
  return live.some(a=>a.slot===center)?live.filter(a=>a.slot!==back):live;
}
export function groupTargets(available,anchor,range) {
  if (!available.includes(anchor)) return [];
  if (range==="all") return available;
  if (range==="single") return [anchor];
  return available.filter(a=>line(a,range)===line(anchor,range));
}

// Capture both identity and position at confirmation. A replacement in the
// same slot must not inherit the effect, and a moved actor cannot take it along.
export function lockAim(cmd) {
  if (cmd.kind==="cast" || cmd.kind==="item") cmd.aim=cmd.targets.map(t=>[t.x,t.z]);
}

// PAL3 GDB target 4 is the entire opposing party. A temporary attack
// movement does not change the locked slot. A formation swap still does.
function areaItem(cmd) {
  return cmd.kind==="item" && cmd.spell?.target===4;
}

// PAL3 enemy spells can poison a fallen party member. A single target
// must have been selected while alive, before the impact frame.
export function canPoisonFallen(cmd) {
  return cmd.kind==="cast" && !cmd.own && (cmd.range==="all" || !!cmd.aim) &&
    (cmd.spell.special===1 || cmd.spell.adds?.some(id=>id>=0 && id<5));
}

function receivesEffect(a,cmd,aim) {
  if (a.escaped || aim && (a.x!==aim[0] || a.z!==aim[1])) return false;
  if (a.away && !areaItem(cmd)) return false;
  if (!cmd.own && has(a,22)) return false;
  if (cmd.kind==="cast") return !has(a,21) && (a.hp>0 || cmd.own && cmd.revive || a.ally && canPoisonFallen(cmd));
  if (!cmd.own) return a.hp>0;
  const item=cmd.spell;
  if (cmd.revive) return !a.hp;
  if (!a.hp) return false;
  // 毒龙胆 deliberately has a lethal effect even without poison.
  return item.id===6230 || item.adds.length>0 ||
    item.removes.some(id=>id!==23 && has(a,id)) ||
    [a.hp,a.sp,a.mp].some((v,i)=>item.bonus[i]>0 && v<a.stats[i]);
}

// Keep an entry for every original target, including misses. Stage feedback
// uses the same indices, including when the effect is a status-only item.
export function resolveTargets(cmd,apply) {
  return cmd.targets.map((a,i)=>{
    if (cmd.kind==="cast" || cmd.kind==="item") {
      if (!receivesEffect(a,cmd,cmd.aim?.[i])) return {amount:0};
    } else if (a.escaped) return null;
    return apply(a);
  });
}

export function spellCommand(spell,rank,slot) {
  return {kind:"cast",spell,rank,slot,label:spell.name,own:spell.target<=2,
    revive:spell.revive,range:[2,4].includes(spell.target)?"all":"single"};
}

// Simplified recovery and attack presets for repeatable simulator drills.
export function enemySpell(actors,source,policy,random=Math.random) {
  if (policy==="physical" || has(source,14)) return;
  const usable=source.spells.filter(({spell})=>source.mp>=spell.shen);
  const wounded=actors.filter(t=>t.ally===source.ally && !t.escaped && t.hp>0 && t.hp<Math.floor(t.stats[0]/2))
    .sort((a,b)=>a.hp/a.stats[0]-b.hp/b.stats[0]);
  const recovery=target=>usable.find(({spell:s})=>s.target===target && s.hp>0);
  const choice=(wounded.length>=2 && recovery(2)) || (wounded.length && recovery(1)) ||
    (policy==="magic" && usable.find(({spell:s})=>s.target>=3 && s.hp<0));
  if (!choice) return;
  const cmd=spellCommand(choice.spell,choice.rank,choice.slot);
  const valid=candidates(actors,source,cmd);
  const first=cmd.own?wounded[0]:valid[Math.floor(random()*valid.length)];
  if (!first) return;
  cmd.targets=groupTargets(valid,first,cmd.range);
  return cmd;
}

// BattleStatusRules rounds the bonus separately. Renewals refresh the
// original five rounds without multiplying an already increased stat.
export function boost(a,indices) {
  for (const i of indices) addState(a,[5,7,11,9][i-3]);
}
export function advance(a,play) {
  if (a.hp<=0 || a.busy || a.escaped) return;
  const speed=20+5*a.stats[5];
  if (a.pending) {
    a.castGauge=Math.min(full,a.castGauge+a.castSpeed);
  } else if (a.gauge<full) {
    a.gauge=Math.min(full,a.gauge+(speed&255));
    if (a.gauge===full) {
      tickBonuses(a,false,play);
      if ([13,16].some(id=>has(a,id))) a.gauge=0;
    }
  }
}
export function charge(a,cmd) {
  if (cmd.kind!=="flee" && (cmd.kind!=="cast" || cmd.rank>=4)) return false;
  a.pending=cmd;
  a.castSpeed=cmd.kind==="flee"?(20+8*a.stats[5])&255:Math.min(255,(20+5*a.stats[5])*cmd.rank*2);
  a.castGauge=0;
  return true;
}
export function spendTurn(a) {
  a.pending=null;
  a.castGauge=a.gauge=0;
}
// The preparation stage rechecks nominal MP after charging. Discounts only
// affect actual loss. A cancelled animation never reaches the work marker.
export function release(a,cmd,spent=false) {
  if (!spent) spendTurn(a);
  if (cmd.kind==="sword") a.sword.energy=0;
  return cmd.kind!=="cast" || a.mp>=cmd.spell.shen;
}

// One payment per resolved cast, including all misses and special handlers.
export function payMagic(a,cmd) {
  const {id,shen}=cmd.spell;
  a.mp=Math.max(0,a.mp-resourceCost(shen,a.mpSaving));
  if (!a.ally || a.ranks?.get(id)===0) return;
  recordUse(a,id);
}
export function swordReady(a) {
  return a?.role===0 && a.hp>0 && a.gear[0]===swordId && a.sword?.spell && a.sword.energy>Math.fround(199.9);
}

// Once per physical work marker, before resolving even the first target.
export function gainSword(a) {
  if (!a.sword?.spell || a.role!==0 || a.gear[0]!==swordId) return;
  const s=a.sword;
  s.sync ||= 1;
  s.energy=Math.min(200,Math.fround(s.energy+s.sync));
}

export function swordCommand(a,actors) {
  if (!swordReady(a)) return null;
  const {spell}=a.sword,own=spell.target===2;
  return {kind:"sword",spell,own,range:"all",targets:actors.filter(t=>t.ally===own && !t.escaped)};
}

export function swordHit(source,a,cmd) {
  const s=cmd.spell;
  if (a.escaped) return null;
  if (!cmd.own) {
    if (!a.hp) return null;
    if (has(a,22)) return {amount:0};
    const power=-Math.trunc(s.hp*(s.id===2224?1+source.sword.rank*.5:1));
    const amount=Math.min(a.hp,a.guard?Math.trunc(power/2):power);
    return receiveHit(a,{amount,guarded:a.guard},cmd);
  }
  const revived=!a.hp && s.removes.includes(24);
  if (!a.hp && !revived) {
    if (has(a,26) && s.removes.some(id=>id<5 && has(a,id))) return {amount:0,...applyStates(a,s)};
    return null;
  }
  const hp=a.hp,mp=a.mp;
  if (revived || !has(a,22)) a.hp=Math.min(a.stats[0],hp+Math.trunc(a.stats[0]*s.hp/100));
  a.mp=Math.min(a.stats[2],mp+Math.trunc(a.stats[2]*s.mp/100));
  if (revived) {
    // This simulator derives life from HP, so apply 2221's full recovery
    // and resurrection together. Drop old state modifiers on revival.
    tickBonuses(a,true);
    spendTurn(a);
    a.gauge=Math.floor(full*2/3);
    a.away=false;
  }
  const {sounds,status}=applyStates(a,s);
  if (revived) sounds.push("wd004");
  if (hp<a.hp || mp<a.mp) sounds.push(hp<a.hp?(mp<a.mp?"wd003":"wd001"):"wd002");
  return {amount:0,heal:s.hp?a.hp-hp:undefined,revived,sounds,status:status || (s.hp?"":s.name)};
}

// Non-magic abilities restart the second gauge and preserve the locked cast.
export function restartChant(a) {
  if (a.pending?.kind!=="cast") return false;
  a.castGauge=0;
  a.gauge=full;
  return true;
}

export function receiveHit(a,damage,cmd={kind:"attack"}) {
  if (!a.hp || damage.amount<=0) return {amount:0};
  if (a.away && !cmd.reflected && cmd.kind!=="sword" && cmd.kind!=="combo" &&
      !(cmd.kind==="skill" && cmd.range==="all") && !areaItem(cmd)) return {amount:0};
  if (cmd.kind==="attack" && (has(a,22) || has(a,20)) || cmd.kind==="cast" && has(a,21)) return {amount:0};
  if (a.guard && (cmd.kind==="item" || cmd.kind==="attack" || cmd.kind==="combo") && damage.amount>1)
    damage={...damage,amount:Math.trunc(damage.amount/2),guarded:true};
  if (a.moneyShield) {
    const amount=shieldDamage(a,damage.amount);
    if (!amount) return {amount:0,shielded:true,status:"免伤"};
    damage={...damage,amount};
  }
  a.hp=a.invincible?a.stats[0]:Math.max(0,a.hp-damage.amount);
  remove(a,16);
  if (!a.hp) {
    tickBonuses(a,true);
    a.guard=false;
    a.protect=null;
    spendTurn(a);
    return damage;
  }
  if (!a.pending) return damage;
  if (["skill","item","sword","combo"].includes(cmd.kind) && restartChant(a))
    return {...damage,delayed:true};
  const fleeing=a.pending.kind==="flee";
  spendTurn(a);
  // GDB SpellRank is the incoming spell's field, not its user's proficiency.
  if (!fleeing && cmd.kind==="attack") a.gauge=full/2;
  if (!fleeing && cmd.kind==="cast") a.gauge=full-Math.trunc(full*cmd.spell.spellRank/8);
  return {...damage,interrupted:true,fleeFailed:fleeing};
}
export function fleeChance(a,enemies) {
  const average=Math.floor(enemies.reduce((n,m)=>n+m.level,0)/enemies.length);
  return Math.min(100,Math.max(0,30+(a.level-average)*(a.stats[6]-Math.min(...enemies.map(m=>m.stats[6])))*10));
}

// Evaluate after the original target's dodge and mirror checks. The defender
// receives the damage and status, while the intended target earns the point.
export function intercept(guardian,target,damage) {
  if (!guardian || guardian.role!==0 || guardian.protect!==target || !target.ally ||
      target.role<1 || target.role>3 || !target.hp || target.hp>Math.floor(target.stats[0]/10) ||
      !guardian.hp || guardian.hp<Math.floor(guardian.stats[0]/2) || guardian.element!==6 ||
      guardian.busy || guardian.pending || guardian.away || guardian.escaped || has(guardian,13) ||
      target.away || target.escaped || !damage.amount) return false;
  target.favor=battleValue(battleValue(target.favor)+1);
  return true;
}

export function reflects(target,damage,rng=Math.random) {
  return !target.away && damage.amount>0 && !has(target,20) &&
    (has(target,19) || !!target.reflect && probability(4,rng));
}
export function criticalRoll(source,random=Math.random) {
  return probability(Math.floor(Math.sqrt(Math.floor(source.stats[6]/2))*10),random);
}
// Signed PAL3 PhysicalPower. Co-attacks always use single-target power,
// even with a row/column weapon. Keep the native sign until the final sum.
export function physicalPower(source,target,range,random) {
  let damage=warp(-round((1+source.level*Math.fround(.005))*(source.stats[3]-target.stats[4])),.1,random);
  if (range!=="single") damage=Math.trunc(damage*(warp(100,.05,random)-45)/100);
  const element=(source.attackElements??source.elements??[]).findIndex(Boolean)+1;
  if (element && target.elements) {
    const diff=Number(!!target.elements[greater[element]-1])-Number(!!target.elements[greater.indexOf(element)-1]);
    damage=round(damage*(1-diff*Math.fround(.05)));
  }
  if (source.ally && source.attackCount>1) damage=Math.trunc(damage/source.attackCount);
  if (has(source,18)) damage*=2;
  return damage>=0?1+draw(5,random):damage;
}

export function strike(source,target,random=Math.random,critical=criticalRoll(source,random)) {
  // Leaving the slot and 壁 bypass the physical dodge reaction entirely.
  if (target.away || has(target,20)) return {amount:0,critical:false};
  const dodge=target.ally && probability(Math.max(0,(target.stats[5]-source.stats[5])*5),random) &&
    ![13,16,19].some(id=>has(target,id));
  let damage=has(target,22)?0:-physicalPower(source,target,attackRange(source),random);
  if (damage<=0 || dodge) return {amount:0,critical:false,dodgeBody:target.ally};
  if (critical) {
    damage=round(damage*Math.fround(1.3));
    damage+=round(damage*(source.criticalBonus||0)/100);
  }
  // Guard belongs to the final recipient, after a possible mirror reflection.
  return {amount:damage,critical};
}

// BattleEffectRules.MagicPower applies to both recovery and damage. Only
// player characters get the elemental bonus of the logical formation slot.
function magicPower(source,spell,random) {
  const factor=(source.ally?1:Math.fround(.1))+source.level*Math.fround(.05);
  const raw=Math.trunc(Math.abs(spell.hp)*factor);
  let amount=warp(raw,.1,random);
  if (!source.ally) return amount;
  const types=spell.elements.map((v,i)=>v?i+1:0).filter(Boolean);
  if (types.includes(source.element)) amount+=Math.floor(amount/2);
  for (const type of types) if (greater[type]===source.element) amount-=Math.floor(amount/2);
  return amount;
}
export function magicDamage(source,spell,random=Math.random) {
  return {amount:magicPower(source,spell,random),critical:false};
}

// Attack props use fixed damage and GDB status changes. 鬼遁水 is
// resolved once by the battle session, independently of the target mask.
export function attackItem(a,cmd,random=Math.random) {
  const item=cmd.spell;
  const changes=item.special===1?randomPoison(a,random):applyStates(a,item);
  return {...receiveHit(a,{amount:-item.bonus[0]},cmd),...changes};
}

export function recover(source,a,cmd,random=Math.random) {
  const s=cmd.spell,reviving=!a.hp && cmd.revive;
  if (source.ally!==a.ally || a.escaped || !reviving && !a.hp || a.away) return {amount:0};
  // 毒龙胆 kills an unpoisoned recipient before the ordinary item effects.
  if (cmd.kind==="item" && s.id===6230 && !has(a,26)) {
    if (has(a,22)) return {amount:0};
    const before=a.hp,hit=receiveHit(a,{amount:99999999},cmd);
    return {...hit,amount:before-a.hp};
  }
  if (reviving) tickBonuses(a,true);
  const changes=applyStates(a,s);
  if (!s.hp && cmd.kind!=="item" || cmd.kind==="item" && !s.bonus.slice(0,3).some(Boolean))
    return {amount:0,...changes};
  const power=cmd.kind==="cast"?magicPower(source,s,random):s.id===4102?40+2*source.level:s.hp;
  const values=cmd.kind==="item"?s.bonus:[power,0,0];
  const hp=a.hp,mp=a.mp;
  let total=0;
  const gains=[];
  ["hp","sp","mp"].forEach((key,i)=>{
    if (!values[i] || i===0 && has(a,22)) return;
    const percent=cmd.kind==="item"?s.modes[i]===1:cmd.kind==="skill"?cmd.range==="single":s.percent;
    const value=cmd.kind==="item"?values[i]+round(values[i]*(source.itemRecovery||0)/100):values[i];
    const gain=percent?Math.max(1,Math.floor(value*a.stats[i]/100)):value;
    const before=a[key];
    a[key]=Math.min(a.stats[i],a[key]+gain);
    total+=a[key]-before;
    gains.push([["heal","sp","mp"][i],a[key]-before]);
  });
  if (reviving && a.hp) {
    changes.sounds.push("wd004");
    spendTurn(a);
    a.gauge=Math.floor(full*2/3);
    a.away=false;
  }
  if (hp<a.hp || mp<a.mp) changes.sounds.push(hp<a.hp?(mp<a.mp?"wd003":"wd001"):"wd002");
  return {heal:total||undefined,gains,amount:0,...changes,revived:!!reviving && a.hp>0};
}

export function elementIndex(spell) {
  return spell.elements.filter(Boolean).length===1?spell.elements.findIndex(Boolean):5;
}
