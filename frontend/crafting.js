import {favorNames} from "./favor.js";

// Pal3.Unity CraftingRules, in PAL3 portrait order. Keep the per-actor float
// between attempts. ComboFinal increments it before testing even a failed roll.
const rates={
  6202:[60,80,40,40,40],6204:[40,20,20,40,40],6210:[5,20,5,10,5],6206:[40,40,80,60,40],
  6223:[20,10,10,40,20],6230:[90,100,90,90,90],6224:[20,10,10,20,40],6208:[5,5,20,10,5]
};
export function learners(state,id) {
  return state.party.filter(role=>{
    const known=state.members[role].medicine;
    return rates[id]?.[role]!=null && (!known || known.has(id) || known.size<6);
  });
}
export const lesson=(role,id)=>favorNames[role]+" · "+rates[id][role]+"%";
export function teach(state,role,id) {
  if (!learners(state,id).includes(role)) return false;
  const known=state.members[role].medicine??=new Map();
  if (known.has(id)) return false;
  known.set(id,Math.fround(rates[id][role]/100));
  state.recipes.add(id);
  return true;
}

export function needs(materials) {
  const counts=new Map();
  for (const id of materials) counts.set(id,(counts.get(id)??0)+1);
  return counts;
}
export const percent=value=>Math.trunc(Math.fround(value*100));
export function craftError(state,game,role,id) {
  const known=state.members[role]?.medicine;
  const materials=role===null?game.smelting[id]:game.medicine[id];
  if (!materials || role!==null && (!state.party.includes(role) || !known?.has(id))) return "未习得或角色不在队中";
  if ((state.inventory.get(id)??0)>=99) return "成品已满";
  for (const [key,count] of needs(materials))
    if ((state.inventory.get(key)??0)<count) return "材料不足";
  return null;
}
export function commitCraft(state,game,role,id,random=Math.random) {
  const error=craftError(state,game,role,id);
  if (error) return {error};
  const materials=role===null?game.smelting[id]:game.medicine[id];
  for (const key of materials) state.take(key);
  if (role!==null) {
    const known=state.members[role].medicine;
    const rate=Math.min(1,Math.fround(known.get(id)+Math.fround(.01)));
    known.set(id,rate);
    if (Math.floor(random()*100)>=percent(rate)) return {success:false};
  }
  state.inventory.set(id,(state.inventory.get(id)??0)+1);
  return {success:true};
}
export function craft(state,game,role,id,random) {
  const {error,success}=commitCraft(state,game,role,id,random);
  return error??(success?"获得"+game.items[id].name:"炼制失败，已消耗材料");
}

export function donate(state,amount,random=Math.random) {
  const total=state.wishMoney??0;
  if (!state.globals.get(32777) || state.wishReward || total>=5000 || ![1,10,100].includes(amount)) return null;
  if (state.money<amount) return null;
  const roll=Math.floor(random()*100);
  const item=total+amount<5000 && roll>({1:90,10:75,100:25})[amount]?[6205,6201,6207,6101,6102,6203][roll%6]:0;
  if (item && (state.inventory.get(item)??0)>=99) return null;
  state.money-=amount;
  state.wishMoney=total+amount;
  if (item) state.inventory.set(item,(state.inventory.get(item)??0)+1);
  return item;
}
export function wish(state,stat) {
  if (!(state.wishMoney>=5000) || state.wishReward || ![5,6].includes(stat)) return false;
  state.members[0].boost[stat]+=2;
  state.wishReward=stat;
  return true;
}
