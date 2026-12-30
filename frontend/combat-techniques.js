import {battleItem,orb} from "./field-use.js";
import {probability,resourceCost,applyStates,tickBonuses,has,round,draw,warp} from "./combat-status.js";
import {full,magics,receiveHit,restartChant,spendTurn} from "./combat-rules.js";

const maxMoney=2147483647;

// A summon expends its own charge. The orb and its companion items stay in the bag.
export function itemDenial(item,bag) {
  if (!battleItem(item)) return "战斗中不可使用";
  if (bag.field && !(bag.items.get(item.id)>0)) return "物品不足";
  if (orb(item.id) && bag.treasureUses?.get(item.id)===0) return "召唤次数已用尽";
  if (item.id===6113 && !bag.gu) return "蛊不足";
  return "";
}
function takeOne(bag,id) {
  const left=bag.items.get(id)-1;
  if (left>0) bag.items.set(id,left);
  else bag.items.delete(id);
}
export function consumeBattleItem(item,bag) {
  if (itemDenial(item,bag)) return false;
  if (orb(item.id)) {
    const charges=bag.treasureUses??=new Map();
    charges.set(item.id,(charges.get(item.id)??3)-1);
  } else {
    if (bag.field) takeOne(bag,item.id);
    if (item.id===6113) bag.gu--;
  }
  return true;
}

export function techniques(game,a) {
  const list=game.skills.filter(s=>s.id>4100 && s.id<4600 && s.roles.includes(a.role)).sort((a,b)=>a.id-b.id);
  const known=list.filter(s=>mastered(a,s));
  // Simulator previews future levels only alongside an available technique.
  return !a.learned && known.length ? list : known;
}
export const knowsTechnique=(s,level,learned)=>learned.has(s.id) || s.level>0 && level>=s.level;
const mastered=(a,s)=>!a.limitSkills || (a.learned?knowsTechnique(s,a.level,a.learned):a.level>=s.level);

export function commandDenial(key,a,team,game) {
  if (has(a,13) || has(a,16)) return "定、眠期间无法行动";
  if (has(a,17) || has(a,18)) return "乱、狂期间无法手动操作";
  if (key==="magic") {
    if (has(a,14)) return "封期间无法施放仙术";
    if (!magics(game,a.role).some(s=>a.trial || a.ranks?.get(s.id)!==0)) return "尚未习得仙术";
  }
  if (has(a,15) && (key==="item" || key==="flee")) return "禁期间无法使用物品或逃跑";
  if (key==="lineup" && team.some(t=>t.busy || t.reacting)) return "动作结束后可换阵";
  if (key==="protect") {
    if (a.role!==0 || a.element!==6) return "景天在中位时可援护队友";
    if (!team.some(t=>t.role>=1 && t.role<=3 && t.hp)) return "没有可援护的队友";
  }
  return "";
}

export function skillCost(a,s,team) {
  const required=s.extra===10?Math.max(s.extraCost,s.id===4102?
    team.filter(t=>t.hp && !t.escaped).length*(40+2*a.level):1000):0;
  const qi=resourceCost(s.qi,a.spSaving);
  return {qi,required,gu:s.extra===16?1:0};
}

export function skillDenial(a,s,team,bag) {
  if (!s.roles.includes(a.role)) return "角色不符";
  if (!mastered(a,s)) return s.level+" 级习得";
  const {required,gu}=skillCost(a,s,team);
  if (a.sp<s.qi) return "气不足 · 需要 "+s.qi;
  if (bag.money<required) return "金钱不足 · 需要 "+required+" 文";
  if (bag.gu<gu) return "需要蛊 1 只";
  return "";
}

// Selection uses the full requirement. Payment follows the final target,
// even when the success check failed or the target left its slot.
export function payTechnique(a,s,team,bag,last) {
  const {qi,gu}=skillCost(a,s,team);
  a.sp=Math.max(0,a.sp-qi);
  bag.gu=Math.max(0,bag.gu-gu);
  if (gu && bag.field) takeOne(bag,6113);
  if (s.extra===10) bag.money=Math.max(0,bag.money-(s.id===4102?last?.heal??0:s.extraCost));
}

export function lootHint(pool,items) {
  const loot=[];
  if (pool.money) loot.push("至多 "+pool.money+" 文");
  if (pool.item && pool.count) loot.push(items[pool.item].name+" ×"+pool.count);
  return loot.join("、")||"无可偷财物";
}

export function succeeds(a,t,s,rng=Math.random) {
  if (s.success===100) return true;
  const base=80+10*(a.stats[6]-t.stats[6]);
  const chance=warp(base+round(base*(a.techniqueBonus||0)/100),.2,rng);
  return chance>0 && draw(1024,rng)<round(1024*chance/100);
}

function steal(target,bag,items,rng) {
  const pool=target.steal;
  const lines=[],sounds=[];
  if (pool.money) {
    const n=1+draw(pool.money,rng),gain=Math.min(n,maxMoney-bag.money);
    pool.money-=n;
    bag.money+=gain;
    bag.stolen+=gain;
    lines.push(gain?"得到 "+gain+" 文钱"+(gain<n?"（已达上限）":""):"金钱已达上限，未获得");
  }
  if (pool.item && pool.count) {
    const id=pool.item,n=1+draw(pool.count,rng),held=bag.items.get(id)??0;
    const gain=Math.max(0,Math.min(n,99-(id===6113?bag.gu:held)));
    pool.count-=n;
    if (id===6113) bag.gu+=gain;
    if (gain) {
      bag.items.set(id,held+gain);
      if (bag.field) (bag.stolenFrom??=new Set()).add(target.id);
    }
    sounds.push("wa006");
    lines.push(gain?"得到 "+items[id].name+(gain>1?" "+gain:""):items[id].name+"已达上限，未获得");
  }
  return {amount:0,status:lines.length?"得手":"",message:lines.join("\n")||"未偷到任何物品",sounds};
}

// Apply only the first successful weapon effect at each physical hit.
// 摘星手套 uses the same finite loot pool as 飞龙探云手.
export function weaponHit(a,t,bag,items,rng=Math.random) {
  let effect;
  if (t.hp) for (const [id,chance] of a.onHit??[]) {
    if (!probability(chance,rng)) continue;
    effect=applyStates(t,{adds:[id]});
    break;
  }
  if (!a.attackSteal || !t.steal || !probability(a.attackSteal,rng)) return effect;
  const loot=steal(t,bag,items,rng);
  return {...loot,status:[effect?.status,loot.status].filter(Boolean).join("、"),
    sounds:[...(effect?.sounds??[]),...loot.sounds]};
}

export function techniqueHit(a,t,cmd,bag,items,rng=Math.random) {
  const s=cmd.spell,revived=!t.hp && s.revive;
  if (t.escaped || !t.hp && !revived) return null;
  if (!succeeds(a,t,s,rng) || t.away && cmd.range==="single" && !s.revive) return {amount:0};
  if (s.id===4101) return steal(t,bag,items,rng);
  if (has(t,22) && s.id!==4401 && s.id!==4404) return {amount:0};
  const pending=t.pending;
  if (revived) tickBonuses(t,true);
  const changes=applyStates(t,s);
  const hit={amount:0,...changes};
  if (s.id===4402) {
    t.worm={round:0,source:a};
    hit.status=s.name;
  }
  if (s.hp>0) {
    const value=s.id===4102?40+2*a.level:cmd.range==="single"?Math.trunc(t.stats[0]*s.hp/100):s.hp;
    hit.heal=Math.min(t.stats[0]-t.hp,value);
    t.hp+=hit.heal;
    if (revived) {
      hit.revived=true;
      hit.sounds.push("wd004");
      spendTurn(t);
      t.gauge=Math.floor(full*2/3);
      t.away=false;
    }
    if (hit.heal) hit.sounds.push("wd001");
  }
  if (s.hp<0) {
    let amount=-warp(s.hp,.1,rng);
    if (t.guard && amount>1) amount=Math.trunc(amount/2);
    Object.assign(hit,receiveHit(t,{amount:Math.min(t.hp,amount),guarded:t.guard},cmd));
    if (s.id===4201 && !has(a,22)) a.hp=Math.min(a.stats[0],a.hp+Math.trunc(hit.amount/2));
  }
  if (s.id===4304) {
    // PAL3's ChangeResource returns the requested MP delta, even if
    // the victim had less MP than the request. The display shows actual loss.
    const request=-warp(s.mp,.1,rng),lost=Math.min(t.mp,resourceCost(request,t.mpSaving));
    t.mp-=lost;
    a.mp=Math.min(a.stats[2],a.mp+request);
    hit.status="神 −"+lost;
    if (request>0 && restartChant(t)) hit.delayed=true;
  }
  if (pending && !t.pending && t.hp) hit.interrupted=true;
  return hit;
}
