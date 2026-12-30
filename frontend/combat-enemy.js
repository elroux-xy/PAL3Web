import {allySlot,attackRange,candidates,canPoisonFallen,enemySpell,groupTargets,home,magicDamage,receiveHit,resolveTargets,spellCommand} from "./combat-rules.js";
import {applyStates,randomPoison,has} from "./combat-status.js";

const alive=a=>a.hp>0 && !a.escaped;
const injured=a=>a.hp<Math.floor(a.stats[0]/2);
const pick=(items,rng)=>items[Math.floor(rng()*items.length)];
const position=a=>a.ally?a.role:a.slot;
function shuffle(items,count,rng) {
  for (let n=0;n<count;n++) {
    const i=Math.floor(rng()*items.length),j=Math.floor(rng()*items.length);
    [items[i],items[j]]=[items[j],items[i]];
  }
  return items;
}
function canSummon(foes) {
  const living=foes.filter(alive);
  return living.length===1 && ![5,7].includes(living[0].slot);
}
export function reinforcements(foes,rng=Math.random) {
  if (!canSummon(foes)) return [];
  const ids=shuffle([7369,7368,7370],16,rng);
  return [5,7].map((slot,i)=>({slot,id:ids[i]}));
}

export function enemyRound(a,foes,rng=Math.random,play) {
  const n=++a.turns;
  if (a.id===7372 && n===3) {
    for (const key of applyStates(a,{adds:[5]}).sounds) play?.(key);
  }
  const chance=a.id===7378 && n>=3 ? .05 : a.id===7395 && n===2 ? .2 : 0;
  if (!chance || rng()>=chance) return;
  for (let slot=5;slot<=10;slot++) {
    const old=foes.find(f=>f.slot===slot);
    if (!old || a.id===7378 && !old.hp) return {slot,id:a.id};
  }
}

export function scatter(team,catalog,field,cmd,moving=false,rng=Math.random) {
  // RandomizeOriginalFormation checks all participants, even those not targeted.
  // Snapshot spell contacts before any shuffle changes the next target's slot.
  if (moving || team.some(a=>a.busy || a.away || a.reacting)) return cmd.targets.map(()=>({amount:0}));
  const hits=resolveTargets(cmd,()=>({amount:0,status:"挪移"}));
  for (const hit of hits) {
    if (!hit.status) continue;
    const lineup=shuffle([1,2,3,4,5,6],32,rng);
    for (const a of team) {
      a.element=lineup[a.role];
      a.slot=allySlot(a.element,field);
      [a.x,a.z]=home(catalog,a.slot);
    }
  }
  return hits;
}

// PAL3 BattleAi.HandleEnemyState scans native roles 0..4 and slots 5..10,
// independent of the order in which the simulator created the actors.
export function enemyCommand(actors,source,policy,skills,rng=Math.random) {
  if (!alive(source) || has(source,13) || has(source,16)) return null;
  const chaos=has(source,17),mad=has(source,18);
  const foes=actors.filter(a=>!a.ally),ignore=foes.some(a=>a.id===708);
  const eligible=a=>!a.escaped && !(ignore && a.ally && a.role===3);
  const pool=actors.filter(a=>a.hp>0 && eligible(a)).sort((a,b)=>position(a)-position(b));
  const friends=pool.filter(a=>!a.ally),players=pool.filter(a=>a.ally && !has(a,22));
  const usable=policy==="physical" || has(source,14) || mad?[]:source.spells.filter(({spell:s})=>
    source.mp>=s.shen && (s.id!==7710 || canSummon(foes)));
  const normal={kind:"attack",range:attackRange(source),label:"攻击"};
  const legal=candidates(pool,source,normal);
  function attack(t) {
    if (!t || t===source || t.away || has(t,22)) return;
    if (!t.ally && (mad || chaos)) return {...normal,range:"single",targets:[t]};
    if (!legal.includes(t)) return;
    return {...normal,targets:[t,...groupTargets(legal,t,normal.range).filter(a=>a!==t)]};
  }
  function includeFallen(cmd) {
    // Expand only the committed group spell. Keep AI scoring, primary
    // targets and ordinary attacks restricted to living participants.
    if (cmd.range==="all" && canPoisonFallen(cmd)) {
      const fallen=actors.filter(a=>a.ally && !a.hp && eligible(a));
      cmd.targets=cmd.targets.concat(fallen).sort((a,b)=>a.role-b.role);
    }
    return cmd;
  }
  function cast(entry,target) {
    if (!entry) return;
    let {spell,rank,slot}=entry;
    if (spell.special===31) {
      const id=pick([207,215,232,224,240],rng);
      spell=skills.find(s=>s.id===id);
      rank=slot=1;
    }
    const cmd=spellCommand(spell,rank,slot);
    const valid=cmd.own?friends:players;
    if (!valid.length) return;
    if (spell.special===29) target=source;
    if (cmd.range==="all") cmd.targets=valid;
    else {
      if (!target) {
        const targets=valid.filter(a=>!a.away);
        if (spell.kind===3) {
          target=spell.hp?targets.filter(a=>a.hp<a.stats[0]).sort((a,b)=>a.hp/a.stats[0]-b.hp/b.stats[0])[0]:
            targets.find(a=>spell.removes.some(id=>has(a,id)));
        } else target=pick(targets,rng);
      }
      if (!valid.includes(target)) return;
      cmd.targets=[target];
    }
    return includeFallen(cmd);
  }
  function magic(range,t) {
    const offensive=range>2,targets=offensive?players:friends;
    if (!targets.length) return;
    const weight=a=>offensive?a.hp:a.stats[0]-a.hp;
    const desired=t?weight(t):Math.floor(targets.reduce((n,a)=>n+weight(a),0)/targets.length);
    const distance=e=>Math.abs(Math.abs(e.spell.hp)-desired);
    const best=usable.filter(({spell:s})=>s.target===range && s.kind===(offensive?2:3))
      .sort((a,b)=>distance(a)-distance(b))[0];
    return cast(best,t);
  }
  if (chaos) {
    const t=pick(pool.filter(a=>a!==source),rng),choice=Math.floor(rng()*8);
    if (!t) return null;
    const range=[0,2,1,0,4,3,0,0][choice];
    return (range && magic(range,range%2?t:null)) || attack(t);
  }
  const preferred=cast(usable.find(e=>e.spell.id===source.preferred));
  if (preferred) return preferred;
  if (policy!=="native" && !mad) {
    const preset=enemySpell(pool,source,policy,rng);
    if (preset) return includeFallen(preset);
    if (policy==="magic") {
      for (const e of usable) {
        const cmd=cast(e);
        if (cmd) return cmd;
      }
    }
    return attack(pick(legal.filter(a=>!a.away),rng));
  }
  const hurt=injured(source),critical=source.hp<Math.floor(source.stats[0]/4);
  if (!hurt && source.id===739 && source.mp===source.stats[2]) {
    const wave=cast(usable.find(e=>e.spell.id===7709));
    if (wave) return wave;
  }
  const groupHeal=friends.filter(injured).length>=2,groupDamage=players.filter(injured).length>=2;
  let start=0;
  for (;start<11;start++) if (Math.floor(rng()*3)===1 && pool.some(a=>position(a)===start)) break;
  if (start>=10) start=0;
  for (const t of pool.filter(a=>position(a)>=start)) {
    let cmd;
    if (critical && t.ally && (cmd=attack(t))) return cmd;
    if (groupHeal && (cmd=magic(2))) return cmd;
    if (!t.ally && injured(t)) {
      cmd=magic(1,t) || (critical && t===source && magic(2));
      if (cmd) return cmd;
    }
    if (!t.ally) {
      const cure=usable.find(({spell:s})=>s.target===1 && s.removes.some(id=>has(t,id)));
      if (cure && rng()<.5) return cast(cure,t);
    }
    if (groupDamage && rng()<(hurt ? .25 : .37) && (cmd=magic(4))) return cmd;
    if (t.ally) {
      if (hurt && (has(t,19) || has(t,20)) && rng()<.7 && (cmd=magic(3,t))) return cmd;
      if (hurt && has(t,21) && rng()<.7 && (cmd=attack(t))) return cmd;
      if (rng()<(hurt ? .10 : .15) && (cmd=magic(4)||magic(3,t))) return cmd;
      if ((cmd=attack(t))) return cmd;
    } else {
      if (!hurt && rng()<.3 && rng()<.3) {
        cmd=cast(pick(usable.filter(({spell:s})=>s.kind===1 && s.target===1),rng),t);
        if (cmd) return cmd;
      }
      if (mad && rng()<.2 && (cmd=attack(t))) return cmd;
    }
  }
  // An unsuccessful native scan is retried. Avoid hanging a full ATB
  // when a simulator lineup has no available target.
  return attack(pick(legal.filter(a=>!a.away),rng)) || magic(4);
}

export function enemyHit(source,a,cmd,rng=Math.random) {
  if (a.escaped || a.away || has(a,21) || has(a,22)) return {amount:0};
  if (!a.hp && (source.ally || !a.ally || !canPoisonFallen(cmd))) return {amount:0};
  const s=cmd.spell;
  if (a.hp && s.adds.includes(24)) return {...receiveHit(a,{amount:a.hp},cmd),status:"夺魂"};
  const changes=s.special===1?randomPoison(a,rng,source):applyStates(a,s,source);
  if (!a.hp || !s.hp) return {amount:0,...changes};
  const damage=magicDamage(source,s,rng);
  if (a.guard && damage.amount>1) damage.amount=Math.floor(damage.amount/2);
  return {...receiveHit(a,{...damage,guarded:a.guard},cmd),...changes};
}
