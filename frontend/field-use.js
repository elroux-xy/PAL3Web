import {round} from "./combat-status.js";

// PAL3 place codes are bit flags. Target 2 also covers instant field tools,
// so it does not by itself mean "apply medicine to every party member".
export const battleItem=item=>[1,2].includes(item.kind) && (item.place&1)!==0;
export const guideItem=id=>[6401,6407,6427].includes(id);
export const instantItem=id=>id>=6402 && id<=6406;
export const orb=id=>id>=6119 && id<=6125;
// PAL3 ItemSpecialType 7..11 in fire, thunder, wind, water, earth order.
// The book has no role mask. Eligibility comes from the spell it teaches.
const taught=[306,311,301,316,321];
export const taughtSpell=item=>item.kind===3?taught[item.special-7]:undefined;
export const poisonOf=member=>[0,1,2,3,4].find(id=>member.conditions.has(id));

// PAL3 has one field timer. SetCtrl carries it across equal poisons.
// A different existing poison starts at counter 1, without another first hit.
export function transferPoison(from,to) {
  const id=poisonOf(to);
  if (id==null) delete to.poison;
  else to.poison=from.poison?.id===id?{...from.poison}:{id,time:0,distance:0,hurt:0};
  delete from.poison;
}

const poison=id=>id>=0 && id<5;

export function fieldItem(item,maze) {
  if (!item || !(item.place&2) || ![1,2].includes(item.target)) return false;
  if (item.kind===1) return item.removes.some(poison) ||
    item.bonus.slice(0,3).some((v,i)=>v>0 && item.modes[i]<=1 || item.modes[i]===2);
  if (item.kind!==3) return false;
  if (item.target===2) return (instantItem(item.id)||guideItem(item.id)) &&
    (![6401,6405,6427].includes(item.id)||!!maze);
  return !!taughtSpell(item) || item.special===15 ||
    item.bonus.some((v,i)=>item.modes[i]===3 && v>0);
}

export function fieldSkill(s,role) {
  if (!s?.roles?.includes(role) || ![1,2].includes(s.target)) return false;
  if (s.kind===0 && s.id===4203) return s.removes.some(poison);
  return (s.hp>0 || s.mp>0) && (s.kind===0 && s.id===4102 && s.extra===10 ||
    s.extra===-1 && (s.kind===0 || s.field));
}

// PAL3 PlayerProgressManager.Field. The menu rolls each recipient separately.
// The battle-only percentage flag does not scale field magic by the target's HP.
function power(base,level) {
  const value=Math.trunc(Math.fround(Math.fround(base*Math.fround(level/20))*1.5));
  const spread=round(value*.1);
  if (!spread) return 0;
  const variation=Math.floor(Math.random()*spread);
  return value+(Math.random()<.5?-variation:variation);
}

// Availability checks never roll or pay. Rebuild against live vitals on click.
export function recovery(state,data,s,target,caster,roll=false) {
  if ((s.target===1 || target!=null) && !state.party.includes(target)) return;
  const magic=caster!=null,money=magic && s.id===4102;
  const level=magic?data.heroes[caster].level+state.members[caster].levels:0;
  const changes=[];
  let cost=0;
  for (const id of s.target===2?state.party:[target]) {
    const member=state.members[id],max=state.attributes(data,id);
    const current=state.vitals(data,id),next=current.slice();
    const cures=s.removes.filter(code=>poison(code) && member.conditions.has(code));
    let affected=cures.length>0;
    for (const [i,value] of (magic?[s.hp,0,s.mp]:s.bonus.slice(0,3)).entries()) {
      if (current[i]>=max[i]) continue;
      let delta;
      if (magic) {
        if (value<=0) continue;
        affected=true;
        delta=money?40+2*level:roll?power(value,level):0;
      } else {
        delta=s.modes[i]===2?max[i]:s.modes[i]===1?round(max[i]*value*.01):value;
      }
      if (i===0 && !current[i] && s.removes.includes(24)) delta=Math.max(1,delta);
      next[i]=Math.min(max[i],current[i]+Math.max(0,delta));
      if (next[i]>current[i]) affected=true;
      if (money) cost+=next[i]-current[i];
    }
    if (affected) changes.push({id,member,next,cures,spark:!money || next[0]<max[0]});
  }
  if (!changes.length || money && state.money<Math.max(cost,s.extraCost)) return;
  return ()=>{
    state.money-=cost;
    for (const {member,next,cures} of changes) {
      member.current=next;
      for (const code of cures) member.conditions.delete(code);
      if (cures.includes(member.poison?.id)) delete member.poison;
    }
    return changes.filter(c=>c.spark).map(c=>c.id);
  };
}
