// The skill table is ordered water/fire/wind/thunder/earth. The menu has
// thunder above wind. Persist the labels so old saves retain their face order.
export const swordId=6603,crystalId=6408;
const order=[..."水火风雷土"];
const limits=[[40,70],[60,90],[70,110],[90,120],[90,130],[95,145],[110,160],[120,185],[140,200],[150,220]];
const clamp=(n,min,max)=>Math.max(min,Math.min(n,max));

export function swordStats(state) {
  const faces=[...state.purified],element=faces.at(-1)?.[0]??"风";
  const rank=Math.min(faces.length,9);
  // Older test slots recorded only the faces, with no offering history.
  const attack=state.sword?.attack??(rank?limits[rank][0]:35);
  const sync=state.sword?.sync??10;
  return {element,rank,attack,sync};
}

export function swordSkill(data,faces) {
  const completed=order.map(name=>faces.has(name+"阴") && faces.has(name+"阳"));
  return data.skills.find(s=>s.id>=2201 && s.id<=2224 &&
    s.elements.every((value,i)=>!!value===completed[i]))??data.skills.find(s=>s.id===2224);
}

export function swordBonus(state) {
  const {attack,element}=swordStats(state);
  const bonus=Array(12).fill(0);
  bonus[3]=attack;
  bonus[7+order.indexOf(element)]=1;
  return bonus;
}

export function offering(item) {
  return item && item.id!==swordId && item.ancient>0 && item.kind>=7 && item.kind<=11;
}

// PAL3 rounds single-precision values to the nearest even integer at ties.
function round(value) {
  const x=Math.fround(value),whole=Math.floor(x);
  return x-whole===.5?whole+whole%2:Math.round(x);
}

export function matchesFace(face,side) {
  return /^[水火风雷土][阴阳]$/.test(face) && face[1]==="阴阳"[side];
}

// The recording shows the first inscription on the newly purified side
// before the other side catches up. Only a pair unlocks a shared segment.
export function runeProgress(faces) {
  const pairs=order.filter(e=>faces.has(e+"阴") && faces.has(e+"阳")).length;
  return [0,1].map(side=>{
    const pending=order.some(e=>faces.has(e+"阴阳"[side]) && !faces.has(e+"阴阳"[1-side]));
    return pairs+(pending && pairs<4?1:0);
  });
}

export function previewPurification(data,state,face,items,side) {
  const stones=state.inventory.get(crystalId);
  if (!matchesFace(face,side) || state.purified.has(face) ||
      !Number.isInteger(stones) || stones<1 || !items.size) return null;
  let ancient=0,weapons=0,armor=0,charms=0,weaponAtk=0,armorDef=0,charmAtk=0,charmDef=0;
  for (const [id,n] of items) {
    const item=data.items[id];
    if (!offering(item) || id!==item.id || !Number.isInteger(n) || n<1 || n>(state.inventory.get(id)??0)) return null;
    ancient+=item.ancient*n;
    if (ancient>300) return null;
    if (item.kind===11) {
      weapons+=n;weaponAtk+=item.bonus[3]*n;
    } else if (item.kind===10) {
      charms+=n;charmAtk+=item.bonus[3]*n;charmDef+=item.bonus[4]*n;
    } else {
      armor+=n;armorDef+=item.bonus[4]*n;
    }
  }
  const average=(sum,count)=>count?Math.max(0,Math.trunc(sum/count)):0;
  const defense=round(average(armorDef,armor)*(.9+armor/100)/5);
  const power=average(weaponAtk,weapons)+average(charmAtk,charms)+average(charmDef,charms)+defense;
  const faces=new Set(state.purified).add(face);
  const rank=Math.min(9,faces.size);
  const attack=clamp(round(power*(1+rank/50)),...limits[rank]);
  const sync=clamp(swordStats(state).sync+Math.floor((armor+charms)/5)-Math.floor(weapons/2),1,20);
  return {attack,sync,ancient,skill:swordSkill(data,faces)};
}

export function purify(data,state,face,items,side) {
  const result=previewPurification(data,state,face,items,side);
  if (!result) return false;
  for (const [id,n] of items) {
    const left=state.inventory.get(id)-n;
    if (left) state.inventory.set(id,left);
    else state.inventory.delete(id);
  }
  state.take(crystalId);
  state.purified.add(face);
  state.sword={attack:result.attack,sync:result.sync};
  return true;
}
